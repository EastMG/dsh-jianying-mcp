# 排障

按"症状 → 先查什么"的顺序。动手改配置之前先把这一步查完，别靠猜。

## 工具调不通 / 连接器没起来

1. 确认剪映在运行。连接器不会替你启动客户端（业务工具发现未安装才会走 `install_jianying`，那是另一回事）。
2. 确认发现文件存在：

   - Windows：`%TEMP%\infinite-canvas-native-bridge.json`
   - macOS：`~/Library/Containers/com.lemon.lvpro/Data/tmp/infinite-canvas-native-bridge.json`
   - 沙箱内 macOS：`~/Library/Containers/com.lemon.lvpro/Data/tmp/` 同上
   - 也可用环境变量 `CUSTOM_AGENT_NATIVE_BRIDGE_DISCOVERY_PATH` 显式指定

   文件内容形如 `{"app":"infinite_canvas","pid":...,"port":62747,"token":"...","version":1}`。文件在而连接失败，通常是剪映刚重启、端口变了，重试即可。

3. 手工验证本地桥：

   ```
   curl -H "x-infinite-canvas-native-token: <token>" http://127.0.0.1:<port>/.infinite-canvas-native-bridge/health
   ```

   返回 401 且消息是 `Invalid native bridge token`，说明令牌过期（剪映重启会换），不是配置错。
4. 单独启动连接器看它自己的报错：

   ```
   node <包目录>/runtime/server.mjs --standalone
   ```

   它会跑一个 STDIO MCP 服务，直接吐 JSON-RPC。手工发一条 `initialize` 就能看出是启动失败还是业务失败。

## 版本与渠道

**先跑只读冒烟**：`node scripts/smoke.mjs`（Hub 用 `--hub`）。它一次说清是握手失败还是某个业务调用失败，比逐个试工具快。

注意两个假阳性来源：① 冒烟会**唤起剪映**（`get_jianying_state` 的官方行为），不是纯被动探测；② `list_projects` 读的是磁盘上的草稿，剪映没运行时也能通过。真正的可用判据是 `get_jianying_state.ready=true`，脚本已把它计入退出码。

**再看共享运行时**：`%LOCALAPPDATA%\JianyingHubMCP\shared-backend.json` 里的 `version`，以及 `runtime-builds/` 下有几个 build（macOS 为 `~/Library/Application Support/JianyingHubMCP`）。**这条最常见却被忽略**：npm 版本没变、行为却变了，多半是运行时被机器上更新的连接器接管过。

- 剪映侧要求：专业版 **11.9.1 以上**。连接器认的官方渠道包是 `jianyingpro_doubao2hub`，当前推荐 11.9.7.x。
- 错误码含义：
  - `client_upgrade_required`：剪映太旧，升客户端
  - `mcp_upgrade_required`：连接器太旧，升 npm 包
  - `card_refresh_required`：卡片协议不匹配，刷新/重开对话
- 升级客户端**必须用户同意**。首次安装可以直接装，已有客户端覆盖更新不行。
- 升级完记得：剪映重启后端口和令牌都会变，旧会话里的残留状态要丢掉。

## 任务交出去了但没动静

1. `get_task` 用**原** `kind` 和 `taskId` 查；正常返回且未终态时按回执的 `heartbeat` 等。
2. 不要换工具轮询，也不要新开一个任务"催一下"——会变成两个任务。
3. `agentSessionReady` 为假说明客户端里还没就绪，等它，别硬提交。
4. 真要停，`cancel_task` 带 `confirmed=true`，并接受"已消耗积分不退"。

## 导出相关

- `export_video` 是分钟级操作，工具超时设到 300000ms 以上比较稳。
- 导出后必须用 `export_video` 返回的 `artifacts[].previewAction` 拿 `artifactId`，不要自己拼路径、也不要扫目录找文件。
- 导出产物在剪映自己的导出目录里，不在工作区。要交付给用户时给绝对路径。

## 积分与会员门槛（仅 Hub 生成流）

先划清范围：**多轨、口播、字幕、包装是普通剪辑，不强制消耗积分，不涉及本节。** 只有 Hub 的生成类任务（文生图、视频生成、角色资产）才会撞到这条门槛，别把普通剪辑误判成要付费。

已实测（2026-11-27，剪映 11.9.1.14906 × 连接器 0.8.85）：在空白 editor 工程上加一条字幕，全程没有出现任何付费或权益卡片。

Hub 任务提交成功后，可能立刻被拦在商业化门槛上：

```
status: running   interaction: { mode: card, type: commerce, status: active }
userGuidance.code: entitlement_required
message: 积分不足，开通 Ultra 可获得积分
```

这不是连接问题，也不是版本问题，重试、重开画布、换 kind 都不会有用。正确处置：

1. 按回执调 `show_task_interaction` 展示该卡片**一次**（`cardId` 来自回执）。
2. 之后按 `heartbeat` 跟原 `kind`/`taskId`，不重发任务、不重新打开页面、不重复发卡。
3. 会员开通、充值和支付只能用户在剪映或原卡片上完成。助手侧的任何"继续""确认"都不构成付费授权，也不要去点。
4. 用户不开通就如实停在原地：任务保留，说明卡在哪一步。

同一宿主对话里任务已被受理时，`taskId` 和 `cursor` 一律沿用，不要新建任务"再试一次"——那会变成两个任务、两份记录。

## 日志在哪

连接器状态目录（用于记录与共享运行时快照）：

- Windows：`%LOCALAPPDATA%\JianyingHubMCP`
- macOS：`~/Library/Application Support/JianyingHubMCP`

可用环境变量 `HUB_MCP_SHARED_STATE` 覆盖。日志只用于诊断，不要把整份日志贴给用户。

## 什么时候该停手

出现下面任一情况，停下来告诉用户，而不是继续试：

- 发现文件不存在，且剪映进程确实在跑（说明版本不支持这条桥）
- 反复 `Invalid native bridge token`，重启剪映后依旧
- 用户拒绝升级客户端
- 任务要求落在剪映"暂不支持"的能力上（手动美体滑杆、音色克隆、说话成曲、MotionGraph 系列参数）

## Windows：WmiPrvSE 吃满 CPU

症状：`WmiPrvSE.exe` 持续占用好几个核，系统卡顿，`Get-CimInstance Win32_Process` 单次要数秒；关闭 DSH 后恢复。

原因有两条，都在连接器的 Windows 分支：

1. 每次进程启动都全量枚举 `Win32_Process` 判断宿主；server 空闲退出后被宿主反复拉起。
2. 共享后端存活探测每秒调一次 `tasklist.exe /FI "PID eq <pid>"`；`/FI` 由 WMI 落地成 `Win32_Process WHERE ProcessId=...`。

处理：本包启动时自动短路这两类探测（`scripts/patch-connector.mjs`，共三步）。检查状态：

```bash
node scripts/patch-connector.mjs --check   # 每步应为 applied 或 absent
```

若显示 `unpatched` / `partial`，说明连接器刚被重装或换版，跑一次 `node scripts/patch-connector.mjs` 即可；`absent` 表示上游已改掉那段锚点，不需要处理。

已经卡死的 `cimwin32` provider 不会自己恢复，需要重启 Winmgmt 服务或整机重启；补丁生效后不会复发。要临时恢复探测行为，设 `JIANYING_MCP_WMI_PROBE=1`（宿主探测）或 `JIANYING_MCP_TASKLIST_PROBE=1`（存活探测）。

锚点不唯一时 launcher 默认仍会启动连接器并告警；要严格失败设 `JIANYING_MCP_PATCH_STRICT=1`。要不要升连接器、新版锚点还在不在，先跑 `node scripts/check-upstream.mjs --inspect`。
