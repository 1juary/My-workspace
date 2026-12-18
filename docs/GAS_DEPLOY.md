
# GAS 后端部署与接口


[返回部署手册](../README.md) · [前后端架构与同步细节](ARCHITECTURE.md)

## 从空白表格建立 V1.2 数据表

1. 新建一份 Google 表格。用底部「+」新增标签页，双击标签名，按下面的标题准确命名。可以把默认标签页改名用作第一张表。
2. 对每一张表，复制对应代码块中的**整行字段**，点该表的 **A1** 直接粘贴。字段间是制表符。如果内容全在 A1，选中该单元格后使用「数据 → 将文本拆分为列」，检查拆分结果。
3. 对照每张表的列数核对。首行从 A1 开始，保留英文下划线和大小写。数据写在第 2 行及以下。可以另建汇报视图标签页，业务表右边的额外列保持空白。
4. 可以先保留空白数据区，连接后通过网页登记项目、创建任务。迁移已有数据时保留每张表内唯一的主键和跨表关联 ID。直接把任务数据贴到表里时，先建对应项目，再填任务的 `Project_ID`。动态的 `Task_ID` 可留空表示项目级动态，填了就要对应同一项目的任务。
5. 手工维护进度时使用百分比格式，例如 `50%` 在表格里的数值是 `0.5`。日期列使用日期或 `YYYY-MM-DD`，项目、任务、动态及资源 ID 列使用纯文本。

以下表头来自 [GAS 的 TABLES 定义](../gas/Code.gs)。每个代码块只有一行。

### Project_Master（20 列）

```tsv
Project_ID	Project_Code	Project_Name	Customer	Project_Owner	Planned_Start_Date	Actual_Start_Date	Drive_Root_Folder_ID	Drive_Root_URL	Project_Phase	Project_Status	Target_Date	Actual_Close_Date	Active	Created_At	Created_By	Updated_At	Updated_By	Record_Version	Is_Archived
```

### Task_Master（23 列，首次开启任务关注后为 24 列）

先将新版 Code.gs 部署到原 Web 应用，再刷新工作台。旧表可继续使用。首次将任务标为 BOSS 关注时，GAS 在同一笔写入中自动添加 X 列 Boss_Attention。空白和 FALSE 表示未关注，TRUE 表示持续关注。请勿在 X 列另放数据，也不要在加列后切回仅支持 23 列的旧后端。

持续关注任务会在汇报、导出和新生成的分享快照中展示任务名称、负责人、状态、进度、截止日期及最新已发布动态摘要。动态层的 Boss_Attention 只控制单条已发布动态是否进入重点动态。两种标记独立，取消其中一个不改变另一个。已生成的汇报链接保留生成时的内容。

```tsv
Task_ID	Project_ID	Parent_Task_ID	Category	Task_Name	Task_Type	DRI	Priority	Start_Date	Due_Date	Status	Progress	Completion_Date	Sort_Order	Created_At	Created_By	Updated_At	Updated_By	Record_Version	Is_Archived	Image_URL	DRI_ID	Collaborators
```

### Update_Log（16 列）

```tsv
Update_ID	Project_ID	Task_ID	Update_Date	Update_Type	Fact	Impact	Next_Step	Status_After_Update	Progress_After_Update	Boss_Attention	Publish_Status	Source	Created_At	Created_By	Image_URL
```

### DRI_Master（14 列）

```tsv
DRI_ID	DRI_Name	Entity_Type	Organization	Department_Role	Email_or_Contact	Active	Notes	Created_At	Created_By	Updated_At	Updated_By	Record_Version	Is_Archived
```

### Resource_Master（15 列）

```tsv
Resource_ID	Resource_Name	Resource_Type	Category	Description	Drive_File_ID	Link	Scope	Owner_Project_ID	Created_At	Created_By	Updated_At	Updated_By	Record_Version	Is_Archived
```

### Project_Resource_Relation（6 列）

```tsv
Relation_ID	Project_ID	Resource_ID	Relation_Type	Notes	Created_At
```

### Task_Resource_Relation（6 列）

```tsv
Relation_ID	Task_ID	Resource_ID	Relation_Type	Notes	Created_At
```

### Update_Resource_Relation（6 列）

```tsv
Relation_ID	Update_ID	Resource_ID	Relation_Type	Notes	Created_At
```

## 数据库设计

每个标签页对应一张逻辑表。Google Sheets 用来存储和人工维护数据，Apps Script 在网页提交时校验关联和写入规则。手工改表会直接保存单元格，应同时维护跨表引用与枚举。

### 表间关系

```mermaid
erDiagram
    Project_Master ||--o{ Task_Master : "包含"
    Project_Master ||--o{ Update_Log : "记录"
    Task_Master o|--o{ Update_Log : "关联"
    Task_Master o|--o{ Task_Master : "父子任务"
    DRI_Master o|--o{ Task_Master : "负责人查找"
```

项目、任务和动态都可以挂多条资源，也可以引用同一个资源。分别通过 `Project_Resource_Relation`、`Task_Resource_Relation`、`Update_Resource_Relation` 连接业务记录与 `Resource_Master`。同一条动态可以只归属项目，也可以进一步归属该项目的任务。挂报告和上传截图是两个入口，报告用资源关联表，截图用 `Image_URL`。

### 字段字典

下面的「必填」指当前网页/API 新建对应记录的业务输入。每张表首行仍需保留前文列出的全部字段。

| 表 | 字段 | 含义或维护规则 |
| --- | --- | --- |
| 项目 | `Project_ID`、`Project_Code`、`Project_Name` | ID 是稳定主键。代号必填，登记时按不区分大小写检查重复，并可作为 Drive 子目录名。名称省略时用代号。 |
| 项目 | `Customer`、`Project_Owner`、`Project_Phase` | 客户、项目负责人、项目阶段。阶段可填如 `EVT1.1`，与项目状态分开维护。 |
| 项目 | `Planned_Start_Date`、`Actual_Start_Date`、`Target_Date`、`Actual_Close_Date` | 计划启动日、实际启动日、目标日期、实际关闭日。 |
| 项目 | `Drive_Root_Folder_ID`、`Drive_Root_URL` | 该项目的直属 Drive 子目录 ID 和链接。整个工作台的 Drive 根目录另由脚本属性指定。 |
| 项目 | `Project_Status`、`Active` | 状态可用 `正常`、`风险`、`延期`、`暂停`、`关闭`，默认正常。新项目 `Active` 默认 `TRUE`。 |
| 任务 | `Task_ID`、`Project_ID`、`Parent_Task_ID`、`Task_Name` | 任务主键、所属项目、可选的同项目父任务、必填的任务名称。 |
| 任务 | `Category`、`Task_Type`、`Priority`、`Sort_Order` | 分类是文本，默认「其他」。类型可用 `Action`、`Milestone`、`Deliverable`、`Risk`、`Decision`。优先级用 `High`、`Medium`、`Low`。排序号用非负整数。 |
| 任务 | `DRI`、`DRI_ID`、`Collaborators` | 负责人显示名、负责人 ID、协作者文本。新任务的 `DRI_ID` 用公式按名称查找 `DRI_Master`，手工维护负责人时应避免同名造成查找歧义。 |
| 任务 | `Start_Date`、`Due_Date`、`Completion_Date`、`Status`、`Progress` | 开始、截止、完成日期及当前状态、进度。截止不得早于开始。通过网页设为 `Done` 时后端将进度设为 100% 并在需要时补完成日期。 |
| 动态 | `Update_ID`、`Project_ID`、`Task_ID`、`Update_Date` | 动态主键、所属项目、可选任务、发生日期。 |
| 动态 | `Update_Type`、`Fact`、`Impact`、`Next_Step` | 类型可用 `Progress`、`Risk`、`Blocker`、`Decision`、`Milestone`、`General`。事实必填，影响和下一步可空。 |
| 动态 | `Status_After_Update`、`Progress_After_Update` | 记录更新后的任务状态或进度。通过网页追加时，带任务且填写任一值会尝试同步更新任务当前值。直接在 Sheets 改历史动态不会反写任务。 |
| 动态 | `Boss_Attention`、`Publish_Status`、`Source` | 是否需要老板关注、汇报发布状态、来源。发布状态用 `Draft`、`Published`、`Archived`，网页追加默认草稿，来源为 `WebWorkbench`。 |
| 负责人 | `DRI_ID`、`DRI_Name`、`Entity_Type`、`Organization`、`Department_Role`、`Email_or_Contact`、`Active`、`Notes` | 负责人 ID、显示名、实体类型、组织、部门或角色、联系方式、启用标记和备注。人员主数据可在 Sheets 维护。 |
| 资源 | `Resource_ID`、`Resource_Name`、`Resource_Type`、`Category`、`Description`、`Drive_File_ID`、`Link`、`Scope`、`Owner_Project_ID` | 资源主键、名称、类型、分类、说明、可识别的 Drive ID、URL、范围和所属项目。网页挂接的资源使用 `Scope = Project`。同项目、同类型和同链接的有效资源可复用。 |
| 三张关联表 | `Relation_ID`、`Project_ID` / `Task_ID` / `Update_ID`、`Resource_ID`、`Relation_Type`、`Notes`、`Created_At` | 每行连接一个业务对象与一个资源，记录挂接用途、备注和创建时间。三张表各自只保留对应的业务 ID 列。 |
| 通用 | `Created_At`、`Created_By`、`Updated_At`、`Updated_By`、`Record_Version`、`Is_Archived` | 创建、更新、版本和软归档字段，按各表的表头使用。网页创建主数据时版本为 1，支持版本更新的操作会递增。动态和关联表以追加为主，动态通过发布状态标记归档。 |
| 截图 | `Image_URL`（任务表与动态表） | 保存图片地址，图片文件存放在 Drive。 |

任务状态列使用 `Not Started`、`In Progress`、`Blocked`、`Done`、`Cancelled`。在 Sheets 可给这些列添加同值下拉选项。布尔字段用 `TRUE` / `FALSE`，进度建议用百分比单元格，日期按表格时区解释。ID 一旦被引用，改名前应检查所有关联行。网页生成的带前缀 UUID 和历史短 ID 可以并存。手工整理时可调整行顺序，关联以 ID 串联。

### 一组可核对的关联示例

下列 ID 为示意值。首次复刻时，用网页登记项目、建立任务、追加动态和挂接资源，应用会生成正式 ID，再在表格查看对应行。

| 所在表 | 本行 ID | 关联对象 |
| --- | --- | --- |
| `Project_Master` | `P-DEMO` | 示例项目 |
| `Task_Master` | `T-DEMO` | `Project_ID = P-DEMO` |
| `Update_Log` | `U-DEMO` | `Project_ID = P-DEMO`，`Task_ID = T-DEMO` |
| `Resource_Master` | `R-DEMO` | `Owner_Project_ID = P-DEMO`，保存报告链接 |
| `Update_Resource_Relation` | `L-DEMO` | `Update_ID = U-DEMO`，`Resource_ID = R-DEMO` |

如需增加自定义列、修改字段名或调整列顺序，应先在副本验证，并同步改动后端的 `TABLES`、相关前端逻辑和文档。汇总、看板或公式视图可放在独立标签页，8 张业务表仍保持上述表头格式。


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

- GAS 在首次成功写入时创建隐藏的 `_PM_Journal` 工作表，并在同一次 Sheets 批处理中迁移有效的历史请求回执和任务指派，再按 ID 删除对应的旧元数据。回执与业务写入一起提交，任务通知在提交后才发送。请保留该工作表，以便离线重试去重及查询历史指派。
- GAS 锁可串行化同一脚本的写请求。版本与快照可发现保存前已发生的 Sheets 编辑。Sheets 界面编辑与 GAS 批次没有跨客户端锁，读取与提交之间仍可能发生并发人工写入。
- Drive 与 Sheets 是两个服务。若图片上传后 Sheets 批次失败，同载荷重试复用同一文件。放弃重试后，已经创建的文件可留在原目录等待人工处理。
- 本地测试执行 `node --test tests/gas.test.mjs`。上线前在测试副本验证浏览器跨域、GAS 鉴权、任务公式计算、截图预览及真实批次失败重试。



## 任务分类迁移

将仓库中的 `gas/Code.gs` 更新到绑定目标表格的 Apps Script 项目。编辑器运行
`runCategoryMigrationDryRun`，在执行日志中检查 `changes`、`unknown`、
`dictionaryConflicts` 和 `formulaChecks`。预览只读。确认后运行
`runCategoryMigrationApply`，再次检查公式结果。未映射的旧值会保留，可在项目记录页筛选。
已有迁移记录可重复运行，已初始化的分类和已归并的任务不会重复写入。

通过 Web App 调用时，更新现有部署到新版本并保留同一个 URL。沿用现有认证请求格式，
使用 `action: "migrateCategoryMaster"` 和 `payload: { dryRun: true }`。正式迁移时
显式使用 `dryRun: false`。凭证继续保存在脚本属性和本地连接设置中。


## 动态 @ 邮件通知

在 Apps Script 编辑器更新代码并部署新版本。部署账号需要授权 MailApp 发信。
收件人从人员目录中选择，人员记录需填写有效邮箱。任务通知链接打开整项任务的只读快照，且定位到被提及的动态。
新版任务侧栏会按动态和收件人显示指派。点击「标记完成」仅更新这条指派；过去发送的通知没有指派记录，升级后新发送的通知会开始记录。部署时先更新现有 Apps Script Web 应用，再发布新版网页。
新任务分享包含关联资源、已发布动态和本次点名的动态。点名草稿时，仅该条草稿随链接分享。邮件留言显示在高亮动态旁边，且随本次分享单独保存。
发送时默认勾选「链接同步后续已发布的动态」。收件人重新打开或刷新原链接时即可看到已发布进展，首次点名的动态和留言仍取发送时的内容。取消勾选可发送固定快照。持有链接的人可以查看，图片需勾选后才加入。
任务快照 JSON 保存到配置的 Drive 根目录下的 `_PM_Task_Shares`，原图及资源仍沿用其自身访问权限。
旧版快照仍可从根目录读取。更新现有 Web 应用部署后，在编辑器运行 `organizeTaskShareSnapshots`，
即可将根目录的旧快照移入专用文件夹，保留文件 ID 和旧邮件链接。
如需让一条旧任务链接同步后续进展，在 Apps Script 的脚本属性中将该完整链接填写到 `TASK_SHARE_TO_SYNC`，然后在编辑器运行 `enableExistingTaskShareSync`。成功后脚本会清除该临时属性，原链接继续使用。
部署留言功能时先发布报告网页，再更新现有 Web 应用部署，以便报告页能读取新格式，且原邮件里的 Web 应用地址继续可用。
将该分享快照文件移入垃圾桶或移出这两个受支持的位置可撤回链接。项目级动态继续使用单条快照。若页面无法确认发送结果，请先向收件人核实。
