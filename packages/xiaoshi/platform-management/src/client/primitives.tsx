/** Presentational building blocks shared by every XiaoShi settings page. */
import type { JSX, ReactNode } from 'react'
import { Button, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useId } from 'react'
import { inputStyle } from './styles.ts'
import type { ChannelState } from './wire.ts'

/** One column of a {@link Records} table. */
export interface RecordColumn {
  /** Column header text. */
  readonly label: string
  /** Fixed column width. */
  readonly width?: string | undefined
  /** Alignment class of the column. */
  readonly align?: string | undefined
}

/** One row of a {@link Records} table. */
export interface RecordRow {
  /** Stable row key. */
  readonly key: string
  /** Cell content, positionally aligned with the columns. */
  readonly cells: readonly ReactNode[]
}

/** Chrome options of one {@link action} button. */
export interface ActionOptions {
  /** Whether the button is the page's main action. */
  readonly primary?: boolean | undefined
  /** Whether the button refuses interaction. */
  readonly disabled?: boolean | undefined
  /** Compact control for a table row or composer toolbar. */
  readonly compact?: boolean | undefined
  /** Accessible name, when the visible label is not descriptive enough. */
  readonly accessibleName?: string | undefined
}

/** Props of {@link SettingsPage}. */
export interface SettingsPageProps {
  /** Page heading. */
  readonly title: string
  /** Secondary line under the heading. */
  readonly subtitle?: string | undefined
  /** Controls rendered at the heading's far edge. */
  readonly controls?: ReactNode
  /** Page body. */
  readonly children?: ReactNode | undefined
}

/** Props of {@link SettingsGroup}. */
export interface SettingsGroupProps {
  /** Group heading. */
  readonly title: string
  /** Secondary line under the heading. */
  readonly note?: string | undefined
  /** Group body. */
  readonly children?: ReactNode | undefined
}

/** Props of {@link Tag}. */
export interface TagProps {
  /** Tag content. */
  readonly children?: ReactNode | undefined
  /** Semantic tone of the tag. */
  readonly tone?: 'positive' | 'negative' | 'accent' | undefined
}

/** Props of {@link CellTitle}. */
export interface CellTitleProps {
  /** Primary cell line. */
  readonly title?: string | undefined
  /** Secondary cell line. */
  readonly detail?: ReactNode | undefined
}

/** Props of {@link Records}. */
export interface RecordsProps {
  /** Accessible name of the table. */
  readonly label: string
  /** Column definitions. */
  readonly columns: readonly RecordColumn[]
  /** Row definitions. */
  readonly rows: readonly RecordRow[]
}

/** Props of {@link Choices}. */
export interface ChoicesProps {
  /** Accessible name of the group. */
  readonly label: string
  /** Optional title beside the compact section tabs. */
  readonly heading?: string | undefined
  /** Options as `[id, text]` pairs. */
  readonly options: readonly (readonly [id: string, text: string])[]
  /** Whether the options refuse interaction. */
  readonly disabled?: boolean | undefined
  /** Selected option id. */
  readonly value: string
  /** Called with the id the reader picked. */
  readonly change: (id: string) => void
  /** Content of the selected panel. */
  readonly children: ReactNode
}

/** Props of {@link SearchField}. */
export interface SearchFieldProps {
  /** Accessible name and placeholder of the field. */
  readonly label: string
  /** Current text. */
  readonly value: string
  /** Called with the next text. */
  readonly change: (value: string) => void
}

/** Props of {@link Failure}. */
export interface FailureProps {
  /** Translate function of the owning namespace. */
  readonly t: (key: string) => string
  /** Failure text. */
  readonly message: string
  /** Retry action. */
  readonly retry?: (() => void) | undefined
}

/** Props of {@link Detail}. */
export interface DetailProps {
  /** Value label. */
  readonly label: string
  /** Value content. */
  readonly children?: ReactNode | undefined
}

/** Props of {@link Skeleton}. */
export interface SkeletonProps {
  /** Accessible name of the pending region. */
  readonly label: string
}

/**
 * One settings page frame: heading, optional subtitle and controls, then body.
 * @param props - page heading, controls and body.
 * @returns the page element.
 */
export function SettingsPage({ title, subtitle, controls, children }: SettingsPageProps): JSX.Element {
  return <div className="xs-settings">
    <header className="xs-heading">
      <div>
        <h2>{title}</h2>
        {subtitle === undefined ? null : <p>{subtitle}</p>}
      </div>
      {controls}
    </header>
    {children}
  </div>
}

/**
 * One titled group inside a settings page.
 * @param props - group heading, note and body.
 * @returns the group element.
 */
export function SettingsGroup({ title, note, children }: SettingsGroupProps): JSX.Element {
  return <section className="xs-group">
    <h3>{title}</h3>
    {note === undefined ? null : <p className="xs-group-meta">{note}</p>}
    {children}
  </section>
}

/**
 * One inline state line inside a box.
 * @param props - state text.
 * @returns the state element.
 */
export function SettingsState({ children }: { readonly children?: ReactNode | undefined }): JSX.Element {
  return <p className="xs-box xs-state">{children}</p>
}

/**
 * Placeholder rows that hold the page height while a read is in flight.
 * @param props - accessible name of the pending region.
 * @returns the skeleton element.
 */
export function Skeleton({ label }: SkeletonProps): JSX.Element {
  return <div className="xs-box xs-skeleton" role="status" aria-busy={true} aria-label={label}>
    <span /><span /><span />
  </div>
}

/**
 * One small status tag.
 * @param props - tag content and tone.
 * @returns the tag element.
 */
export function Tag({ children, tone }: TagProps): JSX.Element {
  return <span className="xs-tag" {...(tone === undefined ? {} : { 'data-tone': tone })}>{children}</span>
}

/**
 * A two-line cell title.
 * @param props - primary and secondary lines.
 * @returns the cell element.
 */
export function CellTitle({ title, detail }: CellTitleProps): JSX.Element {
  return <div>
    <span className="xs-cell-title">{title ?? '—'}</span>
    {detail === undefined || detail === null || detail === '' ? null : <span className="xs-subtext">{detail}</span>}
  </div>
}

/**
 * A responsive record table that folds into stacked rows on a narrow page.
 * @param props - accessible name, columns and rows.
 * @returns the table element.
 */
export function Records({ label, columns, rows }: RecordsProps): JSX.Element {
  return <div className="xs-box">
    <table className="xs-table" role="table" aria-label={label}>
      <colgroup>{columns.map(column => <col key={column.label} style={{ width: column.width }} />)}</colgroup>
      <thead role="rowgroup">
        <tr role="row">
          {columns.map(column => <th key={column.label} scope="col" role="columnheader" className={column.align}>
            {column.label}
          </th>)}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map(row => <tr key={row.key} role="row">
          {columns.map((column, index) => {
            const cell = row.cells[index]
            return <td key={column.label} role="cell" className={column.align}>
              <span className="xs-mobile-label" aria-hidden="true">{column.label}</span>
              {typeof cell === 'string' ? <span>{cell}</span> : cell}
            </td>
          })}
        </tr>)}
      </tbody>
    </table>
  </div>
}

/**
 * A segmented single-choice group.
 * @param props - accessible name, options, current value and change callback.
 * @returns the group element.
 */
export function Choices({ label, heading, options, value, change, disabled, children }: ChoicesProps): JSX.Element {
  const id = useId()
  const control = <SegmentedControl
    className="xs-choice"
    id={id}
    label={label}
    value={value}
    options={options.map(([value, label]) => ({ value, label }))}
    onChange={change}
    disabled={disabled ?? false}
  />
  return <div className="xs-content">
    {heading === undefined ? control : <div className="xs-toolbar">
      <h3 className="xs-iam-title">{heading}</h3>
      {control}
    </div>}
    {options.map(([option]) => {
      const tabId = id + '-' + option
      return <div key={option} role="tabpanel" id={tabId + '-panel'} aria-labelledby={tabId} hidden={option !== value}>
        {option === value ? children : null}
      </div>
    })}
  </div>
}

/**
 * A search input that fills the remaining toolbar width.
 * @param props - accessible name, current text and change callback.
 * @returns the field element.
 */
export function SearchField({ label, value, change }: SearchFieldProps): JSX.Element {
  return <div className="xs-filter">
    <input
      type="search"
      style={inputStyle}
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(event) => { change(event.target.value) }}
    />
  </div>
}

/**
 * A failure line with a retry action.
 * @param props - translate function, failure text and retry action.
 * @returns the failure element.
 */
export function Failure({ t, message, retry }: FailureProps): JSX.Element {
  return <div className="xs-box xs-state xs-toolbar xs-failure" role="alert">
    <span>{message}</span>
    {retry === undefined ? null : action(t('retry'), retry)}
  </div>
}

/**
 * A labelled value line inside a settings group.
 * @param props - value label and content.
 * @returns the line element.
 */
export function Detail({ label, children }: DetailProps): JSX.Element {
  return <div className="xs-detail">
    <span className="xs-detail-label">{label}</span>
    <span className="xs-detail-value">{children}</span>
  </div>
}

/**
 * One action button with the shared XiaoShi chrome.
 * @param label - visible button text.
 * @param onClick - click handler.
 * @param options - primary, disabled and accessible-name overrides.
 * @returns the button element.
 */
export function action(label: string, onClick: () => void, options: ActionOptions = {}): JSX.Element {
  return <Button
    variant={options.primary === true ? 'primary' : 'outline'}
    size={options.compact === true ? 'sm' : 'md'}
    onClick={onClick}
    disabled={options.disabled}
    aria-label={options.accessibleName}
  >{label}</Button>
}

/**
 * The failure or pending line of one channel read.
 * @param t - translate function of the owning namespace.
 * @param state - the read state.
 * @param retry - retry action.
 * @returns the failure or skeleton element, or null when the read stands.
 */
export function loadStatus(
  t: (key: string) => string,
  state: ChannelState<unknown>,
  retry?: () => void,
): JSX.Element | null {
  if (state.error !== null) {
    return <Failure t={t} retry={retry} message={state.error.message.trim() || t('failed')} />
  }
  return state.loading && state.data === undefined ? <Skeleton label={t('loading')} /> : null
}

/**
 * Previous/next controls of one paged table.
 * @param t - translate function of the owning namespace.
 * @param page - current one-based page.
 * @param hasNext - whether a later page exists.
 * @param setPage - page setter.
 * @param loading - whether a read is in flight.
 * @returns the controls, or null on a single page.
 */
export function pagination(
  t: (key: string) => string,
  page: number,
  hasNext: boolean,
  setPage: (page: number) => void,
  loading: boolean,
): JSX.Element | null {
  if (page === 1 && !hasNext) return null
  return <div className="xs-inline">
    {action(t('previous'), () => { setPage(page - 1) }, { disabled: page <= 1 || loading })}
    <span className="xs-subtext" aria-live="polite">{page}</span>
    {action(t('next'), () => { setPage(page + 1) }, { disabled: !hasNext || loading })}
  </div>
}
