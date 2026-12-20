# Markdown in Tiny-Todo

How memos, notes, project docs and exports are parsed, rendered and written
back. The renderer is our own (`src/lib/markdown/`), modelled on Nib: one parse
into a block tree that keeps source offsets, one render, and a reverse
serializer for the editable preview. No markdown dependency is involved.

Related stages: `Stage44.md` (proposal "Learn from Nib"). Settings live in
Settings ▸ Markdown (device only).

## What renders

| Construct | Syntax | Notes |
| --- | --- | --- |
| headings | `#` … `######` | ATX only; Setext is not supported |
| paragraphs | plain lines | a single newline is a line break (as before) |
| emphasis | `**b**`, `__b__`, `*i*`, `_i_` | |
| strikethrough | `~~x~~` | |
| inline code | `` `x` `` | |
| code fences | ```` ```lang ```` or `~~~lang` | coloured by language |
| lists | `-`, `*`, `+`, `1.` | nesting by indentation |
| task lists | `- [ ]`, `- [x]` | checkboxes are read-only in the preview |
| quotes | `> text` | nested quotes supported |
| alerts | `> [!NOTE]` `[!TIP]` `[!IMPORTANT]` `[!WARNING]` `[!CAUTION]` | coloured quote with a title |
| tables | `\| a \| b \|` + `\| :--- \| ---: \|` | left / center / right alignment |
| containers | `::: tip`, `::: note`, `::: warning`, anything else | unknown types keep a neutral style and the type name as title |
| table of contents | `::: toc`, `::: toc Contents 2`, `::: toc 2-3` | generated from the document's headings |
| front matter | leading `---` block | shown verbatim, never parsed, never hidden |
| math | `$inline$`, `$$display$$` | rendered as a monospace formula |
| charts | ```` ```chart ```` | source shown in a framed block |
| emoji | `:tada:` | a small built-in shortcode table |
| links | `[label](url)`, bare `https://…`, bare `tiny-todo://…` | open outside the app or navigate in-app |
| images | `![alt](src)` | |

### Not supported (shown as text)

- reference links (`[label][ref]`) and reference definitions
- definition lists
- Setext headings (`Title` underlined with `===` or `---`)
- inline HTML — always escaped, because memos can be written by an agent

### Switches

Settings ▸ Markdown has two presets, **GitHub** (everything on) and
**CommonMark** (everything off), plus one switch per construct. Changing a switch
makes the preset "Custom". Turning a feature off never loses content:

| Off | What you see |
| --- | --- |
| tables | the rows as a plain code block |
| containers / alerts | the block's content without the coloured chrome |
| code colours | the same code, unstyled |
| math | a `language-math` code block |
| charts | a `language-chart` code block |
| emoji | the literal `:shortcode:` |
| toc | an empty container block |
| front matter | nothing (the source is untouched) |

Preferences are device-local (`localStorage: todo.markdown.flavor`). They never
sync and never change stored markdown.

## Editing in the preview

The preview is `contenteditable` when **Editable preview** is on in the memo
toolbar. Edits are collected per block element, and after 500 ms of quiet the
whole preview DOM is serialized back to Markdown and written through the same
`onChange` path as the textarea — there is no second save channel. The source
pane follows; the caret keeps its (block, character) position across the
re-render.

### Normalisation on write-back

Editing the preview rewrites the source it touches. These rewrites are stable
(a second pass changes nothing):

- bullet lists use `-`; ordered lists are renumbered `1. 2. 3.`
- bold is `**…**`, italics `*…*`, strikethrough `~~…~~`
- tables get their delimiter row back and are re-aligned from the column
  alignment
- alerts are written back as `> [!TYPE]` plus `> `-prefixed lines
- containers keep their type; the title line is dropped when it merely repeated
  the type name
- `::: toc` keeps its arguments (`data-args`), never its generated listing
- a paragraph that starts with `#`, `>`, `-` or `1.` is escaped with `\` so it
  stays a paragraph

### Only in source mode

Some content cannot survive a DOM round trip. Keep these in the textarea:

- hand-aligned tables where the whitespace itself is the point
- raw HTML that must be preserved byte for byte (the preview shows it as text)

## Two-way selection

Selecting text in the source highlights the matching text in the preview, and
the other way round:

- selecting `**a phrase**` highlights `a phrase`, not the markers
- selecting inside a code fence maps to the code's characters, not the fence
- list items and table cells are walked in rendered order
- the block tree is rebuilt whenever the body changes, so offsets are never
  stale — there is no patching step that could drift
- nothing in the renderer is collapsed or hidden (front matter and containers
  are always visible), so a target never needs expanding before it is revealed

The preview highlight uses the CSS Custom Highlight API, which does not mutate
the DOM and therefore does not disturb the caret.

## Scroll sync

In Split mode the panes scroll by **block anchor**, not by percentage: the block
at the top of the viewport and the fraction scrolled into it decide the other
pane's position. A block taller than the viewport cannot be an anchor, so the
mapping inside it degrades to a ratio of that block — which keeps scrolling
monotonic instead of jumping. A short lock after each programmatic scroll
swallows the echo, so the panes never fight. The toggle lives in the toolbar
(`todo.memo.syncScroll`), off by default for independence.

## Where the code is

```
src/lib/markdown/
  types.ts       block/inline model with source spans
  inline.ts      inline tokenizer (markers keep their spans)
  parse.ts       line-oriented block parser
  render.ts      block tree → HTML (+ collectHeadings)
  highlight.ts   small language colourer
  unmd.ts        rendered blocks → Markdown
  dom.ts         live DOM → unmd's model
  domRange.ts    DOM ranges for highlights and selection
  locate.ts      source offset ↔ rendered offset
  scrollAnchor.ts block anchoring math
  features.ts    presets, switches, persistence
```

`markdown.render(source, { features })` is the only render entry point;
`memoToHtml()` in `src/lib/export.ts` is what the preview and the HTML export
both use, so an exported file is byte-identical to the preview for the same
memo.
