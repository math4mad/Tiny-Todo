/**
 * The tiny API surface, assembled from one module per domain.
 *
 * Every handler keeps the original `api['name']` key, so the page (and the
 * `tiny.api['name']` bridge) sees exactly the same methods as before.
 */
import { agentsApi } from './agents'
import { assistantApi } from './assistant'
import { blackboardApi } from './blackboard'
import { chatApi } from './chat'
import { libraryApi } from './library'
import { modelDefaultsApi } from './modelDefaults'
import { projectsApi } from './projects'
import { roomsApi } from './rooms'
import { runtimeApi } from './runtime'
import { seatsApi } from './seats'
import { skillsApi } from './skills'
import { syncApi } from './sync'

export const api: Record<string, TinyApiHandler> = {
  ...assistantApi,
  ...libraryApi,
  ...modelDefaultsApi,
  ...chatApi,
  ...roomsApi,
  ...seatsApi,
  ...syncApi,
  ...skillsApi,
  ...agentsApi,
  ...projectsApi,
  ...blackboardApi,
  ...runtimeApi,
}
