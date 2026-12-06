
# Personal PM Workbench

个人项目工作台，用于维护项目、任务、风险与汇报。网页负责录入和展示，Google Sheets 保存项目数据，Google Drive 保存截图及相关资源。

## 快速预览

在项目根目录用 Node.js 24 运行 `node scripts/export-preview.mjs`，双击生成的 `exports/PM-Workbench-Preview.html`。预览使用虚构项目，写入只在当前页面会话内有效，图表与 Excel 导出所需的外部库按需联网加载。

如需测试完整的连接配置，可从项目根目录运行 `python -m http.server 8000 --bind 127.0.0.1`，然后打开 [本地工作台](http://127.0.0.1:8000/)。正式版从 HTTP localhost 或 HTTPS 入口加载。

## 日常使用

| 要做的事 | 入口 |
|---|---|
| 看整体进度、趋势和阻塞 | 工作台概览、BOSS 汇报、项目时间轴 |
| 登记项目、建任务或追加动态 | 快速记录，或通过项目记录打开任务抽屉 |
| 上传截图 | 在录入表单粘贴或拖入图片，确认预览后保存 |
| 处理风险和任务状态 | Risk Center、任务抽屉 |
| 找负责人或项目资料 | DRI 与资源库 |
| 汇报和留档 | BOSS 汇报的 Markdown、Excel 导出与只读快照 |
| 查找页面、命令或任务 | Ctrl+K / Cmd+K |

连接后，页面优先显示本地快照，再后台读取 Sheets。网页写入先进入同步队列，服务端成功后会移除队列记录并刷新。若状态显示版本冲突，先刷新并核对最新记录，再重新录入对应修改。同步队列按连接隔离。

## 云端部署

1. 在测试工作簿和测试 Drive 根目录准备 GAS 环境，部署 Web App。表头、脚本属性、授权及接口说明见 [GAS 部署](docs/GAS_DEPLOY.md)。
2. 将项目文件提交到目标 GitHub 仓库后，在仓库 **Settings → Pages** 选择 **Deploy from a branch**，选发布分支及 `/(root)`。首页是 `index.html`，汇报入口是 `report.html`。可参阅 [GitHub Pages 发布设置](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。
3. 打开 Pages 提供的 HTTPS 地址。连接配置第一步填写 Sheets 链接和 Drive 根目录，第二步填写 GAS 的 `/exec` 地址和 API Token。真实 Token 与业务配置只填到部署端和自己的浏览器配置。
4. 测试连接后，从正式地址生成一条测试汇报链接，在未配置工作台的浏览器中打开。汇报链接包含生成时的项目统计和已发布动态，持有链接者即可查看。链接本身没有账号级授权或撤回能力。

## 验收命令

```powershell
node --test tests/gas.test.mjs tests/frontend.test.mjs tests/workbench.test.mjs
./tests/workbench-browser.ps1
./tests/workbench-browser.ps1 -Mobile
```

真实部署后，在测试副本验收下列流程，再切换到工作用表。

- 配置正确 Token 后读取八表，并检查错误 Token 和目标不匹配时的反馈。
- 网页创建项目和任务，确认 Sheets 相应行出现。直接编辑测试 Sheets 后刷新网页，核对双向同步。
- 网页追加动态、粘贴截图、挂接报告和目录，检查任务状态联动、Drive 路径、附件权限以及两种资源关联。
- 模拟断线或响应丢失，确认原请求 ID 重试且 Sheets 仅写入一次。
- 在浏览器验证 Chart.js 图表、Excel 文件可打开，以及新会话中的只读汇报链接。

[架构与页面说明](docs/ARCHITECTURE.md)

