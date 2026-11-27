# 工具地图

共 27 个工具，分五组。**不要一次全读**——按当前这一步需要，读对应的组。

## 1. 状态与检索（只读）

| 工具 | 什么时候用 |
|---|---|
| `list_projects` | 找工程。`query` 按名称包含匹配；`kind` 过滤 editor/hub；`pageSize` 保持与上一页一致；翻页用 `cursor` |
| `get_jianying_state` | 要看客户端/工作区状态时。`kind` 必填。`ready` 是工程就绪，`agentReady` 是消息入口就绪，`agentSessionReady` 是会话可提交 |
| `get_jianying_installation` | 只在用户问安装状态、或跟进已发起的安装/更新时用。**不要当业务工具的前置检查** |
| `get_jianying_login_state` | 只查已展示的登录卡片或新人礼卡片，必须带原卡片 `cardId` |
| `find_nodes` | 只读查 Hub 画布节点。已知节点用 `mode=n...`；要原 `hostConversationId` 和 `open_project` 返回的 `workspaceId` |
| `get_agent_sessions` | 看有哪些已绑定会话。新建任务优先 `create_and_submit_task`，别先来这儿翻 |
| `get_deeplink` | 帮助中心/在线支持链接。`open=true` 会真的弹出窗口，只在用户要打开时用 |

## 2. 打开与创建工程

| 工具 | 关键点 |
|---|---|
| `create_project` | **只建空白草稿，不打开、不制作。** 要"建完就做"用 `create_and_submit_task` |
| `open_project` | 只打开或按 `resumeAction` 切换，不制作、不改绑 |
| `switch_agent_session` | 只在用户明确指定目标工程与会话后切。**用户在剪映里手动切了草稿，不代表要跟着改绑** |
| `set_editor_window_layout` | 豆包专用排窗（豆包左、剪映右）。DSH 里通常不需要，除非用户要求并排 |

**切换工程会被拦一次。** 当前开着别的草稿时，创建或打开新工程会返回 `project_switch_required`，并给出 `resumeAction`（带 `switchFromProjectId`、`confirmed: true`）与 `blockedRequest`。流程是：向用户说明"会按剪映自己的保存流程关闭当前草稿"，拿到同意 → 调 `open_project` 按其 `resumeAction` 参数切换 → 目标 `ready` 后**用原 `requestId` 重跑 `blockedRequest`**，不要新建工程或换编号。`done` 前不要承诺"不会保存"。完成新任务后要回到原草稿时，再走一次切换。

## 3. 把活交出去

| 工具 | 关键点 |
|---|---|
| `create_and_submit_task` | 新建工程并制作。Hub 首次只返回入口，要走 `resume_open_and_submit_task` |
| `open_and_submit_task` | 打开已有工程并制作。`kind` 必传 |
| `submit_task` | 向已绑定的原会话续聊/交任务。**不创建工程、不签发浏览器入口** |
| `resume_open_and_submit_task` | 只用于 Hub 首次交接后的续接。`resumeToken` 原样传，`agentSessionId`/`contextVersion` 由 MCP 内部读 |
| `get_task` | 跟进任务。正常返回且未终态时按原 `heartbeat` 等，别换工具轮询 |
| `cancel_task` | 仅用户明确要求停止原任务时。已完成修改保留，已消耗积分不退 |
| `respond_interaction` | 回传用户已明确确认的问卷、口播稿或积分消耗。`interactionId` 来自刚查的 `get_task` |

多轨口播包装时 `prompt` 写「加载并使用智能包装Skill」，字幕与包装统一处理。

## 4. 看结果与导出

| 工具 | 关键点 |
|---|---|
| `preview_video` | 卡片预览，**不导出**。Hub 传 `taskId`/`workspaceId`，多轨传 `projectId` |
| `export_video` | 真导出。多轨还支持音频、GIF、字幕。多轨要 `confirmed=true` |
| `preview_export_artifact` | 展示本轮导出的音频/GIF/字幕/MOV 组件。`artifactId` 必须来自 `export_video` 的 `artifacts[].previewAction`，每项只展示一次 |
| `video_card_action` / `video_card_player` | 卡片上的打开工程、弹出导出、播放控制。DSH 没有卡片时，这些退化为普通操作或直接跳过 |

## 5. 交互与安装

| 工具 | 关键点 |
|---|---|
| `show_task_interaction` | 按回执 `cardPresentation.cardId` 展示登录/问卷/商业化/确认卡片，同一卡片只展示一次 |
| `interaction_card_action` | 确认卡片专用：读取原任务、前往剪映处理、回传已确认的口播稿或问卷 |
| `install_jianying` | 首次安装可按回执直接调；**已有客户端要更新必须用户明确同意**，且 `update=true, confirmed=true` |
| `get_deeplink` | 见第 1 组 |

## 参数纪律

- 时间、id、token 一律**原样回传**上一份回执里的值，不要重新构造。
- 节点 id、segment id 不要靠名称、顺序或界面位置猜。
- 明确的 `additionalProperties: false`：不要塞 schema 里没有的字段，多传会直接失败。
- 失败先读错误码语义：`client_upgrade_required`、`mcp_upgrade_required`、`card_refresh_required` 都不是靠重试能过的。