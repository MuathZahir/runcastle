import type { inferRouterOutputs } from '@trpc/server'
import type { TRPCClientErrorLike } from '@trpc/client'
import type { UseTRPCQueryResult } from '@trpc/react-query/shared'
import type { AppRouter } from '@runcastle/server'

/**
 * Router output types inferred straight from the server's `AppRouter` — no
 * dependency on internal server service types (the web tsconfig only maps
 * `@runcastle/server` to the router barrel). These are the exact wire shapes the
 * UI renders.
 */
export type RouterOutputs = inferRouterOutputs<AppRouter>

export type FeatureListItem = RouterOutputs['feature']['list'][number]
export type FeatureFull = RouterOutputs['feature']['get']
/** A project at a glance: its feature counts and the rows of its features in flight (`feature.overview`). */
export type ProjectOverview = RouterOutputs['feature']['overview']
/** An epic ready to complete, from its project's overview. */
export type EpicOffer = ProjectOverview['epicOffers'][number]
export type DocSummary = FeatureFull['docs'][number]
export type Project = RouterOutputs['project']['list'][number]
export type BranchList = RouterOutputs['project']['branches']
export type SettingsView = RouterOutputs['settings']['get']
export type SettingField = SettingsView['fields'][number]
/** Settings → Models and This project's model table (a-models-page-you-can-scan). */
export type ModelTableView = RouterOutputs['settings']['modelTable']
export type PrepView = RouterOutputs['project']['prep']
export type ProjectFinding = PrepView['findings'][number]
/** A drive prerequisite this host is missing — the review page's standing notice. */
export type DrivePrerequisite = RouterOutputs['project']['drivePrerequisites']['missing'][number]
/** The live project conversation (decision 20), or null when none is open. */
export type ProjectSession = RouterOutputs['project']['projectSession']
/** One row of the project's conversation list (decision 5). */
export type ProjectConversation = RouterOutputs['project']['conversations'][number]
/** One row of a feature's session switcher (several-sessions-per-feature decision 10). */
export type FeatureSessionEntry = RouterOutputs['feature']['sessions'][number]
/** One of a feature's workers, with its preview's pass-through path (interactive-workers). */
export type WorkerListRow = RouterOutputs['worker']['list'][number]
/** Whether what was sent to a feature's agent has reached one yet (decision 28). */
export type LeadDelivery = RouterOutputs['notes']['delivery']

/**
 * A `useQuery` result carrying a named data shape — for components that accept a
 * query as a prop. Annotate those props with this, never with
 * `ReturnType<typeof trpc.x.y.useQuery>`: that reads the *uninstantiated* hook
 * overload, whose `TData` is unconstrained in that position, so it erases to
 * `unknown` and every property access off `.data` collapses.
 */
export type QueryResult<TData> = UseTRPCQueryResult<TData, TRPCClientErrorLike<AppRouter>>
