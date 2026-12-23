import * as z from 'zod'
import {
  designServerStatus,
  designStamp,
  heartbeatDesignServer,
  rememberDesignPath,
  restartDesignServer,
  startDesignServer,
  stopDesignServer,
} from '../../services/design'
import { DesignReport } from '@runcastle/core'
import {
  approveDesign,
  listDesigns,
  markDesignSeen,
  reportDesign,
} from '../../services/designs'
import { phoneDesignPort } from '../../services/phone-link'
import { publicProcedure, router } from '../context'

/**
 * The web's side of a feature's design server (design-mode decision 3). The
 * agent starts it with a command over MCP; the web only ever starts it from the
 * recorded one (Open in design, Restart server), remembers the path it opened, keeps it alive
 * while the design view is on screen, and stops it. Its Select area puts a crop
 * in the chat's composer, on the web side. Thin over `services/design.ts`,
 * which owns the events. The feature's design record — the list, the human's
 * Approve, and what they have opened — is thin over `services/designs.ts`.
 */
export const designRouter = router({
  /**
   * The server's state, and the design pass-through's port (decisions 23, 26):
   * every place a design opens loads it through that port on the page's own
   * host, never the design server's localhost address.
   */
  status: publicProcedure
    .input(z.object({ featureId: z.string() }))
    .query(({ ctx, input }) => ({ ...designServerStatus(ctx, input.featureId), passPort: phoneDesignPort(ctx.config) })),

  start: publicProcedure
    .input(z.object({ featureId: z.string() }))
    .mutation(({ ctx, input }) => startDesignServer(ctx, input.featureId)),

  /** The design view's Restart server: stop whatever runs, start from the recorded command. */
  restart: publicProcedure
    .input(z.object({ featureId: z.string() }))
    .mutation(({ ctx, input }) => restartDesignServer(ctx, input.featureId)),

  /** The design view opened at an explicit path (Open in design): `status.lastPath` hands it back on a bare reopen. */
  showPath: publicProcedure
    .input(z.object({ featureId: z.string(), path: z.string().min(1) }))
    .mutation(({ input }) => {
      rememberDesignPath(input.featureId, input.path)
      return { ok: true as const }
    }),

  /** Whether a page loaded earlier is still the design as it is now: the same stamp means nothing changed. */
  stamp: publicProcedure
    .input(z.object({ featureId: z.string() }))
    .query(async ({ ctx, input }) => ({ stamp: await designStamp(ctx, input.featureId) })),

  heartbeat: publicProcedure
    .input(z.object({ featureId: z.string() }))
    .mutation(({ input }) => ({ running: heartbeatDesignServer(input.featureId) })),

  stop: publicProcedure
    .input(z.object({ featureId: z.string() }))
    .mutation(async ({ ctx, input }) => ({
      stopped: await stopDesignServer(ctx, input.featureId, 'stopped'),
    })),

  /** The feature's recorded designs (designs-and-the-plan-get-their-own-place decision 6). */
  list: publicProcedure
    .input(z.object({ featureId: z.string() }))
    .query(({ ctx, input }) => ({ designs: listDesigns(ctx, input.featureId) })),

  /** The human's Approve on an opened design (decisions 8, 25): quiet until the last waiting one. */
  approve: publicProcedure
    .input(z.object({ designId: z.string() }))
    .mutation(({ ctx, input }) => approveDesign(ctx, input.designId)),

  /**
   * A design page's state and tweak values, relayed by the Design tab
   * (agents-see-the-tweaks-you-picked decisions 5, 6): kept on the design, told to nobody.
   */
  report: publicProcedure
    .input(z.object({ designId: z.string(), report: DesignReport }))
    .mutation(({ ctx, input }) => {
      reportDesign(ctx, input.designId, input.report)
      return { ok: true as const }
    }),

  /** The human opened a design in the Design tab. */
  seen: publicProcedure
    .input(z.object({ designId: z.string() }))
    .mutation(({ ctx, input }) => markDesignSeen(ctx, input.designId)),
})
