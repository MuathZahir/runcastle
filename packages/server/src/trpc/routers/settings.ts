import { AgentRuntime, EffortLevel, ModelRowKey, SettingsUpdateInput } from '@runcastle/core'
import * as z from 'zod'
import { getSettings, updateSettings } from '../../services/settings'
import { refreshModelDiscovery } from '../../services/model-discovery'
import { addModel, modelTable, removeModel, setModelNote, setModelRow } from '../../services/model-settings'
import { publicProcedure, router } from '../context'

/** A change to one row of the model table: cells set or cleared (`null` follows), or the row reset. */
const RowChange = z.union([
  z.literal('reset'),
  z.object({
    model: z.string().min(1).nullable().optional(),
    effort: EffortLevel.nullable().optional(),
    fast: z.boolean().nullable().optional(),
  }),
])

/**
 * Settings router (SPEC §4, issue #46). `get` resolves the scope-aware settings
 * surface (globals without a project id, `project ?? global` with one); `update`
 * writes a global default or a per-project override. Env-locked fields and
 * type-invalid values are rejected by the service.
 *
 * The model table (a-models-page-you-can-scan) has its own read and writes:
 * rows, the notes that offer models to agents, and models added by hand,
 * globally or for one project (`projectId`).
 */
export const settingsRouter = router({
  get: publicProcedure
    .input(z.object({ projectId: z.string().optional() }).optional())
    .query(({ ctx, input }) => getSettings(ctx, input?.projectId)),

  update: publicProcedure
    .input(SettingsUpdateInput)
    .mutation(({ ctx, input }) => updateSettings(ctx, input)),

  refreshModels: publicProcedure.mutation(({ ctx }) => refreshModelDiscovery(ctx)),

  modelTable: publicProcedure
    .input(z.object({ projectId: z.string().optional() }).optional())
    .query(({ ctx, input }) => modelTable(ctx, input?.projectId)),

  setModelRow: publicProcedure
    .input(z.object({ projectId: z.string().optional(), row: ModelRowKey, change: RowChange }))
    .mutation(({ ctx, input }) => setModelRow(ctx, input)),

  setModelNote: publicProcedure
    .input(z.object({ projectId: z.string().optional(), id: z.string().min(1), note: z.string().nullable(), hidden: z.boolean().optional() }))
    .mutation(({ ctx, input }) => setModelNote(ctx, input)),

  addModel: publicProcedure
    .input(z.object({ id: z.string().min(1), runtime: AgentRuntime }))
    .mutation(({ ctx, input }) => addModel(ctx, input)),

  removeModel: publicProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(({ ctx, input }) => removeModel(ctx, input)),
})
