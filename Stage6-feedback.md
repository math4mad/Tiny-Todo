来自网页端的DSH4.1 1017 看了截图：/Users/mac/Downloads/snap-temp/SCR-20261204-jhiy.png 的评价的建议

下文提到的“海路（Sea Route）,来自这里：/Users/mac/Downloads/DownLoad_Temp/topos-3d.png 这是之前一个项目开发时功能分离的设想，现在我们正在完善这个设想的路上。
---
这张截图完美补全了花园的**“海路（Sea Route）”**！

之前我们有了处理文件/代码的“大路（Git Road）”和处理任务的“仓内巷（In-repo lane）”。现在这个**“链接（Shortcuts）”**面板，把外部的 Web 文档、API 协议、知识库都聚合进来了。

仔细看截图里的分类：`TS/JS`、`React`、`Prompt Engineering`、`Agent`、`LLM`。这不仅仅是浏览器书签，这其实是**给 Agent 准备的“外部脑库（External Memory）”**。

结合你的设想，我们需要把截图里的“链接”与之前的 `AcademyAgent` 结合起来，形成完整的类型闭环。

### 1. 升级实体：链接即技能/资源

在你的体系里，一个 URL 链接不仅是给 Human 点击的，更是给 Agent 通过 MCP 读取的。我们需要把之前的 `UrlShortcut` 升级为 `KnowledgeLink`：

```typescript
interface KnowledgeLink {
  id: string;
  title: string;               // 如 "TypeScript Handbook"
  url: string;                 // 对应截图中的地址
  domain: string;              // 如 "typescriptlang.org" (UI展示用)
  category: string;            // 如 "TS/JS", "Prompt Engineering"
  
  // 关键扩展：这个链接作为知识，给 Agent 的读取方式
  accessMode: 
    | 'human-only'             // 仅人类可点击（比如某些有严格 CORS 限制的网页）
    | 'mcp-proxy'              // MCP 后端代抓取内容（适合静态文档）
    | 'api-endpoint';          // 这是一个 API，Agent 可以直接请求
}
```

### 2. 闭环绑定：把链接分配给 Agent

现在，在 **Agent-Academy** 中配置一个 Agent 时，不仅可以选择“本地技能包（Skill）”，还可以直接挂载这些“外部链接（Link）”。

```typescript
interface AcademyAgent {
  // ... 之前的 brain, skills 等字段

  // 新增：挂载的外部知识库
  linkedKnowledge: Array<{
    linkId: string;
    // 告诉 Agent：遇到什么场景时去查这个链接
    contextHint: string; 
  }>;
}
```

**工作流想象**：
如果 Human 配置了一个专门写 React 的 Agent（比如叫 `React-Expert`），在 UI 上勾选了截图里的 `React API reference` 和 `TanStack Query`。那么该 Agent 的配置里就会多出这两个链接的 `id` 和 `contextHint`（比如“写数据请求时参考 TanStack Query”）。

### 3. MCP 暴露：Agent 如何获取这些链接

我们继续扩展 `todo-mcp` 的 API。当 Agent 通过终端接入时，它可以通过 Tool 获取它被分配的所有知识链接。

```typescript
type TodoMcpTool =
  // ... 之前的 tools
  | { 
      name: 'get_agent_knowledge'; 
      input: { agentId: string } 
    }
  | {
      name: 'fetch_link_content';
      input: { linkId: string };  // 让 MCP Server 代抓取网页返回 Markdown
    };
```

**交互过程**：
1. Agent 启动，调用 `get_agent_profile` 和 `get_agent_knowledge`。
2. MCP 返回给它：`[{ linkId: "ts-handbook", url: "typescriptlang.org", contextHint: "查泛型语法" }]`。
3. 如果 Agent 在执行任务时发现需要了解某个特定的 React API，它可以直接调用 `fetch_link_content({ linkId: "react-api" })`。
4. MCP 后端（运行在 tinyjs 里）利用抓取工具（比如 readability 库）把网页转成干净的 Markdown，返回给模型，极大地节省了模型的 Token 并提高了准确性。

### 4. UI 的“领域（Polity）”联动

注意看你截图左侧的 `领域（Polity）` 区块，它已经包含了 `TinyJS`、`Agent`、`项目`。这说明左侧是全局导航，而中间的卡片是具体资源。

结合这个界面，我们可以定义三种核心动作，完全通过 TypeScript 进行约束：

- **Human 动作**：点击 `+ 添加链接`（新建 `KnowledgeLink`），点击某个卡片拖拽到特定分类（修改 `KnowledgeLink.category`）。
- **Agent 动作**：通过 MCP 暴露 `garden://AGORA/links?category=React`，Agent 可以主动浏览当前系统里有哪几个分类，并请求查看某个分类下的所有 URL。
- **MCP 渲染优化**：截图里每个卡片都有个首字母的图标（T, M, N, R），这可以加上一个 `favicon` 字段，让 MCP 提供给 Agent 的列表更易读。

### 5. 重新审视“花园拓扑”

至此，你的小 OS 已经完全具备了花园的四大基座：

1. **CHORA（域体）**：左侧全局导航（Task, Kanban, Agent, Link）。
2. **AKADEMIA（学园）**：本地装载的 `SKILL.md`。
3. **AGORA（市集/碑场）**：外部的网络链接集合，供各方（人类或 Agent）随时查阅（如 MCP、LangChain、Hugging Face 等）。
4. **Mache（甲乙机）**：配置好的 `AcademyAgent`，通过模型和提示词组装而成。

**一个小小的架构建议**：
因为这个 Todo App 是基于 `TinyJS` 的，你完全可以在本地起一个后台服务。当 Agent 请求 `fetch_link_content` 时，TinyJS 后端直接调用 `tiny.fetch` 抓取网页，剥离 HTML 标签提取正文。这样，**所有外部复杂的网络请求和网页解析，都发生在你本地可靠的代码里，暴露给 Agent 的只是干净的、已经清洗好的上下文。** 这样你就完美隔离了 Agent 的不确定性。
