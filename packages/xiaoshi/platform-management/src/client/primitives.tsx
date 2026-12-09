/** Presentational building blocks shared by every XiaoShi settings page. */
import type { JSX, ReactNode } from 'react'
import { accountStackStyle, buttonStyle, cardStyle, inputStyle, sectionTitleStyle, statLabelStyle } from './styles.ts'
import type { ChannelState, ScopeOption } from './wire.ts'

/** One metric cell of a {@link Metrics} grid. */
export type MetricRow = readonly [label: string, value: ReactNode, key?: string]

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
  readonly tone?: 'positive' | 'negative' | undefined
}

/** Props of {@link CellTitle}. */
export interface CellTitleProps {
  /** Primary cell line. */
  readonly title?: string | undefined
  /** Secondary cell line. */
  readonly detail?: ReactNode | undefined
}

/** Props of {@link Metrics}. */
export interface MetricsProps {
  /** Metric cells. */
  readonly items: readonly MetricRow[]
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
  /** Options as `[id, text]` pairs. */
  readonly options: readonly (readonly [id: string, text: string])[]
  /** Selected option id. */
  readonly value: string
  /** Called with the id the reader picked. */
  readonly change: (id: string) => void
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
  readonly retry: () => void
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
 * A definition grid of metric cells.
 * @param props - metric cells.
 * @returns the grid element.
 */
export function Metrics({ items }: MetricsProps): JSX.Element {
  return <dl className="xs-box xs-metrics">
    {items.map(([label, value, key]) => <div key={key ?? label}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>)}
  </dl>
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
export function Choices({ label, options, value, change }: ChoicesProps): JSX.Element {
  return <div className="xs-choice" role="group" aria-label={label}>
    {options.map(([id, text]) => <button
      key={id}
      type="button"
      aria-pressed={id === value}
      onClick={() => { change(id) }}
    >{text}</button>)}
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
    {action(t('retry'), retry)}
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
  const primary = options.primary ?? false
  const disabled = options.disabled ?? false
  return <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    {...(options.accessibleName === undefined ? {} : { 'aria-label': options.accessibleName })}
    style={{
      ...buttonStyle(primary),
      height: 'auto',
      minHeight: 32,
      opacity: disabled ? 0.56 : 1,
      cursor: disabled ? 'default' : 'pointer',
    }}
  >{label}</button>
}

/**
 * One card section with an uppercase caption.
 * @param title - caption text.
 * @param children - section body.
 * @returns the section element.
 */
export function section(title: string, ...children: ReactNode[]): JSX.Element {
  return <section style={{ ...cardStyle, display: 'grid', gap: 12, minWidth: 0 }}>
    <h3 style={{ ...sectionTitleStyle, margin: 0 }}>{title}</h3>
    {children}
  </section>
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
  retry: () => void,
): JSX.Element | null {
  if (state.error !== null) return <Failure t={t} retry={retry} message={state.error.message === '' ? t('failed') : state.error.message} />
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

/**
 * One labelled checkbox.
 * @param label - visible label text.
 * @param checked - whether the box is checked.
 * @param onChange - called with the next checked state.
 * @param disabled - whether the box refuses interaction.
 * @returns the labelled checkbox element.
 */
export function checkOption(
  label: string,
  checked: boolean,
  onChange: (checked: boolean) => void,
  disabled: boolean,
): JSX.Element {
  return <label className="xs-inline">
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(event) => { onChange(event.target.checked) }}
    />
    {label}
  </label>
}

/** Props of {@link ScopeSelect}. */
export interface ScopeSelectProps {
  /** Visible label of the select. */
  readonly label: string
  /** Selected option id, when one is selected. */
  readonly value: string | undefined
  /** Options the reader may pick. */
  readonly options: readonly ScopeOption[]
  /** Text of the explicit empty choice. */
  readonly emptyLabel: string
  /** Whether the select refuses interaction. */
  readonly disabled: boolean
  /** Called with the picked id, or an empty string to clear it. */
  readonly onChange: (id: string) => void
}

/**
 * One select bound to a `{ id, name }` option list, with an explicit empty
 * choice.
 * @param props - label, options, current value and change callback.
 * @returns the labelled select element.
 */
export function ScopeSelect({ label, value, options, emptyLabel, disabled, onChange }: ScopeSelectProps): JSX.Element {
  return <label style={accountStackStyle}>
    <span style={statLabelStyle}>{label}</span>
    <select
      style={inputStyle}
      value={value ?? ''}
      disabled={disabled}
      onChange={(event) => { onChange(event.target.value) }}
    >
      <option key="__none" value="">{emptyLabel}</option>
      {options.map(option => <option key={option.id} value={option.id}>{option.name ?? option.id}</option>)}
    </select>
  </label>
}
