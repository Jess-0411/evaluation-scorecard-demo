// Demo identities only. Production must use the school's authenticated membership.
const demoProfiles = {
  lin:  { school: 'demo-a', creator: '林老师' },
  zhou: { school: 'demo-a', creator: '周老师' },
  chen: { school: 'demo-b', creator: '陈老师' }
};
const unit = 10000; // 0.0001 mm
const maxTemplates = 100;
const maxPayload = 4096;
const uuid4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function templateResponse(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}
class TemplateError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
function rejectTemplate(status, code, message) {
  throw new TemplateError(status, code, message);
}
function missingTemplate() {
  rejectTemplate(404, 'NOT_FOUND', '模板不存在或已删除，请刷新列表。');
}
function duplicateTemplate() {
  rejectTemplate(409, 'DUPLICATE', '校内已有同名模板，请更换名称。');
}

async function demoMember(request) {
  const token = (request.headers.get('Authorization') || '').match(/^Bearer (.+)$/i)?.[1];
  const role = request.headers.get('X-Demo-Profile');
  if (!token || !uuid4.test(token) || !Object.hasOwn(demoProfiles, role)) {
    rejectTemplate(401, 'UNAUTHORIZED', '演示身份无效，请刷新后重试。');
  }
  const key = new TextEncoder().encode('scorecard:v1:' + role + ':' + token.toLowerCase());
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', key));
  const owner = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return { ...demoProfiles[role], owner };
}

async function templateBody(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    rejectTemplate(415, 'TYPE', '请使用 JSON 提交模板。');
  }
  const tooLarge = () => rejectTemplate(413, 'SIZE', '提交内容不能超过 4 KB。');
  if (Number(request.headers.get('Content-Length')) > maxPayload) tooLarge();
  const bytes = new Uint8Array(maxPayload);
  const reader = request.body?.getReader();
  let length = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > maxPayload) {
      reader.cancel().catch(() => {});
      tooLarge();
    }
    bytes.set(value, length);
    length += value.length;
  }
  try {
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* Invalid JSON or UTF-8. */ }
  rejectTemplate(400, 'JSON', '提交内容须为有效的 JSON 对象。');
}
function expectFields(data, fields) {
  if (Object.keys(data).length !== fields.length || fields.some(k => !Object.hasOwn(data, k))) {
    rejectTemplate(400, 'FIELDS', '模板字段不符合要求。');
  }
}
function templateLabel(raw) {
  const name = typeof raw === 'string' ? raw.trim().normalize('NFC') : '';
  if (!name || [...name].length > 30 || /[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(name)) {
    rejectTemplate(400, 'NAME', '模板名称须为 1 至 30 个字符，不能含控制字符。');
  }
  return name;
}
function templateUnits({ width, height, gap }) {
  const values = [width, height, gap];
  if (!values.every(n => Number.isFinite(n) && n >= 0 && n <= 277 && Math.round(n * unit) / unit === n)
      || width < 0.0001 || height < 0.0001 || Math.min(width, height) > 190) {
    rejectTemplate(400, 'DIMENSIONS', '单面须能放入 A4 可用区域，留白为 0 至 277 mm，数值最多保留 4 位小数。');
  }
  return values.map(n => Math.round(n * unit));
}

async function listSchoolTemplates(db, { school, owner }) {
  const { results } = await db.prepare(
    'SELECT id, name, width_units, height_units, gap_units, version, creator, owner_hash = ? AS mine ' +
    'FROM school_templates WHERE school = ? ORDER BY seq DESC'
  ).bind(owner, school).all();
  return results.map(t => ({
    id: t.id, name: t.name, width: t.width_units / unit, height: t.height_units / unit,
    gap: t.gap_units / unit, version: t.version, mine: t.mine === 1, creator: t.creator
  }));
}

async function createSchoolTemplate(db, { school, owner, creator }, data) {
  expectFields(data, ['name', 'width', 'height', 'gap']);
  const name = templateLabel(data.name);
  const dims = templateUnits(data);
  const id = crypto.randomUUID();
  // Both the count and the uniqueness check are part of the insert statement.
  const result = await db.prepare(
    'INSERT INTO school_templates (id, school, owner_hash, creator, name, width_units, height_units, gap_units) ' +
    'SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM school_templates WHERE school = ?) < ? ' +
    'ON CONFLICT (school, name) DO NOTHING'
  ).bind(id, school, owner, creator, name, ...dims, school, maxTemplates).run();
  if (!result.meta.changes) {
    const exists = await db.prepare('SELECT 1 FROM school_templates WHERE school = ? AND name = ?').bind(school, name).first();
    if (exists) duplicateTemplate();
    rejectTemplate(409, 'LIMIT', '校内模板已达 100 个，请先删除不再使用的模板。');
  }
  return id;
}

async function changeSchoolTemplate(db, { school, owner }, id, method, data) {
  if (!Number.isSafeInteger(data.version) || data.version < 1) {
    rejectTemplate(400, 'VERSION', '请提供有效的模板版本号。');
  }
  // Never rely on the UI's permission flag or a preceding read to authorize writes.
  const where = ' WHERE school = ? AND id = ? AND owner_hash = ? AND version = ?';
  const params = [school, id, owner, data.version];
  let statement;
  if (method === 'DELETE') {
    expectFields(data, ['version']);
    statement = db.prepare('DELETE FROM school_templates' + where).bind(...params);
  } else if (Object.hasOwn(data, 'name')) {
    expectFields(data, ['version', 'name']);
    const name = templateLabel(data.name);
    statement = db.prepare(
      'UPDATE school_templates SET name = ?, version = version + 1' + where +
      ' AND NOT EXISTS (SELECT 1 FROM school_templates WHERE school = ? AND name = ? AND id <> ?)'
    ).bind(name, ...params, school, name, id);
  } else {
    expectFields(data, ['version', 'width', 'height', 'gap']);
    statement = db.prepare(
      'UPDATE school_templates SET width_units = ?, height_units = ?, gap_units = ?, version = version + 1' + where
    ).bind(...templateUnits(data), ...params);
  }
  if ((await statement.run()).meta.changes) return;
  // Classify failed conditional changes without revealing other schools' data.
  const current = await db.prepare(
    'SELECT owner_hash = ? AS mine, version FROM school_templates WHERE school = ? AND id = ?'
  ).bind(owner, school, id).first();
  if (!current) missingTemplate();
  if (!current.mine) rejectTemplate(403, 'FORBIDDEN', '仅模板创建人可修改或删除。');
  if (current.version !== data.version) rejectTemplate(409, 'CONFLICT', '模板已更新，请刷新列表后重试。');
  duplicateTemplate();
}

export async function api(request, env) {
  try {
    const { pathname, search } = new URL(request.url);
    const match = pathname.match(/^\/api\/templates(?:\/([^/]+))?$/);
    let id = match?.[1];
    if (!match || (id && !uuid4.test(id))) missingTemplate();
    if (search) rejectTemplate(400, 'FIELDS', '该接口不接受额外参数。');
    const method = request.method;
    if (!(id ? ['PATCH', 'DELETE'] : ['GET', 'POST']).includes(method)) {
      rejectTemplate(405, 'METHOD', '不支持此操作。');
    }
    const member = await demoMember(request);
    if (method !== 'GET') {
      const data = await templateBody(request);
      if (!id) id = await createSchoolTemplate(env.DB, member, data);
      else await changeSchoolTemplate(env.DB, member, id, method, data);
    }
    const templates = await listSchoolTemplates(env.DB, member);
    return templateResponse(id ? { templates, id } : { templates }, method === 'POST' ? 201 : 200);
  } catch (e) {
    if (e instanceof TemplateError) return templateResponse({ code: e.code, error: e.message }, e.status);
    return templateResponse({ code: 'SERVICE', error: '模板服务暂不可用，请刷新列表后重试。' }, 503);
  }
}
