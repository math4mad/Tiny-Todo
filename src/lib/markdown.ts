/**
 * Markdown for memos.
 *
 * Docs are rendered from untrusted-ish text that syncs through iCloud and can
 * be written by an MCP agent, so raw HTML is disabled and only markdown-it's
 * own syntax reaches the DOM. The task-list extension turns
 *
 *   - [ ] draft the plan
 *   - [x] ship it
 *
 * into real (read-only) checkboxes in the preview.
 */
import MarkdownIt from 'markdown-it'

export interface MarkdownRenderer {
  render: (source: string) => string
  /** Plain text excerpt, for cards and list rows. */
  plain: (source: string, limit?: number) => string
}

const TASK_PREFIX = /^\[([ xX])\]\s+/

type MarkdownItInstance = ReturnType<typeof MarkdownIt>

function taskListPlugin(md: MarkdownItInstance): void {
  md.core.ruler.after('inline', 'memo-task-lists', (state: any) => {
    const tokens = state.tokens
    for (let i = 0; i < tokens.length; i += 1) {
      const open = tokens[i]
      if (open.type !== 'list_item_open') continue

      for (let j = i + 1; j < tokens.length; j += 1) {
        const token = tokens[j]
        if (token.type === 'list_item_close') break
        if (token.type !== 'inline') continue

        const first = token.children?.[0]
        if (first && first.type === 'text') {
          const match = TASK_PREFIX.exec(first.content)
          if (match) {
            const checked = match[1].toLowerCase() === 'x'
            first.content = first.content.slice(match[0].length)
            const box = new state.Token('html_inline', '', 0)
            box.content = `<input type="checkbox" class="memo-task-box" disabled${checked ? ' checked' : ''}> `
            token.children = [box, ...(token.children ?? [])]
            open.attrJoin('class', 'memo-task-item')
            if (checked) open.attrJoin('class', 'memo-task-done')
          }
        }
        break
      }
    }
    return true
  })
}

export function createMarkdown(): MarkdownRenderer {
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    breaks: true,
    typographer: true,
  })
  // `tiny-todo://…` is our own scheme: linkify does not know it, so bare links
  // pasted into notes or memos would stay plain text in the preview.
  md.linkify.add('tiny-todo:', {
    validate: (text: string, pos: number) => {
      const match = /^\/\/[^\s]+/.exec(text.slice(pos))
      return match ? match[0].length : 0
    },
  })
  md.use(taskListPlugin)

  // Links leave the app, never navigate the webview.
  const defaultLink =
    md.renderer.rules.link_open ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    tokens[idx].attrSet('target', '_blank')
    tokens[idx].attrSet('rel', 'noreferrer noopener')
    return defaultLink(tokens, idx, options, env, self)
  }

  return {
    render: (source) => md.render(source),
    plain: (source, limit = 180) => {
      const text = md
        .render(source)
        .replace(/<[^>]+>/g, ' ')
        .replace(/&[a-z]+;/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
      if (text.length <= limit) return text
      return `${text.slice(0, limit - 1).trimEnd()}…`
    },
  }
}

export const markdown = createMarkdown()
