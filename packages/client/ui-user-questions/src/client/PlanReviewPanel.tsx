import { useMemo, useState, type ComponentProps } from 'react'
import {
  Button, extractMarkdownPlainText, IconEditOutlineRegular, MarkdownText, StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PendingQuestion, PlanReview, QuestionComposerProps } from './contract/slots.ts'
import css from './PlanReviewPanel.module.css'

/** The panel's own props: the question domain face, the narrowed review, and the locale seat. */
export type PlanReviewPanelProps =
  { pending: PendingQuestion; review: PlanReview; markdownLabels: ComponentProps<typeof MarkdownText>['labels'] }
  & Pick<QuestionComposerProps, 't' | 'renderSlot'>

/**
 * Optional-prop spread for a decision button's tooltip: `title` is optional on
 * the DOM props, and exactOptionalPropertyTypes rejects an explicit undefined.
 *
 * @param description - the asker's option description, when it carries one.
 * @returns The `title` prop to spread, or nothing.
 */
function tooltip(description: string | undefined): { title?: string } {
  return description === undefined ? {} : { title: description }
}

/**
 * Render plan review controls with an inline plan or a sidebar preview.
 *
 * @param props - the question domain face, the narrowed plan review, and `t`.
 * @returns The plan-review takeover for this request.
 */
export function PlanReviewPanel({ pending, review, t, renderSlot, markdownLabels }: PlanReviewPanelProps) {
  // Foreground decisions wait for the resolved frame; accepted Remote decisions
  // hide the panel. A failed send re-enables the buttons and shows the error.
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const settle = (send: () => Promise<void>, remote = false): void => {
    setBusy(true)
    setError(null)
    void send()
      .then(() => {
        if (!remote) return
        setBusy(false)
        void pending.dismiss().catch(() => { setError(t('status.sent')) })
      })
      .catch((cause: unknown) => {
        setBusy(false)
        setError(cause instanceof Error ? cause.message : String(cause))
      })
  }
  const decide = (label: string): void => {
    settle(() => pending.answer({ answers: [{ id: review.id, selected: [label] }] }), pending.snapshot().channel === 'rpc')
  }
  const summary = useMemo(() => {
    const title = extractMarkdownPlainText(review.plan, { mode: 'first-line' })
    const description = extractMarkdownPlainText(review.plan, { mode: 'first-paragraph' })
    return { title, description: description === title ? '' : description }
  }, [review.plan])
  const inline = review.presentation === 'inline'
  const revise = inline ? review.revise : undefined
  const decline = inline ? review.decline : undefined

  return (
    <div className={css.frame} data-plan-review-key={pending.key}>
      <section className={css.card} aria-label={review.question} aria-busy={busy}>
        <div className={css.strip}>
          <StateDot state={busy ? 'ongoing' : 'warning'} />
          {t('plan.header')}
          {!inline && (
            <div className={css.previewActions}>
              {renderSlot('conversation.plan-review.actions', { review, requestKey: pending.key })}
            </div>
          )}
        </div>
        {inline
          ? (
            <div className={css.inlinePlan} data-plan-review-scroll tabIndex={0} role="region" aria-label={t('plan.header')}>
              <MarkdownText text={review.plan} labels={markdownLabels} variant="compact" />
            </div>
          )
          : (
            <div className={css.summary}>
              <h3 className={css.title}>{summary.title}</h3>
              {summary.description !== '' && <p className={css.description}>{summary.description}</p>}
            </div>
          )}
        <div className={css.footer}>
          <div className={css.feedback} role="status">{error}</div>
          <div className={css.actions}>
            {decline === undefined
              ? (
                <Button
                  variant="outline" className={css.discuss} icon={<IconEditOutlineRegular size={14} />}
                  disabled={busy} onClick={() => { settle(() => pending.dismiss()) }}
                >
                  {t('plan.discuss')}
                </Button>
              )
              : (
                <Button variant="outline" {...tooltip(decline.description)} disabled={busy} onClick={() => { decide(decline.label) }}>
                  {decline.label}
                </Button>
              )}
            {revise && <Button variant="outline" icon={<IconEditOutlineRegular size={14} />}
              disabled={busy} onClick={() => { decide(revise.label) }}>{revise.label}</Button>}
            <Button
              variant="primary" {...tooltip(review.approve.description)}
              disabled={busy} onClick={() => { decide(review.approve.label) }}
            >
              {inline ? review.approve.label : t('plan.approve')}
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}
