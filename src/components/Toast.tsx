import { useEffect } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Undo2, X } from 'lucide-react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { useT } from '@/i18n'

export function Toast() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const toast = useAppSelector((state) => state.ui.toast)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => dispatch(uiActions.dismissToast()), 4800)
    return () => clearTimeout(timer)
  }, [toast, dispatch])

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[68px] z-[80] flex justify-center px-4">
      <AnimatePresence>
        {toast ? (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 480, damping: 34 }}
            className="pointer-events-auto flex items-center gap-2 rounded-full border border-line bg-panel/95 py-1.5 pl-3.5 pr-1.5 text-[12px] shadow-xl backdrop-blur-xl"
          >
            <span className="max-w-[320px] truncate text-soft">{toast.message}</span>
            {toast.taskId || toast.memoId ? (
              <button
                type="button"
                onClick={() => {
                  if (toast.taskId) dispatch(entitiesActions.taskRestored(toast.taskId))
                  if (toast.memoId) dispatch(entitiesActions.memoRestored(toast.memoId))
                  dispatch(uiActions.dismissToast())
                }}
                className="flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-medium text-accent transition-colors hover:bg-accent-soft"
              >
                <Undo2 className="size-3" /> {t('common.undo')}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => dispatch(uiActions.dismissToast())}
              className="rounded-full p-1 text-muted transition-colors hover:bg-hover hover:text-fg"
              aria-label={t('common.dismiss')}
            >
              <X className="size-3" />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
