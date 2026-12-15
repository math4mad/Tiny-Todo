import { CodeBlock } from '../components/CodeBlock'
import { Bullets, Callout, Chapter, H3, InlineCode, Kbd, P, Steps, Table } from './ui'

const SITE_COMMANDS = `npm run site:dev        # 本地开发站点（Vite，5180 端口）
npm run site:typecheck  # 只检查 site/ 的 TypeScript
npm run site:build      # 生成 TypeDoc + 类型检查 + 构建 site/dist
npm run site:preview    # 预览构建产物（4180 端口）`

const DEPLOY_PIPELINE = `# .github/workflows/pages.yml（push main / 手动触发）
checkout → setup-node 24 → npm ci
→ npm run site:build          # 内含 npm run docs
→ peaceiris/actions-gh-pages@v4
   publish_dir: ./site/dist
   publish_branch: gh-pages
   force_orphan: true`

/** 教程后半部分：存储同步、快捷键、TypeDoc、站点构建部署与常见问题。 */
export function ChaptersReference() {
  return (
    <>
      <Chapter
        id="sync"
        index={7}
        title="存储、同步与 Git"
        lead="数据怎么存、怎么在两台设备之间走、以及 Git 标签里的 commit 如何对应到任务。"
      >
        <H3>SQLite 真源与 JSON 导出</H3>
        <Bullets
          items={[
            <>
              所有实体存放在应用数据目录（macOS 默认{' '}
              <InlineCode>~/Library/Application Support/com.todo.desktop/</InlineCode>）下的{' '}
              <InlineCode>todo.db</InlineCode>：每个实体一张表，索引列 + JSON payload，两个 Agent 同时写入不会互相丢行。
            </>,
            <>
              变更会导出到同目录的 <InlineCode>todo.json</InlineCode>，它是可移植备份与迁移文件，不是手改输入；
              应用运行时不要直接编辑它或 <InlineCode>todo.db</InlineCode>。
            </>,
            '备份：复制 todo.db 与 todo.json 两个文件即可。',
          ]}
        />
        <H3>Tailnet 同步</H3>
        <P>
          不依赖 iCloud：两台设备通过 Tailscale 直连，以 bearer token 调用{' '}
          <InlineCode>/sync/library</InlineCode>，按条目合并、后写者胜（last-write-wins），同步后仍各自本地存储。
          菜单里的 <Kbd>⌘⇧R</Kbd> 可手动触发一次同步。
        </P>
        <H3>Git 标签与 commit 字段</H3>
        <Bullets
          items={[
            <>
              任务上的 <InlineCode>commit</InlineCode>、<InlineCode>machine</InlineCode>、{' '}
              <InlineCode>model</InlineCode> 记录工作落在哪个提交、哪台机器、哪个模型；<InlineCode>本机</InlineCode>{' '}
              按钮会自动填主机名。
            </>,
            '项目页的 Git 标签点击某个 commit，会按 sha 前缀匹配列出关联任务；该字段出现之前的旧提交只显示空状态。',
            '项目文件夹里的 .ProjectTask/project.json 是项目身份（key、title、color、commands、skills 等），由 MCP ensure_project 或手动维护。',
          ]}
        />
        <H3>调试</H3>
        <Bullets
          items={[
            <>
              开发时每次 dispatch 都由 <InlineCode>redux-logger</InlineCode> 折叠输出前后状态与差异；生产构建默认安静，
              可在控制台执行 <InlineCode>localStorage.setItem(&apos;todo.reduxLogger&apos;, &apos;1&apos;)</InlineCode> 后刷新开启。
            </>,
            <>
              控制台可直接用 <InlineCode>__store.getState()</InlineCode> /{' '}
              <InlineCode>__store.dispatch(…)</InlineCode> 检查状态；终端里的 <InlineCode>tinyjs dev</InlineCode>{' '}
              也会镜像每个 action，并打印疑似循环警告。
            </>,
            '⌥⌘I 打开 webview 的开发者工具窗口。',
          ]}
        />
      </Chapter>

      <Chapter
        id="shortcuts"
        index={8}
        title="键盘快捷键"
        lead="全站快捷键围绕命令面板与快速新建设计；在输入框或备忘录编辑器里，部分组合会让位给文本编辑。"
      >
        <Table
          head={['快捷键', '动作']}
          rows={[
            [<Kbd key="new-task">⌘N</Kbd>, '新建任务'],
            [<Kbd key="new-project">⌘⇧N</Kbd>, '新建项目'],
            [<Kbd key="palette">⌘K</Kbd>, '命令面板'],
            [<Kbd key="search">⌘F</Kbd>, '搜索'],
            [
              <>
                <Kbd key="1">⌘1</Kbd> … <Kbd key="7">⌘7</Kbd>
              </>,
              'Inbox、Today、Upcoming、Anytime、Someday、Logbook、Board',
            ],
            [<Kbd key="skills">⌘8</Kbd>, 'Skill browser'],
            [<Kbd key="links">⌘9</Kbd>, 'Link shelf'],
            [<Kbd key="sync">⌘⇧R</Kbd>, '立即同步'],
            [<Kbd key="details">⌘⇧D</Kbd>, '切换详情面板'],
            [<Kbd key="settings">⌘,</Kbd>, '设置'],
            [
              <>
                <Kbd key="bold">⌘B</Kbd> / <Kbd key="italic">⌘I</Kbd> / <Kbd key="link">⌘K</Kbd>
              </>,
              '备忘录：加粗 / 斜体 / 链接',
            ],
            [<Kbd key="mode">⌘E</Kbd>, '备忘录：在 Write / Split / Preview 间循环'],
            [<Kbd key="esc">Esc</Kbd>, '关闭详情、备忘录或命令面板'],
          ]}
        />
      </Chapter>

      <Chapter
        id="typedoc"
        index={9}
        title="TypeDoc API 文档"
        lead="数据模型契约 src/shared/types.ts 的每个顶层导出都必须带 JSDoc；TypeDoc 据此生成完整 API 文档，并随项目主页一起发布。"
      >
        <Steps
          items={[
            {
              title: '写 JSDoc',
              body: (
                <>
                  <InlineCode>src/shared/types.ts</InlineCode> 里每个顶层 <InlineCode>export</InlineCode>{' '}
                  声明前紧挨一个 <InlineCode>/** … */</InlineCode> 块；<InlineCode>tests/typedoc.test.ts</InlineCode>{' '}
                  会扫描文件并让缺注释的改动直接失败。
                </>
              ),
            },
            {
              title: '本地生成',
              body: (
                <>
                  执行 <InlineCode>npm run docs</InlineCode>，输出到 <InlineCode>docs/api/index.html</InlineCode>。
                  该目录已在 .gitignore 中，真源是 JSDoc 与{' '}
                  <InlineCode>typedoc.json</InlineCode>，不要提交生成物。
                </>
              ),
            },
            {
              title: '在站点里打开',
              body: (
                <>
                  站点构建插件会把 <InlineCode>docs/api</InlineCode> 复制到 <InlineCode>site/dist/api</InlineCode>，
                  所以导航与资源卡里的 API 文档链接{' '}
                  <a
                    href="./api/index.html"
                    className="text-accent underline decoration-accent/40 underline-offset-4 hover:text-sky-200"
                  >
                    ./api/index.html
                  </a>{' '}
                  在本地预览和 gh-pages 上都可用。
                </>
              ),
            },
          ]}
        />
        <Callout title="TypeScript 7 与 TypeDoc 兼容">
          TypeDoc 0.28.20 需要 TypeScript 6 的编译器 API，而应用本体使用 TypeScript 7（
          <InlineCode>~7.0.2</InlineCode>）。仓库通过 devDependency 别名{' '}
          <InlineCode>typescript-docs@npm:typescript@6.0.3</InlineCode> 与{' '}
          <InlineCode>scripts/typedoc-register.mjs</InlineCode> 加载后者；执行{' '}
          <InlineCode>npm install</InlineCode> 后若发现 aliased tsc 被切换，运行{' '}
          <InlineCode>npm rebuild typescript</InlineCode> 恢复。
        </Callout>
        <P>
          另外 <InlineCode>typedoc.json</InlineCode> 配置了 <InlineCode>navigationLinks</InlineCode>，在 API 文档顶部提供
          「项目主页」与「使用教程」两个返回入口（分别指向 <InlineCode>../index.html</InlineCode> 与{' '}
          <InlineCode>../tutorial.html</InlineCode>）。
        </P>
      </Chapter>

      <Chapter
        id="deploy"
        index={10}
        title="站点构建与部署"
        lead="项目主页放在 site/ 目录，复用根依赖（React 19 + Vite 8 + Tailwind 4 + Motion）。每次 push main 或手动触发 workflow，都会构建并推到 gh-pages 分支。"
      >
        <H3>本地命令</H3>
        <CodeBlock code={SITE_COMMANDS} label="site commands" />
        <H3>构建流水线</H3>
        <Bullets
          items={[
            <>
              <InlineCode>site:build</InlineCode> 依次执行 <InlineCode>npm run docs</InlineCode>、
              <InlineCode>tsc -p site/tsconfig.json</InlineCode> 与 <InlineCode>vite build --config site/vite.config.ts</InlineCode>。
            </>,
            'Vite 配置里有两个入口（index.html 与 tutorial.html），base 设为 "./"，保证在 GitHub Pages 子路径 /Tiny-Todo/ 下资源路径正确。',
            '构建插件把 docs/api 复制到 site/dist/api，并写入 .nojekyll，确保 gh-pages 不会用 Jekyll 处理静态文件。',
            '落地页截图直接引用仓库 dev-snapshot/ 下的真实截图，由 Vite 在构建时打包。',
          ]}
        />
        <H3>GitHub Actions 发布</H3>
        <CodeBlock code={DEPLOY_PIPELINE} label=".github/workflows/pages.yml" />
        <Steps
          items={[
            {
              title: '触发',
              body: (
                <>
                  push 到 main（按站点与文档相关路径过滤）以及 <InlineCode>workflow_dispatch</InlineCode> 手动触发。
                </>
              ),
            },
            {
              title: '构建并发布',
              body: (
                <>
                  workflow 使用 Node 24 与 npm 缓存，执行 <InlineCode>npm ci</InlineCode> 与{' '}
                  <InlineCode>npm run site:build</InlineCode>，再通过{' '}
                  <InlineCode>peaceiris/actions-gh-pages@v4</InlineCode> 把{' '}
                  <InlineCode>site/dist</InlineCode> 推到 <InlineCode>gh-pages</InlineCode>（force_orphan，保持单提交历史）。
                </>
              ),
            },
            {
              title: '首次开启 Pages',
              body: (
                <>
                  在仓库 Settings → Pages 把 Build and deployment 的 Source 设为 Deploy from a branch，分支选{' '}
                  <InlineCode>gh-pages</InlineCode> / <InlineCode>/ (root)</InlineCode>。之后访问{' '}
                  <a
                    href="https://math4mad.github.io/Tiny-Todo/"
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent underline decoration-accent/40 underline-offset-4 hover:text-sky-200"
                  >
                    https://math4mad.github.io/Tiny-Todo/
                  </a>
                  ，教程在 <InlineCode>tutorial.html</InlineCode>，API 文档在 <InlineCode>api/index.html</InlineCode>。
                </>
              ),
            },
          ]}
        />
      </Chapter>

      <Chapter
        id="faq"
        index={11}
        title="常见问题"
        lead="遇到问题时，先按下面几条对照检查；它们覆盖了本地开发与站点发布里最常见的坑。"
      >
        <H3>为什么 tiny-todo:// 链接点了没反应？</H3>
        <P>
          协议由 macOS 应用包的 Info.plist 注册，只有 <InlineCode>tinyjs build</InlineCode> 产出的应用才能认领；
          <InlineCode>tinyjs dev</InlineCode> 不会注册协议。
        </P>
        <H3>MCP 请求返回 401 或连不上？</H3>
        <P>
          确认应用正在运行、Settings 里 MCP 已开启，并从同一处复制 token；端点固定在本机{' '}
          <InlineCode>127.0.0.1:7317/mcp</InlineCode>，只接受 localhost 连接。
        </P>
        <H3>直接双击 site/index.html 为什么空白或 API 404？</H3>
        <P>
          <InlineCode>site/index.html</InlineCode> 是 Vite 源码入口，需要构建后才能打开。执行{' '}
          <InlineCode>npm run site:build</InlineCode> 后预览 <InlineCode>site/dist</InlineCode>，
          里面才会带上打包后的 JS 与复制进来的 <InlineCode>api/</InlineCode>。
        </P>
        <H3>TypeDoc 生成报错或 tsc 版本异常？</H3>
        <P>
          运行 <InlineCode>npm install</InlineCode> 后检查 <InlineCode>npx tsc -v</InlineCode> 应为 7.x；若被替换成 6.x，
          执行 <InlineCode>npm rebuild typescript</InlineCode>。TypeDoc 通过别名独立加载 TypeScript 6，两者互不影响。
        </P>
        <H3>截图在主页上不显示？</H3>
        <P>
          落地页与展示区引用仓库根目录 <InlineCode>dev-snapshot/</InlineCode> 的 JPEG 截图；如果移动或删除了这些文件，
          需要同步更新 <InlineCode>site/src/landing</InlineCode> 里的导入路径，否则 Vite 构建会报错。
        </P>
        <H3>我的数据存在哪里？</H3>
        <P>
          在应用数据目录下的 <InlineCode>todo.db</InlineCode>（SQLite 真源）与 <InlineCode>todo.json</InlineCode>{' '}
          （可移植导出）。两台设备之间用 Tailscale 同步，不需要云端账号。
        </P>
      </Chapter>
    </>
  )
}
