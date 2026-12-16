# T3 Code 模型配置与界面样式调研报告

> 调研对象：T3 Code（本机安装 T3 Code (Beta) **0.1.16**，bundle id `com.t3tools.t3code`；对应开源仓库 `pingdotgg/t3code`，`main` 分支）
> 调研方式：**源码审阅**（`docs/user`、`docs/internals`、`apps/web`、`apps/server`、`packages/contracts`）+ **本机 T3 Code 0.1.16 环境接口/数据观测**（`http://127.0.0.1:3773/` 返回 200；T3 MCP 读取 environment / theme）
> 调研日期：2026-12-16
> 说明（局限）：当前会话环境 **computer use / 真机截屏不可用**（Browser 未附着、device 访问被关闭、`screencapture` 无屏幕录制权限、工具列表里没有 `safarid-mcp`）。因此本报告**没有真机截图**，界面结构、交互与样式均来自源码（文件路径 + 行号/符号）与本机 0.1.16 服务接口/数据；`main` 分支文档可能比 0.1.16 略新，涉及版本差异处会注明。

---

## 一、产品概览

| 项目 | 内容 |
| --- | --- |
| 产品定位 | 面向 coding agent 的多端控制台：统一管理本机/远程环境上的多种 Agent Provider、模型目录与对话界面 |
| 运行架构 | 客户端（Web / Desktop / Mobile）+ **环境（Environment / Server）**；Provider 的安装、登录、模型探测都在**环境所在机器**上完成（`docs/user/install.md:83-87`） |
| Provider 类型 | ① CLI Agent Provider：Codex、Claude Code、OpenCode、Kiro、Pi、Muse Code、fx、Antigravity；② **ACP Registry**（GitHub Copilot 等任意 ACP agent）；③ **Text generators**（OpenAI / Anthropic / OpenRouter / Custom OpenAI-compatible） |
| 模型配置模型 | **Driver（类型）→ Provider Instance（实例）→ Model Catalog（模型目录）→ Model Preferences（收藏/隐藏/排序）→ Model Selection（默认/项目/会话选择）** |
| 密钥模型 | 环境变量按实例保存，`sensitive` 变量单独存储且永不回传客户端；支持 1Password `SecretReference`（`op://…`）与 1Password CLI 验证；支持托管策略（managed policy）锁定 |
| 设置模型 | **设备级本地偏好**（Appearance、Confirmations 等）与**服务端设置**（按 Environment 保存）分离；继承链 `Project override → Environment setting → t3.json → Built-in default`（`docs/user/project-settings.md:3-12`） |
| 主题模型 | 6 个内置主题族（`t3-code` 默认 + `t3-chat` / `grove` / `ocean` / `ember` / `iris`）+ 自定义主题（可导入 T3/VS Code 主题、导出 JSON、Custom CSS、背景图）+ 环境主题（`~/.t3/userdata/themes/<id>.json`，CLI/Agent 可切换） |
| 本机观测 | `environment`: label `MacBook Pro`, serverVersion `0.1.16`, darwin/arm64；`theme`: `current: ""`（跟随默认），builtIn 6 个，published `[]`，themesDir `/Users/mac/.t3/userdata/themes` |

核心设计：**模型接入是“实例 + 能力声明”的，不是“驱动类型 + 全局密钥”的**。同一个 driver 可以派生多个 Provider Instance（不同账号 / API key / 自定义 endpoint），每个实例有独立的环境变量、登录态、启用状态、模型目录与偏好；模型目录强调**离线可用（manifest）+ 在线刷新**；凭据强调**敏感变量与引用分离、密钥永不进入同步数据与对话历史**。

---

## 二、界面总体结构

```
T3 Code 设置（Settings）
├── 左侧导航（w-60，`max-md` 变 w-14 图标轨道；搜索展开时浮层覆盖）
│   ├── 搜索框（placeholder "Search"，右侧 Kbd "/"；`Cmd/Ctrl+F` 或 `/` 聚焦）
│   ├── 分组（Preferences · 隐藏标题）
│   │   └── General / Appearance / Chat / Diffs / Keybindings / Voice / Snap Shot
│   ├── 分组 Agents
│   │   └── Providers / Tools(MCP) / Threads / Browser / Devices / Scheduled tasks
│   ├── 分组 Code
│   │   └── Projects / Source control & issues / Worktrees
│   ├── 分组 Connections
│   │   └── Connections(Environments) / Sharing & access / Secrets（按可用性动态显示）
│   └── 分组 More（隐藏标题）
│       └── Maintenance / Labs / About / Archive
├── 右侧内容区
│   ├── Breadcrumb（Settings › 当前分区）
│   ├── Scope 选择器（"Applying settings for …"：All environments / 单环境 / Project scope；Mixed 状态）
│   └── 分区内容（SettingsSection + SettingsGroup / SettingsRow）
│
├── Providers 页（主从布局，`@min-[48rem]/providers` 时 `grid-cols-[17rem_minmax(0,1fr)]`）
│   ├── 页头：标题 + "Add provider" (+) + "Refresh provider status / Checked x ago"
│   ├── 设备标签（可切换环境）
│   ├── 左列：Provider 实例列表（图标/强调色/状态点、显示名、driver、实例徽标）+ 底部 "Add provider"
│   └── 右列：选中实例详情（flat sections）
│       ├── Status / Display name（强调色 Picker + 输入框）/ Usage access
│       ├── Setup（安装进度 / 认证账户面板：Sign in / Copy link / Open browser / Paste code / Terminal / Credentials）
│       ├── Runtime（binary path、arguments、settings fields）
│       ├── Environment（环境变量列表：name + value/secret + Sensitive 开关 + 删除；只返回脱敏状态）
│       ├── Models（搜索过滤、Favorites / All / Hidden from picker 分组、星标、显示开关、上下移、Add custom model、CustomModelEditor）
│       └── 删除/重置确认弹窗 + toast 结果
│
├── Add provider 向导（WizardPopup size="wide"，步骤条）
│   ├── Step 1 Provider：featured 驱动单选卡 + "Show more"（ACP Registry 搜索 / Local ACP command / Enter manually）
│   ├── Step 2 Identity：Display name、Instance ID（字母数字 `-_`）、Accent color
│   └── Step 3 Config / Sign in：按 driver 展示配置字段或认证方式（如 Codex 账号登录 / API key）
│
├── Composer 模型选择器（Popover）
│   ├── 左轨（w-11，`bg-muted/30`）：Favorites ★ + 各 Provider 实例图标（选中右侧 3px 指示条，tooltip 显示不可用原因）
│   ├── 中列：搜索框 "Search models..." + 模型列表（Favorites / 按 subProvider 分组可折叠 / Show more/less；badge: new、custom 等）
│   └── 右列（docked）：Effort 列（reasoning 等级 radiogroup + 其他选项 + 底部 Fast/权限）
│
└── Appearance 页
    ├── Colors & themes：ModeSegment（System / Light / Dark 三列大卡）+ 主题卡网格（每卡可分别点选 light / dark 变体、Duplicate / Edit / Export / Remove）
    ├── 导入主题对话框（T3 JSON 或 VS Code 主题）
    ├── Theme Editor 浮动面板（背景/强调色 → 高级颜色角色过滤、Inspect 取色、CSS 编辑器、合并 light/dark）
    └── Interface：Contrast、Glass opacity、Chat width、HTML preview width、Effort display（Word/Bars）、Math、Panel animation duration、Environment identification、Composer context
```

---

## 三、模型接入与配置（对应问题 1）

### 3.1 抽象模型：Driver → Instance → Model

**契约（`packages/contracts/src/providerInstance.ts`）**

```ts
ProviderInstanceConfig = {
  driver: ProviderDriverKind,          // "codex" | "claude" | "opencode" | "acpRegistry" | ...
  displayName?: string,                // 实例显示名（同 driver 多实例区分）
  accentColor?: string,                // 选择器/卡片上的自定义强调色
  environment?: Array<{                // 每实例独立环境变量
    name: string,
    value: string | SecretReference,   // 明文值或密钥引用
    sensitive: boolean,                // 敏感值单独存储、永不回传
    valueRedacted?: boolean
  }>,
  enabled?: boolean,
  usageAccess?: "allowed" | "denied",
  config?: unknown                     // driver 自己解码的配置（向后兼容原样 round-trip）
}
```

- 默认实例 id 就是 driver kind：`defaultInstanceIdForDriver(driver)`（`providerInstance.ts:129-130`）。
- 实例变更协议为 `create / upsert / remove`（`providerInstance.ts:92-114`），服务端按 **instanceId** 路由状态与凭据，不按 driver kind 共享（`docs/internals/03_providers.md`）。
- 存储的变量格式把 `secret` 引用编码在空 `value` 旁，老版本客户端仍能解码（`providerInstance.ts:46-82`）。
- 凭据存储按 `${driver.length}:${driver}${bindingId}` 哈希成 key 存进服务端 secret store（`apps/server/src/provider/ProviderCredentialStore.ts:6-23`），绑定关系不会逃逸为任意文件名。

**“无缝接入”的关键**：每种外部系统只需写一个 driver / adapter，声明它**如何安装、如何登录、有哪些模型、模型有哪些选项**；上层 UI（实例卡片、模型选择器、设置继承、权限）全部复用同一套契约。

### 3.2 安装与认证：三种方法、四种交互、统一状态机

`packages/contracts/src/providerSetup.ts`：

| 维度 | 取值 | 含义 |
| --- | --- | --- |
| 认证方法 `ProviderAuthMethod.type` | `agent` / `terminal` / `credentials` | 由 agent 内置流程认证 / 在终端里跑 CLI 登录 / 表单填凭据（API key） |
| 交互 `ProviderAuthInteraction.type` | `browser`（`callbackKind: url \| code`）/ `deviceCode` / `terminal` / `credentials` | 打开浏览器回调或粘贴 code / 设备码 / 内嵌终端 / 凭据表单 |
| 认证状态 `ProviderAuthState` | `idle → starting → waiting → verifying → succeeded / failed / cancelled` | UI 的 `ProviderAuthenticationSection` 按状态渲染文案与按钮（Sign in / Retry / Cancel / Sign out / Change account） |
| 安装状态 `ProviderSetupState` | `downloading → extracting → verifying → succeeded / failed / cancelled` | 由 server 托管下载安装，UI 显示进度/失败原因 |
| 凭据归属 `owner` | `provider`（CLI 自己登录，T3 只检测）/ `t3`（T3 保存 API key） | 决定 Sign out 是否删除 T3 侧凭据 |

**CLI 登录复用**（`docs/user/install.md:83-102`、`providers-claude.md`、`providers-codex.md`、`providers-opencode.md`）：

- Codex：`codex login` 或 ChatGPT 账号 OAuth（"Connect a ChatGPT account instead" / "Use existing CLI"）；多账号用 `CODEX_HOME` + shadow home。
- Claude Code：`claude auth login`；多账号/隔离配置用独立 `CLAUDE_CONFIG_DIR`；API key/endpoint 放实例 Environment 变量；OpenRouter / 本地 router 写法：`ANTHROPIC_BASE_URL=https://openrouter.ai/api`、`ANTHROPIC_AUTH_TOKEN`（标 Sensitive）、`ANTHROPIC_API_KEY` 显式留空。
- OpenCode：默认 T3 管理本地 OpenCode server；也可填**外部 Server URL + password**；读取 `opencode.json` 与项目级 models；面板有 Refresh provider status。
- ACP Registry：从官方 ACP Registry 或 "Local ACP command" 添加任意 agent；安装到 `<t3-home>/tools/<agent-id>/<version>/`；模型与选项由 agent 上报，可再叠 Custom models；支持原生 session 导入与权限模式。
- 安装位置/Binary path：CLI 不在 server `PATH` 时在 provider 设置里填 Binary path；版本过旧可点 Update now（支持 Homebrew、mise、npm/pnpm/Yarn/Bun/Volta/Vite+ 或 CLI 自带 updater，`install.md:100-102`）。
- 探针超时：每种 provider 有环境变量可调（如 `T3CODE_ACP_REGISTRY_PROBE_TIMEOUT_MS`，`install.md:104-123`）。

### 3.3 凭据与密钥：敏感变量 / SecretReference / 安全输入

| 机制 | 实现 | 对“无缝接入”的价值 |
| --- | --- | --- |
| `sensitive` 环境变量 | 值单独存 secret store，API/客户端只拿到 `valueRedacted` 与是否已设置；输入框 placeholder "Stored secret, enter a new value to replace"；`ProviderInstanceCard.tsx:592-666` | 密钥不随设置同步、不出现在日志/导出/远端拉取里 |
| `SecretReference` | `{ provider: SecretProviderId, reference: string }`（`packages/contracts/src/secretReference.ts:10-24`）；`SettingsSecretValue = TrimmedString \| SecretReference`，schema 标注 `settingsSecret` / `settingsSecretReference`（`settingsSecretValue.ts:14-33`）；解析失败抛 `SettingsSecretUnresolvedError` | 直接复用外部系统（1Password）里的密钥配置：保存的只是 `op://vault/item/field`，读取时按需解析 |
| Secrets 设置 | Settings → Secrets → Add provider（每环境配置）；填名称 + 1Password account 简写/登录地址/ID；字段旁有 Value / Secret provider 切换与即时校验按钮；移除 secret provider 会清掉 T3 里的引用字段但不动 1Password（`docs/user/secrets.md`） | 用户不必把已有密钥搬家，引用现有 1Password 条目即可 |
| 安全输入框 `SecretInput` | 不用 `type=password`（避免浏览器/密码管理器误存为站点密码），用 CSS `text-security: disc` 遮罩 + `autocomplete=off` + `data-1p-ignore` 等（`SecretInput.tsx:15-56`） | 音频/录屏或 DOM 检查也不直接暴露明文；同时不干扰外部密码管理器 |
| Agent 请求密钥 | `request_secret` 在对话中显示私有卡片，值不进对话历史；工具调用直接注入，shell 用临时文件 ~24h（`docs/user/secrets.md`） | 运行时一次性凭据与静态配置分离 |
| 托管策略 | 环境变量名可被管理员锁定（`environmentNames` / `wholeEnvironment`），只读并显示组织说明（`SettingInheritance.tsx` / `ProviderSettingsPanel`） | 企业环境可统一下发端点与 key 名 |

### 3.4 多实例 / 多账号 / 自定义端点

- 官方说明：**Multiple instances** = 为不同账号、API key、自定义 endpoint 增加额外 Provider Instance，并把 secret env vars 标为 sensitive（`docs/user/install.md:102`）。
- 实例卡片可编辑：**Display name + Accent color + Usage access + Environment 变量 + 模型偏好**；同一 driver 的多个实例在模型选择器左轨用不同图标/徽标/强调色区分（`shouldShowInstanceBadge`，`ProviderInstanceCard.tsx:1440-1487`，`ProviderSettingsPanel.tsx:1040-1160`）。
- 项目级覆盖：`ProjectSettingsOverrides.providerInstances[instanceId].enabled` 可按项目启用/禁用某实例（`packages/contracts/src/settings.ts:1328-1332`；`ProviderSettingsPanel.tsx:1004-1030` 显示 "Overridden for this project" 入口）。
- 实例支持启停开关；删除默认实例外的实例有二次确认 + toast；重置默认实例到默认值也有确认（`ProviderSettingsPanel.tsx:902-966`）。

### 3.5 模型目录：离线 manifest + 在线刷新 + 自定义模型

- `docs/internals/03_providers.md`：模型清单（`model-manifest.json`）用于**离线启动**，运行中可**远端更新**并带 `updatedAt`；provider 包按 `packages/provider-*` 拆分。
- 服务端上报模型（`ServerProviderModel`：slug/name/isCustom/capabilities/optionDescriptors 等）；Provider 返回的模型可带选项描述符（如 reasoning effort 的 select/boolean 与 choices），模型选择器的 Effort 列直接由这些描述符生成（`ComposerModelEffort.tsx:65-140, 276-358, 547-581`）。
- **Custom models**：
  - 快捷入口：Provider → Models → "Add custom model"，输入 model slug 即加入 `customModels`（`ProviderModelsSection.tsx:486-530`），校验内置重复、slug 规范化、长度上限。
  - 高级编辑器 `CustomModelEditor`（`CustomModelEditor.tsx`）：支持从已有内置模型的 capabilities "Start from" 预设；逐个定义 option descriptor（id、label、type `select`/`boolean`、choices: value/label/default、preset 选择），校验后保存为 `CustomModelDefinition`。
  - 服务端 `userdata/settings.json` 里也可写 `customModels: [{ slug, name, capabilities }]` 给内置模型改名/覆盖（`docs/user/composer.md:58-73`）。
  - Antigravity 例外：使用账号目录，不支持自定义模型（`ProviderModelsSection.tsx:176, 400`）。
- **模型偏好**（`packages/contracts/src/settings.ts:386-399, 547`，`ProviderModelsSection.tsx`）：
  - `favorites: Array<{ provider: InstanceId, model: slug }>`（跨实例收藏）
  - `providerModelPreferences[instanceId] = { hiddenModels: string[], modelOrder: string[] }`
  - 保存在**所选 Environment 上并共享给所有已连接设备**（`ProviderSettingsPanel.tsx:1585-1591` 文案）。
  - UI 分组：`Favorites` / `All` / `Hidden from picker`；>8 个模型才显示 "Filter models"；每行有收藏星、显示开关、上移/下移、编辑/删除（自定义）；顶部 "Enable all / Disable all" 与计数摘要（`ProviderModelsSection.tsx:340-440, 531-740`）。
- 内置模型被隐藏后仍可作为收藏保留行，避免“收藏无法清除”（`ProviderModelsSection.tsx:160-170` 处理 provider 不再上报的收藏 slug）。

### 3.6 默认模型、用途模型与作用域

- `ModelSelection` 类设置：`defaultModelSelection`（新线程默认）、`textGenerationModelSelection`（标题/分支名/提交信息/PR 描述/转写清理）、`sourceControlWriterModelSelection`、`reviewGuideModelSelection` 等（`packages/contracts/src/settings.ts:1262-1274, 1302-1314`）。
- **记住上次选择**：新线程默认记住上次的 provider/model/options；项目配置的模型覆盖该记忆；未设置 reasoning level / service tier 时用 provider 默认（`docs/user/composer.md:60`）。
- **继承**：`defaultModelSelection`、`textGenerationModelSelection` 等属于 `PROJECT_SCOPED_SERVER_SETTING_KEYS`，可被项目覆盖（`settings.ts:1258-1296`）；覆盖遵循 `Project override → Environment setting → t3.json → Built-in default`。
- **Text generators**：Settings → Providers → Text generators → Add generator，支持 OpenAI / Anthropic / OpenRouter / Custom (OpenAI-compatible base URL 如 Ollama/LM Studio)；每个 model picker 旁有 **Test** 验证 key、**Show models** 刷新目录；禁用/移除回退到环境默认（`docs/user/text-generation.md`）。
- 每个 provider 实例可配置 `usageAccess`（允许 T3 读取本机 usage 文件/登录态，UI 有说明 "Usage access"；`ProviderInstanceCard.tsx:1475-1488`）。

### 3.7 模型选择器（Composer）交互

- **左轨** `ModelPickerSidebar`（`ModelPickerSidebar.tsx:24-140`）：w-11、`bg-muted/30`、纵向 Toolbar；顶部 Favorites ★，其下每个 Provider Instance 一个 `ProviderInstanceIcon` + accent color + 多实例徽标；选中项右侧 3px 圆角指示条带 200ms ease-out 过渡；hover/focus 显示 Tooltip（不可用时给出具体原因："Disabled in settings." / "Unavailable. …" / "Limited. …" / "Not ready. …"）；右键 `ArrowRight` 跳到搜索框；密集中折叠。
- **搜索与列表** `ModelPickerContent`（`ModelPickerContent.tsx:155-156, 442, 648-850, 1055-1164`）：
  - `ComboboxSearchInput` placeholder "Search models..."；搜索时隐藏左轨，结果用 `rankModelPickerSearch` 排序；支持方向键、Enter、Esc、Backspace 返回，搜索结果与左轨选中保持同步。
  - 非搜索时：Favorites 平铺；某实例按 subProvider 分组（可折叠标题 `groupModelsBySubProvider`）；legacy 模型折叠在 "Show more / Show less" 后。
  - 列表行 `ModelListRow`：Provider 图标 + 模型显示名 + slug/副标题 + badge（如 `new`）+ 收藏星（Favorites 内仅 hover 显示）+ 选中对勾 + 快捷键 Kbd；支持 `MODEL_PICKER_JUMP_KEYBINDING_COMMANDS` 数字/字母直跳 provider（`ModelPickerContent.tsx:558-566, 906-940`）。
  - 可搜索项目级模型；空态/未安装/未认证时给出 "Set up <provider>" / "Open provider setup" / "Provider settings" 入口（`ModelPickerContent.tsx:244-268`）。
- **Effort 列** `ComposerModelEffort`（`ComposerModelEffort.tsx`）：
  - 由选中模型的选项描述符生成：reasoning 等级用 radiogroup，行带 `data-effort-row`、`data-effort-level`，可按字符键快速选；其余 select/boolean 选项继续列出；无选项时显示 "No effort levels"。
  - 底部固定 Speed（Fast/Standard 等）与 Permissions（当前权限模式）行。
  - 触发器显示模型名后的 effort 文案或 bars（Appearance 的 "Effort display: Word / Bars" 控制，`AppearanceSettingsPanel.tsx:350-380`）。

### 3.8 “如何无缝接入其他系统配置好的模型”清单

| 已有配置形态 | T3 Code 的接入方式 | 用户需要做的 |
| --- | --- | --- |
| 本机已登录的 CLI（Codex / Claude Code / OpenCode / Kiro / Pi / Muse / fx） | 直接检测并复用 CLI 登录态；安装/登录都在环境机器上；多账号用 shadow home / 独立 config dir | 在 Providers 里启用/添加实例；必要时选 "Use existing CLI" |
| 终端里的 API key / 自定义 endpoint | 新建/编辑 Provider Instance，在 Environment 里加变量（API key 标 Sensitive）；或直接改已有 CLI 的 env（如 `ANTHROPIC_BASE_URL`） | 填变量名/值，勾 Sensitive |
| 1Password 中的密钥 | Settings → Secrets 添加 1Password provider；任意凭据字段切到 secret reference 并粘 `op://vault/item/field`，可点校验 | 先安装并登录 `op` CLI；添加 provider |
| OpenAI 兼容服务 / 本地模型（Ollama、LM Studio 等） | 作为 Text generator 选 Custom 填 base URL；或写一个 provider driver / ACP agent | 填 URL，Test / Show models |
| 外部 OpenCode server | 填外部 Server URL + password，T3 作为客户端接管其模型与配置 | 填地址与密码 |
| 任意 ACP agent | Add provider → Show more → 搜 ACP Registry 或填 Local ACP command | 选/装 agent，按提示 Sign in（browser/terminal/API key） |
| 项目级固定模型/脚本 | 项目覆盖 `defaultModelSelection` 等，或 `t3.json` 声明项目配置；继承链可在设置里查看 | 在 Project scope 里设一次 |
| 服务端文件里批量定制模型 | `userdata/settings.json` 的 `providerInstances` / `customModels`（如给内置模型改名） | 写 JSON 并重启 / 刷新 |
| Agent 运行时需要的一次性密钥 | `request_secret` 私有卡片，不进对话历史 | 卡片里填值或选 1Password 引用 |

---

## 四、界面与样式体系（对应问题 2）

### 4.1 设计 Token 分层（`apps/web/src/index.css`）

T3 采用 **Tailwind CSS v4**（`@import "tailwindcss"`、`@theme` / `@theme inline`）+ CSS 变量三层结构：

1. **基础尺度/字体/圆角**：`--radius: 0.5rem`；`@theme` 定义 `--font-sans` / `--font-mono`；Tiny-Todo 可对照自己的 `--radius-xs…2xl`。
2. **语义 token（`:root` 浅色 / `.dark` 深色，`index.css:1258-1340`）**：
   - 表面/文字：`--background`、`--foreground`、`--card`、`--card-foreground`、`--popover`、`--popover-foreground`、`--muted`、`--muted-foreground`、`--border`、`--input`、`--ring`
   - 行动/状态：`--primary`、`--secondary`、`--accent`、`--destructive`、`--error(-foreground/-surface)`、`--warning(-foreground/-surface)`、`--success(-foreground)`、`--info-foreground`、`--update(-foreground/-surface)`
   - 应用外壳：`--app-chrome-background`、`--toolbar-*`、`--sidebar`、`--sidebar-foreground`、`--sidebar-muted-foreground`、`--sidebar-control-surface`、`--sidebar-row-hover/active/selected`、`--sidebar-border`
   - 对话/代码/终端：`--message-surface/-foreground`、`--message-action*`、`--code-background/-foreground`、`--terminal-background/-foreground/-cursor/-selection-background`
   - 默认浅色为 zinc + white 层级（sidebar：zinc-50 导航、zinc-25 hover、white 选中/抬起）；深色背景 `#000`、前景 `#f1f3f7`、边框 `rgb(255 255 255 / 8%)`、输入 `18%`（`index.css:1385-1420`）。
   - 另有 `surface-grain` 工具类（`background-image: var(--surface-grain)` 叠加在 chrome 表面、可调粒度）；`no-transitions` 在主题切换时批量关掉 transition/animation（`index.css:1240-1256`）。
3. **主题映射层（`index.css:1432-1550`）**：`html[data-theme-id]:not([data-theme-id=""])` 把 `--app-theme-*`（canvas / chrome / toolbar / surface / surface-raised / surface-overlay / text / text-muted / border / input / focus / accent / message-action / secondary / muted / error / warning / update / sidebar-* / code-* / terminal-*）映射回语义 token。**自定义主题不需要重写组件样式，只换一组角色色**。

**CSS 安全**（`apps/web/src/themeCss.ts`）：主题 CSS 来自导入文件与 agent，因此浏览器先解析再检查；禁止外部资源加载（`@import`、`image-set()`、非 `data:`/`#id` 的 `url()`），只接受声明的属性块与 `@keyframes`；主题应用时抑制 transition，token 探测类名（`data-theme-token-probe`）也禁过渡。

### 4.2 主题系统

- **内置主题族**（`packages/shared/src/themePalettes.ts:1-30, 246-920`）：`t3-code`（标准浅/深）、`t3-chat`、`grove`、`ocean`、`ember`、`iris`（后 5 个各带 light + dark 两套 `ThemeColors`）；保留 id 防止自定义主题抢占（`RESERVED_THEME_IDS`）。本机 `t3_theme_read` 观测一致：`builtIn: ["t3-code","t3-chat","grove","ocean","ember","iris"]`。
- **约 61 个颜色角色** `THEME_COLOR_ROLES`（`themePalettes.ts:30-99`）：canvas / chrome / toolbar(含 foreground/border/control/hover) / surface(含 raised/overlay) / text / textMuted / border / input / focus / accent / accentForeground / secondary / muted / placeholder / secondaryLabel / iconMuted / error / warning / update / accentSurface / message* / code* / searchMatch* / sidebar* / terminal*；另有语法高亮 `ThemeSyntax` 与 VS Code 主题导入时的映射。
- **外观模式与配对**（`docs/user/appearance.md:5-10`，`ThemeSettings.tsx`）：
  - System / Light / Dark 三卡分段；主题卡可**分别给 light 与 dark 指定不同主题**。
  - 全局快捷键：`Cmd+Option+A`（Win/Linux `Ctrl+Alt+A`）打开主题选择器；`Cmd+Option+Shift+A` 循环 System/Light/Dark；命令面板有 "Change theme" / "Change appearance"。
- **主题库与编辑器**（`ThemeSettings.tsx`、`ThemeEditorPanel.tsx`）：
  - 分组展示 built-in / maintainer / environment / custom；每卡操作 Duplicate theme、Edit、Export theme file、Remove。
  - Create theme：名称、Light/Dark、颜色角色过滤、基础（Background / Accent）与 Advanced 切换、**Inspect 从应用界面取色**（`Select an element · Esc to cancel`）、合并同名主题的 light/dark palette、Custom CSS 编辑器。
  - 导入 `ThemeImportDialog`：支持 T3 Code 主题 JSON 或 VS Code 主题（导入后也成为可选择主题，可选成为当前 light/dark）。
- **环境主题**（`docs/user/appearance.md:46-89`）：主题 JSON 存 `~/.t3/userdata/themes/<id>.json`（`THEME_FILE_VERSION = 1`，minimal palette `{name, appearance, canvas, accent, colors, css}`）；CLI `t3 theme show / set <id> / clear`；桌面/网页客户端可订阅 published 主题，Duplicate 后得到独立可编辑副本；背景图 JPEG/PNG/WebP ≤16MB 与 JSON 同名放同目录，在 CSS 里用 `var(--theme-background-image)` 引用。
- **Agent 可改样式**（`docs/user/appearance.md:44-46`）：同机 Full access 的 agent 可通过 `t3_theme` 工具发布环境主题并切换客户端（本次观测到 T3 MCP 提供 `t3_theme_read` / `t3_theme_set`）；无法撤销时用 `t3 theme set t3-chat` 或快捷键回退。

### 4.3 Appearance 设置面板项（`AppearanceSettingsPanel.tsx`）

| 分区/行 | 内容 | 实现细节 |
| --- | --- | --- |
| Colors & themes | Mode 分段 + 主题卡库 + 导入/创建/编辑 | 页首 `SettingsSection variant="plain" hideTitle`，视觉上直接是卡片网格 |
| Interface · Contrast | 调整颜色与边框对比度滑杆，可 Reset | `aria-label="Contrast"`，reset 按钮 |
| Glass opacity | 菜单/对话框/Composer 更实或更透 | 滑杆 + Reset |
| Chat width | 大屏下消息与 Composer 最大宽度 | Select：Comfortable (default) 等 |
| HTML preview width | 预览可比消息更宽（消息仍居中） | Select：Match chat (default) 等 |
| Effort display | reasoning effort 显示为词（如 High）或 bars | Select：Word (default) / Bars |
| Math rendering | 消息与 Markdown 预览中排版 LaTeX（`$x^2$`、`\[x^2\]`），Composer 保持 TeX 源码可编辑 | Switch + Reset |
| Panel animation duration | 面板开关动画时长（文档：0–400 ms，OS reduced motion 时禁用） | 滑杆 |
| Environment identification | Dev/Nightly 环境标识方式；仅内置主题显示 artwork | Select + Reset |
| Keep composer context visible | 线程开始后分支/worktree 控件保持在 Composer 下方 | Switch |

文档还记录：**Appearance 设置按设备/浏览器保存**（`docs/user/appearance.md:3`），不同于存放在环境上的服务端设置。

### 4.4 设置界面布局与样式语法（`settingsLayout.tsx`、`SettingsGroup.tsx`、`SettingsSidebarNav.tsx`）

- **分区结构**：`SettingsSection` = `h2`（`text-base font-semibold`）+ 可选 `description`（`text-xs text-muted-foreground`）+ 右侧 `headerAction`；默认 `variant="grouped"` 用 `SettingsGroup`（`rounded-xl border border-border/60 bg-card/40 shadow-xs/5`），行间 `divide` 用 `border-border/50`；`variant="plain"` 为无边框间距列表（Provider 详情内用 flat sections，`index.css:1416-1423` 去掉嵌套卡片）。
- **设置行**：`SettingsRow` 用容器查询 `@min-[32rem]/settings-row` 在窄容器堆叠、宽容器两栏 `grid-cols-[minmax(0,1fr)_auto]`；包含 title、description、status、resetAction、project override 提示、control；可 `devicePreference` / `serverScoped` / `settingKeys` 等元数据驱动作用域行为。
- **提示块**：`SettingsUnavailableGroup` 警告条（info icon + 淡化的子内容 `opacity-64`）；`ManagedNotice` 显示托管锁定原因；搜索目标命中时 `settings-search-target-pulse` 动画。
- **侧栏**：`w-60 shrink-0 border-e bg-sidebar text-sidebar-foreground max-md:w-14`；搜索框 `h-8 rounded-md px-2` + `SearchIcon` + `SidebarInput` + `Kbd "/"`；下方分组标题 + 图标导航项；`<md` 折叠为图标轨道，搜索时绝对定位铺满；`Esc` 清空/收拢；搜索态是 `combobox` + `listbox` 语义，↑↓ Enter 选择并预取目标分区。
- **全局设置搜索索引**（`settingsSearch.ts`）：每项含 `id / targetId / title / to / scope / searchTerms / secondary`；标题与搜索词覆盖同义词（如 "api key", "token", "sign in"），默认模型/回退模型/Storage/Worktree 等都能被搜到；结果按 section 跳转并高亮。
- **Provider 主从布局**（`ProviderSettingsPanel.tsx:1040-1160`）：
  - `SettingsGroup` 外层 `overflow-hidden` + `@min-[48rem]/providers:grid @min-[48rem]/providers:grid-cols-[17rem_minmax(0,1fr)]`，高度有上限保证两侧各自滚动（`chainVerticalScroll`）。
  - 左列 `bg-muted/10` + `divide-y divide-border/50`；实例行包含状态指示、图标/强调色、名称、driver 与默认/实例徽标；底部 "+ Add provider" ghost row。
  - 右列 `data-provider-detail`，内部 sections 垂直 `space-y-6 py-4`；详情标题 `SettingsSection title={displayName} icon=... headerAction=Reset`。
  - Environment 变量用紧凑行：名称 + 值（SecretInput/引用选择器）+ Sensitive 开关 + 删除；说明文案："Sensitive values are stored separately and never returned to the app. Enter a new value to rename a saved one or make it plain text."（`ProviderInstanceCard.tsx:592-666`）。
- **强调色选择器** `ProviderAccentColorPicker`：Popover 内 HSV 色相条 + 饱和度/明度平面 + Hex 输入 + 预设色块；默认 fallback `#2563eb`；用于实例图标/选中指示（`ProviderAccentColorPicker.tsx:12-24`）。
- **状态与反馈**：添加/删除/重置均用 `stackedThreadToast`（toast 叠放）+ 确认对话框；失败时 toast 带原因（权限不足 / 设置更新失败 / 托管文件清理失败）；加载/刷新用旋转图标 `RefreshIcon refreshing` + `aria-busy`；相对时间 "Checked x ago"。

### 4.5 动效与响应式

- 动效克制：常见 `transition-colors`、200ms ease-out 等；侧栏指示条 `transition-[top] duration-200 ease-out motion-reduce:transition-none`。
- 全局尊重 reduced motion（多处 `motion-reduce:*`、文档注明 OS reduced motion 时禁用面板动画）。
- 主题切换瞬间用 `.no-transitions` / token probe 禁止过渡，避免颜色闪烁。
- 关键帧集中在 `index.css`：`skeleton`、`status-pulse`、`step-in`、`step-ping`、`check-draw`、`live-tool-shine`、`minimap-wave`、`settings-search-target-pulse`、`sidebar-drag-label-reveal` 等（`index.css:314-387, 644-721, 1062, 2693-2773`）。
- 响应式：设置侧栏 `<md` 图标轨道；Provider 主从用容器查询 `@min-[48rem]/providers` 而非视口断点；设置行 `@min-[32rem]/settings-row`；列表/详情各自 `ScrollArea` + 滚动渐隐；移动端 Composer 使用 `::view-transition-*`（`index.css:42-53`）。

### 4.6 视觉气质总结

- **低饱和中性底 + 单一强调色**：浅色 zinc-25/white/zinc-900 文字，深色纯黑底 + 8% 白边框；强调色只用于选中、主按钮、focus ring、指示条。
- **安静层级**：`bg-card/40` 的卡片几乎与背景融为一体，靠 `border-border/60` 和 `divide` 区分；hover 用 `bg-muted/25`；不堆阴影。
- **信息密度高但克制**：设置行首选右对齐控制；次要说明统一 `text-xs text-muted-foreground`；行内状态用 pill/Badge；危险操作用确认对话框而非常驻红字。
- **键盘优先**：设置搜索 `/`、`Cmd/Ctrl+F`、↑↓ Enter、Esc；模型选择器数字直跳、← → 切换列、字符选 effort；Kbd 提示随处可见。

---

## 五、配置菜单信息架构（对应问题 3）

### 5.1 设置导航（`SettingsSidebarNav.tsx:134-160`，`settingsSearch.ts:136-205`）

| 组 | 是否显示标题 | 路径（导航标签） |
| --- | --- | --- |
| Preferences | 隐藏（仅靠间距分隔） | General、Appearance、Chat、Diffs、Keybindings、Voice、Snap Shot |
| Agents | 显示 | Providers、Tools（MCP）、Threads、Browser、Devices、Scheduled tasks |
| Code | 显示 | Projects、Source control & issues、Worktrees |
| Connections | 显示 | Environments（`/settings/connections`）、Sharing & access、Secrets |
| More | 隐藏 | Maintenance、Labs、About、Archive |

- **按可用性动态隐藏**：`settingsNavGroups(hasSecretProvidersEnvironment, hasMcpGatewayEnvironment)` 预先计算 4 种组合，隐藏 `/settings/secrets` 与 `/settings/tools`（`settingsSearch.ts:177-205`）。
- **搜索**：`/` 或 `Cmd/Ctrl+F` 聚焦；结果列表替换导航，项含标题 + 所属分区（`secondary`），点击/Enter 跳到 `to#targetId` 并高亮；↑↓ 循环且预取分区；词匹配来自 `searchTerms`（同义词/快捷键/主题关键词）。窄屏下搜索自动清空或展开浮层。
- **详情页归属**：`/settings/diagnostics` 高亮父级 `/settings/maintenance`，`/settings/open-source-licenses` 高亮 `/settings/about`（`SettingsSidebarNav.tsx:131-134`）。
- **页内结构**：顶部 Breadcrumb（`Settings › 当前分区`）；scope 选择器（`SettingsScopeNotice`）支持 All environments / 单环境 / Project scope；server 设置行可点 **layers 图标**打开继承链 Popover（`SettingInheritance.tsx`）查看各层值、跳转到覆盖它的项目、Reset all；被覆盖时显示 "Overridden for this project" chip。

### 5.2 Providers 页菜单/分区（`ProviderSettingsPanel.tsx`）

1. **页头**：`titleAction` "+" Add provider（仅当 session 有 `providers:manage` 权限）；`headerAction` Refresh（"Refresh provider status" / "Checked x ago"）+ ProviderUpdatesAction。
2. **设备标签**（多环境时切换目标 environment）。
3. **只读提示**：`Limited permissions` 行："This session can view … providers but can't change their settings."
4. **主从列表**（见 4.4）；空态 "No providers configured."；失效实例 "This provider instance is no longer available on this device."
5. **实例详情 sections**：
   - `Status`：状态点/文本/最后检查时间/版本 advisories（Incompatible / Unsupported / Limited support）、Update now / Reinstall 按钮、手动复制更新命令。
   - `Display name`：强调色 Picker + 文本输入（placeholder 为 driver label / "Instance label"）。
   - `Usage access`（仅支持的 driver）：开关 + 读取来源说明。
   - `Setup`：安装/认证区域（按 driver：ProviderSetupSection 或 ProviderAuthenticationSection；账户邮箱可切换显示/隐藏；Sign-in method Select "Provider default"；Open browser / Copy sign-in link / Open docs / Cancel / Change account / Retry / Sign in / Sign out(确认中断共享登录的线程) / 终端登录内嵌 iframe 或 credentials 表单 / Paste the code）。
   - `Runtime`：driver 定制字段（如 binary path、arguments 列表 add/remove、settings fields）；Codex managed runtime 折叠为 `FoldedSettingsSection`。
   - `Environment`：通用环境变量列表（`ProviderEnvironmentSection`）与 driver 字段；Sensitive 开关/引用；被托管锁定时的 `ManagedNotice` 和淡显。
   - `Models`：说明 "Model preferences and custom models are saved on the selected environment and shared across connected devices." + `ProviderModelsSection`。
   - `Advanced`（页面底部）：自动更新 provider CLIs 开关 + 说明（仅在无 agent 工作时更新；pinned/手动安装不动）；provider 健康检查间隔（0 关闭，自定义值在 Maintenance 里显示为 Advanced）+ reset。
   - `Text generators`：添加/测试/显示模型（见 3.6）。
   - `UsageProviderSettings`：额度来源配置。
6. **操作反馈**：删除实例二次确认（"Remove the … provider instance?"）→ toast（失败给出权限/旧版本/托管清理失败原因）；Reset 确认（会一并关闭时提示 "It will also be turned off."）；添加成功 toast + 自动选中新实例。

### 5.3 “添加 Provider”向导（`AddProviderInstanceDialog.tsx`、`.logic.ts`、`ProviderWizardAuthenticationStep.tsx`）

- 步骤常量（`AddProviderInstanceDialog.logic.ts:9-23`）：
  - 普通 driver：`Provider → Identity → Config`
  - ACP Registry：`Provider → Identity → Sign in`
  - Local ACP：`Provider → Identity`
- Step 1 Provider：featured 驱动以单选卡展示（带 badge，如 Featured / New），受托管策略限制的 driver 完全不出现；"More providers" 折叠展开后可选 "Connect a ChatGPT account instead"、"Or choose from ACP Registry"（带 "Search registry" 搜索框 + Docs / Source 链接）、"Local ACP command"、"Enter manually"。
- Step 2 Identity：Display name（"Shown in the provider list."，placeholder "e.g. Work"）、Instance ID（"Letters, digits, '-', or '_'."）、Accent color（"Optional marker shown in the picker."）。
- Step 3 Config/Sign in：无必填配置时提示 "This driver has no required configuration. You can add the instance now."；否则渲染配置表单或认证步骤；底部按钮 Cancel/Back、Configure manually、Sign in to Codex、Next / Add instance（Adding... 状态）。
- 校验：实例 ID 错误会阻断进入下一步（`resolveWizardNavigation` 返回 `blocked` + error）；失败 toast "Could not add provider instance"。

### 5.4 设置项的通用模式（可迁移到 Tiny-Todo）

| T3 Code 模式 | 具体表现 | 解决的问题 |
| --- | --- | --- |
| 作用域前置 | 分区/行标注 device vs server；顶部 "Applying settings for…" | 用户知道改动会影响哪台设备/哪个项目 |
| 继承链可视化 | layers 图标 → 各层值、当前生效层带 check、可跳转覆盖项目、Reset all | 配了不生效时能定位到“谁覆盖了它” |
| 统一搜索入口 | 每设置项注册 title + searchTerms + scope，侧栏搜索直达并高亮 | 设置项变多后仍找得到 |
| 渐进披露 | Advanced 折叠、FoldedSettingsSection、More providers 折叠、自定义模型高级编辑器从简化表单打开 | 默认界面干净，复杂需求可展开 |
| 状态机驱动 UI | 安装/认证/连接/探测均有 idle/starting/waiting/verifying/succeeded/failed 文案与重试 | 用户知道现在在等什么、失败该点什么 |
| 权限/策略提示 | read-only 行、ManagedNotice、被锁字段淡显 + 原因 | 多人/托管环境不误导 |
| 危险操作确认 | 删除实例、Sign out、Reset、移除主题均有确认与 toast | 可恢复、可解释 |

---

## 六、源码依据与局限

| 主题 | 依据文件（仓库相对路径） |
| --- | --- |
| Provider 接入与多实例 | `docs/user/install.md:83-123`、`packages/contracts/src/providerInstance.ts:1-130`、`docs/internals/03_providers.md`、`docs/user/providers-claude.md`、`docs/user/providers-codex.md`、`docs/user/providers-opencode.md`、`docs/user/providers-acp.md` |
| 认证/安装状态机 | `packages/contracts/src/providerSetup.ts:12-230`、`apps/web/src/components/settings/ProviderSetupSection.tsx`、`ProviderAuthenticationSection.tsx:36-547` |
| 密钥与引用 | `packages/contracts/src/secretReference.ts:1-24`、`packages/contracts/src/settingsSecretValue.ts:14-67`、`apps/web/src/components/settings/SecretInput.tsx:15-56`、`docs/user/secrets.md`、`apps/server/src/provider/ProviderCredentialStore.ts:6-23` |
| 设置作用域/继承/托管 | `docs/user/project-settings.md:1-12`、`packages/contracts/src/settings.ts:386-399, 1258-1334`、`apps/web/src/components/settings/SettingInheritance.tsx:24-160`、`SettingsScopeNotice.tsx`、`ScopedSwitch.tsx`、`apps/server/src/policy/managedProviders.ts`、`managedSettings.ts`、`docs/user/managed-policy.md` |
| 模型目录/偏好/自定义模型 | `packages/contracts/src/settings.ts:386-399, 547, 819-1004`、`ProviderModelsSection.tsx:120-740`、`CustomModelEditor.tsx`、`docs/user/composer.md:58-73`、`docs/user/text-generation.md` |
| 模型选择器/Effort | `ModelPickerContent.tsx`、`ModelPickerSidebar.tsx:24-279`、`ModelListRow.tsx:1-152`、`ComposerModelEffort.tsx`、`ProviderModelPicker.tsx` |
| Settings 布局/导航/搜索 | `settingsLayout.tsx:220-565`、`SettingsGroup.tsx`、`SettingsSidebarNav.tsx:110-576`、`settingsSearch.ts:136-360`、`SettingsBreadcrumb.tsx`、`AppearanceSettingsPanel.tsx:163-544` |
| 主题/Palette/CSS | `apps/web/src/index.css:42-53, 185-200, 1240-1560`、`packages/shared/src/themePalettes.ts:1-118, 246-920`、`apps/web/src/themeCss.ts:1-121`、`ThemeSettings.tsx`、`ThemeEditorPanel.tsx`、`docs/user/appearance.md:1-90` |
| 本机观测 | T3 Code (Beta) `0.1.16`，`http://127.0.0.1:3773/` 可达；T3 environment 工具返回 `label: MacBook Pro, serverVersion: 0.1.16, darwin/arm64`；theme 工具返回 builtIn 6 个、published 0、themesDir `~/.t3/userdata/themes` |

**局限**：没有真机截图/逐像素测量；`data-slot`、精确间距等以源码类名为准；`main` 分支与 0.1.16 若存在小差异，以本机 0.1.16 观测为版本锚点，后续开发以源码为准。
