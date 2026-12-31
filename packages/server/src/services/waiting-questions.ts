import { openQuestions, type EpicColor, type EpicIconId, type Feature, type SessionRow, type ThreadQuestion } from '@runcastle/core'
import { and, asc, eq } from 'drizzle-orm'
import { features } from '../db/schema'
import type { AppCtx } from '../db/types'
import { featureSessions, getSessionRow, projectSessions } from '../launcher/sessions'
import { chatName } from '../threads/chat-name'
import { threadQuestions } from '../threads/read'
import { listProjects } from './projects'
import { rowToFeature } from './repo'

/**
 * One queue for every waiting question (one-queue-for-every-waiting-question):
 * the open pushed questions of every chat that can push one — each started
 * feature's lead, each open epic and the orchestrator — across a project, or across every open
 * project. Questions live only in their thread's log, so this reads each
 * thread's (cached) fold; nothing else stores them.
 */

/** An epic as a question's line names it: its chat, its name, and its look (colour and icon) where it has one. */
export type QuestionEpic = {
  threadId: string
  name: string
  color?: EpicColor
  icon?: EpicIconId
  /** The project's one lasting orchestrator chat, no epic: its name is "Orchestrator" and it has no look. */
  orchestrator?: true
}

/** Where a question was asked: a feature's lead chat, or a project chat's own (an epic's, or the orchestrator's). */
export type QuestionHome =
  | { kind: 'feature'; featureId: string; slug: string; title: string; epic: QuestionEpic | null }
  | ({ kind: 'epic' } & QuestionEpic)

/** An open question with the chat it waits in and that chat's place. */
export type WaitingQuestion = ThreadQuestion & {
  threadId: string
  projectId: string
  projectName: string
  home: QuestionHome
}

/**
 * The open questions of `projectId`, or of every open project when absent.
 * A chat's questions stay together in push order; chats come oldest waiting
 * first, so the queue starts with what has waited longest.
 */
export function waitingQuestions(ctx: AppCtx, projectId?: string): WaitingQuestion[] {
  const projects = listProjects(ctx).filter((p) => projectId === undefined || p.id === projectId)
  const chats: WaitingQuestion[][] = []
  for (const project of projects) {
    const base = { projectId: project.id, projectName: project.name }
    for (const row of projectSessions(ctx, project.id, 'project')) {
      if (row.closedAt !== undefined) continue
      const open = openOf(row)
      if (open.length) chats.push(open.map((q) => ({ ...q, ...base, threadId: row.id, home: { kind: 'epic', ...epicOf(row) } })))
    }
    for (const feature of activeFeatures(ctx, project.id)) {
      for (const row of featureSessions(ctx, feature.id, ['chat'])) {
        const open = openOf(row)
        if (!open.length) continue
        const home = featureHome(ctx, feature)
        chats.push(open.map((q) => ({ ...q, ...base, threadId: row.id, home })))
      }
    }
  }
  return chats.sort((a, b) => a[0]!.at - b[0]!.at).flat()
}

function openOf(row: SessionRow): ThreadQuestion[] {
  return openQuestions(threadQuestions(row.id))
}

function activeFeatures(ctx: AppCtx, projectId: string): Feature[] {
  return ctx.db
    .select()
    .from(features)
    .where(and(eq(features.projectId, projectId), eq(features.status, 'active')))
    .orderBy(asc(features.createdAt))
    .all()
    .map(rowToFeature)
}

function featureHome(ctx: AppCtx, feature: Feature): QuestionHome {
  const epicRow = feature.chatId ? getSessionRow(ctx, feature.chatId) : null
  return {
    kind: 'feature',
    featureId: feature.id,
    slug: feature.slug,
    title: feature.title,
    epic: epicRow ? epicOf(epicRow) : null,
  }
}

function epicOf(row: SessionRow): QuestionEpic {
  if (row.orchestrator) return { threadId: row.id, name: chatName(row), orchestrator: true }
  return {
    threadId: row.id,
    name: chatName(row),
    ...(row.epicColor ? { color: row.epicColor } : {}),
    ...(row.epicIcon ? { icon: row.epicIcon } : {}),
  }
}
