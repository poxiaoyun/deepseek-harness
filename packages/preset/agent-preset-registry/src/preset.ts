import type { Volatile } from '@deepseek-ai/cordis'
/** Public preset roster and selection configuration. */
/** One declared preset and its current activation failure, if any. */
export interface AgentPreset {
  readonly id: string
  readonly name?: string
  readonly description?: string
  readonly order?: number
  readonly broken?: string
}

/** Registry selection policy. */
export interface Config {
  /** Deployment default when the caller omits a preset. Without one, such a caller fails. */
  default?: string
  /** Historical preset IDs that resolve to the deployment default when their declarations are removed. */
  retiredPresets?: readonly string[]
  /** User-selected default; edited through Settings. */
  selectedDefault: Volatile<string | undefined>
}
