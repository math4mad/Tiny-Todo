import {
  Archive,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Columns3,
  Inbox,
  Layers,
  LayoutDashboard,
  Star,
} from 'lucide-react'
import type { ViewKind } from '@/store/uiSlice'

/** The smart lists, in sidebar order (and their ⌘… shortcut hints). */
export const PRIMARY: { kind: ViewKind; icon: typeof Inbox; key: string }[] = [
  { kind: 'decisions', icon: ClipboardCheck, key: '' },
  { kind: 'inbox', icon: Inbox, key: '1' },
  { kind: 'today', icon: Star, key: '2' },
  { kind: 'upcoming', icon: CalendarDays, key: '3' },
  { kind: 'anytime', icon: Layers, key: '4' },
  { kind: 'someday', icon: Archive, key: '5' },
  { kind: 'logbook', icon: BookOpen, key: '6' },
  { kind: 'kanban', icon: Columns3, key: '7' },
  { kind: 'blackboard', icon: LayoutDashboard, key: '' },
]

export const NAV_TINT: Partial<Record<ViewKind, string>> = {
  decisions: 'var(--accent)',
  inbox: 'var(--muted)',
  today: 'var(--warning)',
  upcoming: 'var(--info)',
  anytime: 'var(--accent)',
  someday: 'var(--muted)',
  logbook: 'var(--muted)',
  kanban: 'var(--accent)',
  blackboard: 'var(--info)',
}
