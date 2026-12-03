import { createId, type SkillLink } from '@/shared/types'

/** A fresh attachment record; the reducer de-dupes per (skill, project). */
export function makeSkillLink(skillId: string, projectId: string, note = ''): SkillLink {
  const stamp = new Date().toISOString()
  return {
    id: createId('link'),
    skillId,
    projectId,
    note,
    order: Date.now(),
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
  }
}
