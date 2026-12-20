/**
 * The Markdown model (Nib-1).
 *
 * One parse, two consumers: the preview renders the block tree, and Nib-4 maps
 * a selection back to source through the same tree. That is why every node
 * carries absolute source offsets — `start`/`end` are indices into the original
 * markdown string, not into a copied slice.
 */
export interface Span {
  start: number
  end: number
}

export type InlineKind = 'text' | 'br' | 'code' | 'strong' | 'em' | 'del' | 'link' | 'image' | 'math'

export interface Inline {
  kind: InlineKind
  /** full source span, markers included (`**a phrase**`, not `a phrase`) */
  span: Span
  /** literal text for text/code nodes, the label for a link */
  text: string
  href?: string
  title?: string
  children?: Inline[]
}

export type Align = 'left' | 'center' | 'right' | null

export type BlockKind =
  | 'frontmatter'
  | 'heading'
  | 'paragraph'
  | 'code'
  | 'hr'
  | 'quote'
  | 'alert'
  | 'list'
  | 'listItem'
  | 'table'
  | 'container'
  | 'math'

export interface Block {
  kind: BlockKind
  span: Span
  /** heading level, list nesting depth, quote depth */
  level?: number
  /** list: ordered?; list item: task item? */
  ordered?: boolean
  /** list item: `- [x]` */
  task?: boolean
  checked?: boolean
  /** fence info string (`ts`) / container type (`tip`) / alert type (`note`) */
  variant?: string
  /** frontmatter + fenced code keep their raw text */
  text?: string
  /** list item marker as written (`-`, `1.`) */
  marker?: string
  /** table cells, row-major, with their inline content */
  header?: Inline[][]
  rows?: Inline[][][]
  align?: Align[]
  inline?: Inline[]
  children?: Block[]
}

/** A flat text range that maps 1:1 onto rendered text (Nib-4). */
export interface TextRange {
  start: number
  end: number
  text: string
}

/** Which constructs the renderer may use (Nib-6 exposes these as settings). */
export interface MarkdownFeatures {
  tables: boolean
  containers: boolean
  alerts: boolean
  highlight: boolean
  toc: boolean
  frontmatter: boolean
  math: boolean
  charts: boolean
  emoji: boolean
}

export interface HeadingInfo {
  level: number
  text: string
  id: string
  span: Span
}

/** What a `tiny-todo://` link points at, once resolved against the library. */
export type EntityRefKind = 'task' | 'memo' | 'project' | 'skill' | 'stage' | 'research'
export type EntityRefStatus = 'todo' | 'doing' | 'done'

export interface EntityRef {
  kind: EntityRefKind
  title: string
  /** Only tasks carry this: drives the status dot in front of the chip. */
  status?: EntityRefStatus
}

/** `href` → entity; null when the target no longer exists. */
export type EntityResolver = (href: string) => EntityRef | null

export interface RenderOptions {
  features?: Partial<MarkdownFeatures>
  /** Document headings, for `::: toc`; derived from the blocks when absent. */
  headings?: HeadingInfo[]
  /** Resolves todo links to a title chip; absent = links keep their literal text. */
  resolveRef?: EntityResolver
  /** Shown for a bare ID / URI that resolves to nothing. */
  missingRefLabel?: string
}
