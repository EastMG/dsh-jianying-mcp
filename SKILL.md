---
name: jianying-mcp
description: 通过剪映专业版官方 MCP 通道真实地剪片：查/开工程、预览、导出，并把口播粗剪、字幕、包装这类创作任务交给剪映自己的 Agent。当用户提到剪映、CapCut、剪映工程或草稿、口播剪辑、多轨草稿、导出成片，或要求"让 AI 直接操作剪映"时使用。Use for JianYing Pro / CapCut on desktop — list or open projects, preview, export, and hand editing tasks to JianYing's built-in agent.
---

# 剪映（jianying-mcp）

`mcp__jianying__*` 是剪映官方连接器的工具集。它不开玩笑：调用会真的打开用户电脑上的剪映、真的改工程、真的导出。

**它不是"生成一段剪辑建议"，而是操作真实客户端。** 先把这句记住，后面所有规则都从它推导出来。

## 三条铁律

1. **先只读，再动手。** 列工程、查状态、找节点都只读。改工程、交任务、导出属于写操作。
2. **写操作前拿到用户明确同意。** 尤其是 `submit_task` 系、`export_video`、`install_jianying(update=true)`、`cancel_task`。同意必须是对这次操作说的，不能从"帮我剪一版"推断出"可以导出到桌面"。
3. **一次只跑一个任务。** 不要并发 `submit_task`。剪映客户端只有一个前台，并发会互相打断，也会烧掉不该烧的积分。

## 开局：先确认能通

正常业务调用**不需要**先用 `get_jianying_installation` 做预检——连接器会在业务工具里自行核对。只在两种情况下查它：用户问安装状态，或者要跟进已发起的安装/更新。

真正该先做的是判断用户要动哪类工程：

| 用户说 | kind | 原因 |
|---|---|---|
| 多轨、口播、字幕、包装、剪辑助手 | `editor` | 传统时间线工程 |
| 画布、资产组、角色/场景/道具、AI 成片、Hub | `hub` | 剪映 Hub 的画布工程 |

判错 kind 会打开错的页面、后面每一步都别扭。已有工程或任务时**沿用原 kind**，不要中途切换。

然后 `list_projects`，用 `query` 按名称搜，别把整页倒出来给用户看——只报"找到 N 个，最接近的是 X（更新时间）"。

## 剪辑是怎么发生的

这一点最容易误解：**这些工具不直接切时间线**。`submit_task` 把需求交给剪映里自己的 Agent，由它执行；连接器负责交接、轮询、回执。所以：

- 写 prompt 要像给人派活：目标、素材、保留什么、删什么、字幕要不要、字号多大。
- 交完不是结束：按回执里的 heartbeat 节奏用 `get_task` 跟，别一秒一次。
- 回执里的 `nextAction` / `resumeAction` / `browserAction` 是行动指令，原样照做，不要自己发明替代路径。

Hub 工程多一步：首次交接只签发一个浏览器入口，需要真的把画布打开、看到了，再用 `resume_open_and_submit_task` 带令牌续接。有浏览器工具就把 `browserAction` 的地址打开；没有就告诉用户这一步在 DSH 里做不了，改用 `open_project` 走非 Hub 路径，或让用户自己打开画布。

## 结果怎么交回

- 想给用户看效果：`preview_video`（卡片预览，不导出）。
- 用户明确要文件：`export_video`，导出后按回执里的 `previewAction` 调 `preview_export_artifact` 展示产物。
- 不要用 `export_video` 代替预览，也不要用 `submit_task` 代替导出——它们是三件事。

## 首次交接要告知用户

第一次把素材交给剪映之前，必须用普通对话明确告知：素材、必要的账号与设备信息会交给剪映客户端处理，剪辑由剪映完成，完成前可能在剪映里看到操作过程。等用户确认再继续。这句话不能省，也不能用"我开始了"代替。

## 边界

- **不碰草稿文件。** 剪映 6+ 的草稿是加密的，任何"直改 draft_content.json"的做法对真实工程无效。别试，也别建议。
- **不做通用媒体处理。** 转码、切片、封面、抽帧、烧字幕归 ffmpeg，不归这里。
- **不替用户决定花钱。** 走 Agent 的任务可能消耗积分，`cancel_task` 明确不退已消耗部分。要花之前问。
- **不绕过付费门槛。** Hub 任务提交成功后常被"积分不足 / 开通 Ultra"拦下（`entitlement_required`）。那不是要绕的障碍，是用户的选择：展示一次卡片、按原任务跟进，不开通就停在原地。
- **不安装/更新客户端而未经同意。** `install_jianying` 首次安装可按回执直接做；已有客户端要更新，必须先拿到同意（含"升级"这一句明确回复）。

## 更多细节

- 工具逐个怎么选、参数怎么填 → `references/tool-map.md`
- 豆包宿主专属概念（卡片、浏览器画布、反问询）在 DSH 里怎么等价 → `references/host-mapping.md`
- 连不上、401、版本不匹配、任务卡住 → `references/troubleshooting.md`