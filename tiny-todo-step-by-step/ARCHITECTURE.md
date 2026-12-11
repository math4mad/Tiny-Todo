# Tiny-Todo Architecture Flow Chart

This document visualizes the complete architecture of the Tiny-Todo app across all implemented stages.

## Overall System Architecture

```mermaid
flowchart TB
    subgraph "User Interface (React + Redux + Tailwind)"
        UI[App.tsx]
        Sidebar[Sidebar]
        Header[Header]
        TaskList[TaskList / KanbanBoard / ProjectView]
        Dock[Dock]
        Detail[TaskDetail]
        MemoEditor[MemoEditor]
        SkillBrowser[SkillBrowser]
        LinkBoard[LinkBoard]
        AgentAcademy[AgentAcademy]
        BlackboardView[BlackboardView]
        RoomsView[RoomsView]
        GitTree[GitTree]
        CommandPalette[CommandPalette]
        SettingsDialog[SettingsDialog]
    end

    subgraph "State Management (Redux Toolkit)"
        Store[(Redux Store)]
        EntitiesSlice[entitiesSlice<br/>tasks, memos, projects, areas, tags,<br/>skillLinks, linkCategories, links,<br/>agentProviders, agentModels, agents,<br/>mcpServers, agentRuns, rooms,<br/>roomTopics, roomPosts, roomAgentCards]
        UISlice[uiSlice<br/>view, selectedTaskId, selectedCommit,<br/>selectedSkillId, memoId, agentsTab,<br/>searchQuery, paletteOpen, settingsOpen,<br/>theme, palette, isDark, language,<br/>systemLanguage, toast, detailOpen,<br/>projectPanels, projectTabs,<br/>chatPrelude, createOpenDetail,<br/>selectTitleFor, filter,<br/>autopilotRunning, autopilotQueue]
        SyncSlice[syncSlice<br/>status, mode, path, savedAt,<br/>lastError, lastPullAt]
        Selectors[Selectors<br/>workspace.ts, views.ts,<br/>filters.ts, predicates.ts,<br/>entities.ts, index.ts]
    end

    subgraph "Backend (txiki.js / TinyJS)"
        Main[main.ts]
        Bootstrap[bootstrap.ts]
        Tray[tray.ts]
        Storage[storage.ts]
        DB[db.ts<br/>SQLite Cache]
        PeerSync[peerSync.ts<br/>Tailnet Sync]
        MCP[mcp.ts<br/>MCP Server :7317]
        Git[git.ts]
        ChatRoom[chatroomService.ts<br/>ChatRoom-4-Agent]
        Skills[skills.ts]
        Links[linkContent.ts]
        Agents[agentDispatch.ts]
        Autopilot[autopilot.ts]
    end

    subgraph "External Integrations"
        iCloud[(iCloud Drive<br/>Legacy - Stage 26)]
        LocalFS[(Local App Data<br/>todo.json + todo.db)]
        Tailnet[Tailscale Tailnet<br/>Peer-to-Peer Sync]
        SkillRoute[SKILL-ROUTE<br/>~/Programming/SKILL-ROUTE]
        GitRemote[Remote Git Repos]
        SystemBrowser[System Browser]
        SystemShell[System Shell]
    end

    %% UI Connections
    UI --> Store
    Sidebar --> Store
    Header --> Store
    TaskList --> Store
    Dock --> Store
    Detail --> Store
    MemoEditor --> Store
    SkillBrowser --> Store
    LinkBoard --> Store
    AgentAcademy --> Store
    BlackboardView --> Store
    RoomsView --> Store
    GitTree --> Store
    CommandPalette --> Store
    SettingsDialog --> Store

    %% Store Connections
    Store --> EntitiesSlice
    Store --> UISlice
    Store --> SyncSlice
    EntitiesSlice --> Selectors
    UISlice --> Selectors
    SyncSlice --> Selectors
    Selectors --> UI

    %% Backend Connections
    Main --> Bootstrap
    Bootstrap --> Tray
    Bootstrap --> Storage
    Bootstrap --> PeerSync
    Bootstrap --> MCP
    Bootstrap --> ChatRoom
    Bootstrap --> Skills
    Storage --> DB
    Storage --> LocalFS
    PeerSync --> Tailnet
    MCP --> Agents
    Git --> GitRemote
    ChatRoom --> SystemShell
    Skills --> SkillRoute
    Links --> SystemBrowser

    %% IPC Bridge
    UI -.->|tiny.api.* / tiny.store.* / tiny.win.*| Main
    Main -.->|app.push()| UI

    %% Data Flow
    LocalFS -->|readExport/writeExport| Storage
    DB -->|readLibrary/writeLibrary| Storage
    Storage -->|currentLibrary/mutateLibrary| MCP
    MCP -->|sync:remote| UI
    UI -->|save (debounced)| Storage
    PeerSync -->|mergeLibraries| Storage
```

## Data Flow - Library Synchronization

```mermaid
flowchart LR
    subgraph "Page (Redux)"
        ReduxStore[(Redux Store<br/>entities + ui + sync)]
        Subscribe[store.subscribe<br/>serialize + compare]
        Debounce[450ms debounce]
        Flush[flush() → save API]
    end

    subgraph "Backend (txiki.js)"
        SaveAPI[api.save<br/>enqueue → merge → write]
        WriteQueue[Write Queue<br/>sequential]
        WriteExport[writeExport<br/>atomic rename]
        WriteDB[writeLibrary<br/>SQLite transaction]
        PushRemote[app.push<br/>'sync:remote']
    end

    subgraph "Disk"
        JSONFile[(todo.json<br/>portable export)]
        DBFile[(todo.db<br/>SQLite cache)]
    end

    subgraph "Other Devices / Agents"
        PeerSync[Peer Sync<br/>Tailnet]
        MCPClient[MCP Client<br/>Agent]
    end

    ReduxStore --> Subscribe
    Subscribe -->|changed| Debounce
    Debounce --> Flush
    Flush --> SaveAPI
    SaveAPI --> WriteQueue
    WriteQueue --> WriteExport
    WriteQueue --> WriteDB
    WriteExport --> JSONFile
    WriteDB --> DBFile
    WriteQueue --> PushRemote
    PushRemote --> ReduxStore

    JSONFile -->|readExport| SaveAPI
    DBFile -->|readLibrary| SaveAPI
    PeerSync -->|mutateLibrary| WriteQueue
    MCPClient -->|tools/call| SaveAPI
```

## View System Architecture

```mermaid
flowchart TB
    subgraph "View Kinds (ui.view.kind)"
        CrossProject[Cross-Project Views]
        ScopedViews[Scoped Views]
        SpecialViews[Special Views]
    end

    CrossProject --> Inbox[Inbox<br/>stage=inbox]
    CrossProject --> Today[Today<br/>when=today + overdue]
    CrossProject --> Upcoming[Upcoming<br/>when=future days]
    CrossProject --> Anytime[Anytime<br/>when=null, has project]
    CrossProject --> Someday[Someday<br/>when=someday]
    CrossProject --> Logbook[Logbook<br/>status=completed]
    CrossProject --> Kanban[Kanban Board<br/>4 columns]

    ScopedViews --> ProjectView[Project View<br/>tabs: home/list/board/...]
    ScopedViews --> AreaView[Area View]
    ScopedViews --> TagView[Tag View]

    SpecialViews --> Skills[Skills Browser]
    SpecialViews --> Links[Links Board]
    SpecialViews --> Agents[Agent Academy]
    SpecialViews --> Blackboard[Blackboard]
    SpecialViews --> Rooms[Chat Rooms]

    subgraph "Filter System (ui.filter)"
        FilterAll[All Tasks]
        FilterUnassigned[Unassigned Only]
        FilterProject[Project Scoped]
    end

    CrossProject --> FilterAll
    CrossProject --> FilterUnassigned
    CrossProject --> FilterProject
    ScopedViews -.->|auto-clears| FilterAll
```

## Kanban Board Data Flow

```mermaid
flowchart LR
    subgraph "Selectors"
        SelectKanban[selectKanbanColumns<br/>selectProjectKanbanColumns]
        SplitDoing[splitDoing<br/>active + review]
    end

    subgraph "Components"
        KanbanBoard[KanbanBoard]
        KanbanCard[KanbanCard<br/>motion.div + TaskRow]
        TaskRow[TaskRow<br/>compact mode]
    end

    subgraph "Actions"
        TaskStageChanged[taskStageChanged<br/>{id, stage}]
        MaybeStartAutopilot[maybeStartAutopilot<br/>on drop to Doing]
    end

    subgraph "Drag & Drop"
        DragStart[onDragStart<br/>dataTransfer.setData]
        DragOver[onDragOver<br/>preventDefault + setOver]
        Drop[onDrop<br/>dispatch taskStageChanged]
    end

    SelectKanban --> KanbanBoard
    SplitDoing --> KanbanBoard
    KanbanBoard --> KanbanCard
    KanbanCard --> TaskRow
    KanbanCard --> DragStart
    KanbanBoard --> DragOver
    KanbanBoard --> Drop
    Drop --> TaskStageChanged
    TaskStageChanged --> MaybeStartAutopilot
```

## Dock Integration

```mermaid
flowchart TB
    Dock[Dock Component]
    
    Dock --> BoardItem[✦ Board<br/>view=kanban]
    Dock --> BlackboardItem[⬢ Blackboard<br/>view=blackboard]
    Dock --> RoomsItem[💬 Rooms<br/>view=rooms]
    Dock --> SkillsItem[✨ Skills<br/>view=skills]
    Dock --> LinksItem[🔗 Links<br/>view=links]
    Dock --> AgentsItem[🤖 Agents<br/>view=agents]
    Dock --> MCPItem[🔌 MCP<br/>view=agents tab=mcp]
    Dock --> FoldersItem[📁 Folders<br/>reserved - Stage 3]
    Dock --> BooksItem[📚 Books<br/>reserved - Stage 3]
    Dock --> MoreItem[⋮ More<br/>reserved - Stage 3]

    BoardItem -->|dispatch| UI[uiActions.setView]
    BlackboardItem -->|dispatch| UI
    RoomsItem -->|dispatch| UI
    SkillsItem -->|dispatch| UI
    LinksItem -->|dispatch| UI
    AgentsItem -->|dispatch| UI
    MCPItem -->|dispatch| UI
    FoldersItem -->|toast| UI[uiActions.showToast]
    BooksItem -->|toast| UI
    MoreItem -->|toast| UI
```

## MCP Server Architecture

```mermaid
flowchart TB
    subgraph "MCP Client (Agent)"
        Client[Claude Desktop / Codex / pi]
    end

    subgraph "MCP Server (backend/mcp.ts :7317)"
        Transport[Streamable HTTP + SSE]
        Auth[Bearer Token Auth]
        Initialize[initialize<br/>protocol version]
        Tools[tools/list + tools/call]
        Resources[resources/list + resources/read]
        Prompts[prompts/list]
    end

    subgraph "Tools (26 total)"
        TaskTools[Task Tools<br/>list_tasks, get_task, create_task,<br/>update_task, complete_task,<br/>move_task, delete_task, board]
        ProjectTools[Project Tools<br/>list_projects, create_project,<br/>delete_project, ensure_project]
        TagTools[Tag Tools<br/>list_tags, delete_tag]
        MemoTools[Memo Tools<br/>list_memos, get_memo,<br/>create_memo, update_memo, delete_memo]
        SkillTools[Skill Tools<br/>list_skills, get_skill,<br/>add_skill_to_project,<br/>remove_skill_from_project]
        LinkTools[Link Tools<br/>list_links, add_link,<br/>delete_link, fetch_link_content]
        AgentTools[Agent Tools<br/>list_agents, get_agent,<br/>dispatch_agent, list_runs]
    end

    subgraph "Backend Integration"
        McpStore[McpStore<br/>read = merge(page, disk)<br/>write = enqueue → merge → atomic]
        LibraryAPI[libraryApi<br/>load, pull, save, db:info]
        Storage[storage.ts<br/>currentLibrary, mutateLibrary]
    end

    Client --> Transport
    Transport --> Auth
    Auth --> Initialize
    Initialize --> Tools
    Initialize --> Resources
    Initialize --> Prompts
    Tools --> TaskTools
    Tools --> ProjectTools
    Tools --> TagTools
    Tools --> MemoTools
    Tools --> SkillTools
    Tools --> LinkTools
    Tools --> AgentTools
    Tools --> McpStore
    McpStore --> LibraryAPI
    McpStore --> Storage
    Storage -->|sync:remote| Page[Page Redux Store]
```

## Project-Centric Workspace Model (Stage 9)

```mermaid
flowchart TB
    subgraph "Storage (Flat - Normalized)"
        Entities[entities<br/>tasks, projects, memos,<br/>areas, tags, skillLinks, ...]
    end

    subgraph "Derived Indexes (Not in Store)"
        WorkspaceIndex[selectWorkspaceIndex<br/>tasksByProject, openByProject,<br/>projectsByArea, tasksByTag,<br/>memosByTask, skillsByProject]
    end

    subgraph "Workspace Selectors (Project-Centric Read Model)"
        ProjectWorkspace[selectProjectWorkspace<br/>project, area, openTasks, doneTasks,<br/>memos, skills, counts]
        AreaWorkspace[selectAreaWorkspace<br/>area, projects, openTasks, counts]
        Focus[selectFocus<br/>{projectId, areaId, tagId}]
    end

    subgraph "UI Consumers"
        Header[Header]
        TaskList[TaskList / ProjectView]
        ProjectSkills[ProjectSkills]
        FilterBar[FilterBar]
    end

    Entities --> WorkspaceIndex
    WorkspaceIndex --> ProjectWorkspace
    WorkspaceIndex --> AreaWorkspace
    WorkspaceIndex --> Focus
    Focus --> Header
    Focus --> TaskList
    Focus --> ProjectSkills
    Focus --> FilterBar
    ProjectWorkspace --> TaskList
    ProjectWorkspace --> ProjectSkills
```

## Git Tree Visualization (Stage 7)

```mermaid
flowchart LR
    subgraph "Project.repo"
        RepoRef[RepoRef<br/>kind: local | remote<br/>target: path | url]
    end

    subgraph "Backend"
        GitAPI[git:graph API]
        GitTS[git.ts<br/>tjs.spawn('git', ...)]
        LocalGit[Local Repo<br/>git log --date-order]
        RemoteGit[Remote Repo<br/>clone --bare --filter=blob:none]
    end

    subgraph "Layout Algorithm"
        LaneAssign[Single-pass Lane Assignment<br/>git log parent order]
        BezierCurves[Bézier Curves<br/>parent → child connections]
    end

    subgraph "Frontend"
        GitTree[GitTree Component]
        CommitRow[Commit Row<br/>hash, refs, message, time]
        CommitDetail[CommitDetail<br/>diff, files, linked tasks]
    end

    RepoRef --> GitAPI
    GitAPI --> GitTS
    GitTS --> LocalGit
    GitTS --> RemoteGit
    LocalGit --> LaneAssign
    RemoteGit --> LaneAssign
    LaneAssign --> BezierCurves
    BezierCurves --> GitTree
    GitTree --> CommitRow
    CommitRow --> CommitDetail
```

## Skill Browser Integration (Stage 5)

```mermaid
flowchart TB
    subgraph "Skill Sources"
        SkillRoute[SKILL-ROUTE<br/>data/skills.json]
        Snapshot[skill-catalog.json<br/>build-time snapshot]
    end

    subgraph "Backend"
        SkillsLoad[skills:load API]
        SkillsDoc[skills:doc API]
        SkillsReveal[skills:reveal API]
    end

    subgraph "Frontend"
        SkillBrowser[SkillBrowser<br/>left: categories, middle: grid, right: detail]
        SkillDetail[SkillDetail<br/>description, add to project, SKILL.md preview]
        ProjectSkills[ProjectSkills<br/>chips on project page]
    end

    subgraph "Storage"
        SkillLinks[skillLinks[] in Library<br/>LIBRARY_VERSION = 3]
    end

    SkillRoute --> SkillsLoad
    Snapshot --> SkillsLoad
    SkillsLoad --> SkillBrowser
    SkillsDoc --> SkillDetail
    SkillsReveal --> SkillDetail
    SkillBrowser --> SkillDetail
    SkillDetail -->|add/remove| SkillLinks
    ProjectSkills -->|add/remove| SkillLinks
    SkillLinks -->|sync| iCloud[(iCloud Drive)]
```

## Links Board (Stage 6)

```mermaid
flowchart TB
    subgraph "Data Model"
        LinkCategories[linkCategories[]<br/>title, color, order]
        Links[links[]<br/>categoryId, title, url, notes,<br/>accessMode, pinned, order]
        LinksSeeded[linksSeededAt<br/>one-time seed]
    end

    subgraph "Access Modes"
        HumanOnly[human-only<br/>Agent cannot fetch]
        MCPProxy[mcp-proxy<br/>Backend fetches & cleans]
        APIEndpoint[api-endpoint<br/>Returns raw JSON/text]
    end

    subgraph "Backend"
        LinkContent[linkContent.ts<br/>fetch + htmlToText]
        FetchAPI[fetch_link_content tool]
    end

    subgraph "Frontend"
        LinkBoard[LinkBoard<br/>sidebar: categories, main: cards]
        LinkDialog[LinkDialog<br/>add/edit form]
        LinkCard[Link Card<br/>favicon, title, host, category badge]
    end

    LinkCategories --> LinkBoard
    Links --> LinkBoard
    LinksSeeded -->|once| LinkCategories
    LinksSeeded -->|once| Links
    LinkBoard --> LinkDialog
    LinkBoard --> LinkCard
    LinkCard -->|click| TinyWin[tiny.win.open<br/>in-app browser]
    LinkCard -->|external| ShellOpen[tiny.app.shell.open<br/>system browser]
    FetchAPI --> LinkContent
    LinkContent -->|clean markdown| Agent[MCP Agent]
    Links -->|accessMode| HumanOnly
    Links -->|accessMode| MCPProxy
    Links -->|accessMode| APIEndpoint
```

## Theme System (Stage 8)

```mermaid
flowchart TB
    subgraph "CSS Tokens (src/index.css)"
        Root[:root]
        Dark[:root.dark]
        Violet[data-palette=violet]
        Sand[data-palette=sand]
        OKLCH[OKLCH Color Space<br/>--bg, --fg, --muted, --accent,<br/>--accent-fg, --panel, --line, ...]
    end

    subgraph "Redux State"
        Theme[ui.theme<br/>system | light | dark]
        Palette[ui.palette<br/>violet | sand]
    end

    subgraph "Runtime"
        AppEffect[App.tsx useEffect<br/>document.documentElement.dataset.palette]
        ThemeEffect[App.tsx useEffect<br/>media query + tiny.theme.on]
        Persist[localStorage / tiny.store]
    end

    subgraph "UI"
        SettingsDialog[SettingsDialog<br/>Theme: 3 cards, Palette: 2 cards]
        Components[All Components<br/>use CSS variables]
    end

    Root --> Violet
    Root --> Sand
    Dark --> Violet
    Dark --> Sand
    Violet --> OKLCH
    Sand --> OKLCH
    Theme --> ThemeEffect
    Palette --> AppEffect
    AppEffect --> Components
    ThemeEffect --> Components
    SettingsDialog --> Theme
    SettingsDialog --> Palette
    Theme --> Persist
    Palette --> Persist
```

## Autopilot / Agent Dispatch (Stage 39)

```mermaid
flowchart TB
    subgraph "Trigger"
        DropToDoing[Drop Task to Doing Column]
    end

    subgraph "Autopilot Logic"
        MaybeStart[maybeStartAutopilot(taskId)]
        CheckRunning[autopilotRunning[projectId]]
        CheckQueue[autopilotQueue[projectId]]
        Enqueue[Enqueue if running]
        Dispatch[dispatchAgent<br/>worker role + coding task]
    end

    subgraph "Agent Dispatch"
        AgentDispatch[agentDispatch.ts<br/>MCP tools/call]
        ModelGateway[modelGateway.ts<br/>OpenAI-compatible]
        Provider[Agent Provider<br/>baseURL, apiKeyEnv]
        Model[Agent Model<br/>providerModelId, billing]
        AgentProfile[Agent Profile<br/>role, taskType, modelId]
    end

    subgraph "Runtime"
        Runs[agentRuns[]<br/>status, output, duration]
        ChatMessages[chatMessages[]<br/>sender: agent, action cards]
        AutopilotState[ui.autopilotRunning<br/>ui.autopilotQueue]
    end

    DropToDoing --> MaybeStart
    MaybeStart --> CheckRunning
    CheckRunning -->|idle| Dispatch
    CheckRunning -->|busy| Enqueue
    Enqueue --> CheckQueue
    Dispatch --> AgentDispatch
    AgentDispatch --> ModelGateway
    ModelGateway --> Provider
    ModelGateway --> Model
    AgentDispatch --> AgentProfile
    AgentDispatch --> Runs
    AgentDispatch --> ChatMessages
    Runs --> AutopilotState
    ChatMessages --> AutopilotState
```

## Peer-to-Peer Sync (Stage 27)

```mermaid
flowchart LR
    subgraph "Device A"
        AppA[Tiny-Todo App]
        StorageA[storage.ts<br/>currentLibrary, mutateLibrary]
        PeerSyncA[peerSync.ts<br/>initPeerSync]
        TailnetA[Tailscale<br/>TCP connection]
    end

    subgraph "Device B"
        AppB[Tiny-Todo App]
        StorageB[storage.ts]
        PeerSyncB[peerSync.ts]
        TailnetB[Tailscale]
    end

    subgraph "Sync Protocol"
        Pull[Pull: GET /sync/pull]
        Push[Push: POST /sync/push]
        Merge[mergeLibraries<br/>per-entity LWW by updatedAt]
        Notify[app.push 'sync:remote']
    end

    AppA --> StorageA
    StorageA --> PeerSyncA
    PeerSyncA --> TailnetA
    TailnetA -->|TCP| TailnetB
    TailnetB --> PeerSyncB
    PeerSyncB --> StorageB
    StorageB --> AppB

    PeerSyncA --> Pull
    PeerSyncA --> Push
    Pull --> Merge
    Push --> Merge
    Merge --> Notify
    Notify --> AppA
    Notify --> AppB
```

## Complete Stage Timeline

```mermaid
timeline
    title Tiny-Todo Development Stages
    
    Stage 1 : Project Setup
            : TinyJS init, TypeScript, React, Redux, Tailwind
    
    Stage 2 : Kanban + Dock
            : Task.stage, KanbanBoard, Dock with reserved slots
    
    Stage 3 : MCP Server
            : JSON-RPC over HTTP, 26 tools, resources, auth
    
    Stage 4 : Memos
            : Memo entity, Markdown editor, bidirectional links
    
    Stage 5 : Skill Browser
            : SKILL-ROUTE integration, skillLinks per project
    
    Stage 6 : Links Board
            : WebLink + LinkCategory, accessMode, fetch_link_content
    
    Stage 7 : Git Tree
            : Project.repo, git log visualization, SVG lanes
    
    Stage 8 : Themes
            : 4 palettes (violet/sand × light/dark), OKLCH tokens
    
    Stage 9 : State Refactor
            : Project-centric selectors, workspace indexes, filters
    
    Stage 10: Agent Academy
            : Providers, Models, Agents, MCP servers, Runs
    
    Stage 11: Agent Dispatch
            : dispatch_agent tool, billing policy, role constraints
    
    Stage 12: Project Tabs
            : home/list/board/research/chat/git/stages/skills/mcp/snapshots/code
    
    Stage 13: SQLite Cache
            : todo.db, writeLibrary/readLibrary, fallback to JSON
    
    Stage 14: Commit Detail
            : CommitDetail pane, task-commit linking
    
    Stage 15: Research Panel
            : ResearchPanel, spin-out follow-up tasks
    
    Stage 16: Chat Rooms
            : ChatRoom-4-Agent, blackboard mirror, A2A agents
    
    Stage 17: Snapshots
            : Project snapshots, diff view
    
    Stage 18: Code View
            : CodeView component, file tree
    
    Stage 19: Library Item Dialog
            : Unified create/edit for projects/skills/links
    
    Stage 20: Blackboard Mirror
            : RoomBoard, RoomTopic, RoomPost read-only sync
    
    Stage 21: Seat Runtime
            : pi, opencode, trae CLI detection
    
    Stage 22: Project Scan
            : .ProjectTask/project.json auto-discovery
    
    Stage 23: ChatRoom Service
            : Auto-start, health check, lifecycle management
    
    Stage 24: Surrogate
            : Surrogate agent for external A2A
    
    Stage 25: Dock Rooms Panel
            : Live ChatRoom roster in dock
    
    Stage 26: Project Adoption
            : scanAndAdopt, evaluateSuspend
    
    Stage 27: Peer Sync
            : Tailnet sync, no iCloud, mutateLibrary shared
    
    Stage 28: Auto-Suspend
            : suspendAfterDays, auto/manual, 6hr interval
    
    Stage 29: Starter Tags
            : Preset tags with i18n relabeling
    
    Stage 30: Follow-up Tasks
            : sourceTaskId, sourceMemoId linking
    
    Stage 31: Seat Probe
            : probeSeats, describeSeats logging
    
    Stage 32: Create Open Detail
            : createOpenDetail setting, chatPrelude
    
    Stage 33: Project Chat
            : openProjectChat, per-project chat tab
    
    Stage 34: Agent Runs Panel
            : Runs tab in Agent Academy
    
    Stage 35: MCP Settings
            : Token reset, client config copy, activity log
    
    Stage 36: Project Links
            : tiny-todo://projects/<key> deep links
    
    Stage 37: Todo Init Script
            : npm run todo:init, ensure_project
    
    Stage 38: Review Flow
            : reviewAt, splitDoing (active + review)
    
    Stage 39: Autopilot
            : Doing drop → dispatch, queue, runs panel
    
    Stage 40: Command Palette
            : ⌘K fuzzy search, actions, navigation
    
    Stage 41: Executor Tracking
            : seat:pi / agent:agent_x in chat meta
    
    Stage 42: Settings Polish
            : Appearance, MCP, Sync, Advanced tabs
    
    Stage 43: Polish & Bug Fixes
            : Edge cases, performance, UX refinements
```

## Key Design Principles

```mermaid
mindmap
  root((Tiny-Todo<br/>Architecture))
    Data
      Single Source of Truth
        todo.json (portable)
        todo.db (cache only)
      Last-Write-Wins Merge
        Per-entity by updatedAt
        60-day tombstone TTL
      Flat Normalized Storage
        Entities + IDs (not nested)
        Project-centric READ model
    Sync
      Peer-to-Peer (Tailnet)
      No central server
      MCP shares write queue
    UI
      Motion/Layout Animations
      CSS Variables (OKLCH)
      Dock + Sidebar + Detail
      View = Filter + Scope
    Extensibility
      Skill Links (external)
      Web Links (categorized)
      MCP Tools (26+)
      Agent Profiles (configurable)
    Reliability
      Atomic writes (temp + rename)
      Write queue (sequential)
      Debounced saves (450ms)
      Retry with backoff
```

---

*Generated from Stage 1-43 implementation documents*
*Last updated: 2026-12-11*