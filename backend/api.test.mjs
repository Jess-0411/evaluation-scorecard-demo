// Run with Node.js 24 or newer: node --test api.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { api } from './api.mjs';

const schema = readFileSync(new URL('./drizzle/0000_school.sql', import.meta.url), 'utf8');
const dimensions = { width: 85.6, height: 54, gap: 2 };
const data = { name: '通用模板', ...dimensions };

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  for (const sql of schema.split('--> statement-breakpoint')) db.exec(sql);
  const env = {
    DB: {
      prepare(sql) {
        const stmt = db.prepare(sql);
        return {
          bind(...params) {
            return {
              async all() { return { results: stmt.all(...params) }; },
              async first() { return stmt.get(...params) || null; },
              async run() { return { meta: stmt.run(...params) }; }
            };
          }
        };
      }
    }
  };
  const token = crypto.randomUUID();
  return async function call(method = 'GET', body, options = {}) {
    const { id, role = 'lin', key = token, type = 'application/json', query = '', raw = false } = options;
    const response = await api(new Request(
      'https://demo.invalid/api/templates' + (id ? '/' + id : '') + query, {
        method, body: raw ? body : JSON.stringify(body),
        headers: { Authorization: 'Bearer ' + key, 'X-Demo-Profile': role, 'Content-Type': type }
      }
    ), env);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const result = await response.json();
    if (response.status >= 400) assert.deepEqual(Object.keys(result).sort(), ['code', 'error']);
    return { status: response.status, ...result };
  };
}

test('server determines school and owner from demo identity, only returns shared fields', async t => {
  const call = fixture(t);
  const { status, id, templates } = await call('POST', data);
  assert.equal(status, 201);
  assert.deepEqual(templates, [{ ...data, id, creator: '林老师', mine: true, version: 1 }]);
  for (const actor of [{ role: 'zhou' }, { key: crypto.randomUUID() }]) {
    const list = await call('GET', undefined, actor);
    assert.deepEqual(list.templates, [{ ...templates[0], mine: false }]);
    assert.equal((await call('PATCH', { version: 1, name: '新名称' }, { ...actor, id })).status, 403);
    assert.equal((await call('PATCH', { version: 1, ...dimensions }, { ...actor, id })).status, 403);
    assert.equal((await call('DELETE', { version: 1 }, { ...actor, id })).status, 403);
  }
  assert.deepEqual((await call('GET', undefined, { role: 'chen' })).templates, []);
  assert.equal((await call('PATCH', { version: 1, name: '新名称' }, { role: 'chen', id })).status, 404);
  assert.equal((await call('DELETE', { version: 1 }, { role: 'chen', id })).status, 404);
  const otherSchool = await call('POST', data, { role: 'chen' });
  assert.equal(otherSchool.status, 201);
  assert.notEqual(otherSchool.id, id);
  assert.deepEqual((await call()).templates, templates);
});

test('versioned updates and renames preserve other fields, deleted names can be reused', async t => {
  const call = fixture(t);
  const { id } = await call('POST', data);
  const changed = await call('PATCH', { version: 1, width: 60.5, height: 80, gap: 0.0001 }, { id });
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.templates[0], {
    id, name: data.name, width: 60.5, height: 80, gap: 0.0001, version: 2, creator: '林老师', mine: true
  });
  assert.equal((await call('PATCH', { version: 1, name: '旧修改' }, { id })).code, 'CONFLICT');
  assert.equal((await call('DELETE', { version: 1 }, { id })).code, 'CONFLICT');
  const renamed = await call('PATCH', { version: 2, name: ' 新模板 ' }, { id });
  assert.deepEqual(renamed.templates[0], { ...changed.templates[0], name: '新模板', version: 3 });
  assert.deepEqual((await call('GET', undefined, { role: 'zhou' })).templates, [{ ...renamed.templates[0], mine: false }]);
  assert.deepEqual(await call('DELETE', { version: 3 }, { id }), { id, status: 200, templates: [] });
  assert.equal((await call('DELETE', { version: 3 }, { id })).status, 404);
  assert.equal((await call('POST', { ...data, name: '新模板' })).status, 201);
});

test('atomic school uniqueness, Unicode normalization and competing edits', async t => {
  const call = fixture(t);
  const attempts = await Promise.all(['  e\u0301 ', 'é'].map(name => call('POST', { ...data, name })));
  assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409]);
  const first = attempts.find(r => r.status === 201);
  const { id, templates } = await call('POST', { ...data, name: 'É' });
  assert.deepEqual(templates.map(r => r.name), ['É', 'é']);
  assert.equal((await call('PATCH', { version: 1, name: 'é' }, { id })).code, 'DUPLICATE');
  const edits = await Promise.all(['一', '二'].map(name => call('PATCH', { version: 1, name }, { id: first.id })));
  assert.deepEqual(edits.map(r => r.status).sort(), [200, 409]);
  const after = (await call()).templates;
  assert.deepEqual(after.map(r => r.version), [1, 2]);
  assert.equal(after[0].id, id);
});

test('name and physical size boundaries', async t => {
  const call = fixture(t);
  for (const name of [null, 42, '   ', 'a\u0000b', 'a\u202eb', '\ud800', '😀'.repeat(31)]) {
    assert.equal((await call('POST', { ...data, name })).code, 'NAME');
  }
  for (const partial of [
    { width: '85.6' }, { height: 0 }, { width: 0.00001 }, { gap: null }, { width: 190.001, height: 190.001 },
    { height: 277.0001 }, { gap: -1 }, { gap: 277.0001 }, { width: 0.10001 }, { height: 0.00019 }
  ]) assert.equal((await call('POST', { ...data, ...partial })).code, 'DIMENSIONS', JSON.stringify(partial));
  for (const item of [
    { name: '😀'.repeat(30), width: 190, height: 277, gap: 277 },
    { name: '横向', width: 277, height: 190, gap: 0 },
    { name: '小数', width: 0.0001, height: 123.4567, gap: 9.9999 }
  ]) {
    const result = await call('POST', item);
    assert.equal(result.status, 201);
    for (const key in item) assert.equal(result.templates[0][key], item[key]);
  }
});

test('request shape, payload limit, credentials, and immutable ownership', async t => {
  const call = fixture(t);
  for (const invalid of [{ role: 'admin' }, { role: '__proto__' }, { key: 'invalid' }]) {
    assert.equal((await call('GET', undefined, invalid)).status, 401);
  }
  assert.equal((await call('GET', undefined, { query: '?schoolId=X' })).status, 400);
  assert.equal((await call('POST', data, { type: 'text/plain' })).status, 415);
  assert.equal((await call('POST', '中'.repeat(1366), { raw: true })).status, 413);
  assert.equal((await call('POST', 'a'.repeat(4096), { raw: true })).status, 400);
  for (const junk of [null, 2, {}, [], 'invalid', undefined]) {
    assert.equal((await call('POST', junk)).status, 400);
  }
  const { id } = await call('POST', data);
  for (const key of ['schoolId', 'owner', 'creator', 'id', 'cardId', 'front', 'side']) {
    assert.equal((await call('POST', { ...data, [key]: 'other' })).code, 'FIELDS');
    assert.equal((await call('PATCH', { version: 1, name: '新名称', [key]: 'other' }, { id })).code, 'FIELDS');
    assert.equal((await call('DELETE', { version: 1, [key]: 'other' }, { id })).code, 'FIELDS');
  }
  assert.equal((await call('PATCH', { version: 1, ...data }, { id })).code, 'FIELDS');
  for (const version of [undefined, -1, 0, true, '1', 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await call('DELETE', { version }, { id })).code, 'VERSION');
  }
  assert.equal((await call('PUT', data, { id })).status, 405);
  assert.equal((await call()).templates[0].version, 1);
});

test('100 template quota is shared within a school, independent across schools', async t => {
  const call = fixture(t);
  for (let i = 1; i < 100; ++i) {
    assert.equal((await call('POST', { ...data, name: '模板' + i })).status, 201);
  }
  const attempts = await Promise.all(['lin', 'zhou'].map(role => call('POST', { ...data, name: role }, { role })));
  assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409]);
  assert.equal(attempts.find(r => r.status === 409).code, 'LIMIT');
  assert.equal((await call()).templates.length, 100);
  assert.equal((await call('POST', data, { role: 'chen' })).status, 201);
});
