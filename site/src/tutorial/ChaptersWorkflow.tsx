import { CodeBlock } from '../components/CodeBlock'
import { Bullets, Callout, Chapter, H3, InlineCode, P, Steps, Table } from './ui'

const MCP_CONFIG = `{
  "mcpServers": {
    "todo": {
      "type": "http",
      "url": "http://127.0.0.1:7317/mcp",
      "headers": { "Authorization": "Bearer <token from Settings>" }
    }
  }
}`

const MEMO_SAMPLE = `# 发布前检查

- [ ] 跑完 npm test
- [x] 更新 README 与 docs/for-agents.md
- 关联任务：tiny-todo://projects/tinytodo/tasks/<task-id>

| 平台 | 状态 |
| --- | --- |
| macOS | 已验证 |
`

/** 教程中段：Proposals 六步模板、Memos 与 MCP/Agent 接入。 */
export function ChaptersWorkflow() {
  return (
    <>
      <Chapter
        id="proposals"
        index={4}
        title="Proposals 与六步模板"
        lead="较大的工作不适合只放在一条任务里。Proposal 用固定的六个阶段把「想清楚 → 写下来 → 拆开做 → 评审 → 复盘」变成可落库的记录。"
      >
        <Steps
          items={[
            {
              title: '① 澄清与决策',
              body: (
                <>
                  把模糊需求收敛成术语表（GLOSSARY）与决策记录（ADR），每个关键取舍写清备选与理由，
                  产物以置顶 memo 挂在阶段卡下面。
                </>
              ),
            },
            {
              title: '② 写 Spec',
              body: (
                <>
                  用五段式写清目标、非目标、方案与验收标准；每条验收都要能被测试或命令验证，
                  同时给出明确的决策编号（D1、D2…）。
                </>
              ),
            },
            {
              title: '③ 拆票',
              body: (
                <>
                  按 tracer bullet 拆出可独立交付的票卡，写明前置关系。票卡挂到子 Proposal 下，
                  父提案只保留六张阶段卡，避免执行细节淹没流程本身。
                </>
              ),
            },
            {
              title: '④ 实现',
              body: (
                <>
                  逐张票推进，把 commit（如已提交）、machine、model 回填到票卡，并把验证结果整理成 memo 置顶。
                </>
              ),
            },
            {
              title: '⑤ 双轴评审',
              body: (
                <>
                  从 Standards（代码与流程规范）和 Spec（是否满足验收）两个独立视角各写一段评审，
                  各指出最严重的一条问题。
                </>
              ),
            },
            {
              title: '⑥ 复盘',
              body: (
                <>
                  产出 Retro memo，记录做得好的、卡住的与可沉淀的规则；需要时创建改进卡并继续追踪。
                </>
              ),
            },
          ]}
        />
        <H3>嵌套渲染规则</H3>
        <P>
          只有标记了 <InlineCode>nests: true</InlineCode> 的阶段（当前是 ③）才向右发横箭头，
          指向 <InlineCode>parentProposalId</InlineCode> 对应的子 Proposal；子 Proposal 标题下显示{' '}
          <InlineCode>↳ Part of &lt;父层&gt;</InlineCode>，父层 ④ 行右侧用{' '}
          <InlineCode>↳ child n/m</InlineCode> 聚合子层进度。非嵌套 Proposal 单列展示，不画扇形连线。
        </P>
        <Table
          head={['阶段', '典型产物', '落库方式']}
          rows={[
            ['① 澄清与决策', 'GLOSSARY、ADR（含备选方案对比）', '阶段卡下的置顶 memo'],
            ['② Spec', '目标 / 非目标 / 方案 / 决策表 / 验收标准', '阶段卡下的置顶 memo'],
            ['③ 拆票', '子 Proposal + 票卡（含前置依赖）', 'task，parentProposalId 指向父提案'],
            ['④ 实现', '代码改动 + 验证结果 memo', '票卡回填 + 置顶 memo'],
            ['⑤ 双轴评审', 'Standards / Spec 两段评审', '阶段卡下的置顶 memo'],
            ['⑥ 复盘', 'Retro memo + 改进卡', '置顶 memo + 源任务'],
          ]}
        />
        <Callout title="约定固化在 AGENTS.MD">
          「票卡必须挂到子 Proposal、父提案只留六张阶段卡、sourceLinks 追加子提案 URI」已经写进仓库根目录的{' '}
          <InlineCode>AGENTS.MD</InlineCode>，让每个 Agent 都按同一套约定操作。
        </Callout>
      </Chapter>

      <Chapter
        id="memos"
        index={5}
        title="Memos 与 Markdown"
        lead="每条任务都可以挂任意数量的 Markdown 备忘录，用于会议记录、设计稿、检查清单或提案产物。"
      >
        <Bullets
          items={[
            '打开 memo 后进入分栏编辑器：左侧源码、右侧实时预览，顶部返回按钮回到任务详情。',
            '详情面板的「Open to-do」按钮与 memo 双向跳转，两个方向都能一步切换。',
            '支持标题、列表、任务列表（- [ ]）、表格、代码块与行内代码；自动保存并随同步一起传输。',
            'Proposal 的 ADR、Spec、验证结果、Review、Retro 都是置顶 memo，因此会一直排在任务 memo 列表最前。',
          ]}
        />
        <CodeBlock code={MEMO_SAMPLE} label="markdown" />
      </Chapter>

      <Chapter
        id="mcp"
        index={6}
        title="MCP 与 Agent"
        lead="Tiny-Todo 后端内置一个绑定在本机回环地址的 Model Context Protocol 服务器，Agent 可以像人一样读写你的任务、项目与备忘录。"
      >
        <Steps
          items={[
            {
              title: '启动并确认端点',
              body: (
                <>
                  应用启动即开启 <InlineCode>http://127.0.0.1:7317/mcp</InlineCode>，退出即停止。
                  在 Settings → MCP · AI agents 可以关闭、复制端点与 token、轮换 token 或一键复制客户端配置。
                </>
              ),
            },
            {
              title: '填入客户端配置',
              body: (
                <>
                  把 Settings 里复制的配置贴进你的 Agent 客户端。除 <InlineCode>GET /health</InlineCode>{' '}
                  外，每个请求都必须带 bearer token，否则返回 401。
                </>
              ),
            },
            {
              title: '用链接与项目 key 对齐仓库',
              body: (
                <>
                  每个项目有稳定 key，任务与项目返回体里带 <InlineCode>uri</InlineCode>。仓库里执行{' '}
                  <InlineCode>npm run todo:init</InlineCode> 会调用 <InlineCode>ensure_project</InlineCode>{' '}
                  幂等对齐，并打印规范的 <InlineCode>tiny-todo://</InlineCode> 链接。
                </>
              ),
            },
          ]}
        />
        <CodeBlock code={MCP_CONFIG} label="mcp client config" />
        <H3>常用工具</H3>
        <Table
          head={['工具', '说明']}
          rows={[
            ['list_tasks / get_task', '按视图、看板列、项目、标签、文本或状态筛选；读取单条完整任务'],
            ['create_task / update_task', '创建与局部更新任务；project 传 null 归回 Inbox，stage: done 完成任务'],
            ['complete_task / move_task / delete_task', '完成或重开、在四列间移动、软删除（墓碑）'],
            ['list_projects / create_project / ensure_project', '项目读写；ensure_project 幂等分配或链接项目 key'],
            ['list_memos / create_memo / update_memo / delete_memo', '读写 Markdown memo；task: null 可解绑'],
            ['list_skills / get_skill / add_skill_to_project', '检索技能目录并挂载到项目'],
            ['board', '以 JSON 返回看板的四列内容'],
          ]}
        />
        <H3>传输与资源</H3>
        <Bullets
          items={[
            <>
              传输方式：streamable HTTP（<InlineCode>POST /mcp</InlineCode>）以及兼容的 HTTP+SSE 对（
              <InlineCode>GET /sse</InlineCode> + <InlineCode>POST /messages</InlineCode>）。
            </>,
            <>
              资源：<InlineCode>todo://library</InlineCode>、<InlineCode>todo://board</InlineCode>，项目级{' '}
              <InlineCode>tiny-todo://projects/&lt;key&gt;/tasks</InlineCode>，以及{' '}
              <InlineCode>tiny-todo://memos/&lt;memo-id&gt;</InlineCode> 等路径。
            </>,
            <>
              完整约定（项目文件夹结构、Stage 与 Snapshot 规则、常见坑与检查清单）见仓库{' '}
              <a
                href="https://github.com/math4mad/Tiny-Todo/blob/main/docs/for-agents.md"
                target="_blank"
                rel="noreferrer"
                className="text-accent underline decoration-accent/40 underline-offset-4 hover:text-sky-200"
              >
                docs/for-agents.md
              </a>
              。
            </>,
          ]}
        />
      </Chapter>
    </>
  )
}
