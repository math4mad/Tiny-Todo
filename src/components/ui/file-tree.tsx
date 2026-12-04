import { memo, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronRight, File as FileIcon, Folder, FolderOpen } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { FileNode } from '@/shared/files'

/**
 * Stage 11 — a compact file tree in the spirit of the shadcn base `file-tree`
 * (ai-elements): thin rows, chevron + folder/file glyph, animated expand. Kept
 * dependency-free (no Base UI) so it drops into the existing hand-rolled
 * shadcn-style component set.
 */
export interface FileTreeProps {
  node: FileNode
  /** absolute paths of expanded directories */
  expanded: Set<string>
  onToggle: (path: string) => void
  selected?: string | null
  onSelect?: (node: FileNode) => void
  /** default depth for the root's own row (0 = the root is a child) */
  depth?: number
  className?: string
}

export function FileTree(props: FileTreeProps) {
  return <FileTreeRow {...props} />
}

const FileTreeRow = memo(function FileTreeRow({
  node,
  expanded,
  onToggle,
  selected,
  onSelect,
  depth = 0,
  className,
}: FileTreeProps) {
  const isDir = node.kind === 'dir'
  const hasChildren = isDir && Boolean(node.children?.length)
  const open = expanded.has(node.path)
  const isSelected = selected === node.path

  const row: ReactNode = (
    <div
      role="treeitem"
      aria-expanded={isDir ? open : undefined}
      aria-selected={isSelected}
      tabIndex={0}
      onClick={() => (hasChildren ? onToggle(node.path) : onSelect?.(node))}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          if (hasChildren) onToggle(node.path)
          else onSelect?.(node)
        }
        if (event.key === 'ArrowRight' && isDir && !open) onToggle(node.path)
        if (event.key === 'ArrowLeft' && isDir && open) onToggle(node.path)
      }}
      style={{ paddingLeft: depth * 13 + 6 }}
      className={cn(
        'group flex h-[25px] cursor-pointer select-none items-center gap-1 rounded-md pr-1.5 text-[12px] outline-none transition-colors',
        isSelected ? 'bg-accent-soft text-accent' : 'text-fg/85 hover:bg-hover/70',
        className,
      )}
      title={node.path}
    >
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        {hasChildren ? (
          <ChevronRight
            className={cn('size-3.5 text-muted/70 transition-transform duration-150', open && 'rotate-90')}
          />
        ) : (
          <span className="size-3.5" />
        )}
      </span>
      {isDir ? (
        open ? (
          <FolderOpen className="size-3.5 shrink-0 text-accent/75" />
        ) : (
          <Folder className="size-3.5 shrink-0 text-accent/60" />
        )
      ) : (
        <FileIcon className="size-3.5 shrink-0 text-muted/60" />
      )}
      <span className="min-w-0 truncate">{node.name}</span>
    </div>
  )

  if (!hasChildren) return row

  return (
    <div role="none">
      {row}
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="children"
            role="group"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="overflow-hidden"
          >
            {node.children!.map((child) => (
              <FileTreeRow
                key={child.path}
                node={child}
                expanded={expanded}
                onToggle={onToggle}
                selected={selected}
                onSelect={onSelect}
                depth={depth + 1}
              />
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
})