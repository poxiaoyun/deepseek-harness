/** Place recorded AIRouter results outside the conversation's process disclosure. */
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-tool-registry-ptc/client'
import { AIROUTER_PRESENTATION, isAirouterReport, type AirouterReport } from '../report.ts'

declare module '@deepseek-ai/dsh-client-ui-chat/client' {
  interface ChatNodeDataMap {
    /** AIRouter usage, audit or balance card recorded when the tool completed. */
    'rune-airouter-report': AirouterReport
  }
}

const TOOLS = new Set(['airouter_usage', 'airouter_audit', 'airouter_balance', 'airouter_operations', 'airouter_channels', 'rune_boss_call'])

function observation(event: Parameters<ConversationNodeDefinition['match']>[0]) {
  if (event.type === 'tool/result' && event.surfaceOp === 'append' && event.data.message.isError !== true) {
    return { id: String(event.data.message.source.callId), meta: event.data.meta }
  }
  if (event.type === 'tool/ptc-dispatch' && TOOLS.has(event.data.name) && !event.data.isError) {
    return { id: String(event.data.subCallId), meta: event.data.meta }
  }
  return undefined
}

/** The standalone AIRouter card, keyed by the tool call that produced it. */
export const airouterDefinition: ConversationNodeDefinition<AirouterReport | undefined> = {
  kind: AIROUTER_PRESENTATION,
  target: 'chat',
  match: (event) => {
    const result = observation(event)
    if (result === undefined) return null
    const { meta } = result
    if (meta === null || typeof meta !== 'object' || Array.isArray(meta) || meta.kind !== AIROUTER_PRESENTATION) return null
    return { id: result.id, role: 'start' }
  },
  start: (_context, { event }) => {
    const meta = observation(event)?.meta
    const report = meta !== null && typeof meta === 'object' && !Array.isArray(meta) ? meta.report : undefined
    return isAirouterReport(report) ? report : undefined
  },
  update: context => context.state,
  buildViewNode: ({ key, id, start, state }) => start === undefined || state === undefined ? null : ({
    key, id, kind: AIROUTER_PRESENTATION, target: 'chat', anchorSeq: start.event.seq, location: start.location,
    visibility: 'visible', groupTree: 'turn', data: state,
  } satisfies ChatNode<typeof AIROUTER_PRESENTATION>),
}
