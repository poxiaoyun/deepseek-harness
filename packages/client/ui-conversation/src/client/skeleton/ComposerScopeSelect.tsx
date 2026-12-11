import { useState } from 'react'
import clsx from 'clsx'
import {
  IconChevronDownOutlineRegular, IconLayersOutlineMedium, IconWarningOutlineRegular, Menu,
  type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ComposerScopeSelectProps } from '../contract/slots.ts'
import css from './ComposerScopeSelect.module.css'

/** Render the platform scope as one path-like control beside the model selector. */
export function ComposerScopeSelect({
  label, levels, disabled, busy, clearLabel, retryLabel, onRetry,
}: ComposerScopeSelectProps) {
  const [open, setOpen] = useState(false)
  const active = open && !disabled && !busy
  const cluster = levels.find(level => level.kind === 'cluster')
  const workspace = levels.find(level => level.kind === 'workspace')
  const failed = levels.find(level => level.error !== undefined)
  const Icon = failed === undefined ? IconLayersOutlineMedium : IconWarningOutlineRegular
  const items: MenuEntry[] = []
  const selectedIds: string[] = []
  for (const [index, level] of levels.entries()) {
    if (index > 0) items.push({ type: 'separator', id: `${level.kind}:separator` })
    if (level.error !== undefined) {
      items.push({ type: 'label', id: `${level.kind}:error`, text: level.error }, { id: 'retry', label: retryLabel })
    }
    items.push({ type: 'label', id: `${level.kind}:heading`, text: level.label })
    if (level.options.length === 0) items.push({ type: 'label', id: `${level.kind}:empty`, text: level.emptyLabel })
    for (const option of level.options) {
      const id = `${level.kind}:${option.id}`
      if (option.id === level.value) selectedIds.push(id)
      items.push({ id, label: option.name })
    }
    if (level.value !== undefined) items.push({ id: `${level.kind}:clear`, label: clearLabel })
  }
  const path = cluster?.value === undefined ? label : [cluster.value, workspace?.value].filter(Boolean).join(' / ')
  return <Menu
    className={css.anchor}
    listClassName={css.list}
    open={active}
    items={items}
    selectedIds={selectedIds}
    onSelect={(id) => {
      setOpen(false)
      if (id === 'retry') { onRetry(); return }
      const cut = id.indexOf(':')
      const level = levels.find(item => item.kind === id.slice(0, cut))
      if (level === undefined) return
      const value = id.slice(cut + 1)
      level.onSelect(value === 'clear' ? '' : value)
    }}
    onClose={() => { setOpen(false) }}
    side="top"
    portal
    autoFocus
    maxVisibleRows={12}
    anchor={<button
      type="button"
      className={css.trigger}
      aria-label={path}
      aria-haspopup="menu"
      aria-expanded={active}
      aria-busy={busy}
      title={failed?.error ?? path}
      disabled={disabled || busy}
      onClick={() => { setOpen(!active) }}
    >
      <span className={clsx(css.icon, failed !== undefined && css.warning)} aria-hidden>
        <Icon />
      </span>
      <span className={css.label}>
        {cluster?.value ?? label}
        {workspace?.value === undefined ? null : <><span className={css.separator}>/</span>{workspace.value}</>}
      </span>
      <span className={clsx(css.chevron, active && css.open)} aria-hidden><IconChevronDownOutlineRegular /></span>
    </button>}
  />
}
