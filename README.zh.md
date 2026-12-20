# dsh-google-workspace

[Русский](README.md) · 中文

[![npm version](https://img.shields.io/npm/v/dsh-google-workspace.svg)](https://www.npmjs.com/package/dsh-google-workspace)
[![checks](https://github.com/mahmadali91/dsh-google-workspace/actions/workflows/ci.yml/badge.svg)](https://github.com/mahmadali91/dsh-google-workspace/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)

面向 DeepSeek Harness 的 Google 生态系统，一个插件即可：**74 个工具和 24 个技能** — Google Workspace（文档、表格、幻灯片、云端硬盘、Gmail、日历、任务、联系人、表单、Google Chat、Meet）、Google Analytics 4 报告、Google Search Console 数据、**Gemini**（Developer API 使用 API 密钥，Vertex AI 使用 OAuth）以及 **Google Integration Manager**。内置注册表包含 38 个官方 Google Agent Skills（Google Cloud、Firebase、Google Ads API、Google Analytics、gwscli）、MCP 服务器预设（Firebase、Google Analytics、Google Ads、官方 Workspace MCP），以及只读、确认和审计保护。技能和 MCP 工具按需加载。

以你的 Google 账号身份工作：一次 OAuth 登录后，智能体即可读取和编辑文件、回复邮件、安排会议并生成报告。refresh token 保存在 credentials 记录中（服务不可用时回退到权限为 0600 的文件），不会进入配置。

## Google 生态系统（0.12.0）

全部功能都在本插件中，无需单独插件。

- **管理器：** `google_integrations_status`（CLI、技能、MCP、安全）、`google_integrations_registry`（来源和预设）、`google_integrations_skill`（按需加载官方 SKILL.md）。
- **官方技能：** 38 个，分为 5 个路由组（`google-cloud` 17、`google-firebase` 15、`google-ads` 3、`google-analytics` 2、`google-workspace-cli` 1）；路由技能：`google-cloud`、`google-firebase`、`google-ads`、`google-analytics`、`google-workspace-cli`。DSH 技能目录中共有 24 个技能：19 个场景/角色技能 + 5 个路由技能。
- **MCP：** Firebase MCP 和 Google Analytics MCP（stdio）由 bundle 行连接，使用 `toolLoading: on-demand`；Google Ads MCP 需要 developer token/ADC。官方 Workspace MCP（`google-gmail`、`google-drive`、`google-calendar`）已在当前配置的 `mcp-manager` 中永久配置：Streamable HTTP、按需加载，仅使用 `gmail.readonly`、`drive.readonly`、`calendar.readonly`。其他 Workspace MCP（Docs、Sheets、Slides、Chat、Tasks、People）未启用。配置和真实调用见 [docs/MCP.md](docs/MCP.md)，OAuth 见 [docs/OAUTH.md](docs/OAUTH.md)。 三个服务器都已保存 refresh 令牌：DSH 会在 access 令牌过期时自动刷新，并在管理器重新加载后自动重连（已于 2026-12-16 验证）。
- **安全：** `readOnly`、`confirmMutations`（通过 DSH approval，默认开启）、JSONL 日志 `auditLog`。发送邮件、删除、授权、修改文件/日历/任务以及具有变更操作的 Google MCP 工具都需要确认。
- **同一插件中的 Gemini：** 5 个工具 `gemini_auth`、`gemini_models`、`gemini_generate`、`gemini_count_tokens`、`gemini_embed`。最简单的配置方式是 `gemini_auth action=setup`：它返回一个本地页面链接，可直接填写 API 密钥和（可选的）Vertex 项目。密钥存入 DSH credentials，不显示在聊天中。Vertex AI 还需要 `gemini_auth action=start` 的独立 OAuth 授权。Vertex 只申请 `cloud-platform`、`openid` 和邮箱，不改变现有 Workspace 授权。付费的生成与 embeddings 默认由 `confirmGemini` 要求确认。详细参数见 [docs/GEMINI.md](docs/GEMINI.md)（俄语）。
- **账号配置：** 字段 `profile`（默认 `default`）为每个账号提供独立的 credentials 记录 `dsh-google-workspace/<profile>` 和独立的授权文件。
- **CLI：** `gwscli`、`gcloud`、`firebase-tools`、`analytics-mcp`、`google-ads-mcp` 单独安装；详见 [docs/INSTALL.md](docs/INSTALL.md)、[docs/OAUTH.md](docs/OAUTH.md)、[docs/MCP.md](docs/MCP.md)、[docs/STATUS.md](docs/STATUS.md)。
- **本地化：** `en`、`ru`、`zh` — `locale/en.json`、`locale/ru.json`、`locale/zh.json`；中文指南见本文件。

## 安装

从 npm 安装：

```sh
dsh plugin add dsh-google-workspace@0.12.0
```

也可以在界面中操作：**Plugins → Add plugin** → 输入 `dsh-google-workspace`（npm），或仓库地址 `https://github.com/mahmadali91/dsh-google-workspace`。

插件以普通 DSH bundle 安装到配置文件。安装后填写 `clientId`/`clientSecret`（见下文）；如果工具没有立即出现，请重启 DSH 并开启新会话。

本插件是社区插件：与 Google 无关，也不包含在 DeepSeek Harness 发行版中。许可证为 [MIT](LICENSE)。

## 配置

### 原生工具的 OAuth 客户端

原生工具使用你自己的 Google OAuth 客户端：

1. 打开 Google Cloud Console 的 [Personal mode onboarding](https://console.cloud.google.com/auth/overview/personal)（按钮会创建项目和供个人使用的 OAuth 客户端）。
2. 应用类型为 **Desktop app**。不要为原生工具使用 Web application，否则会出现 `redirect_uri_mismatch`：插件监听本机回环地址。
3. 在同一项目中启用需要的 API：Google Docs API、Google Sheets API、Google Slides API、Google Drive API、Gmail API、Google Calendar API、Google Tasks API、People API、Google Forms API、Google Chat API、Google Meet API、Analytics Admin API、Analytics Data API 和 Search Console API。
4. 复制 `client_id` 和 `client_secret`。

Google Chat API 和 Google Meet API 仅适用于 Google Workspace 账号；个人 Gmail 账号可能无法使用这两个服务，其余工具仍可正常使用。

原生工具使用上述 Desktop 客户端。官方远程 Workspace MCP 使用单独的 **Web application** OAuth 客户端并标记「Use this client for an AI-powered agent」，而且只请求自己的只读 scope。详见 [docs/OAUTH.md](docs/OAUTH.md) 和 [docs/INSTALL.md](docs/INSTALL.md)。

### 密钥与登录

1. 打开 **设置 → 插件 → Google Workspace: Документы, таблицы, презентации, почта, аналитика**，填写 `clientId` 和 `clientSecret`。字段无需重启即可编辑。也可以通过 `~/.dsh/profiles/desktop/cordis.patch.yml` 中的 `config`，或环境变量 `DSH_GOOGLE_CLIENT_ID`、`DSH_GOOGLE_CLIENT_SECRET` 配置。
2. 开始登录：让智能体执行 `gws_auth`，`action=start`，打开返回的链接。浏览器可能显示未验证应用提示；这是个人 OAuth 客户端的正常现象。
3. 看到「Доступ выдан: <邮箱>」后回到 DSH，请智能体检查 `gws_auth action=status`。

插件自带的 `google-workspace` 行已经出现在配置中。自己的 `cordis.patch.yml` 只需要覆盖 `config`；注意 `config` 会整体覆盖原行，因此要复制所有需要的字段。

```yaml
- id: google-workspace
  name: 'dsh-google-workspace'
  config:
    clientId: '<id>.apps.googleusercontent.com'
    clientSecret: '<secret>'
    port: 53682
```

### 首次请求示例

> 找到我的文档「Квартальный отчёт」，阅读并用粗体标题追加「Итоги」章节。

> 在表格「Бюджет」中添加一行：декабрь, 120000, план，并把表头加粗。

> 检查未读邮件，根据文档回复 Анна，并创建周五到期的任务。

## 工具（74）

其中 71 个工具调用 Google API（66 个 Workspace/GA4/Search Console 工具 + 5 个 Gemini/Vertex 工具，按服务列在下方），另外 3 个是 Google Integration Manager 工具。

### Gmail

| 工具 | 作用 |
|---|---|
| `gmail_search` | 按 Gmail 查询语法搜索邮件（`from:`、`subject:`、`newer_than:7d`、`is:unread`），分页最多 100 封 |
| `gmail_read` | 读取整封邮件：发件人、抄送、日期、正文（HTML 转文本）、附件列表 |
| `gmail_thread` | 按 threadId 读取整个会话，按顺序显示发件人和正文 |
| `gmail_reply` | 在同一会话中回复：自动填写收件人和 Re:；`replyAll` 回复全部参与者 |
| `gmail_forward` | 转发邮件，保留 Fwd: 主题、原文和附件 |
| `gmail_draft` | 草稿：`create`、`list`、`send`、`delete` |
| `gmail_modify` | 标签、归档、已读/未读、星标、回收站、恢复、永久删除 — 按 ids 或查询条件 |
| `gmail_send` | 发送邮件：抄送、密送、附件最大 24 MB |
| `gmail_labels` | 标签列表，以及 `create`、`rename`、`delete` |
| `gmail_attachment` | 下载邮件附件到工作目录或指定文件 |

### 日历与任务

| 工具 | 作用 |
|---|---|
| `calendar_list` | 账号的日历，包括 id、时区和角色 |
| `calendar_events` | 一个日历、`primary` 或 `all` 所有日历的事件；参与者、Meet 链接、分页 |
| `calendar_create_event` | 创建事件：参与者、RRULE 重复、提醒、Google Meet 链接 |
| `calendar_update` | 修改时间或事件、添加/移除参与者、回复邀请 |
| `calendar_delete` | 删除事件并通知参与者 |
| `calendar_freebusy` | 查询多个日历在指定时间段的忙碌情况，用于寻找空闲时间 |
| `tasks_lists` | 任务列表：`list`、`create`、`rename`、`delete` |
| `tasks_list` | 任务列表，包括备注和截止日期，支持继续分页 |
| `tasks_add` / `tasks_complete` | 添加任务并完成任务 |
| `tasks_update` / `tasks_delete` | 修改标题、备注、截止日期或状态；删除任务 |
| `tasks_move` | 把任务移动到其他列表、父任务下或某个任务之后 |
| `tasks_clear` | 清除列表中已完成的任务 |

### 云端硬盘、文档、表格和幻灯片

| 工具 | 作用 |
|---|---|
| `gdrive_search` | 按名称、内容或类型搜索任意文件；所有者、大小、链接、分页 |
| `gdrive_list` | 列出文件夹内容（默认「我的云端硬盘」根目录） |
| `gdrive_create_folder` / `gdrive_move` | 创建文件夹；移动或重命名文件 |
| `gdrive_copy` / `gdrive_trash` | 复制文件；回收站、恢复、永久删除 |
| `gdrive_share` | 权限：`list`、`add`（user/group/domain/anyone，reader/commenter/writer）、`update`、`remove` |
| `gdrive_comments` | 云端硬盘评论：`list`、`add`、`reply` |
| `drive_upload` | 上传文件；`convertTo=doc/sheet/slide` 转换为 Google 格式 |
| `drive_download` | 下载文件；Docs、Sheets、Slides 可导出为 docx/xlsx/pptx/pdf/csv/md 等 |
| `gdoc_read` | 以文本或 `format=markdown` 读取文档结构 |
| `gdoc_append` | 在末尾追加单独段落 |
| `gdoc_insert` | 插入格式：标题 1–6、title、subtitle、列表、粗体、斜体 |
| `gdoc_replace` / `gdoc_create` | 替换全部匹配文本；创建文档并直接写入内容 |
| `gsheet_read` / `gsheet_write` | 读取工作和范围值；写入值（公式和类型使用 `USER_ENTERED`） |
| `gsheet_append` / `gsheet_create` | 在最后一行之后追加行；创建表格 |
| `gsheet_sheets` | 工作表：`add`、`rename`、`delete`、`duplicate` |
| `gsheet_format` | 粗体/斜体、字号和颜色、对齐、换行、数字格式、列宽、冻结 |
| `gsheet_rows` | 插入或删除行和列 |
| `gslides_read` / `gslides_create` | 读取幻灯片文本和演讲者备注；创建演示文稿 |
| `gslides_add_slide` / `gslides_replace_text` | 添加带标题和正文的幻灯片；全文替换文本 |

### 表单、Chat、Meet 与联系人

| 工具 | 作用 |
|---|---|
| `gforms_get` / `gforms_responses` | 表单结构和问题；带问题名称的回复，支持分页 |
| `gchat_spaces` / `gchat_messages` | Google Chat 空间；空间消息 |
| `gchat_send` | 向空间或主题发送消息 |
| `gmeet_create_space` | 创建 Google Meet 空间并获取链接 |
| `gmeet_records` | 会议记录；传入 `conferenceRecord` 时返回参与者和时长 |
| `contacts_search` / `contacts_list` | 搜索联系人；完整列表，支持分页 |
| `contacts_save` / `contacts_groups` | 创建或更新联系人；联系人分组 |

### 分析与授权

| 工具 | 作用 |
|---|---|
| `ga4_properties` | GA4 账号和媒体资源及其 `properties/...` ID |
| `ga4_report` | GA4 报告：按时间段或实时查询指标和维度，支持 `limit`/`offset` |
| `gsc_sites` | Search Console 已验证的站点及访问级别 |
| `gsc_query` | Search Console 的点击、展示、CTR 和排名；`startRow` 分页 |
| `gws_auth` | `start` 获取授权链接，`status` 查看账号和缺失权限，`forget` 撤销授权 |

所有文件工具都接受 `fileId`，可以是 ID 或浏览器链接。

### Google Integration Manager（3）

| 工具 | 作用 |
|---|---|
| `google_integrations_status` | 已安装版本、CLI、官方技能组、MCP 服务器和安全状态 |
| `google_integrations_registry` | 38 个官方技能、5 个组和 MCP 预设的来源与固定提交 |
| `google_integrations_skill` | 从注册表按需加载官方 `SKILL.md` |

## DSH 技能目录（24）

插件注册 19 个场景/角色技能（15 个场景和 4 个角色）以及 5 个用于官方 Google Agent Skills 的路由技能。它们按需加载，不会增大每次请求；可以让智能体使用相应技能。

**场景：** `gws-mail-triage`（收件箱分拣）、`gws-email-to-task`（邮件转任务）、`gws-reply-from-doc`（根据文档回复）、`gws-weekly-digest`（每周摘要）、`gws-meeting-prep`（会议准备）、`gws-find-free-time`（寻找空闲时间）、`gws-save-attachments`（保存附件）、`gws-share-doc`（共享并通知）、`gws-expense-tracker`（费用跟踪）、`gws-events-from-sheet`（从表格创建事件）、`gws-compare-sheets`（比较工作表）、`gws-sheet-to-csv`（导出 CSV）、`gws-report-from-sheet`（从表格生成文档报告）、`gws-overdue-tasks`（逾期任务）、`gws-postmortem`（事故复盘）。

**角色：** `gws-persona-executive-assistant`（主管助理）、`gws-persona-project-manager`（项目经理）、`gws-persona-team-lead`（团队负责人）、`gws-persona-sales-ops`（销售运营）。

**路由技能（5）：** `google-cloud`（17 个官方技能）、`google-firebase`（15）、`google-ads`（3）、`google-analytics`（2）、`google-workspace-cli`（1）— 共 38 个固定来源的官方技能；详见 [docs/SKILLS.md](docs/SKILLS.md)。

## 配置项

| 字段 | 默认值 | 含义 |
|---|---|---|
| `clientId` / `clientSecret` | 环境变量 `DSH_GOOGLE_CLIENT_ID` / `DSH_GOOGLE_CLIENT_SECRET` | Google OAuth 客户端 |
| `clientFile` | 存在时使用 `~/.dsh/google-workspace/client.json` | 用 JSON 客户端文件代替字段 |
| `profile` | `default`（环境变量 `DSH_GOOGLE_PROFILE`） | 账号配置：credentials `dsh-google-workspace/<profile>` 和独立授权文件 |
| `readOnly` | `false` | 禁止修改类 Google 工具 |
| `confirmMutations` | `true` | 通过 DSH approvals 确认变更 |
| `auditLog` | `~/.dsh/google-workspace/audit.log` | JSONL 操作日志 |
| `port` | `53682` | 登录用回环端口（尝试 10 次） |
| `scopes` | `DEFAULT_SCOPES` — 所有服务（见 `lib/config.js`） | 请求的权限（通过 config 设置） |
| `tokenFile` | `~/.dsh/google-workspace/grant.json` | credentials 服务不可用时的授权文件 |
| `maxChars` | `20000` | `gdoc_read` 的文本上限 |
| `timeoutMs` | `30000` | 单次 Google 请求超时 |
| `authWaitMin` | `15` | 登录链接有效期（分钟） |

如果修改了 `scopes`，旧授权仍只有旧权限：先执行 `gws_auth action=forget`，再执行 `action=start`。

## 权限与数据

- 请求的权限：Docs（`documents`）、Sheets（`spreadsheets`）、Slides（`presentations`）、**完整的 Google Drive 权限**（`drive`）、**Gmail** 的 `gmail.modify`（读取、标签、草稿、回收站）和 `gmail.send`、日历（`calendar`）、任务（`tasks`）、联系人（`contacts`）；Forms 结构与回复只读（`forms.body.readonly`、`forms.responses.readonly`）；Google Chat 空间与消息（`chat.spaces.readonly`、`chat.messages`、`chat.messages.create`）；创建 Meet 空间并读取会议记录（`meetings.space.created`、`meetings.space.readonly`）；**GA4 只读**（`analytics.readonly`）、**Search Console 只读**（`webmasters.readonly`）及账号邮箱。
- GA4、Search Console 和 Forms **只读**；插件不修改配置、不创建目标或站点地图，也不能创建或修改表单。
- `gmail_send`、`gmail_reply`、`gmail_forward`、`gchat_send` 会立即发送且无法撤回：调用前智能体应展示收件人、主题和正文。`gmail_modify` 的 `trash`/`delete`、`gdrive_trash` 的 `delete`、`calendar_delete`、`tasks_delete`、`contacts_save` 和 `gdrive_share` 会不可逆修改数据或向他人授权 — 请先确认对象。
- Gmail 每封邮件附件最大 24 MB，超出会被拒绝；邮件以纯文本 UTF-8 发送。
- 插件不保存文档副本：每次工具调用即时请求 Google API。
- `gdoc_replace`、`gsheet_write`、`gdoc_insert`、`gslides_replace_text`、`gsheet_format` 会立即修改数据，只能通过 Google 版本历史回滚；请先确认文件 ID 或链接。
- 撤销访问：`gws_auth action=forget` 和/或 [Google 权限页面](https://myaccount.google.com/permissions)。
- 如果 OAuth 应用尚未发布（个人项目的常见情况），Google 会将 refresh token 的有效期限定为约 7 天；原生 OAuth 和 Workspace MCP 都受此限制。原生令牌失效时，请执行 `gws_auth action=forget`，再执行 `action=start`；Workspace MCP 则需要参考 [docs/OAUTH.md](docs/OAUTH.md) 重新进行离线授权。
- 官方 Workspace MCP（`google-gmail`、`google-drive`、`google-calendar`）只请求 `gmail.readonly`、`drive.readonly`、`calendar.readonly`；其 OAuth 客户端和令牌与原生登录分开保存。`client_secret` 和令牌不会写入 `cordis.patch.yml` 或 Git；详见 [docs/OAUTH.md](docs/OAUTH.md)。 三个服务器都已保存 refresh 令牌，DSH 会自动续期。

## 如果出现问题

| 现象 | 处理 |
|---|---|
| 「OAuth-клиент Google ещё не задан」 | 在插件设置中填写 `clientId`/`clientSecret` |
| 登录页出现 `redirect_uri_mismatch` | OAuth 客户端创建成了 Web application；原生工具需要 Desktop app |
| 「Google не проверил это приложение」 | 选择「Дополнительно → Перейти к … (небезопасно)」 |
| 403 或 `gws_auth status` 提示缺少权限 | 执行 `gws_auth action=forget`，再执行 `action=start` 并确认新的权限集 |
| 读取或写入时 403 | 项目未启用所需 API，或文件没有共享给该账号 |
| Chat/Meet 返回 403 | 需要 Google Workspace 账号，并在项目中启用 Google Chat API 或 Google Meet API |
| 404 | ID 错误、无权访问或是其他文件类型 — 用 `gdrive_search` 查找 |
| `invalid_grant` 或授权失效 | `gws_auth action=forget`，然后 `action=start` |
| 「Не удалось занять loopback-порт」 | 在设置中选择空闲的 `port` |
| 同意后页面未打开 | DSH 必须正在运行，且链接不能从手机打开：重定向指向 127.0.0.1 |

## 开发

```sh
npm run check            # 全部检查：smoke、API、扩展、生态系统、OAuth
npm run check:smoke      # 配置、OAuth 链接、文档解析、schema、技能、本地化和版本
npm run check:api        # 最初的 27 个工具，使用模拟 Google API
npm run check:expanded   # 0.4–0.6 的工具和技能，使用模拟 Google API
npm run check:ecosystem  # 管理器、注册表、只读/确认/审计
npm run check:oauth      # 链接 → 重定向 → 交换 → 保存 → refresh → forget
```

- 无外部依赖：只用 Node.js 标准库（>= 20）。
- `index.js` 是插件入口；`lib/helpers.js` 是公共辅助与邮件组装；`lib/google.js` 是带 429/5xx 重试的 REST 客户端；`lib/oauth.js` 负责登录和 refresh；`lib/store.js` 存储授权；`lib/text.js` 解析 Docs；`lib/gmail.js` 解析邮件和附件。
- `lib/services/*.js` 按服务定义工具：gmail、calendar、tasks、drive、sheets、docs、slides、forms、chat、meet、contacts、analytics；`lib/tools.js` 汇集并注册 `gws_auth`。
- `lib/skills.js` 和 `skills/<name>/SKILL.md` 是场景与角色技能；通过宿主 `ctx.skills.register` 直接注册，并声明 `inject = ['tools', 'skills']`。
- 新增工具：在对应的 `lib/services/<service>.js` 添加方法、必要时在 `lib/google.js` 添加端点、在 `checks/expanded.flow.mjs` 添加测试；参数 schema 还会单独检查 JSON Schema 支持子集。
- CI（GitHub Actions）在每次 push 和 pull request 时于 Node 20 和 22 运行全部五组检查。

## 限制

- 登录由工具 `gws_auth` 启动，界面中没有独立按钮。
- **Docs：** 可读取文本和 Markdown 结构（标题、列表、表格）；可写入段落、标题、项目符号/编号列表、粗体/斜体、替换文本。不支持插入图片、新表格、图表或精确复制样式。`gdoc_read` 不读取页眉、页脚、脚注、标签页和评论；图片显示为 `[изображение]`。
- **Sheets：** 值、公式、追加和写入、工作表、基础格式（字体、颜色、对齐、换行、数字格式、列宽、冻结）、插入/删除行列。不支持图表、条件格式、数据透视表、筛选、命名范围和数据验证。
- **Slides：** 读取幻灯片文本和备注、创建演示文稿、在占位符中添加带标题和正文的幻灯片、替换文本。不创建样式、图片、图表或表格。
- **Forms：** 仅读取结构和回复；不能创建或修改表单。
- **Gmail：** 不支持过滤器、自动回复和 watch 新邮件订阅；纯文本发送（不支持 HTML 模板）；附件最大 24 MB。草稿是新建邮件（可通过 `threadId` 关联已有会话）。
- **Chat 与 Meet：** 仅 Google Workspace 账号可用，且需在项目中启用 API。Meet 只能创建空间和读取会议记录，不能管理日程或会议设置。
- **联系人：** 可管理个人联系人（创建、编辑、分组）；不支持组织目录和「其他联系人」。
- **GA4 与 Search Console：** 只能查看报告和列表；不能修改资源、受众、目标、站点地图，也不能请求重新抓取。
- 明确不包含：Google Keep、Classroom、Admin SDK Reports、Apps Script、Model Armor、Workspace Events/watch（需要 Pub/Sub）、Google Cloud CLI/IAM、Google Vault、Google Photos。
- 登录链接运行在 127.0.0.1，因此必须在同一台机器上打开。
- 本地化仅覆盖 Plugin Manager 中的标题与描述以及 README；工具说明和设置字段在 DSH 中目前仍为俄语。
