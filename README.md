# Personal PM Workbench｜个人项目工作台

用浏览器管理项目、任务、动态和截图。GitHub Pages 提供网页，Google Apps Script（GAS）提供接口，Google Sheets 保存结构化数据，Google Drive 保存图片。部署完成后，日常使用只需要浏览器和可访问这些服务的网络。

本文从空白 Google 表格开始，走到网页和表格双向同步。建议先接测试表和测试目录，跑通后再切换业务数据。

- [1. 准备代码和数据](#1-准备代码和数据)
- [2. 部署 Apps Script](#2-部署-apps-script)
- [3. 发布 GitHub Pages](#3-发布-github-pages)
- [4. 连接工作台](#4-连接工作台)
- [5. 验证双向同步](#5-验证双向同步)
- [6. 日常操作和发布更新](#6-日常操作和发布更新)
- [7. 常见问题](#7-常见问题)

深入阅读 [数据库设计与字段字典](docs/GAS_DEPLOY.md#数据库设计)、[从空白表格建立 V1.2 数据表](docs/GAS_DEPLOY.md#从空白表格建立-v12-数据表) 和 [前后端架构与同步细节](docs/ARCHITECTURE.md)。

## 1. 准备代码和数据

需要 GitHub 账号，以及一个能编辑目标 Sheets、能在目标 Drive 目录创建文件的 Google 账号。浏览器建议使用较新的 Chrome 或 Edge。只做云端部署时，可以在 GitHub 上 Fork 仓库或使用已有仓库，GAS 文件可以从仓库页面复制。手头有 Windows 和 Git Bash 时，可以克隆一份用于后续维护。

```bash
git clone https://github.com/<你的GitHub用户名>/<你的仓库名>.git
cd <你的仓库名>
```

命令中的尖括号和其中的文字都要替换成实际值。以下步骤按默认分支为 `main` 说明。

1. 新建或复制一份 Google 表格，例如 `PM_Workbench_V1.2_Test`。工作台要求同一份表格内有 8 个指定名称的标签页，按照 [V1.2 表结构和复制方法](docs/GAS_DEPLOY.md#从空白表格建立-v12-数据表) 建表。可以只建表头，后续用网页登记第一条项目。已有表格请先复制，再核对表头和字段顺序。
2. 在 Drive 创建一个测试文件夹，例如 `PM_Workbench_Test`。工作台可以在其中建立项目子目录。现有项目如果填写了 Drive 文件夹 ID，请确保该文件夹是这个根目录的直属子目录。
3. 从表格网址的 `/d/` 与 `/edit` 之间取出整份表格的 ID。`gid` 是某个标签页的编号。Drive 根目录 ID 在 `/folders/` 之后，截止到网址中的下一个 `?`、`#` 或路径分隔符。
4. 生成一个随机的长 API Token，保存在自己的密码管理器里。如果电脑装了 Python，可以在终端运行下面的命令，在本机生成 32 个十六进制字符。每次执行都会产生新值。

```bash
python -c "import secrets; print(secrets.token_hex(16))"
```

## 2. 部署 Apps Script

1. 用有数据访问权限的账号打开 [Google Apps Script](https://script.google.com/)，点击「新建项目」。点击「未命名项目」，改名为 **Personal PM Workbench**。
2. 打开本仓库的 [gas/Code.gs](gas/Code.gs)，复制完整内容。在 Apps Script 左侧选择默认的「代码.gs」，全选并替换，按 `Ctrl+S`。保存后，工具栏能识别 `doGet` 和 `doPost`。
3. 点击左侧齿轮进入「项目设置」，勾选「在编辑器中显示 appsscript.json 清单文件」。回到编辑器，把 [gas/appsscript.json](gas/appsscript.json) 全文复制到该清单并保存。左侧「服务」应出现 **Sheets**。该清单使用 V8、`Asia/Shanghai` 时区与 Sheets 高级服务 v4。使用默认 GCP 项目时按这一步添加服务即可。若你另外关联了标准 Google Cloud 项目，还要在该项目启用 Google Sheets API。
4. 回到「项目设置」，往下找到「脚本属性」，添加并保存以下三项。

   | 属性名 | 值 |
   | --- | --- |
   | `SPREADSHEET_ID` | 刚取出的表格 ID |
   | `DRIVE_ROOT_FOLDER_ID` | 刚取出的 Drive 根目录 ID |
   | `API_TOKEN` | 你生成的随机密钥 |

5. 点击「部署 → 新建部署」，通过齿轮选「Web 应用」。说明可填 `Personal PM Workbench v1`，执行身份选「我」，有访问权限的人员选「任何人」。这是当前前端的连接方式，网页调用时不携带 Google 登录凭据，业务接口通过 Token 校验。
6. 点击「部署 → 授予访问权限」，选择部署账号，核对项目和权限后确认授权。个人测试若遇到 Google 的未验证提示，只有在确认这是自己刚创建的脚本且权限符合预期时，才通过「高级」继续。如果组织策略阻止匿名部署或授权，请使用允许此部署模式的测试环境。
7. 在成功窗口复制 **Web 应用网址**。地址形如 `https://script.google.com/macros/s/DEPLOYMENT_ID/exec`。需要的是完整网址。保留它供第 4 步使用。
8. 把该网址粘贴到无痕窗口并回车。预期看到以下 JSON。浏览器跳转到 `script.googleusercontent.com` 属于正常响应过程，工作台配置仍使用原始的 `/exec` 地址。

```json
{"ok":true,"service":"Personal PM Workbench","schemaVersion":"1.2"}
```

状态页仅验证部署能响应。Token、表头、Sheets 读写和 Drive 权限在后续步骤分别验证。

参考 [Google Web 应用](https://developers.google.com/apps-script/guides/web)、[高级服务](https://developers.google.com/apps-script/guides/services/advanced)、[授权问题](https://developers.google.com/apps-script/api/troubleshoot-authentication-authorization)。

## 3. 发布 GitHub Pages

1. 在 GitHub 打开自己的仓库，进入 **Settings → Pages**。如果页面提示 **Upgrade or make this repository public**，当前套餐无法为该私有仓库启用 Pages。可以保留仓库私有并选用其他静态托管，或在确认允许公开源码与提交历史后改为 Public。公开前请检查待发布文件和 Git 历史是否含项目数据、密钥、后台配置或内部附件。
2. 在 **Build and deployment** 下将 **Source** 选为 `Deploy from a branch`，**Branch** 选 `main`，目录选 `/(root)`，点击 **Save**。首页 `index.html` 和汇报入口 `report.html` 都位于根目录。项目使用原生 HTML、CSS 和 JavaScript，根目录已有 `.nojekyll`，这条部署路径无需运行 npm 构建。
3. 在 **Actions** 中等待 Pages 部署完成，再从 **Settings → Pages → Visit site** 打开。项目网址通常形如 `https://<用户名>.github.io/<仓库名>/`。
4. 看到「PM 工作台」和「本地演示模式」表示前端加载成功。此时的示例项目来自前端，尚未读取你的 Google 表格。

Pages 页面本身公开。打开首页的访客可以看到演示界面，业务接口由你在 GAS 设置的 Token 保护。Token 和真实业务数据只留在自己的 Google 配置及浏览器中，不填入静态源码、仓库配置示例或公开截图。

参考 [GitHub Pages 发布来源](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。

## 4. 连接工作台

1. 进入已上线的工作台，在右上角点击「连接配置」。
2. 第 1 步填 **Google Sheets 链接或 ID**、**Google Drive 根目录链接或 ID**。两者都要指向第 2 节脚本属性配置的对象。点「下一步」。
3. 第 2 步填 **GAS Web App 部署地址**和 **API Token**。使用以 `/exec` 结尾的部署网址，以及脚本属性里的同一个密钥。点「保存并连接」。
4. 等待页面显示「已连接 GAS 模式」且刷新完成，再核对项目、任务和动态数量。只有表头的测试文件显示 0 条属正常情况。若出现错误，以页面上的错误信息为准。

配置保存在当前浏览器的当前网站中。换浏览器、换设备或从 localhost 切到 Pages，要重新填写。请避免在共用浏览器配置业务账号。浏览器保存的 Token 是可读取的明文，密码输入框显示圆点只负责遮挡屏幕上的文字。离线队列也在本浏览器里，清除站点数据前先确认写入已全部同步。详见 [浏览器保存规则](docs/ARCHITECTURE.md#浏览器保存与离线行为)。

## 5. 验证双向同步

以测试项目和任务为例。若表格刚建好，先在首页「登记项目」，再通过「快速记录」中的「新建任务」增加一条任务。

| 验证 | 操作 | 成功标准 |
| --- | --- | --- |
| 网页 → Sheets | 打开「项目记录」，选择测试任务，点「追加动态」。写入事实、影响与下一步，保持 `Draft` 并保存。 | 等同步队列清空，在 Sheets 的 `Update_Log` 中找到对应的新行，核对 `Project_ID`、`Task_ID` 和正文。 |
| 网页 → Drive | 追加动态时粘贴或选取一张测试图片，等预览出现再保存。 | 确认 `Update_Log.Image_URL` 有链接，Drive 的项目目录内出现 `00_PM_Attachments/Updates/YYYY-MM/`，任务详情能打开对应图片。 |
| Sheets → 网页 | 在同一行修改 `Next_Step`，确认表格已保存。回工作台点「刷新」，重新打开该任务。 | 网页显示修改后的文字。网页处于前台且在线时，也会按约 60 秒周期重新取数。 |
| BOSS 汇报 | 选择允许分享的已发布动态，生成汇报链接，自行用无痕窗口打开。 | 核对筛选范围、只读内容和草稿排除结果。此验收独立于双向同步。 |

本项目的实际部署用 **Bolt 任务 T001** 验证了追加动态到测试表、图片归档和修改 `Next_Step` 后网页回读。BOSS 汇报链接的真实部署验收留待后续。

## 6. 日常操作和发布更新

| 需要做什么 | 从哪里操作 |
| --- | --- |
| 查项目状态和任务 | 「工作台概览」或「项目记录」 |
| 新建项目、任务、追加动态 | 「快速记录」，或打开对应任务详情 |
| 扫描 Drive 项目、绑定目录 | 「快速记录」中的项目入口 |
| 查看风险、里程碑、负责人及资源 | 「Risk Center」「项目时间轴」「DRI 与资源库」 |
| 处理失败写入 | 「同步队列」查看失败原因，刷新后重新核对数据 |
| 导出或分享汇报 | 「BOSS 汇报」选择数据范围后操作 |

**更新网页。** 编辑本地源码后，在 Git Bash 查看差异并暂存明确要上传的文件。以本次文档为例：

```bash
git status -sb
git diff -- README.md docs/ARCHITECTURE.md docs/GAS_DEPLOY.md
git add -- README.md docs/ARCHITECTURE.md docs/GAS_DEPLOY.md
git --no-pager diff --cached --stat
git commit -m "Document workbench deployment and data sync"
git push
```

首次建立远程分支可使用 `git push -u origin main`。push 后查看 GitHub Actions 的部署结果。Windows PowerShell 用 `Set-Location`，Git Bash 用 `cd`。如果 Git 输出列表后显示 `(END)`，按 `q` 返回命令行。

**更新后端。** 将新版本的 `gas/Code.gs` 或清单同步到现有 Apps Script 项目并保存，再选「部署 → 管理部署」，编辑现有 Web 应用，选择新版本并部署。这样能沿用现有部署网址。前端的 Git push 与后端部署各自生效。参考 [Google 部署版本说明](https://developers.google.com/apps-script/concepts/deployments)。

**本地开发。** 在仓库根目录运行 `python -m http.server 8000 --bind 127.0.0.1`，再打开 [本地工作台](http://127.0.0.1:8000/)。这个入口可以跑完整网页和 GAS 连接。另可用 Node.js 24 执行 `node scripts/export-preview.mjs`，生成 `exports/PM-Workbench-Preview.html`，双击离线演示文件。该文件用于演示模式。部分图表和 Excel 导出依赖网页加载的外部库。

## 7. 常见问题

| 现象 | 先检查 |
| --- | --- |
| Pages 设置要求升级 | 确认仓库可见性和 GitHub 套餐。 |
| 网页 404 | 查看 Actions 状态，确认发布来源选了 `main` 和 `/(root)`，并通过 Visit site 打开正确地址。 |
| Apps Script 显示「未能保存更改」 | 核对是否完整替换了脚本或清单，重新保存并查看报错行。 |
| 可以打开状态页，工作台却连不上 | 核对原始 `/exec` 地址、部署访问范围、Token 和当前网络对 Google 的访问。 |
| 提示 Token 无效 | 重新核对 `API_TOKEN`，确认贴的是同一个值。 |
| 提示目标不一致 | 将网页里的表格和 Drive 根目录 ID 与两项脚本属性逐个比对。 |
| 提示表头不符合 V1.2 | 核对 8 张表的名称、首行字段、顺序和使用列数，检查有无额外注释列。 |
| 截图可上传但浏览器不显示缩略图 | 用「打开原图」检查该浏览器的 Google 登录与 Drive 文件查看权限。 |
| 队列停在某条记录 | 查明原因。版本冲突时先刷新并重新编辑；若准备移除失败请求，先保留需要重新提交的内容。 |
| 关闭网页后修改没有出现在 Sheets | 在原浏览器重新打开同一配置，检查同步队列与在线状态。 |
