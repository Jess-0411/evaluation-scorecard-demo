# 积分卡管理 · 校内共享模板

[在线演示](https://evaluation-scorecard-school.congcong-wu-3460.chatgpt.site/)　[GitHub Pages](https://jess-0411.github.io/evaluation-scorecard-demo/)

进入积分卡详情，勾选卡片，再点「下载」和「自定义尺寸」。右上角的 PRD 展示当前页面的研发规则及验收标准。

## 校内共享验证

1. 选择演示一校的林老师，新建一份带名称的尺寸模板。
2. 在另一个浏览器使用同一演示地址，选择演示一校的周老师。可套用、临时调整、另存，原模板的更新、改名和删除仅对创建者开放。
3. 选择演示二校的陈老师，第一所学校的模板不可见。切换演示身份仅用于检查模板范围。

模板保存名称、单面宽度、高度、中间留白及必要的管理元数据。下载选项、卡面图、二维码和 PDF 文件不进入模板服务。新增卡片仅在当前页面有效。校内名单为虚构身份，请仅填写演示内容。不同浏览器、不同站点或清除浏览器数据后使用独立的演示身份，创建人权限不会跟随显示姓名自动转移。

## 研发与校验

- 可直接打开单文件 `index.html`，离线模式仅在同一浏览器中模拟共享。
- 在线演示使用 Worker 与 D1 存储模板。正式系统须将 `demoMember` 替换为登录态校籍和业务权限校验。演示角色选择器不用于生产授权。
- 使用 Node.js 24 运行 `node --test backend/api.test.mjs`。使用 `node backend/build.mjs` 可在本机合成 Worker 入口，数据库绑定名为 `DB`。数据库建表脚本位于 `backend/drizzle/0000_school.sql`。
- [积分卡管理](docs/list.md) · [积分卡详情](docs/detail.md) · [新增积分卡](docs/add.md) · [积分卡下载](docs/download.md)
