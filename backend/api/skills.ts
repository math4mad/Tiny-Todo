/** tiny API handlers: the SKILL-ROUTE catalog and its markdown payloads. */
import { readSkillCatalog, readSkillDoc, setSkillRoot } from '../skillRoute'

export const skillsApi: Record<string, TinyApiHandler> = {
  'skills:load': async () => readSkillCatalog(),

  /** One SKILL.md, for the preview pane. */
  'skills:doc': async ({ path }: { path: string }, app: TinyApp) => {
    const paths = await app.paths()
    return readSkillDoc(String(path ?? ''), paths.home)
  },

  /** Reveal a skill folder in Finder / Explorer. */
  'skills:reveal': async ({ path }: { path: string }, app: TinyApp) => {
    if (!path) return false
    await app.shell.reveal(path)
    return true
  },

  /** Point the catalog at another SKILL-ROUTE checkout. */
  'skills:setRoot': async ({ path }: { path: string }, app: TinyApp) =>
    setSkillRoot(app, String(path ?? '')),
}
