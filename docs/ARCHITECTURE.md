# 前后端架构与数据同步

[返回部署手册](../README.md)

## 组件与职责

| 组件 | 入口 | 职责 |
| --- | --- | --- |
| 静态托管 | `index.html` / `report.html`、`styles/` | GitHub Pages 提供网页和资源。工作台与汇报页有独立入口。 |
| 页面与表单 | `src/app.js`、`src/workspace.js`、`src/forms.js`、`src/views/` | 载入连接、校验表单、渲染项目、任务、动态和各视图。 |
| 请求与校验 | `src/api.js`、`src/schema.js` | 通过 HTTPS 调用 Apps Script，校验初始返回的数据结构。 |
| 浏览器存储 | `src/config.js`、`src/store.js` | 保存连接、本地快照和待同步请求。 |
| 后端 | `gas/Code.gs`、`gas/appsscript.json` | 验证 Token 和目标，读取工作表，处理批量写入和附件。 |
| 数据 | Google Sheets / Drive | Sheets 保存业务行和附件链接，Drive 保存图片文件。 |
| 汇报 | `src/views/bossView.js`、`src/share.js`、`src/report.js` | 筛选可分享文本，生成只读快照并解码展示。 |

## 网页写入到 Google Sheets 和 Drive

以在已有任务下「追加动态」为例。

1. **表单收集字段。** 页面把项目 ID、任务 ID、动态日期、类型、事实、影响、下一步、发布状态等组成 `payload`。默认发布状态是 `Draft`。如果填写了更新后的任务状态或进度，提交会携带版本校验信息。普通动态可以只追加记录。
2. **图片先在浏览器处理。** 粘贴、拖入或选择文件后，前端接受最多 30 MiB 的常用图片输入，解码后将最长边缩到最多 1800 像素，并以 JPEG 质量参数 0.84 编码。预览完成后，JPEG 的 Base64 数据随请求提交。服务端校验格式、文件签名和大小，解码后上限约 5 MiB。
3. **先保存请求，再尝试发送。** 网页生成 UUID v4 作为 `client_request_id`，把动作、内容和请求 ID 写入 IndexedDB 的 `requests`。页面提示「已加入同步队列」时，请求已经写到本浏览器。
4. **调用 GAS。** 前端向原始 `/exec` 发送 `POST`。请求体为 JSON，Content-Type 是 `text/plain;charset=utf-8`。请求包含 `action`、`payload`、`token`、`spreadsheetId`、`driveRootId` 和写入请求 ID。前端请求超时为 25 秒，Google 登录凭据不随请求发送。
5. **服务端确认权限和数据结构。** GAS 校验脚本属性里的 Token，核对目标 ID，用部署账号打开 Sheets，验证 8 张表的表头，检查指定任务属于该项目。写请求借助脚本锁串行执行，查找相同 UUID 的历史回执。
6. **写附件和表格。** 动态图片放在项目目录内的 `00_PM_Attachments/Updates/YYYY-MM/`，任务图片在 `00_PM_Attachments/Tasks/`。文件名带请求和内容摘要，重试时可以复用同名文件。后端把动态写入 `Update_Log`，把文件地址写入 `Image_URL`。如果带了任务状态或进度更新、关联资源，也会按请求生成对应写操作。
7. **提交一批表格变更。** 本次 Sheets 行变更和去重回执一起进入 Sheets API `batchUpdate`。回执存在表格的开发者元数据中，脚本缓存用于加速查找。服务端处理成功后，浏览器移除对应队列项，并重新读取业务快照。
8. **在网页核对结果。** 任务详情显示新动态。缩略图仍受 Google Drive 文件查看权限约束，可以通过「查看图片」和「打开原图」核对。

Drive 上传和 Sheets 写入是两次跨服务操作。如果图片已上传但 Sheets 写入失败，同一个请求重试会尝试复用该文件。最终未完成写入时，Drive 可能留下未关联附件。确认请求不再重试且没有表格引用后，再从 Drive 清理该文件。

## Google Sheets 修改怎样出现在网页

1. 在表格修改现有记录，例如在 `Update_Log` 修改 `Next_Step`，等待 Google Sheets 保存。
2. 工作台启动、点击「刷新」、页面重新可见或达到前台在线刷新周期时，会调用 `getBootstrapData`。前台在线轮询间隔为 60 秒。
3. GAS 读取当前的 8 张工作表，返回 `schemaVersion`、业务数据 `data` 和任务修订摘要 `taskRevisions`。工作台用新结果重新渲染页面并缓存快照。Sheets 端无需额外安装触发器。
4. 草稿在工作台任务动态里可见。BOSS 汇报中的动态内容按已发布状态筛选。已经生成的分享链接使用生成时的快照。

这里的双向同步是「网页写入 Sheets，网页再从 Sheets 拉取」。它以已保存的表格为准。浏览器先展示可用的本地快照，网络恢复后再拉取。直接改表格的单元格不会触发网页上的业务动作。例如修改 `Update_Log` 的历史字段会更新动态显示，要修改任务当前状态应操作 `Task_Master` 对应字段或使用工作台的任务编辑功能。

## 浏览器保存与离线行为

| 保存位置 | 内容 | 生命周期 |
| --- | --- | --- |
| localStorage，键 `pm-workbench.connection.v1` | GAS 网址、表格 ID、Drive 根目录 ID、Token 原文 | 当前站点与浏览器配置文件内持久保存。切换到演示会清除连接设置。 |
| IndexedDB，数据库 `pm-workbench`，`snapshots` | 每个连接最后成功读取的业务快照与保存时间 | 网络不可用时可显示上次读取内容。浏览器清理站点数据后会丢失。 |
| IndexedDB，`requests` | 未完成的写请求，包括表单字段、图片 Base64、UUID、尝试次数 | 写入得到成功响应后才移除。浏览器关闭时没有后台同步，重新打开同一连接后可继续。 |
| 页面内存 | 演示数据、当前界面状态、尚未提交的表单 | 重新加载页面后需要重建。 |

IndexedDB 的连接键由 GAS 网址、两项目标 ID 和 Token 共同作 SHA-256 计算。更换 Token、目标或部署地址后会使用另一组缓存和队列。切换演示也不会删除原有连接的 IndexedDB 数据。清除浏览器站点数据会删除这些缓存和待提交内容，云端已写入的数据仍在 Sheets 和 Drive。

浏览器在线时每 5 秒检查写队列，并在网络恢复等时机触发提交。可重试错误采用指数退避，约 2 秒起步，最长 60 秒，实际发送时间还受检查周期和浏览器调度影响。浏览器支持 Web Locks 时，同一连接在多个标签页中的写队列会互斥。

| 情况 | 客户端和服务端行为 |
| --- | --- |
| 网络断开、请求超时、HTTP 429 / 5xx、`BUSY` 或 `SERVICE_ERROR` | 保留请求 UUID 和内容，稍后重试。 |
| 服务已写入，但响应未到达浏览器 | 重试使用同一 UUID，GAS 在回执存在时返回原结果，避免重复新增。 |
| 同一 UUID 携带不同内容 | GAS 返回 `REQUEST_CONFLICT`。 |
| 表头、目标、Token 等业务校验失败 | 队列停在该请求，显示原因。根据情况修正配置后重新处理该操作。 |
| 任务已被别人或 Sheets 修改 | 带版本或修订摘要的写入可能收到 `VERSION_CONFLICT`。先刷新并复核新值，再重新编辑。 |

GAS 脚本锁覆盖同一脚本内的服务端写入，手工编辑 Sheets 仍可并发发生。版本检测能发现提交前已经读取到的变更，读取和提交之间仍有竞争窗口。当前设计适用于个人工作台和低频写入。

## BOSS 汇报与权限

GitHub Pages 首页和汇报页可以公开访问。读写真实数据需要后端的 Token 校验。浏览器配置保存在当前站点，Drive 图片查看仍按文件权限判断。

汇报链接在 URL 片段中携带编码后的只读快照，包含选定范围的项目统计和已发布动态文本。访客无需工作台配置或 Token。URL 编码允许解码和转发，也有长度限制。分享前核对内容，建议用无痕窗口预览。已经发出的快照没有账号级的撤回机制。页面更新后，重新生成链接才能反映最新数据。草稿的排除和跨浏览器打开效果仍需按 README 的步骤在实际部署中验收。

## 测试入口

```bash
node --test tests/gas.test.mjs tests/frontend.test.mjs tests/workbench.test.mjs
```

Windows 环境还可在 PowerShell 运行 `./tests/workbench-browser.ps1` 和 `./tests/workbench-browser.ps1 -Mobile`，做桌面与移动尺寸的浏览器检查。自动化测试使用模拟环境，云端实测记录见 [README 验证章节](../README.md#5-验证双向同步)。
