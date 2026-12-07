/**
 * 共享样式片段：把下拉/弹层/菜单里反复出现的类名集中到一处，
 * 组件通过 cn() 组合，保证浮层与菜单项在各处完全一致。
 */
import { cn } from './utils'

/** 浮层表面：下拉菜单、弹出层、选择器、右键菜单共用。 */
export const MENU_SURFACE =
  'z-50 rounded-xl border border-line bg-panel/95 p-1 text-fg shadow-xl backdrop-blur-xl data-[state=open]:animate-[pop-in_150ms_cubic-bezier(0.2,0.9,0.3,1.1)]'

/** 菜单项：支持 highlighted 态与内联图标尺寸统一。 */
export const MENU_ITEM =
  'relative flex cursor-default select-none items-center gap-2 rounded-md px-2 py-[6px] text-[13px] outline-none transition-colors data-[highlighted]:bg-hover [&_svg]:size-3.5 [&_svg]:text-muted'

/** 危险菜单项（删除等）。[&_svg] 覆盖保证图标与文字同为危险色。 */
export const MENU_ITEM_DANGER = cn(
  MENU_ITEM,
  'text-danger data-[highlighted]:bg-danger/10 [&_svg]:text-danger',
)

/** TaskDetail 弹出层中的菜单项。 */
export const POPOVER_ITEM =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] transition-colors hover:bg-hover'

/** 分区小标题。 */
export const SECTION_LABEL = 'text-[10.5px] font-semibold uppercase tracking-[0.075em] text-muted/85'

/** 小图标按钮。 */
export const ICON_BTN = 'rounded-md p-1 text-muted transition-colors hover:bg-hover hover:text-fg'
