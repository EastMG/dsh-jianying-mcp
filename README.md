# dsh-jianying-mcp

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

把**剪映专业版**接进 [DeepSeek Harness](https://github.com/deepseek-ai)：一个 MCP 连接（27 个工具）+ 一份教 agent 怎么用它们的 skill。

它不生成"剪辑建议"，也不伪造预览——调用会真的打开用户电脑上的剪映、真的改工程、真的导出。

## 官方材料

剪映官方发布了一份面向任意 Agent 客户端的[接入指南](https://jianying.com/jianying-pc-mcp.md)（手工步骤）：先查是否已有 `jianying` 服务，再校验 Node/npm，用 `npx @capcut/jianying-mcp@latest` 注册 STDIO 服务，安装官方创作 Skill `jianying-create`，最后重新加载并验证"列出草稿"。

本包是这套接入在 DSH 里的安装形态，三者关系：

| 材料 | 管什么 | 和本包的关系 |
|---|---|---|
| 官方接入指南 | 任意客户端怎么手工接上连接器 | 本包把它收成一个 `dsh.bundle`，省掉手写配置 |
| 官方 Skill `jianying-create` | 创作向：口播粗剪、字幕、包装的领域知识（带 assets） | 互补。本包的 `SKILL.md` 管 DSH 里的操作纪律：会话门禁、kind 判定、回执怎么读 |
| 官方连接器 `@capcut/jianying-mcp` | 真正的 MCP 实现 | 本包只声明依赖，不重写它 |

差异最大的一处是版本：官方指南用 `@latest`，本包在 `package.json` 里**锁定版本**并携带 Windows 兼容补丁（见下文）。

**MCP 服务只能保留一个**：如果已按官方指南手动注册过名为 `jianying` 的服务（哪怕已禁用），先移除它，再装本包。

```
DSH agent
  └─ skill（声明何时用、怎么用、别怎么用）
       └─ mcp__jianying__*（27 个工具）
            └─ @capcut/jianying-mcp（剪映官方连接器，npm 发布）
                 └─ 本机剪映 native bridge（127.0.0.1，令牌鉴权）
                      └─ 剪映客户端 / 剪映内 Agent / Hub 工程
```

## 前提

| 项 | 要求 |
|---|---|
| 系统 | Windows x64 或 macOS（Apple Silicon / Intel） |
| 剪映 | 专业版 **11.9.1+**，安装并**保持运行** |
| Node.js | **≥ 18.17**，且在 DSH 进程的 `PATH` 里（或用环境变量 `JIANYING_MCP_NODE` 指定绝对路径） |
| 连接器 | `@capcut/jianying-mcp`，随本包作为依赖安装，版本锁定在 `package.json` |

剪映必须是官方渠道包（`jianyingpro_doubao2hub`）。连接器会在业务工具里核对版本，不满足时返回 `client_upgrade_required`，此时需要升级剪映——**升级前必须征得用户同意**。

## 兼容性

仅在下列组合上验证过：

| 连接器 | 剪映 | 状态 |
|---|---|---|
| 0.8.85 | 11.9.1.14906 | 已验证 |

其他组合未经验证。剪映客户端会自动更新；版本不匹配时连接器返回 `client_upgrade_required` 或 `mcp_upgrade_required`，处理方式见 `references/troubleshooting.md`。

已验证范围：列出与打开工程、editor 字幕写入、editor 导出（MP4 / H.264 1920×1080 / AAC）。
未覆盖：Hub 生成确认链、多轨批量任务、音频与字幕组件导出。

## 安装（DSH）

任选一种：

1. **npm（推荐）**：`plugin_manager` → `install_bundle`，`target` 传 `dsh-jianying-mcp@latest`。
2. **GitHub**：`install_bundle`，`target` 传 `github:EastMG/dsh-jianying-mcp`。
3. **本地目录（开发用）**：**Plugins → Add plugin** 选择本目录，或 `install_bundle` 传目录绝对路径；软链安装，改动即时生效。

安装后本包做两件事：插入一个 `@deepseek-ai/dsh-mcp-client` 行（`serverName: jianying`），并把包根部的 `SKILL.md` 注册成一个 skill。连接器经 `scripts/launch.mjs` 启动——它先在 Windows 上幂等打兼容补丁，再拉起连接器本身。

验证：在**新会话**里调用 `mcp__jianying__list_projects`，能返回工程列表即通。

## 安装（其他 MCP 宿主）

不装 DSH 也能用连接器本身，任何支持 STDIO MCP 的宿主都可以：

```json
{
  "command": "node",
  "args": ["<包目录>/scripts/launch.mjs"],
  "env": {}
}
```

宿主需提供 Node ≥ 18.17。连接器自己的 `instructions` 假设宿主是豆包，遇到卡片、`browserAction`、反问询这类概念时要按 `references/host-mapping.md` 自行改造。也可以直接照官方接入指南用 `npx ...@latest`，但那不会带上本包的 Windows 补丁。

## 目录

```
package.json            bundle 清单（dsh.bundle.patch + 依赖 + 展示元数据）
cordis.patch.yml        两行插入：MCP 客户端 + skill provider
SKILL.md                给 agent 的规则（触发条件、铁律、边界）
references/
  tool-map.md           27 个工具逐个怎么选
  host-mapping.md       豆包宿主概念 → 通用宿主等价物
  troubleshooting.md    连不上/401/版本不匹配/积分门槛/任务卡住
scripts/smoke.mjs       只读冒烟：握手 + 列工程 + 查状态
scripts/launch.mjs      启动前打补丁，再拉起连接器
scripts/patch-connector.mjs  三步幂等补丁（WMI 宿主探测、tasklist 存活探测 ×2）
scripts/check-upstream.mjs   对照 npm latest，静态检查最新版是否仍需补丁
docs/DETAIL.md          插件详情页正文
locale/{en,zh}.json     插件界面文案
icon.svg                图标
```

## 版本变动

剪映客户端会自动更新，本仓库不假设某一组合长期可用；每次使用前以冒烟结果为准。

### 断裂点与表现

| 断裂点 | 谁引起 | 表现 | 我们这边能做的 |
|---|---|---|---|
| native bridge 协议版本 | 剪映 | `client_upgrade_required` | 升级客户端（需用户同意） |
| 发现文件 / 端口 / 令牌 | 剪映重启或换版 | 连接瞬断 | 无需处理，连接器会重新发现 |
| Agent / 卡片协议 | 剪映 | `card_refresh_required`、问卷与确认走不通 | 刷新会话、重开对话 |
| 共享运行时被接管 | 任何更新的连接器 | **不报错**，行为悄悄变 | 先查状态文件，别只看 npm 版本 |

### 更新之后的第一件事：冒烟

```bash
node scripts/smoke.mjs          # editor
node scripts/smoke.mjs --hub    # hub
```

只读，不碰任何工程：握手 + 列工程 + 查状态。通过只代表只读链路可用，写操作（提交任务、导出）仍需另行验证。

本仓库的 skill 把它做成了**会话门禁**：每个会话第一次要用剪映工具前必须先跑一次。退出码 `0` 继续，`1` 是连接器与客户端不匹配（停下，别重试），`2` 是环境问题（剪映没开 / 连接器没装 / Node 太低）。

两点注意：

- 冒烟会启动剪映（`get_jianying_state` 的既有行为）。
- `list_projects` 读取磁盘上的草稿，客户端未运行时仍会成功；可用判据是 `get_jianying_state.ready` 为真，否则退出码 `2`。

### 跟进上游

```bash
node scripts/check-upstream.mjs              # 锁定的连接器版本 vs npm latest
node scripts/check-upstream.mjs --inspect    # 另下载 latest 的 tarball，静态看 Windows 补丁是否还需要
```

`--inspect` 只下载到临时目录做静态检查，不安装、不改 `node_modules`。2026-12-16 一次检查：latest 0.8.116 的 `server.mjs` 与 `shared-backend.mjs` 里仍带 `Win32_Process` 全量枚举，且拆分成了两个文件——真要升级，`patch-connector.mjs` 需要分别覆盖。

### 排查顺序（不要跳步）

1. **bridge 发现文件在不在**：系统临时目录下的 `infinite-canvas-native-bridge.json`。不在 → 剪映没运行，或版本不支持。
2. **共享运行时版本**：`%LOCALAPPDATA%\JianyingHubMCP\shared-backend.json`（macOS 为 `~/Library/Application Support/JianyingHubMCP`）里的 `version`，以及 `runtime-builds/` 下有几个 build。**这里变了而 npm 版本没变，说明被别的宿主接管过了。**
3. **最后才是 npm 版本**。

### 禁止事项

- 不放开 `^` 依赖范围：连接器与客户端成对验证，自动升级会使兼容性不可控。
- 不以历史成功代替当前验证：客户端换版后，此前的结论失效。
- 不改写草稿文件：剪映 6+ 的草稿为加密格式，对真实工程无效。

## 安全与边界

- **写操作是真实的**：`submit_task` 系、`export_video`、`install_jianying`、`cancel_task` 都会改变用户机器状态。skill 要求先只读、写前确认、一次只跑一个任务。
- **积分只跟生成有关**：多轨、口播、字幕、包装这类剪辑不强制消耗积分；Hub 的生成类任务（文生图、视频生成、角色资产）才可能消耗，取消不退已消耗部分。
- **不碰草稿文件**：剪映 6+ 的草稿是加密的，本包不尝试解析或改写，也不提供任何绕过手段。
- **令牌不是秘密**：本地桥令牌由剪映自己写到系统临时目录，供本机进程发现使用。本包不读取、不缓存、不转述令牌——那是连接器的事。
- **不重分发剪映组件**：`@capcut/jianying-mcp` 由剪映发布，按它自己的许可使用；本包只声明依赖，不打包它的代码。

## 卸载

`plugin_manager` → `remove_bundle`，或在 **Plugins** 里移除。移除后 MCP 行与 skill 一并消失，不影响剪映本身。

## 许可

本仓库以 **MIT** 发布，覆盖包内的配置、skill 文本、文档与图标——见 [`LICENSE`](LICENSE)。

第三方组件不随本仓库分发：`@capcut/jianying-mcp` 由剪映发布，按其自身许可使用；剪映专业版客户端按其最终用户许可协议使用。详见 [`NOTICE`](NOTICE)。

## Windows 兼容补丁（WMI）

连接器有两条在 Windows 上走 WMI 的探测，空闲退出后又被宿主反复拉起时会压死 `WmiPrvSE.exe`：

1. **宿主探测**：每次进程启动时全量枚举 `Win32_Process`，判断"我是被哪个宿主拉起的"。
2. **存活探测**：共享后端是否还活着，原本每秒一次 `tasklist.exe /FI "PID eq <pid>"`（`/FI` 由 WMI 落地成 `Win32_Process WHERE ProcessId=...`）。

`scripts/patch-connector.mjs` 把这两类探测短路（共三步，幂等，备份为 `.bak-dsh-*`）；`scripts/launch.mjs` 每次启动前自动调用它。宿主探测的结果对非豆包宿主本来就是 `unknown`，短路不损失功能；存活探测之前已有 `process.kill(pid, 0)`，Windows 也没有僵尸态。

需要恢复原行为时设 `JIANYING_MCP_WMI_PROBE=1` 和/或 `JIANYING_MCP_TASKLIST_PROBE=1`。

对上游改动的容忍：

- 锚点**找不到** → 视为上游已改写该段，跳过该步，连接器照常启动（`--check` 显示 `absent`）。
- 锚点**不止一处** → 不碰文件并报错；launcher 默认仍会拉起未打补丁的连接器，并向 stderr 打警告。设 `JIANYING_MCP_PATCH_STRICT=1` 可改为直接退出。
- 看当前状态：`node scripts/patch-connector.mjs --check`。

本包仍固定在连接器 0.8.85。0.8.98 试过升级：它的共享后端首次启动要联网同步 runtime build，本机两次都在 55 秒超时（`-32000 共享后端更新尚未完成`），因此回退。升级前先跑 `node scripts/check-upstream.mjs --inspect`。
