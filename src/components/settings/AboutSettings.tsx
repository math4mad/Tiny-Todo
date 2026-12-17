import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { useT } from '@/i18n'
import { isDesktop, openExternal } from '@/lib/bridge'
import { SettingsSection } from './shared'

export function AboutSettings() {
  const { t } = useT()
  const [version, setVersion] = useState('0.1.0')

  useEffect(() => {
    if (!isDesktop) return
    void tiny.app.info().then((info) => setVersion(info.version))
  }, [])

  return (
    <div className="space-y-5">
      <SettingsSection titleKey="settings.navAbout" hintKey="settings.hintAbout" scope="none">
        <div className="rounded-xl border border-line bg-hover/40 p-3 text-caption text-muted">
          {t('settings.builtWith', { version })}
        </div>
      </SettingsSection>

      <section className="flex items-center justify-between border-t border-line pt-3 text-caption text-muted">
        <span>Tiny-Todo</span>
        <button
          type="button"
          onClick={() => openExternal('https://tinyjs.app')}
          className="flex items-center gap-1 transition-colors hover:text-fg"
        >
          tinyjs.app <ExternalLink className="size-3" />
        </button>
      </section>
    </div>
  )
}
