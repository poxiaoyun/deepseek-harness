/** Blank-session quick-start suggestion cards for signed-in Rune tenants. */
import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { action } from './primitives.tsx'
import { desktopBridge } from './desktop.ts'
import type { PLATFORM_NS } from './locales.ts'

type Dock = PropsRuntime<'conversation.input.dock'>
type HeroQuickStartProps = Dock & PropsLocale<typeof PLATFORM_NS> & { openLocalSession: (id: Dock['sessionId']) => void }

// Interaction kinds come from independently mounted client plugins.
function sessionPriority(kind: string | undefined, running: boolean): number {
  if (kind === 'approval' || kind === 'plan-review') return 0
  if (kind === 'question') return 1
  return running ? 2 : 3
}

type ResumeProps = Pick<HeroQuickStartProps, 'useSessions' | 'useWorkspaces' | 'useSessionStatus' | 'openLocalSession' | 't'>
  & { sessionId?: Dock['sessionId'] }

/**
 * Show active local conversations across workspaces, or the top three in the home workspace.
 * @param props - Navigation and session stores, with an optional home session.
 * @returns Local conversation links without any replay or submission.
 */
export function LocalSessions({ useSessions, useWorkspaces, useSessionStatus, sessionId, openLocalSession, t }: ResumeProps) {
  const list = useSessions(state => state)
  const workspace = useWorkspaces(state =>
    sessionId === undefined ? undefined : state.items.find(item => item.sessionIds.includes(sessionId)))
  const archived = useWorkspaces(state => state.archivedSessionIds)
  const statuses = useSessionStatus(state => state)
  if (sessionId !== undefined && !workspace) return null
  const hidden = new Set(archived)
  const rows = (workspace?.sessionIds ?? list.ids).flatMap((id) => {
    const entry = list.byId[id]
    if (!entry || entry.blank || id === sessionId || hidden.has(id) || entry.origin === 'subagent' || entry.origin === 'side') return []
    const status = statuses.get(id)
    const priority = sessionPriority(status?.pendingInteraction?.kind, status?.running ?? entry.running)
    return sessionId === undefined && priority === 3 ? [] : [{ entry, priority }]
  }).sort((a, b) => a.priority - b.priority || b.entry.updatedAt - a.entry.updatedAt).slice(0, sessionId === undefined ? undefined : 3)
  if (rows.length === 0) return null
  const labels = [t('quickApproval'), t('quickAnswer'), t('quickRunning'), t('quickResume')]
  return (
    <div className="xs-resume">
      <h3>{t(sessionId === undefined ? 'activeLocal' : 'quickLocal')}</h3>
      {rows.map(({ entry, priority }) => (
        <button key={entry.id} type="button" onClick={() => { openLocalSession(entry.id) }}>
          <span>{entry.title || t('quickUntitled')}</span>
          <span data-active={priority < 3}>{labels[priority]} →</span>
        </button>
      ))}
    </div>
  )
}

const QUICK_STARTS = [
  {
    id: 'deploy',
    titleKey: 'quickDeployTitle',
    hintKey: 'quickDeployHint',
    promptKey: 'quickDeployPrompt',
    icon: (
      <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 2.2l6 3.4v6.8l-6 3.4-6-3.4V5.6z" />
        <path d="M3 5.6L9 9l6-3.4M9 9v6.8" />
      </svg>
    ),
  },
  {
    id: 'monitor',
    titleKey: 'quickMonitorTitle',
    hintKey: 'quickMonitorHint',
    promptKey: 'quickMonitorPrompt',
    icon: (
      <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2.5 13.5l4-4 3 2.5 6-6.5" />
        <path d="M12 5.5h3.5V9" />
      </svg>
    ),
  },
  {
    id: 'dataset',
    titleKey: 'quickDatasetTitle',
    hintKey: 'quickDatasetHint',
    promptKey: 'quickDatasetPrompt',
    icon: (
      <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
        <ellipse cx={9} cy={4} rx={6} ry={2.5} />
        <path d="M3 4v10a6 2.5 0 0 0 12 0V4M3 9a6 2.5 0 0 0 12 0" />
      </svg>
    ),
  },
  {
    id: 'batch',
    titleKey: 'quickBatchTitle',
    hintKey: 'quickBatchHint',
    promptKey: 'quickBatchPrompt',
    icon: (
      <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" aria-hidden="true">
        <path d="m9 2 7 3.5L9 9 2 5.5 9 2ZM2 9l7 3.5L16 9M2 12.5 9 16l7-3.5" />
      </svg>
    ),
  },
] as const

const MORE_ACTIONS = [
  {
    id: 'cluster',
    titleKey: 'quickClusterTitle',
    hintKey: 'quickClusterHint',
    promptKey: 'quickClusterPrompt',
    icon: (
      <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x={2.5} y={3} width={13} height={4.5} rx={1.2} />
        <rect x={2.5} y={10.5} width={13} height={4.5} rx={1.2} />
        <circle cx={5.2} cy={5.25} r={0.8} fill="currentColor" stroke="none" />
        <circle cx={5.2} cy={12.75} r={0.8} fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    id: 'usage',
    titleKey: 'quickUsageTitle',
    hintKey: 'quickUsageHint',
    promptKey: 'quickUsagePrompt',
    icon: (
      <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x={2.5} y={4} width={13} height={10} rx={1.8} />
        <path d="M2.5 7.5h13" />
      </svg>
    ),
  },
] as const

/**
 * Start desktop sign-in from a guest surface.
 * @param props - Platform translation function and optional home-page hint.
 * @returns The sign-in control when the desktop bridge supports it.
 */
export function GuestActions({ t, home = false }: PropsLocale<typeof PLATFORM_NS> & { home?: boolean }) {
  const [state, setState] = useState<'idle' | 'opening' | 'failed'>('idle')
  const signIn = desktopBridge()?.xiaoshiSignIn
  if (!signIn) return null
  const open = async () => {
    if (state === 'opening') return
    setState('opening')
    try {
      await signIn()
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return (
    <div className="xs-hero-quickstart">
      <div className="xs-hero-grid">
        {action(t('quickSignIn'), () => { void open() }, { disabled: state === 'opening' })}
        {home && <span className="xs-hero-tenant">{t('quickCustom')}</span>}
      </div>
      {state === 'failed' && <div role="alert" className="xs-hero-tenant">{t('quickSignInFailed')}</div>}
    </div>
  )
}

function readActiveTenant(): string | undefined {
  const tenant = desktopBridge()?.xiaoshiIdentity?.()?.tenant
  return tenant?.name || tenant?.id
}

/**
 * Render suggested drafts for the current Rune tenant on a blank conversation.
 * @param props - the session, composer actions, and translated suggestions.
 * @returns Sign-in guidance or tenant actions and local conversations on an empty draft.
 */
export function HeroQuickStart(props: HeroQuickStartProps): JSX.Element | null {
  const { session, input, useConversation, inputActions, t } = props
  const [tenant, setTenant] = useState(readActiveTenant)
  useEffect(() => {
    setTenant(readActiveTenant())
    return desktopBridge()?.subscribeXiaoshiIdentity?.((identity) => {
      setTenant(identity?.tenant?.name || identity?.tenant?.id)
    })
  }, [])
  const hasActiveTargets = useConversation(snapshot => snapshot.activeTargets.size > 0)
  const isBlankHero = session.blank && !session.running && !session.promptAttempted && !hasActiveTargets
  if (!isBlankHero || input.draft.trim() !== '') return null
  if (tenant === undefined) return <GuestActions t={t} home />

  const action = (card: (typeof QUICK_STARTS | typeof MORE_ACTIONS)[number]) => (
    <button
      key={card.id}
      type="button"
      className="xs-hero-card"
      title={t(card.hintKey)}
      onClick={() => {
        inputActions.setDraft(t(card.promptKey))
        inputActions.persistDraft()
      }}
    >
      <span className="xs-hero-card-icon">{card.icon}</span>
      {t(card.titleKey)}
    </button>
  )

  return (
    <section className="xs-hero-quickstart" aria-label={t('quickStart')} data-rune-quickstart="">
      <div className="xs-hero-grid">{QUICK_STARTS.map(action)}</div>
      <details className="xs-hero-more">
        <summary>{t('quickMore')}</summary>
        <div className="xs-hero-grid">{MORE_ACTIONS.map(action)}</div>
      </details>
      <p className="xs-hero-tenant"><span aria-hidden="true" />{t('connectedTenant', { tenant })}</p>
      <LocalSessions {...props} />
    </section>
  )
}
