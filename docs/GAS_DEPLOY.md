
# GAS 后端部署与接口

## 部署

1. 在 [Google Apps Script](https://script.google.com/) 创建独立项目。将本仓库的 `gas/Code.gs` 复制到编辑器的代码文件。在项目设置启用显示 `appsscript.json`，复制仓库中的清单，保存后确认「服务」中有 Google Sheets API v4。如果关联了标准 Google Cloud 项目，还需要在该项目启用 Sheets API。
2. 在「项目设置 → 脚本属性」填写下表，建议先使用具有相同八表表头的测试副本与测试 Drive 根目录。

| 属性 | 填写内容 |
|---|---|
| `API_TOKEN` | 用密码管理器生成的独立随机密钥 |
| `SPREADSHEET_ID` | Google Sheets 链接中 `/d/` 后面的文件 ID |
| `DRIVE_ROOT_FOLDER_ID` | Drive 根目录链接中 `/folders/` 后面的目录 ID |

3. 在「部署 → 新建部署 → Web 应用」中选择以部署者身份执行。GitHub Pages 的跨站调用需要该部署支持匿名访问，业务访问由脚本属性中的 Token 控制。若组织禁用了匿名部署，先用测试环境验证可用部署方式。用部署账户授权 Sheets 与 Drive，保存获得的 `/exec` 地址。后续更新代码后，在管理部署中更新部署版本。
4. 先对 `/exec` 发 GET，预期返回服务名与 `schemaVersion: "1.2"`。再用测试目标发 POST 验证八表读取与写入。Content Service 会重定向到 Google 的内容域，客户端应允许跟随重定向。浏览器请求示例见下文。

- [Apps Script Content Service](https://developers.google.com/apps-script/guides/content)
- [Advanced Sheets Service](https://developers.google.com/apps-script/advanced/sheets)
- [Sheets batchUpdate](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate)

## 请求与响应

每次调用都用 JSON 字符串。写入时用 `crypto.randomUUID()` 生成 V4 请求 ID，离线队列须保存完整请求体与原 ID。浏览器传入的目标 ID 可省略，提供时必须与服务端脚本属性一致。

```js
const response = await fetch(execUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'text/plain;charset=utf-8' },
  body: JSON.stringify({ action: 'getBootstrapData', token, spreadsheetId, driveRootId }),
});
const result = await response.json();
if (!result.ok) throw new Error(result.error);
```

| 操作 | payload 和主要返回字段 |
|---|---|
| `getBootstrapData` | 返回 `data`（八表对象数组，包括归档行）、`taskRevisions`（任务 ID 到快照摘要）及 `schemaVersion`。UI 用 `Is_Archived` 控制显示。 |
| `scanDriveProjects` | 返回 `discoveredNew`、`linkCandidates`、`rootName`。一级目录候选需人工确认。 |
| `registerProject` | 必填 `Project_Code`，可填项目字段、选中的 `Drive_Root_Folder_ID` 与 `attachedResource`。返回 `projectId`。同代号且尚未绑定目录时可提交目录 ID 完成绑定。 |
| `createTask` | 必填 `Project_ID`、`Task_Name`，可填类别、父任务、DRI、任务类型、优先级、日期、状态、进度、排序、协作者、截图及 `attachedResource`。返回 `taskId`。 |
| `updateTask` | 必填 `Task_ID`、`expectedVersion`、`expectedRevision`。可编辑任务名称及上行所列的任务业务字段，父任务和项目关系在创建时确定。返回 `taskId`。 |
| `createUpdate` | 必填 `Project_ID`、`Fact`。可填 `Task_ID`、日期、影响、下一步、状态、进度、发布字段、截图及 `attachedResource`。联动任务时还需 `expectedVersion`、`expectedRevision`。默认发布状态为 `Draft`。返回 `updateId`。 |
| `attachResource` | 传 `ownerType`（`Project`、`Task` 或 `Update`）、`ownerId` 和 `resource`。返回 `resourceIds`。 |
| `archiveRecord` | 传 `table`（项目、任务、DRI 或资源主表的精确名称）、`recordId`、`expectedVersion`。任务还需 `expectedRevision`。返回 `table`、`recordId`。 |

资源对象填写 `Resource_Name`，至少填 `Link` 或 `Parent_Folder_URL`，可填 `Resource_Type`、`Relation_Type`、`Category`、`Description`、`Notes`。报告和目录同时提供时，登记为两条资源并建立各自关联。

截图可传现有 `Image_URL`，或传 `imageBase64` 和建议文件名 `imageFilename`。支持 JPEG、PNG、WebP，解码后约 5 MB 上限。目录在首次上传时创建，任务写入 `00_PM_Attachments/Tasks`，动态写入 `00_PM_Attachments/Updates/YYYY-MM`。图片查看沿用 Drive 权限。

进度建议统一发送 0–1，如 75% 发送 `0.75`，1% 发送 `0.01`。兼容大于 1 至 100 的旧参考页输入。新记录的主键为带类型前缀的 UUID，前端应把新旧 ID 都当作不透明字符串。

失败返回 `{ ok: false, code, error }`。网络失败、`BUSY` 或 `SERVICE_ERROR` 可带同一请求重试。`VERSION_CONFLICT` 需重新读取并核对数据后生成新请求。`REQUEST_CONFLICT` 表示已有请求 ID 被用于其他内容。成功重放返回 `deduplicated: true` 和原写入标识。

## 一致性与实测

- Sheets 批次包含主表、动态、资源、关联和请求回执。回执使用工作簿开发者元数据，快速重放走 CacheService。元数据占用工作簿配额，长期运行需监测容量。
- GAS 锁可串行化同一脚本的写请求。版本与快照可发现保存前已发生的 Sheets 编辑。Sheets 界面编辑与 GAS 批次没有跨客户端锁，读取与提交之间仍可能发生并发人工写入。
- Drive 与 Sheets 是两个服务。若图片上传后 Sheets 批次失败，同载荷重试复用同一文件。放弃重试后，已经创建的文件可留在原目录等待人工处理。
- 本地测试执行 `node --test tests/gas.test.mjs`。上线前在测试副本验证浏览器跨域、GAS 鉴权、任务公式计算、截图预览及真实批次失败重试。

