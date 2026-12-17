# Modern UI refresh — design

Date: 2026-12-17

## Intent and why

The app works, but its interface now feels small and quiet: body text is 13px
and much of the supporting text is hard-coded between 10px and 11.5px, the
"new" actions and back/forward arrows are low-contrast ghost icons, and there
is no way to ask for stronger contrast. The goal is a more modern-feeling,
more legible Todo that keeps its calm, list-first character.

The first pass has two explicit user priorities:

1. Larger, comfortable typography (the first complaint), plus a contrast
   setting such as high contrast.
2. The add/new action and the back/forward route arrows should be immediately
   noticeable.
3. A broader modern visual refresh across the app, not only those controls.

## Goals

- Default text is comfortably readable at a glance: larger base, task, heading,
  and meta sizes; no essential label smaller than the minimum in the type scale.
- The user can adjust text size from Appearance (Default / Large / Extra large)
  and the whole interface scales consistently.
- The user can choose Standard or High contrast in Appearance; high contrast
  visibly strengthens text, borders, hover/active states, and focus rings across
  all four palettes and both light/dark tones.
- "New" is a primary, unmistakable action in the header and sidebar; back and
  forward arrows are clearly visible, framed controls with obvious enabled and
  disabled states.
- The shell, task list, quick add, board, project tabs, dialogs/sheets, dock,
  and common UI primitives adopt a coherent, modern visual language: generous
  rhythm, larger hit targets, softly elevated rounded surfaces, clear type
  hierarchy, restrained accent use, and smooth motion that respects reduced
  motion.
- Existing features, routes, shortcuts, data flow, sync semantics, and
  light/dark/system behavior are unchanged.

## Non-goals

- No navigation or information-architecture redesign (sidebar/list/sheet/dock
  structure and features stay as they are).
- No new palettes, theme editor, web fonts, or external CDNs.
- No backend or sync changes; all new appearance preferences are device-level.
- No full bespoke redesign of specialty workspaces (code view, blackboard,
  research panels, markdown renderer internals) beyond inheriting the new
  tokens, type scale, primitives, and contrast behavior.
- No new dependencies are expected (Tailwind v4, `motion`, Radix primitives
  and `lucide-react` are already present).

## Anti-goals

- "Modern" must not mean low-contrast translucent text, cramped micro-labels,
  or glass effects that hurt readability.
- Do not make every control loud: only "New" is a filled primary action; arrows
  are a clear framed control; remaining icon buttons stay secondary.
- Do not hard-code new colors that bypass the palette tokens, and do not break
  Standard mode while making High contrast work.
- Do not let the refresh drift into a different product or lose the calm,
  focused feel of the current list-first app.
- Do not break the reduced-motion preference or the existing appearance
  settings (theme, palette, motion, accent intensity).

## Approaches considered

1. **Quick readability pass** — enlarge default sizes in place, add a
   Standard/High contrast token setting, and restyle the New and back/forward
   buttons. Fast and low-risk, but font size is fixed and the overall look
   stays mostly as-is.
2. **Scalable readability system** — 1 plus a user-facing Text size setting
   built on a small semantic type scale, plus the April-setting controls.
   Solves the stated readability and contrast needs without a broad visual
   refresh.
3. **Full visual refresh (chosen)** — 2 plus a modern restyle of the shell,
   list, board, surfaces, spacing, and primitives. Bigger, but delivers the
   "more modern style" the user asked for in one coherent design pass instead
   of two restyles. The user chose this option.

## Design

### Visual direction (chosen call)

Keep the app's calm, list-first Things-like identity and modernize its
execution: clearer hierarchy, more generous spacing, larger rounded/elevated
surfaces, restrained translucent chrome (header, menus, dock), crisp borders,
purposeful accent color, and fluid but quiet motion. This is closer to a
polished current macOS productivity app than to a neon/glassmorphism concept.
Exact shadow recipes and fine tuning are left to the builder within this
direction.

### Typography and text size

- New defaults, larger than today: base/body ~15px, task titles ~16px, header
  title ~24px, sidebar brand ~17px, dialog/panel titles ~17px, button/menu
  labels ~13.5–14px, inputs ~14.5px, sidebar nav ~14px, section labels ~12px.
  Secondary metadata ~12.5px; captions/badges/kbd ~11.5px minimum. No essential
  text below that; replace scattered 9.5–11px sizes.
- Introduce a small semantic type scale with matching line heights, used via
  Tailwind v4 theme text tokens/variables derived from a root scale factor
  (`--font-scale` or equivalent), e.g. body/title/meta/caption/heading/display.
  Migrate the many hard-coded `text-[Npx]` utilities to these tokens so the
  setting affects the whole UI. Do not scale layout spacing by changing root
  `html` font-size.
- **Text size setting**: `default` (new baseline, scale 1), `large` (~1.1),
  `xlarge` (~1.2) in `ui` state, exposed in Appearance, applied on the root
  (`data-text-size` or a CSS variable). Fixed-height controls must use
  min-heights/padding that accommodate growth instead of clipping text; check
  truncated Chinese labels and dense rows.
- Keep the system font stack (SF Pro on macOS); no downloaded fonts.

### Contrast setting

- Add `contrast: 'standard' | 'high'` device-level UI state, persisted like
  theme/palette/motion (`tiny.store` key + localStorage fallback) and applied
  as `data-contrast="high"` on the root. Expose a segmented Standard / High
  control in Appearance with English and Chinese labels/hints.
- Standard stays visually close to today's palettes. High contrast adds token
  overrides that work across all four palettes and both tones: near-maximum
  primary/secondary text; `muted` raised to at least WCAG AA on `bg`/`panel`
  (target ~7:1 where practical for primary text); stronger `line` /
  `line-strong`, `hover` / `active`, and selection/active surfaces; link and
  accent-text uses `accent-strong` with sufficient contrast; a solid, clearly
  visible focus ring (2px, 2px offset). Disabled states stay perceivable
  rather than vanishing.
- Essential text must not depend on translucent opacity utilities (e.g.
  `text-muted/65`, `text-muted/85`, `text-muted/70`). Replace those in the
  refresh with full-strength semantic tokens whose values differ in Standard
  vs High contrast; reserve translucency for decorative backgrounds and
  borders. Add a semantic dim/subtle token if needed rather than opacity classes.
- Keep the existing 20 palette tokens in every palette's light/dark block so
  the palette contract and previews stay intact; layer high-contrast overrides
  after them.

### Noticeable actions

- **Header New**: replace the icon-only ghost `+` with a filled primary button
  (`accent` background, `accent-fg` text, Plus icon plus a visible label such as
  "New" using existing/new i18n, height ~34–36px, rounded-lg, subtle accent
  shadow, hover `accent-strong`). It still focuses quick add (`focusQuickAdd`).
- **Sidebar New**: make the footer "New" a prominent full-width accent-styled
  button (Plus icon + label) rather than muted ghost text; keep its dropdown
  menu of project/area/tag. The collapsed rail gets an equally visible accented
  Plus trigger.
- **Back/forward arrows**: keep their current header location and history
  behavior, but present them as a clearly visible framed segmented control
  (`bg-panel`, stronger border, small padding, soft shadow) with larger hit
  areas (~32–34px), full-strength icon color when enabled, clear hover/active
  feedback, and an unambiguous but still legible disabled state. Keep aria
  labels/tooltips (shortcuts may be mentioned).
- Other header controls (search, board/list toggle, detail pane, more menu)
  should read as clean secondary controls with adequate hit areas, not compete
  with the primary New button.

### Broader modern restyle

Apply through tokens and shared primitives first, then the main screens:

- **Radii/elevation**: increase the shared `--radius-*` scale slightly (e.g.
  md/lg/xl/2xl by a few px) and add consistent layered soft shadows derived
  from `--shadow-color`, subtle top highlights/inset borders, and cleaner
  separation between panels. Keep flatness where it improves scanability.
- **Shell**: slightly taller header (~68–72px) with stronger translucent
  backdrop and subtle divider; sidebar ~256–264px with more comfortable nav
  rows, pill-like accent-soft active items, clearer section headings, and a
  refined footer; floating dock as a roomier glass capsule with ~38–40px
  buttons and a clear active indicator.
- **List & quick add**: spacious task rows (~44–48px minimum) with rounded-xl
  hover/selected surfaces and clear checkbox/title hierarchy; quick add as an
  always-visible elevated rounded field (not only styled on focus); roomier
  group headers with the new type scale.
- **Board**: softer rounded column containers with subtle tinted surfaces and
  roomier headers; cards as rounded-xl raised panels with a consistent border
  and hover elevation.
- **Project tabs & dialogs/sheets**: taller, clearer tab row with smooth
  animated active indicator (keep existing `layoutId` motion); dialogs/sheets
  with more generous padding, larger corners, and refined scrim; menus/popovers
  unified through `lib/styles.ts`.
- **Primitives**: update `ui/button`, `ui/input`, `ui/dialog`, `ui/sheet`,
  `ui/dropdown-menu`, `ui/popover`, `ui/select`, `ui/EmptyState`, `bits.tsx`
  and `lib/styles.ts` so all screens inherit the new sizing, radii, contrast,
  and focus treatment. Increase checkbox/icon-button targets modestly without
  breaking compact dense contexts.
- **Motion**: keep existing springs/transitions, normalize easing/duration
  where inconsistent, and continue honoring `prefers-reduced-motion` and the
  app's Reduced motion setting; no flashy new effects.

### Settings and appearance integration

`AppearanceSettings` gains Text size and Contrast controls alongside Theme,
Palette, Motion and Accent strength, in the same section/segmented-control
style. Update settings search keywords and both `en` and `zh` dictionaries for
every new label/hint. New preferences are per-device: wire restore/persist in
`App.tsx` following the existing theme/palette/motion pattern, add defaults and
actions in `uiSlice`, and expose the root data attributes.

### Constraints from the repo

- `src/components` files must stay ≤400 lines (`npm run check:size`, run by
  `npm test`); split or extract hooks/subcomponents if an edit would exceed it.
- `tests/appearance.test.ts` asserts four palettes with complete light/dark
  token blocks, previews, accent-strength/motion CSS hooks, and slice state.
  Preserve it and extend coverage for the new contrast and text-size hooks and
  state.
- Existing settings registry/search tests require translated keys for all new
  copy; every addition needs both languages.
- Keep keyboard shortcuts, route/sheet/history behavior, TS strictness, and
  existing test expectations in `npm test` green.
- Workflow convention: record the implementation and verification in a new
  `Stage/Stage<N>.md`, and keep the Todo project board in sync per `AGENTS.md`.

## Left to the builder

- Exact semantic type-token names, Tailwind v4 theme wiring, and a safe
  mechanical migration plan for the ~500 arbitrary `text-[Npx]` usages,
  including markdown prose and settings.
- Exact high-contrast token values per light/dark tone (validate contrast
  ratios programmatically or with a checker) and any new semantic tokens
  needed to replace text-opacity utilities.
- Precise radius/shadow/spacing recipes, header/sidebar dimensions, and visual
  fine tuning within the chosen direction.
- Component-by-component edits and splits needed for the 400-line budget.
- Tests and verification: unit tests for contrast/text-size hooks and settings
  state, typecheck, lint, build, size check, and visual walkthroughs in light
  and dark, each palette, Standard and High contrast, and each text size.
