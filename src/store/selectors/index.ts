/**
 * The read model, organised by scope:
 *
 *   entities  — the flat, mergeable pool (`state.entities`)
 *   workspace — the project-centric index and scopes (project / area)
 *   views     — how the current view groups that workspace
 *   predicates— domain tests used by both (open / today / overdue)
 *
 * Everything is re-exported here so `@/store/selectors` stays the one import a
 * component needs.
 */
export * from './entities'
export * from './workspace'
export * from './views'
export { isOpenTask, taskIsOverdue, taskIsToday } from '../predicates'
