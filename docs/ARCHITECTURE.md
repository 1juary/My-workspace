# 工作台架构

## 本地预览

如果浏览器无法连接本地预览端口，可运行 `node scripts/export-preview.mjs` 生成 `exports/PM-Workbench-Preview.html`，双击即可进入演示模式。该版本只使用示例数据。

在仓库根目录运行 `python -m http.server 8000 --bind 127.0.0.1`，用浏览器打开 [工作台](http://127.0.0.1:8000/)。需要现代浏览器及 HTTP localhost 或 HTTPS。默认演示数据为虚构样例，登记演示项目仅影响当前页面会话。

## 前端数据流

| 模块 | 职责 |
|---|---|
| `index.html`、`styles/` | 原生 HTML 页面、连接弹窗、项目登记、同步队列与响应式布局 |
| `src/config.js` | 提取 Google 链接 ID、验证 GAS 部署地址、读写本地连接配置 |
| `src/api.js`、`src/schema.js` | GAS 请求、业务错误分类以及 V1.2 聚合响应校验 |
| `src/store.js` | IndexedDB 快照与队列，UUID 生成、串行提交和指数退避 |
| `src/mock.js`、`src/app.js` | 演示数据、页面渲染和连接生命周期 |

连接配置只由浏览器的 localStorage 保存。不含 Token 原文的连接摘要用于划分 IndexedDB 数据。切换凭据或目标时，当前页面立即切换数据来源，原连接的队列留在其原命名空间。切回同一配置可继续同步。

GAS 模式先尝试从 IndexedDB 读取对应连接的上次快照，再后台拉取八张核心表。前台每分钟刷新一次，重新联网或切回页面时也会刷新。Google Sheets 中的手工编辑随下一次刷新进入网页。

项目登记先落 IndexedDB，再发给 GAS。请求返回成功时从队列移除并刷新聚合数据。暂时失败时保留原请求与 ID，并退避重试。服务端业务拒绝时停在当前请求，队列保留错误原因，可清除该条本地记录后继续。支持 Web Locks 的浏览器会串行化同一连接在多个标签页中的队列执行。

## 本地验证

- `node --test tests/gas.test.mjs tests/frontend.test.mjs` 运行 GAS 和前端契约测试。
- `node tests/browser-smoke.mjs "浏览器可执行文件的绝对路径"` 在 Chromium 或 Edge 中执行浏览器冒烟测试。测试使用本地替身响应，需要运行环境允许访问浏览器的环回 DevTools 端口。
- 真实 GAS 部署步骤见 [GAS_DEPLOY.md](GAS_DEPLOY.md)。

## 业务页面

| 页面 | 用法 |
|---|---|
| BOSS 汇报 | 按项目筛选，查看健康度、状态与负荷图、管理层风险，以及已发布动态。可导出 Markdown 与 Excel。 |
| 项目记录 | 在表格与看板间切换，按状态、类型、分类和 DRI 筛选。任务抽屉可编辑任务、追加动态、查看截图和挂接报告。选定项目后可挂接项目级资源。 |
| 快速记录 | 新建项目、新建任务或追加动态。连接 GAS 后可扫描 Drive 一级目录并选择登记或绑定。截图粘贴与拖放支持预览、压缩及目录提示。 |
| Risk Center | 聚合风险任务、阻塞任务，以及 Risk / Blocker 动态。项目级风险按项目、类型和事实聚合同条风险，流转会追加一条动态。 |
| 项目时间轴 | 查看里程碑、项目目标日期和任务截止分布，按月份、类型和逾期筛选。Calendar 适配入口为 `calendarEvents()`。 |
| DRI 与资源库 | 按实体类型查看任务负荷，按范围和资源类型查阅资料。 |

使用 Cmd+K 或 Ctrl+K 搜索页面、录入命令与任务。在任务抽屉外粘贴截图会打开动态录入，在任务抽屉中会带入当前任务。Drive 私有图片的缩略图可见性取决于浏览器的 Google 登录状态，灯箱提供原图入口。

## 汇报分享

在正式部署地址生成的报告链接可转发。链接打开独立的只读页面，内容是生成时的项目统计、健康度与已发布动态。链接使用 URL 片段携带快照，页面不加载工作台连接配置。持有链接的人可查看快照，链接没有账户级授权、实时更新或撤回机制。内容超出容量时可缩小项目筛选范围或导出文件。

## 阶段 3 验证

- `node --test tests/gas.test.mjs tests/frontend.test.mjs tests/workbench.test.mjs`。
- Windows 上运行 `./tests/workbench-browser.ps1`，用 Edge 验证演示页、截图、状态联动、资源挂接、导出数据结构、分享链接与快捷命令。浏览器测试用替身隔离 Chart.js 与 SheetJS 的网络加载。

