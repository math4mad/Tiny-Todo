# Stage 70 — 全局助手 P2（系统级唤起 / HUD / 语音 / 主动事件）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_10f9642f5d1b`（调研）
Proposal：`tiny-todo://projects/tinytodo/proposals/proposal_abd41f71a28c`（P2 — 系统级唤起、HUD、语音与主动事件）
前置：[Stage 69](./Stage69.md)（P1 工具循环 / 会话 / 权限）

## 需求

按 [Siri 式全局 Agent 调研报告](../Research/Siri式全局Agent调研报告.md) 补齐 Siri 感，同时保持静默、隐私与「确认后才写库」边界：

1. 系统级全局热键唤起（`app.hotkey` / `onHotkey`），可配置、冲突降级回 `⌘J`；
2. 可选 TTS 朗读与停止（`tiny.app.say / voices / stopSpeaking`）；STT 方案验证与接入，失败回退文本；
3. 主动事件气泡（到期/过期、autopilot 完成/失败），opt-in，复用 `/notifications` 偏好；
4. 可选独立 HUD 小窗评估（实现或写明不做的理由）；
5. 联调验收、测试与文档。

## 实现

### 1. 系统级热键 —— `backend/hotkey.ts`、`src/shared/hotkey.ts`

- 共享纯函数 `normalizeHotkey` / `resolveAssistantHotkey` / `formatHotkey`：
  - 支持 `cmd/ctrl/alt/opt/shift` 别名并规范顺序，键支持字母、数字、`space/tab/enter/escape`、方向键、`F1–F20` 等；
  - 拒绝无修饰键、非法键与系统保留的 `cmd+space`（Spotlight），非法值回退默认 `alt+space`。
- `backend/hotkey.ts`：
  - `refreshAssistantHotkey(app)` 先注销再按 `assistant.settings` 注册 `assistant`；
  - 成功返回 `{ enabled, combo, registered, reason: '' }`；冲突/失败返回 `reason: 'conflict' | 'invalid' | 'unsupported' | 'disabled'` 并 `console.warn`，不抛错；
  - `onAssistantHotkey(id, app)`：`app.show()` + `app.window('main').show()` 并 `app.push('assistant:open', { source: 'hotkey' })`；
  - `shutdownAssistantHotkey(app)` 在 `onBeforeQuit` / `onQuit` 注销。
- `backend/main.ts` 导出 `onHotkey`，`backend/bootstrap.ts` 在启动末尾注册并输出 `todo assistant: hotkey alt+space`；
- `assistant:setSettings` 保存后自动重新注册；新增 `assistant:hotkeyStatus` 供设置页显示状态；
- 页面 `App.tsx` 监听 `assistant:open` 并打开助手输入（`setAutopilotInputOpen(true)`）。
- 设置页 `AssistantSettings.tsx` 新增：启用全局热键开关、组合键输入 + 预设 datalist、恢复默认、状态文案（已注册 / 冲突 / 已关闭 / 无效）。

### 2. 语音 —— TTS + STT

- **TTS**：
  - `src/shared/voice.ts` 纯函数：`speechLangTag`、`pickVoice`（只选同语言族、优先 `premium/enhanced`）、`plainSpeechText`（去除 markdown / 代码块 / `assistant-actions` 围栏并按句截断）；
  - `src/lib/speech.ts`：`speakAssistantReply` 调用 `tiny.app.say`（失败静默返回 false）、`stopAssistantSpeech` 调用 `tiny.app.stopSpeaking`；
  - 设置项 `readAloud` 默认关闭；开启后回答成功自动朗读；面板头部新增朗读/停止按钮；
  - 新请求/停止助手时立即停止当前朗读。
- **STT**：
  - TinyJS 文档确认：无独立 `tiny.stt` API，但 webview 自带 `webkitSpeechRecognition`（WebKit/WebView2），打包应用需在 `tinyjs.json` 同时声明 `microphone` 与 `speechRecognition` 权限；
  - `tinyjs.json` 已声明 `permissions.microphone` 与 `permissions.speechRecognition`；
  - `src/lib/speech.ts` 封装一次性听写（`startDictation`，interim 实时写入输入框，final 提交文本）；`requestMicPermission` 先显式请求麦克风权限；
  - 不可用 / 权限拒绝 / 识别失败分别提示并保留文本输入；不支持 Web Speech 的环境提示改用系统听写。
  - 面板输入行新增麦克风按钮（监听态高亮、可再次点击停止）。
  - **结论**：采用「WebKit Speech Recognition 可用则用 + 系统听写回退」，不引入外部 STT / 云端转写；语音内容不写日志、不自动落库。

### 3. 主动事件气泡 —— `src/shared/proactive.ts`、`src/lib/proactive.ts`

- 纯函数：
  - `buildDueSuggestion`：筛选今天到期或已过期、未完成、未删除任务，按到期日+优先级排序，最多 3 条；生成 `update_task { when: tomorrow }` 动作（仍待确认）；
  - `buildRunSuggestion`：autopilot 完成/失败生成 `open_uri` 建议（只跳转，不自动写）；
  - `suggestionAllowed`：必须 `assistant.proactive` 开启；复用 `notificationAllowed`（`due/done/failed` 类别开关、免打扰时段；失败不受免打扰抑制）；
  - `shouldOfferSuggestion`：按 key 冷却去重（due 6 小时，run 10 分钟）。
- `notifications` 扩展第四类 `due`（默认开启，设置页通知分区新增「任务到期」开关）。
- `hideDetails` 开启时标题与详情不出现任务标题、项目名与错误文本。
- `src/lib/proactive.ts`：
  - `maybeOfferDueSuggestion` 由 App 在库加载后 8 秒首查、之后每 10 分钟检查；
  - `offerRunSuggestion` 在 `src/lib/autopilot.ts` 的完成/失败/未启动路径旁调用；
  - `openAssistantSuggestion` 把建议展开为助手回复 + 动作卡（`needsConfirm` 按写动作标记），`dismissAssistantSuggestion` 关闭；
  - 助手思考中 / 已有待确认动作时不弹出，避免打断。
- `uiSlice.assistantSuggestion` 运行时状态；`DockAgent` 在气泡位置渲染建议气泡（`Sparkles` + 标题 + 详情 + 关闭），点击打开助手面板，`needsConfirm` 写动作仍需点击「应用」。

### 4. 独立 HUD 小窗评估

评估结论：**本阶段不做独立 HUD 窗口，继续使用主窗口内 Dock overlay**。

- 主窗口内 overlay（`DockAgent` + `AssistantPanel`）已经满足「一键呼出、紧凑面板、回答与动作卡、上下文可见」；
- 系统热键会先 `show()` 主窗口并聚焦输入框，与独立 HUD 的体验差距主要在视觉悬浮；
- TinyJS 多窗口（`app.win.open` / `win.open`）需要单独页面入口，并与主窗口共享 store/同步状态，否则两窗口数据分叉、重复渲染与焦点/关闭行为都会变成新的维护面；当前收益不足以覆盖复杂度；
- 若后续需要，可复用 `assistant:open` 事件与 `AssistantPanel` 作为独立窗口页面，届时再评估。

### 5. 外部契约新增

- backend 导出 `onHotkey(id, app)`；
- 页面事件 `assistant:open`（`{ source: 'hotkey' }`）；
- API `assistant:hotkeyStatus` → `{ enabled, combo, registered, reason }`；
- `tinyjs.json` 权限声明 `microphone`、`speechRecognition`；
- 新增 notification kind `due`（旧偏好自动补默认开启）。

## 验证

- `npm test`：**83 文件 / 830 测试全部通过**
  - `tests/hotkey.test.ts` 6 项：组合键规范化/保留键拒绝/格式化；后端注册、冲突、禁用注销、退出清理、`assistant:open` 推送；
  - `tests/proactive.test.ts` 9 项：到期筛选/排序/上限、hideDetails 隐藏标题与错误、opt-in、免打扰/类别开关、冷却去重、run 建议 open_uri；
  - `tests/voice.test.ts` 3 项：同语言族最高音质选择、markdown/动作围栏清理、长文本截断；
  - `tests/notifications.test.ts` 扩展 `due` 类别；
  - `tests/assistant.test.ts` 设置默认值覆盖热键/主动事件字段。
- `npm run build`、`npm run lint`（仅既有 2 条 warning）、`npm run check:size`（161 文件全部 ≤400 行）通过；
- `npx tsc -p backend/tsconfig.json --noEmit`：本次触碰文件无新增错误；
- 真实 app（`tinyjs dev`）重启验证：单实例启动、`todo assistant: hotkey alt+space` 注册成功、`/health` 正常、页面无启动错误。

## 边界

- 热键为系统级最佳努力：被占用/系统拒绝时仅日志提示，`⌘J` 始终可用；
- STT 依赖 webview 的 Web Speech 能力与系统麦克风授权；不可用时不阻塞文本输入；
- 主动建议默认关闭（opt-in）；所有写动作仍需用户确认；hideDetails / 免打扰与通知共用同一套规则；
- 未实现独立 HUD 窗口（理由见上）；不做跨 app 屏幕读取、唤醒词或外部云端转写。
