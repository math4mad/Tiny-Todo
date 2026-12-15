import { CodeBlock } from '../components/CodeBlock'
import { Bullets, Callout, Chapter, H3, InlineCode, P, Steps, Table } from './ui'

const INSTALL_COMMANDS = `git clone https://github.com/math4mad/Tiny-Todo.git
cd Tiny-Todo
npm install

# 原生桌面窗口 + Vite HMR（推荐）
npx tinyjs dev
# 只有一个浏览器标签页时，也可以只用 Vite
npm run dev

# 打包桌面应用（macOS 产出 dist/Todo.app）
npx tinyjs build`

const QUICK_ADD = 'Book flights tomorrow #Travel @errand !!'

/** 教程前半部分：安装运行、核心概念与任务/看板操作。 */
export function ChaptersBasics() {
  return (
    <>
      <Chapter
        id="install"
        index={1}
        title="安装与运行"
        lead="Tiny-Todo 是 TinyJS 桌面壳 + Vite 前端，本地优先、无需注册任何云端服务。准备好 Node.js 24+ 与 tinyjs CLI 即可启动。"
      >
        <Steps
          items={[
            {
              title: '准备环境',
              body: (
                <>
                  安装 Node.js 24 与 npm，并按 <InlineCode>tinyjs</InlineCode> 文档装好 CLI。项目没有数据库服务依赖，
                  所有数据都落在本机应用目录。
                </>
              ),
            },
            {
              title: '获取代码并安装依赖',
              body: (
                <>
                  克隆仓库后执行 <InlineCode>npm install</InlineCode>；仓库自带 <InlineCode>.npmrc</InlineCode>{' '}
                  （<InlineCode>legacy-peer-deps=true</InlineCode>），用于 TypeDoc 与 TypeScript 7 的依赖兼容。
                </>
              ),
            },
            {
              title: '启动应用',
              body: (
                <>
                  <InlineCode>npx tinyjs dev</InlineCode> 打开原生窗口并接管 Vite 热更新；
                  <InlineCode>npm run dev</InlineCode> 只在浏览器里渲染同一套 UI，存储回退到{' '}
                  <InlineCode>localStorage</InlineCode>，原生能力（托盘、菜单栏、协议注册）不可用。
                </>
              ),
            },
            {
              title: '打包与分发',
              body: (
                <>
                  <InlineCode>npx tinyjs build</InlineCode> 生成桌面应用包。只有打包后的应用才会在系统里注册{' '}
                  <InlineCode>tiny-todo://</InlineCode> 链接协议。
                </>
              ),
            },
          ]}
        />
        <CodeBlock code={INSTALL_COMMANDS} label="terminal" />
        <H3>常用脚本</H3>
        <Table
          head={['命令', '作用']}
          rows={[
            [<InlineCode key="dev">npm run dev</InlineCode>, '浏览器预览前端（Vite 5173 端口）'],
            [<InlineCode key="lint">npm run lint</InlineCode>, 'oxlint 扫描全仓 TypeScript / TSX'],
            [<InlineCode key="test">npm test</InlineCode>, '先跑组件体量预算，再跑 vitest 全量测试'],
            [<InlineCode key="docs">npm run docs</InlineCode>, '用 TypeDoc 生成 docs/api/index.html'],
            [
              <InlineCode key="site-build">npm run site:build</InlineCode>,
              '生成 TypeDoc 并构建项目主页到 site/dist',
            ],
            [
              <InlineCode key="todo-init">npm run todo:init</InlineCode>,
              '通过 MCP ensure_project 对齐 tiny-todo 项目 key',
            ],
          ]}
        />
      </Chapter>

      <Chapter
        id="concepts"
        index={2}
        title="核心概念"
        lead="先把数据模型和几个入口理顺，后面的看板、Proposals 与 MCP 都是围绕它们展开的。"
      >
        <Table
          head={['概念', '说明']}
          rows={[
            ['清单视图', 'Inbox、Today、Upcoming、Anytime、Someday、Logbook —— Things 风格的六个默认视图'],
            ['任务（to-do）', '标题、notes、截止日、计划日、优先级、重复规则、checklist、标签、所属项目与看板列'],
            [
              'Areas / Projects / Tags',
              '项目与领域带颜色和计数，项目页是一个小工作台：List、Board、Git、Overview 等标签页由数据驱动',
            ],
            ['阶段 stage', '任务的看板列：Inbox / To do / Doing / Done；列表和看板是同一份数据的两种视图'],
            ['Proposal', '提案：按六步模板推进一项非平凡工作，产出物落在置顶 memo 与拆出的票卡上'],
            ['Memo', '任务的 Markdown 备忘录，分栏编辑器实时预览，自动保存并参与同步'],
            ['tiny-todo://', '项目与任务的稳定链接，代码仓库与待办项目用它双向对齐'],
            ['MCP server', '本机 127.0.0.1:7317 上的 Model Context Protocol 端点，让 Agent 读写待办与项目'],
          ]}
        />
        <Callout title="本地优先">
          真源是本机的 <InlineCode>todo.db</InlineCode>（SQLite）与 <InlineCode>todo.json</InlineCode>{' '}
          导出文件；设备之间通过 Tailscale 直连同步，不经过云端账号。
        </Callout>
      </Chapter>

      <Chapter
        id="tasks"
        index={3}
        title="任务、清单与看板"
        lead="日常使用的主循环：快速记录、整理到项目与标签、在列表和看板之间切换推进。"
      >
        <H3>快速添加（Quick add）</H3>
        <P>
          新建任务时支持一套极小的语法：<InlineCode>#项目</InlineCode> 归入项目、<InlineCode>@标签</InlineCode>{' '}
          加标签、<InlineCode>today</InlineCode> / <InlineCode>tomorrow</InlineCode> /{' '}
          <InlineCode>someday</InlineCode> 设计划日、<InlineCode>!</InlineCode> 到{' '}
          <InlineCode>!!!</InlineCode> 设优先级。
        </P>
        <CodeBlock code={QUICK_ADD} label="quick add" />
        <H3>像 Things 一样整理</H3>
        <Bullets
          items={[
            '任务详情里可以编辑 notes、截止日、计划日、优先级、重复规则、checklist 与标签。',
            <>
              <InlineCode>⌘K</InlineCode> 打开命令面板，跳转任意清单、项目、标签或任务；
              <InlineCode>⌘F</InlineCode> 直接搜索。
            </>,
            '右侧详情面板展示任务的完整信息，⌘⇧D 可以切换显示。',
          ]}
        />
        <H3>看板与项目页</H3>
        <Bullets
          items={[
            '看板视图分为 Inbox / To do / Doing / Done 四列，支持拖拽、列内快速添加以及弹簧与布局动画。',
            '列表和看板读写同一个 stage 字段，切换视图不会丢状态，也会随同步带到另一台设备。',
            '每个项目有自己的看板，入口在项目页的 Board 标签；Git 标签按 commit 展示任务，Overview 标签读取仓库的 README、AGENTS.md、Stage 与 Snapshot。',
            '完成（Done）与删除都带同步语义：删除是软删除墓碑，保证同步时不会复活。',
          ]}
        />
      </Chapter>
    </>
  )
}
