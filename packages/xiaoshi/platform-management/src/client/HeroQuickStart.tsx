/** Blank-session quick-start suggestion cards for signed-in Rune tenants. */
import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { desktopBridge } from './desktop.ts'
import type { PLATFORM_NS } from './locales.ts'

type HeroQuickStartProps = PropsRuntime<'conversation.input.dock'> & PropsLocale<typeof PLATFORM_NS>

const QUICK_STARTS = [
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

function readActiveTenant(): string | undefined {
  const tenant = desktopBridge()?.xiaoshiIdentity?.()?.tenant
  return tenant?.name || tenant?.id
}

/**
 * Render suggested drafts for the current Rune tenant on a blank conversation.
 * @param props - the session, composer actions, and translated suggestions.
 * @returns The tenant status and quick-start grid when the draft is empty.
 */
export function HeroQuickStart({ session, input, useConversation, inputActions, t }: HeroQuickStartProps): JSX.Element | null {
  const [tenant, setTenant] = useState(readActiveTenant)
  useEffect(() => {
    setTenant(readActiveTenant())
    return desktopBridge()?.subscribeXiaoshiIdentity?.((identity) => {
      setTenant(identity?.tenant?.name || identity?.tenant?.id)
    })
  }, [])
  const hasActiveTargets = useConversation(snapshot => snapshot.activeTargets.size > 0)
  const isBlankHero = session.blank && !session.running && !session.promptAttempted && !hasActiveTargets
  if (tenant === undefined || !isBlankHero || input.draft.trim() !== '') return null

  return (
    <section className="xs-hero-quickstart" aria-label={t('quickStart')} data-rune-quickstart="">
      <p className="xs-hero-tenant"><span aria-hidden="true" />{t('connectedTenant', { tenant })}</p>
      <div className="xs-hero-grid">
        {QUICK_STARTS.map(card => (
          <button
            key={card.id}
            type="button"
            className="xs-hero-card"
            onClick={() => {
              inputActions.setDraft(t(card.promptKey))
              inputActions.persistDraft()
            }}
          >
            <span className="xs-hero-card-icon">{card.icon}</span>
            <span className="xs-hero-card-copy">
              <span className="xs-hero-card-title">{t(card.titleKey)}</span>
              <span className="xs-hero-card-hint">{t(card.hintKey)}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
