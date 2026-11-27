# 豆包宿主 → DSH 的等价物

连接器的 `instructions` 假设宿主是豆包（卡片、浏览器画布、反问询工具）。DSH 里没有这些，照抄会卡住。这张表说明每个概念该怎么落地。

## 概念映射

| 豆包侧 | DSH 侧怎么办 |
|---|---|
| 反问询工具（卡片式确认） | 用 `ask_user_question`，选项与文案按回执里的 `options` 翻译成普通问题 |
| 卡片 `cardPresentation.cardId` | 没有卡片。直接把内容转成对话文字；需要用户操作的，走 `ask_user_question` |
| `show_task_interaction` / `interaction_card_action` | 保留调用价值（回执需要），但要向用户解释"这是一张你在剪映里会看到的卡片" |
| `video_card_action` / `video_card_player` | 无卡片可操作。跳过，或改用 `preview_video` / `export_video` 达成同样目的 |
| `browserAction`（Hub 首次交接） | 有浏览器工具时打开该地址并确认画布可见；没有就说明限制，改走 `open_project` 或让用户手动打开 |
| `resumeAction`（带令牌续接） | 原样传 `resume_open_and_submit_task({resumeToken})`，不要自己拼参数 |
| `pageTracking.page_from = doubao_work` | 这是埋点字段，DSH 不填或留空即可，不影响功能 |
| `set_editor_window_layout`（豆包左、剪映右） | DSH 一般不排窗；用户明确要求并排时再用 |
| 豆包侧的"积分"提示 | 照样如实转达：任务可能消耗积分，取消不退已消耗部分 |

## 会被误用的三个地方

**1. 把 `show_task_interaction` 当成"发消息给用户"。**
它不是。它只负责在宿主 UI 里把回执卡片显示出来。DSH 没有卡片层，所以真正要用户知情或确认的部分，必须用普通对话或 `ask_user_question` 补上，不能因为"我调了 show_task_interaction"就认为用户已经知道了。

**2. 把 `browserAction` 当成可选。**
Hub 首次交接是"先开画布、再续接"的两段式。跳过第一段直接 `resume` 会失败，而且失败信息不会说人话。要么老老实实打开，要么换成 `open_project` 的非 Hub 路径，要么跟用户说清楚这一步在 DSH 里走不通。

**3. 把回执里的 `nextAction` 当成建议。**
它是流程指令。`nextAction` 指向哪个工具、传什么参数，照做；不要在中间插入自己的"更聪明"的步骤。

## 提示语怎么改

连接器内置了面向豆包用户的固定话术（例如升级确认："你只需回复「升级」，我会为你将剪映升级到最新版本"）。在 DSH 里可以保留这层意思，但要：

- 不解释 MCP、握手、渠道包、架构这些内部概念
- 不要求用户核对安装路径或版本号
- 确认必须真的走 `ask_user_question`，不能用"要不要升级？"这种普通文字代替后自己往下走