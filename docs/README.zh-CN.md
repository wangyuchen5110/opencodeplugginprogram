<p align="center">
  <img src="https://raw.githubusercontent.com/wangyuchen5110/opencodeplugginprogram/main/docs/assets/banner.svg" alt="skills-doctor" width="100%">
</p>

<h1 align="center">skills-doctor</h1>

<p align="center">
  <b>量出 coding agent 每一步为 skill 付出的 token。</b><br>
  按词估算，丢掉套话重叠，方案只留路由用的第一句，并先藏重复的 skill。
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/opencode-skills-doctor"><img src="https://img.shields.io/npm/v/opencode-skills-doctor?style=for-the-badge&color=3fb950" alt="npm"></a>
  <a href="https://www.npmjs.com/package/opencode-skills-doctor"><img src="https://img.shields.io/npm/dw/opencode-skills-doctor?style=for-the-badge&color=2ea043" alt="downloads"></a>
  <a href="https://github.com/wangyuchen5110/opencodeplugginprogram/stargazers"><img src="https://img.shields.io/github/stars/wangyuchen5110/opencodeplugginprogram?style=for-the-badge&color=58a6ff" alt="stars"></a>
  <a href="https://github.com/wangyuchen5110/opencodeplugginprogram/actions/workflows/test.yml"><img src="https://github.com/wangyuchen5110/opencodeplugginprogram/actions/workflows/test.yml/badge.svg" alt="tests"></a>
  <a href="https://github.com/marketplace/actions/skills-doctor"><img src="https://img.shields.io/badge/GitHub%20Marketplace-skills--doctor-3fb950?style=for-the-badge&logo=github" alt="GitHub Marketplace"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/runs%20locally-100%25-3fb950?style=for-the-badge" alt="本地运行">
  <img src="https://img.shields.io/badge/telemetry-none-3fb950?style=for-the-badge" alt="无遥测">
  <img src="https://img.shields.io/badge/user%20data-never%20read-3fb950?style=for-the-badge" alt="不读取用户数据">
  <img src="https://img.shields.io/badge/node-%E2%89%A520-3fb950?style=for-the-badge" alt="Node ≥ 20">
  <a href="../LICENSE"><img src="https://img.shields.io/npm/l/opencode-skills-doctor?style=for-the-badge" alt="MIT"></a>
</p>

<p align="center">
  <a href="../README.md">English</a> · 简体中文 · <a href="../CHANGELOG.md">变更记录</a> · <a href="../SECURITY.zh-CN.md">安全策略</a> · <a href="REFERENCE.md">完整参考</a>
</p>

> **纯本地运行。** 无遥测、不需要账号、不上传 —— 你的 skill、提示词和文件不会离开你的机器。见[隐私](#隐私纯本地运行不收集数据)。

OpenCode skill 的**本地检测器 + 更新器 + 修复器**，并附带 **OpenCode 插件入口** —— 零依赖，Node ≥ 20。

## 目录

- [一张表看懂](#一张表看懂) · [隐私](#隐私纯本地运行不收集数据)
- [为什么需要它](#为什么需要它) · [快速开始](#快速开始) · [命令](#命令)
- [工作原理](#工作原理) · [检测规则](#检测规则) · [安全](#安全)
- [常见问题](#常见问题faq) · [开发与贡献](#开发与贡献)

## 一张表看懂

| | |
|---|---|
| **是什么** | 审计、修复、更新 coding agent 加载的 skill |
| **形态** | CLI · OpenCode 插件（1.x / 2.x）· MCP server（Claude Code、Codex、DSH…）· 兼容 Grok CLI |
| **来源** | `.opencode/skills`、`.claude/skills`、`.agents/skills`、`.grok/skills`、`.cursor/skills`、`.hermes/skills`、`.kimi-code/skills`、`.dsh/skills`（含 `$DSH_HOME`）、`opencode.json(c)` 配置、HTTP catalog |
| **能查** | 同 ID 遮蔽、重复、超长描述、超大正文、每步 token 预算、断链引用、非法 frontmatter、空正文、陈旧 skill |
| **能修** | 归档遮蔽定义（可逆）、先藏重复的 skill、方案只留路由用的第一句 |
| **报告** | OpenCode 对话里的一条通知，加上终端和 JSON |
| **规划** | 精确 token 节省：精简描述 / 隐藏 skill，按 N 步折算 |
| **成本** | CLI 0 token；有问题时每个会话在对话里发一条通知 |
| **要求** | Node ≥ 20，零运行时依赖 |
| **质量** | 90 个测试，ubuntu/macos/windows × Node 20/22/24 CI |

## 隐私：纯本地运行，不收集数据

`skills-doctor` 完全在你自己的机器上运行。没有遥测、没有统计、不需要账号和 API key，也不会把你的 skill、提示词、对话或文件上传到任何地方。

| | |
|---|---|
| **会读** | skill 定义、agent 配置和 lockfile；插件还会在内存中读取当前用户请求以选择 skill，并可能查看会话消息以找到最新请求。只含一个数字、`all` 或 `全部` 的下一条，会当成上一次「留几个」的回答 |
| **不会扫描** | 源代码、文档、凭据、API key、环境变量里的密钥 |
| **不会上传** | 任何东西：没有服务端组件，除下面两个可选联网外没有任何远端地址 |
| **联网** | 只在你主动触发时发生：`update` 抓取**你自己配置**的 HTTP catalog；`upgrade` / 每日更新检查只读 npm registry 的最新版本号（缓存 24h，可用 `"checkUpdates": "off"`、`SKILLS_DOCTOR_UPDATE_CHECK=0` 或 `--no-update-check` 关闭） |
| **会写** | 只写你要求的内容：`.skills-doctor-archive/`、`.skills-doctor.json`、lockfile，以及 `install` 生成的插件/MCP/skill 条目 |

`opencode.json(c)` 和 MCP 配置里可能有凭据；它们只在本地被解析用来定位相关条目，值不会被发送，也不会出现在报告里。报告只含文件路径和 skill 描述（本来就是你的 skill 文件内容），不包含正文。`check`、`plan`、`scan`、`fix --dry-run`、`mcp` 都可以在断网环境下运行。

## 为什么需要它

opencode 每个模型步骤都会把所有「有 description 的 skill」展示给模型（`ID + name + description`）。skill 不是免费的——它是**每一次请求都要交的上下文税**。

**成本有多大**：29 个 skill、描述偏长，就是**每步 3000+ tokens**。一次 100 步的会话，光 skill 目录就烧掉约 30 万 tokens，模型还没开始读你一行代码。而这只是 29 个——很多人还有更多没注意就装上的 skill，有些已经过时。这个工具能帮你真正看清自己的 skill 仓库。

**会出什么问题**：skill 越攒越多，就会出现
- 同 ID 互相遮蔽——你改的可能是一份永远不会加载的文件；
- 描述越来越像，模型选错 skill；
- 一堆没人注意的死重。

**`skills-doctor` 做什么**：把成本量出来、把「谁真正生效」指出来，并直接修：

- `check` —— 报告重复/遮蔽、超长描述、超大正文、每步 token 预算，并给修复建议；
- `scan` —— 列出每个 skill 的来源、优先级和成本；
- `fix` —— 归档被遮蔽的重复定义（可逆），或隐藏低频 skill（`autoinvoke: false`，仍可 `@id` 加载）；
- `update` —— 按版本从 HTTP catalog 同步 skill，带 lockfile 和 drift 检测；
- 插件 —— 在 OpenCode 会话里暴露 `skills_doctor` 工具 / `/skills-doctor` 命令。

CLI 和插件都同时支持 **OpenCode 1.x 和 2.x**。

## 快速开始

```powershell
# 直接在仓库里跑（免安装）
node bin/skills-doctor.mjs check

# 或本地安装
npm link
skills-doctor check
```

跑出来大概是这样：

```text
skills-doctor 0.4.1
  来源: 5 个（存在 2 个）  定义: 29  唯一 ID: 29  会展示: 29  描述预算: ~3074 tokens

[E] token-budget   模型每步要看到的 skill 描述约 3074 tokens，超过预算 1200 的 2 倍
[W] long-description  "deep-research" 的 description 有 917 字符，每个模型步骤都会占上下文
[W] large-body     "academic-paper" 正文约 9980 tokens，被调用时会整段塞进上下文
...

1 error, 18 warn, 0 info

建议:
  - 精简 description，或把低频 skill 设为 metadata.opencode/autoinvoke: false 隐藏。
  - 正文拆到 references/，SKILL.md 只保留流程。
```

## 命令

所有命令都支持 `--lang en|zh`（默认按系统 locale 自动选择）和 `--json`。

### `check`（默认）

扫描所有 skill 来源，输出问题清单、上下文预算和修复建议。

```powershell
skills-doctor check
skills-doctor check --json
skills-doctor check --budget 800 --strict    # CI 用
skills-doctor check --root .\some-project --no-global
```

### 对话通知

OpenCode 2 在你发出第一条消息时，如果有 error 或 warning，就在对话里发一条通知。它是带描述 `skills-doctor` 的 synthetic 消息，会单独占一行，不会再开一轮模型。`/skills-doctor` 会再发一次，没有问题也会说。工具和 MCP 返回同一段短文，不写文件。最多列三条。归档和隐藏仍然要你确认。

OpenCode 1.x 没有这条通知接口，同一段话交给模型，让它在回复里说出来。

### `plan`（到底能省多少 token？）

```powershell
skills-doctor plan
skills-doctor plan --budget 800 --desc-target 160 --steps 200
skills-doctor plan --json
```

回答「能省多少、怎么省」：

- 只有**会展示给模型**的定义才花 token —— 归档遮蔽重复定义省 0，方案里会明说，不糊弄；
- **方案 A**：把所有超过 `--desc-target`（默认 160 字符，按句子边界截断）的 description 精简，算出精确节省；
- **方案 B**：用最少的隐藏数量把总量压进预算（仍可 `@id` 加载；按单项节省从大到小取，对「最少隐藏数」是最优的）；
- **推荐方案**：先精简再隐藏，不重复计算，并按 `--steps`（默认 100）折算总节省。

超预算时 `check` 会打印一行提示。具体方案看 `plan`。

### `route`（这次请求留哪些，留几个）

```powershell
skills-doctor route --task "prepare the kubernetes rollout"
skills-doctor route --task "prepare the kubernetes rollout" --max-skills 4
```

先按特征词打分。对得上的 skill 再按条数封顶：

1. 一个词只出现在一个 skill 里，或最多出现在 15% 的 skill 里，就算特征词。
2. `auto`（`route`、插件和 MCP 的默认）给每个特征词一个名额，最多 8 个。覆盖率相同就比谁命中的特征词多，再按 id 排序。
3. 请求里没有这种词、但仍有超过 8 个 skill 靠共有的词对上时，留下最强的 8 个。
4. `@id` 一定留下。名额会放大到装下每一个点名。
5. 没有特征词的请求（比如「你好」）不封顶，并把上一轮隔离的 skill 恢复。

`--max-skills 4` 直接留 4 个，不再问。`--max-skills ask` 只给出建议，你回复之前不按条数隔离。`--max-skills off` 全部留下。终端里直接回车接受建议，回一个数字就改上限，回 `all` 全部留下。`--no-ask`、`--json` 和 CI 不问。

插件在内存里做同样的决定。下一条如果只是数字、`all` 或 `全部`，就按这个上限重跑上一句；其它内容是新请求。不改 `SKILL.md`。

### `scan`

列出所有 skill 及其来源、优先级、是否会被模型看到、token 占用。

```powershell
skills-doctor scan
```

`*` 表示该 ID 的实际生效定义（注册顺序越后优先级越高）。

### `fix`

归档被遮蔽的定义——那些因为同 ID 已被更高优先级来源覆盖、永远不会加载的文件。操作可逆：文件会被移动到同一来源下的 `.skills-doctor-archive/<时间戳>/`，opencode 不会读取点目录。

```powershell
skills-doctor fix --dry-run   # 预览会归档哪些
skills-doctor fix
skills-doctor fix --hide academic-paper,deep-research --dry-run   # 隐藏低频 skill，给预算减压
```

- 只动被遮蔽的重复定义，生效版本永远不会被移动；
- 由 `update` 安装的文件会跳过——用 `update` 恢复；
- **默认只处理项目内的 skill**，要动全局来源（`~/.config/opencode/skills` 等）加 `--all`；
- 修完再跑 `check`，`shadowed` 应该消失。

### `update`（更新器）

从 `opencode.json(c)` 的 `skills` 数组里读取 HTTP catalog，对比 `version`，把有变化的 skill 下载到本地。

```powershell
skills-doctor update                 # 默认装进 .opencode/skills（opencode 会直接读取）
skills-doctor update --check-only    # 只看有没有更新
skills-doctor update --into .\team-skills
```

- 落盘位置就是 opencode 的 skill 目录 → **更新完 `check` 立刻能检测到**；
- 原地覆盖文件，并**删除新版本里已不存在的文件**（不会残留旧版本文件）；
- 写 `.skills-doctor.lock.json`（v2：记录每个文件的 sha1）；
- `check` 会读这个 lock：显示托管版本、发现文件被手改（`managed-drift`）、文件被删（`managed-missing`）；
- 再跑一次 `update` 会自动重下被改坏的文件（drift 自愈）；
- 用 `--prune` 删除 catalog 中已下架的 skill（默认只提示、不删）。

## 插件到底费不费 token？

本地执行不花 token，但注册给模型的工具每次请求都会带上定义。本仓库实测：

| 项 | token | 何时产生 |
|---|---|---|
| 扫描 / 检测 / 修复 / 更新（本地） | **0** | 始终 |
| `skills_doctor` 工具定义 | **约 191** | 每次请求 |
| 注入系统提示的预算预警 | **约 60–80** | 每会话一次，且仅在超标时 |
| 工具返回的审计报告 | **约 940** | 仅真正调用工具时 |

所以插件是用固定的少量开销，换「模型能自己体检」。上面的例子里 skill 描述每步 3074 tokens，压到 1200 预算能省下 10 倍于插件开销的 token。想要**零上下文成本**，就别装插件——用 `npx opencode-skills-doctor check` 在终端或 CI 里跑。

## 自更新

`skills-doctor` 最多每 24 小时查一次 npm 上自己有没有新版本（CI、非 TTY、`--json` 时自动跳过）：

```powershell
skills-doctor upgrade            # 立即检查
skills-doctor upgrade --open     # 检查并打开 GitHub Release 页面
skills-doctor upgrade --apply    # npm install -g opencode-skills-doctor@latest
```

在 `.skills-doctor.json` 里永久关闭：

```json
{ "checkUpdates": "off" }
```

| 取值 | 行为 |
|---|---|
| `"notify"`（默认） | 有新版本时打印一行提示 |
| `"open"` | 提示 + 自动打开 Release 页面 |
| `"off"` | 完全不检查 |

单次关闭：`--no-update-check`；环境变量：`SKILLS_DOCTOR_UPDATE_CHECK=0`。插件在有新版本时会把提示注入系统提示（每个会话一次）。检查缓存位于 `~/.skills-doctor/self-update.json`。

## 配置

在工作目录放一个可选的 `.skills-doctor.json`（或用 `--config <file>` 指定）：

```json
{
  "budget": 1200,
  "staleDays": 180,
  "lang": "en",
  "checkUpdates": "notify",
  "rules": { "long-description": "off", "hidden-skill": "info" },
  "ignore": ["legacy-skill"]
}
```

`rules` 接受 `off` / `info` / `warn` / `error`；`ignore` 会丢掉只涉及这些 ID 的 finding；`checkUpdates` 取 `notify` / `open` / `off`。命令行参数优先级高于配置文件。

## OpenCode 插件

这个包同时导出 OpenCode 2.x 插件：

```jsonc
// opencode.jsonc
{
  "plugins": ["opencode-skills-doctor"]
}
```

它会注册：

- `skills_doctor` 工具（命名空间 `skills`）—— `{ directory?, budget? }` 返回对话简报，不写文件；
- `/skills-doctor` 命令 —— 让 agent 跑一次审计并总结修复建议；
- `/skills-upgrade` —— 检查 skills-doctor 自身有没有新版本。

`@opencode/plugin` 是可选 peer 依赖，运行时由 OpenCode 提供。

### OpenCode 1.x

1.x 用的是另一套插件 API：npm 插件会解析 `./server` 导出，运行时需要 `@opencode-ai/plugin`。最稳的接法是加一个一行的本地插件文件。

1. 先把包装到 OpenCode 解析插件的位置：

```powershell
npm i --prefix ~/.config/opencode opencode-skills-doctor
```

2. 新建 `~/.config/opencode/plugins/skills-doctor.js`：

```js
export { SkillsDoctorPlugin } from "opencode-skills-doctor/v1"
```

3. 在 `opencode.json` 里引用（1.x 用 `plugin`，不是 `plugins`）：

```jsonc
{
  "plugin": ["C:\\Users\\<you>\\.config\\opencode\\plugins\\skills-doctor.js"]
}
```

它会注册同样的 `skills_doctor` 工具。1.x 插件无法注册命令，`skills-doctor install` 会生成 `/skills-doctor` 的 markdown 命令。

> 包根入口是 V2 插件，需要 OpenCode 2.x；CLI 两条线都能用。

### OpenCode Desktop

桌面版内置的是同一套 OpenCode core，读的也是**同一个配置目录**（`~/.config/opencode`；桌面 UI 的设置另存），所以一次安装两边都生效：

```powershell
npx opencode-skills-doctor install --client desktop
```

- 在标准安装位置探测桌面版，并从 `resources/app.asar` 读出内置 core 版本（例如 1.17.11），据此选择对应插件 API；
- 写入与 CLI 相同的插件条目和 `/skills-doctor`、`/skills-upgrade` 命令 —— 装完重启桌面应用；
- `--client auto`（默认）在同时装了 CLI 时优先 CLI 版本；`--client opencode` 跳过桌面探测；
- `uninstall --client desktop` 反向撤销。

已在 Windows 验证：应用位于 `%LOCALAPPDATA%\Programs\@opencode-aidesktop\OpenCode.exe`，与 `opencode` CLI 共用配置。

### 一键深度集成

```powershell
npx opencode-skills-doctor install
```

安装器会自动识别 OpenCode 版本并接好：

- **2.x** —— 在 `opencode.json(c)` 里加 `"plugins": ["opencode-skills-doctor"]`；
- **1.x** —— 把包装进 `~/.config/opencode`、写本地插件入口、生成 `/skills-doctor`、`/skills-upgrade` 两个 markdown 命令、补 `"type": "module"`；
- 改配置前会备份为 `<config>.bak-<timestamp>`。

支持 `--dry-run` 预览、`--config-dir <dir>` 指定配置目录、`--no-npm` 跳过装包。

装好后你会得到：

- `skills_doctor` 工具，返回对话简报，不写文件；
- `/skills-doctor` 命令（1.x 是生成的 markdown 命令，2.x 是插件命令）；
- `/skills-upgrade` 命令（2.x）—— 检查 skills-doctor 自身是否有新版本；
- 当 skill 描述预算超标时，系统提示里会注入一次提醒（每个会话最多一次）。

### 卸载

```powershell
npx opencode-skills-doctor uninstall
```

- **2.x** —— 从 `plugins` 移除 `opencode-skills-doctor`；
- **1.x** —— 移除配置条目、删除生成的插件入口和 `/skills-doctor` 命令、卸载 npm 包（`--no-npm` 可跳过）；
- 只删除安装器生成的文件；你手改过的文件会保留并提示；
- 改配置前会备份；`--dry-run` 预览，`--config-dir` 指定目录。

你的数据不会被自动删除：`.skills-doctor.json`、`.skills-doctor.lock.json`、`.skills-doctor-archive/` 需要手动清理。其他客户端（Claude Code、Codex、DSH）的 MCP 配置也需在各自配置里删除。

## MCP server（Claude Code、Codex、Kimi Code、任何 MCP 客户端）

`skills-doctor mcp` 用 stdio 讲 Model Context Protocol，只暴露一个工具：`skills_doctor`，参数 `directory?`、`budget?`、`lang?`、`global?`。不需要装 OpenCode。

Claude Code（项目里的 `.mcp.json`，或你的 MCP 配置）：

```json
{
  "mcpServers": {
    "skills-doctor": { "command": "npx", "args": ["-y", "opencode-skills-doctor", "mcp"] }
  }
}
```

Codex（`~/.codex/config.toml`，或 `codex mcp add skills-doctor -- npx -y opencode-skills-doctor mcp`）：

```toml
[mcp_servers.skills-doctor]
command = "npx"
args = ["-y", "opencode-skills-doctor", "mcp"]
```

已用 codex-cli 0.145 验证：`codex mcp list` 显示该 server 为 `enabled`（stdio）。

其他 MCP 客户端：启动 `npx -y opencode-skills-doctor mcp` 并允许 `skills_doctor` 工具即可。

它扫描 `.opencode/skills`、`.claude/skills`、`.agents/skills`（项目和全局），所以其他 agent 用的 skill 也能一起体检。

### DeepSeek Harness（DSH）

一条命令同时装好 MCP 工具和「告诉模型什么时候该体检」的 skill：

```powershell
npx -y opencode-skills-doctor install --client dsh
```

它会找到 `~/.dsh/profiles/<profile>/cordis.patch.yml`（默认 `desktop`，否则用 `--profile <name>`），把 `mcp-skills-doctor` 这一行放在 `- insert:` 块里幂等写入，并把 `skills-doctor-audit` 技能复制到 `~/.dsh/skills/`。重启 DSH（启用 HMR 时会自动重载 patch）加载 MCP 工具；skill 目录有监听，无需重启。

- 工具名 `mcp__skills_doctor__skills_doctor`，参数 `directory`、`budget`、`lang`、`global`；
- `uninstall --client dsh` 同时移除配置条目和 skill；
- `--dsh-home <dir>` 用于非默认的 DSH 主目录。

手动兜底 —— DSH 的 patch 里新增条目必须放在 `insert` 下，追加这一块：

```yaml
- insert:
    - id: mcp-skills-doctor
      name: "@deepseek-ai/dsh-mcp-client"
      config:
        serverName: skills_doctor
        transport: stdio
        command: npx
        args: ["-y", "opencode-skills-doctor", "mcp"]
```

Windows 上如果 stdio 起不来 `npx`，改成 `command: cmd`、`args: ["/c", "npx", "-y", "opencode-skills-doctor", "mcp"]`。

## 工作原理

**审计流程**

1. 发现所有 skill 来源（见下面的优先级列表）。
2. 解析每个 `SKILL.md` / 扁平 `.md` 的 frontmatter，估算描述与正文成本。
3. 解析每个 ID 实际生效的定义（注册越后越优先；同序时 `SKILL.md` 目录形式优先）。
4. 跑规则、计算每步 token 预算，输出 finding 与修复建议。

**修复流程**

`fix` 只动「被遮蔽、永远不会加载」的定义：把它们移到同一来源下的 `.skills-doctor-archive/<时间戳>/`。生效版本永远不会被移动，`update` 管理的文件会跳过。默认只处理项目内，`--all` 才扩展到全局来源。

**更新流程**

1. 抓 `<catalog>/index.json`（5xx/网络错误重试 3 次）。
2. 对比每个 skill 的 `version` 与 lockfile。
3. 下载变化的文件（仅同源、阻断路径穿越），原子写入。
4. 删除新版本不再包含的文件，清理空目录。
5. 校验哈希、写 lockfile；加 `--prune` 时删除已从 catalog 下架的 skill。

`check` 会读 lockfile，报告 drift（`managed-drift`）、文件缺失（`managed-missing`）和未知 lock 版本（`lock-version-unsupported`）；再跑一次 `update` 会重下被改坏的文件。

### Grok CLI

Grok 从 `.grok/skills`（项目、仓库、`~/.grok/skills`）以及 `.claude/skills`、`.cursor/skills`、`.agents/skills` 发现 skill。skills-doctor 扫描的正是同一批位置：

```powershell
skills-doctor check --root .        # 覆盖当前项目的 Grok skill
skills-doctor check --root $HOME    # 覆盖 ~/.grok/skills 等用户级 skill
```

不需要额外安装——Grok 原生加载 `SKILL.md`。

Grok 1.0+ 也支持 MCP，注册一次即可：

```powershell
grok mcp add skills-doctor -- npx -y opencode-skills-doctor mcp
grok mcp doctor skills-doctor   # ✓ server started · handshake OK · 1 tool discovered
```

Grok 的工具命名是 `<server>__<tool>`，所以调用 `skills_doctor__skills_doctor`；配置写入 `~/.grok/config.toml` 的 `[mcp_servers.skills-doctor]`。

### Hermes Agent（Nous Research）

Hermes 从 `~/.hermes/config.yaml` 读取 MCP server：

```yaml
mcp_servers:
  skills_doctor:
    command: "npx"
    args: ["-y", "opencode-skills-doctor", "mcp"]
```

Hermes 的工具命名是 `mcp_<server>_<tool>`，即 `mcp_skills_doctor_skills_doctor`。它的 skill 在 `~/.hermes/skills`（含导入的 `openclaw-imports/`）和项目 `.hermes/skills`，`check` 都会扫描。

### Kimi Code（Moonshot）

一条命令写入 MCP 配置和审计 skill：

```powershell
npx -y opencode-skills-doctor install --client kimi
```

它会把 `skills-doctor` 合并进 `~/.kimi-code/mcp.json`（或 `$KIMI_CODE_HOME/mcp.json`），并把 skill 复制到 `$KIMI_CODE_HOME/skills/`。之后开新的 Kimi Code 会话即可，工具名是 `mcp__skills_doctor__skills_doctor`。`check` 也会扫描 `~/.kimi-code/skills` 和项目 `.kimi-code/skills`；`uninstall --client kimi` 反向撤销。

## 检测规则

| 规则 | 级别 | 含义 |
|---|---|---|
| `shadowed` | warn | 同一 ID 多处定义，只有一份生效，其余白占体积且容易改错 |
| `flat-dir-collision` | warn | 同一来源同时存在 `<id>.md` 和 `<id>/SKILL.md` |
| `duplicate-content` | warn | 不同 skill 正文完全相同 |
| `near-duplicate-description` | warn | 去掉套话后，特征词重叠 ≥ 72%，或较短的触发词有 ≥ 85% 被另一条包含 |
| `missing-description` | info | 没有 description，模型看不到它 |
| `long-description` | warn | description > 240 字符（每个模型步骤都占上下文） |
| `large-body` | warn | 正文 > 4000 tokens（调用时整段进上下文） |
| `token-budget` | warn/error | 模型每步要看的描述总量超过预算（默认 1200） |
| `too-many-skills` | warn/error | 展示给模型的 skill 超过 60 / 100 个；`maxSkills` 是数字时，改为超过该数字 / 该数字的 2 倍 |
| `invalid-id` | info | 不符合 kebab-case 规范 |
| `hidden-skill` | info | 被 `opencode/autoinvoke: false` 或 `disable-model-invocation: true` 隐藏 |
| `stale-skill` | info | `--stale-days` 指定的天数内没更新 |
| `broken-reference` | warn | 引用的 `references/`、`scripts/`、`assets/`、`templates/`、`examples/` 文件不存在 |
| `reference-outside-skill` | info | 被引用的文件在 skill 目录之外（影响可移植性） |
| `invalid-frontmatter` | warn | `---` 未闭合，或 name/description 非字符串 / metadata 非对象 |
| `empty-body` | info | 正文几乎是空的，skill 没有实际指令 |
| `managed-drift` | warn | 由 update 安装的文件在更新后被改过 |
| `managed-missing` | warn | lock 里记录了，但本地文件没了 |
| `managed-unsafe` | warn | lock 里有路径穿越等不安全路径 |
| `lock-version-unsupported` | info | lock 版本比工具新，已按兼容模式解析 |

## 向上兼容（forward compatibility）

- **lock**：支持版本 1（字符串版本、无哈希）和版本 2（带文件 sha1）；遇到更高版本时按兼容模式解析，未知字段忽略，只在报告里提示一条 `lock-version-unsupported`。
- **catalog index.json**：只读 `skills[].name/version/files`，其余字段（未来新增的）一律忽略。
- **skill frontmatter**：只读 `name/description/metadata.opencode/autoinvoke/disable-model-invocation`，其它字段原样忽略。
- **路径**：同时支持 2.0 的 `.opencode/skills`、`~/.config/opencode/skills`，以及兼容目录 `.claude/skills`、`.agents/skills`（含逐级向上搜索）。
- 更新器写出的 lock 固定为当前支持的最高版本，旧检测器不会因为新字段报错。

## 扫描来源（低 → 高优先级）

1. `~/.claude/skills`
2. 项目 `.claude/skills`（项目根 → 当前目录逐级）
3. `~/.agents/skills`
4. 项目 `.agents/skills`
5. `~/.cursor/skills`
6. 项目 `.cursor/skills`
7. `~/.grok/skills`
8. 项目 `.grok/skills`
9. `~/.config/opencode/skills`
10. 项目 `.opencode/skills`
11. `opencode.json(c)` 的 `skills` 数组（2.x）或 `skills.paths`（1.x）；相对路径按当前工作目录解析，支持 `~/`、绝对路径、HTTP catalog

## JSON 输出

`check --json` / `scan --json` / `update --json` 都会输出结构化 JSON，方便接 CI 或做网页报告。字段包括 `summary`、`findings[]`、`skills[]`（含 `managed: { version, url, root }`）。

## 安全

这个工具会读写 skill 文件。对真实环境使用前：

- `update` 下载的 catalog 内容**没有签名校验**——把 catalog 当代码对待；
- `fix` / `--prune` 会移动或删除文件——先 `--dry-run` 预览；
- 它**不是沙箱**，不限制 agent 能做什么。

完整威胁模型、加固清单和私密漏洞报告方式见 [SECURITY.zh-CN.md](../SECURITY.zh-CN.md)。

## 注意事项与已知限制

**安装 / 插件**

- OpenCode **2.x**：在 `opencode.jsonc` 加 `"plugins": ["opencode-skills-doctor"]` 即可。
- OpenCode **1.x**：需要 `npm i --prefix ~/.config/opencode opencode-skills-doctor`，再加一个一行本地插件文件（`export { SkillsDoctorPlugin } from "opencode-skills-doctor/v1"`）——因为 1.x 解析插件的机制不同，且 `@opencode-ai/plugin` 是可选 peer 依赖。
- 1.x 没有「插件注册 /skills-doctor 命令」的能力；`skills-doctor install` 会生成 markdown 命令文件来代替。

**安全性 / 行为**

- `fix` 默认**只处理项目内**；要动全局来源加 `--all`。归档文件进入 `.skills-doctor-archive/<时间戳>/`（可逆，是移动不是删除）。
- `fix` 只处理**被遮蔽**的定义，永远不改生效版本，也不会重写描述或正文。
- `fix --hide` 只加 `metadata.opencode/autoinvoke: false`，skill 仍可用 `@id` 加载。
- 遮蔽判定遵循 OpenCode 优先级：注册越后越优先；同序时 `SKILL.md` 目录形式优先。如与实际运行不一致，以实际运行为准。
- 它**不是安全沙箱**：只审计配置和文件，不限制 agent 能做什么。

**度量**

- 默认 `budget`（1200 tokens）是建议值，不是硬限制；用 `.skills-doctor.json` 或 `--budget` 调整。
- token 按词估算（短英文词 1 token，每个汉字 1 token，更长的词每多 4 个字符加 1）。用来比较，不是精确计费。
- `check` 不联网；要看 catalog 新版本用 `update --check-only`。
- 配置优先级假设：全局配置 < 项目配置 < `skills` 数组顺序。

## 常见问题（FAQ）

**我建的 skill 没出现。**
依次检查：有没有 `description`？是不是被 `opencode/autoinvoke: false` 或 `disable-model-invocation` 隐藏了？ID 是否按路径推导（目录形式取目录名，扁平 `.md` 取文件名）？是不是被别的来源遮蔽了？跑 `skills-doctor scan` 能看到每个 ID 实际生效的是哪份。

**`fix` 跑了但什么都没变。**
`fix` 只归档**被遮蔽**的重复定义，而且默认只处理项目内。先 `skills-doctor fix --dry-run` 看会做什么；要动全局加 `--all`。描述过长、正文过大属于内容问题，只报告、不自动改写。

**`check` 说预算超标，但用起来没感觉。**
token 是启发式估算，1200 是建议预算。可以用 `--budget` 或 `.skills-doctor.json` 调整；把它当相对比较，不是账单。

**`fix` 把我的文件挪到哪了？**
同一 skill 来源下的 `.skills-doctor-archive/<时间戳>/`，移回去即可恢复。

**会在后台自动更新 skill 吗？**
没有常驻进程。想同步时跑 `skills-doctor update`；只想看有没有新版本用 `--check-only`。

**支持 OpenCode 1.x 吗？**
支持。CLI 两条线都能用；`skills-doctor install` 会给 1.x 写本地插件入口并生成命令文件（1.x 没有插件注册命令的 API）。

**本地插件为什么还费 token？**
执行代码免费，但工具定义会进模型上下文。这也是保留 CLI 模式的原因：零上下文成本。

## Roadmap

- v0.6：CI 治理（baseline 只报新增问题、官方 GitHub Action）、内容层建议（哪些 skill 从未被使用）、catalog 签名校验
- 后续：V1/Claude skill 兼容迁移报告

## 开发与贡献

```powershell
npm test          # 58 个测试（node test/doctor.test.mjs）
npm run bench     # 100/500/1000 个 skill 的 lint 耗时
```

- CI 跑 ubuntu/macos/windows × Node 20/22/24；`prepublishOnly` 会在每次发布前重跑测试。
- 欢迎 issue 和 PR：行为改动请先开 issue 说明场景与期望输出，PR 里关联该 issue。
- 两条不变量：CLI 保持零依赖；输出保持中英双语（`--lang en|zh`）。
- 安全问题请看 [SECURITY.zh-CN.md](../SECURITY.zh-CN.md)，不要开公开 issue。
- 版本记录见 [CHANGELOG.md](../CHANGELOG.md)。

### 目录结构

| 路径 | 作用 |
|---|---|
| `src/audit.mjs` | 一次完整审计（CLI / 插件 / MCP 共用） |
| `src/discover.mjs` | 来源发现、优先级、JSONC 解析 |
| `src/lint.mjs` | 规则、token 预算、近似描述检测 |
| `src/fix.mjs` | 归档 / hide |
| `src/catalog.mjs` | 更新器、lockfile、重试、原子写入 |
| `src/managed.mjs` | lock 校验与 drift 检测 |
| `src/cli.mjs` | 命令分发与输出 |
| `src/i18n.mjs` | 中英文案 |
| `src/mcp.mjs` | MCP stdio server |
| `src/plugin.mjs` / `src/plugin-v1.mjs` | OpenCode 2.x / 1.x 入口 |
| `src/install.mjs` | 一键接入 OpenCode |

MIT
