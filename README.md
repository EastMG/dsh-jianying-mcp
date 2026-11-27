# dsh-jianying-mcp

把**剪映专业版**接进 [DeepSeek Harness](https://github.com/deepseek-ai)：一个 MCP 连接（27 个工具）+ 一份教 agent 怎么用它们的 skill。

它不生成"剪辑建议"，也不伪造预览——调用会真的打开用户电脑上的剪映、真的改工程、真的导出。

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

## 安装（DSH）

任选一种：

1. **界面**：**Plugins → Add plugin**，选择本目录。
2. **工具**：`plugin_manager` → `install_bundle`，`target` 传本目录的绝对路径。

安装后本包做两件事：插入一个 `@deepseek-ai/dsh-mcp-client` 行（`serverName: jianying`），并把包根部的 `SKILL.md` 注册成一个 skill。配置纯声明，没有自写运行时代码。

验证：在**新会话**里调用 `mcp__jianying__list_projects`，能返回工程列表即通。

## 安装（其他 MCP 宿主）

不装 DSH 也能用连接器本身，任何支持 STDIO MCP 的宿主都可以：

```json
{
  "command": "node",
  "args": ["<包目录>/node_modules/@capcut/jianying-mcp/runtime/server.mjs", "--standalone"],
  "env": {}
}
```

宿主需提供 Node ≥ 18.17。连接器自己的 `instructions` 假设宿主是豆包，遇到卡片、`browserAction`、反问询这类概念时要按 `references/host-mapping.md` 自行改造。

## 目录

```
package.json            bundle 清单（dsh.bundle.patch + 依赖 + 展示元数据）
cordis.patch.yml        两行插入：MCP 客户端 + skill provider
SKILL.md                给 agent 的规则（触发条件、铁律、边界）
references/
  tool-map.md           27 个工具逐个怎么选
  host-mapping.md       豆包宿主概念 → 通用宿主等价物
  troubleshooting.md    连不上/401/版本不匹配/任务卡住
docs/DETAIL.md          插件详情页正文
locale/{en,zh}.json     插件界面文案
icon.svg                图标
```

## 安全与边界

- **写操作是真实的**：`submit_task` 系、`export_video`、`install_jianying`、`cancel_task` 都会改变用户机器状态。skill 要求先只读、写前确认、一次只跑一个任务。
- **可能消耗积分**：交给剪映 Agent 的任务按剪映的计费规则来，取消不退已消耗部分。
- **不碰草稿文件**：剪映 6+ 的草稿是加密的，本包不尝试解析或改写，也不提供任何绕过手段。
- **令牌不是秘密**：本地桥令牌由剪映自己写到系统临时目录，供本机进程发现使用。本包不读取、不缓存、不转述令牌——那是连接器的事。
- **不重分发剪映组件**：`@capcut/jianying-mcp` 由剪映发布，按它自己的许可使用；本包只声明依赖，不打包它的代码。

## 卸载

`plugin_manager` → `remove_bundle`，或在 **Plugins** 里移除。移除后 MCP 行与 skill 一并消失，不影响剪映本身。

## 许可

本包（配置、skill 文本、文档、图标）为 MIT，见 `LICENSE`。连接器与剪映客户端各归其权利人。