/** Operations available to the isolated native welcome renderer. */

import type { DesktopLocale } from './locale.ts'

/** Private native welcome channels, installed only while its window exists. */
export const WELCOME_IPC = {
  runeLogo: 'dsh-welcome:rune-logo',
  chooseRuneLogo: 'dsh-welcome:choose-rune-logo',
  resetRuneLogo: 'dsh-welcome:reset-rune-logo',
  startupEnvironment: 'dsh-welcome:startup-environment',
  applyStartupEnvironment: 'dsh-welcome:apply-startup-environment',
} as const

/** A current IAM tenant and its availability. */
export interface WelcomeTenant {
  readonly id: string
  readonly name: string
  readonly enabled: boolean
}

/** Display-only IAM snapshot safe to publish to the workspace renderer. */
export interface WelcomeIdentity {
  readonly signedIn: true
  readonly user?: { readonly name?: string; readonly displayName?: string; readonly email?: string }
  readonly avatar?: string
  readonly tenant?: WelcomeTenant
}

/** Non-secret environment variables the native welcome window can override. */
export const WELCOME_ENV_KEYS = ['DSH_HOME', 'XIAOSHI_APISERVER_URL'] as const

/** One supported startup environment variable. */
export type WelcomeEnvironmentKey = typeof WELCOME_ENV_KEYS[number]

/** Values scoped to the supported startup variables. */
export type WelcomeEnvironment = Partial<Record<WelcomeEnvironmentKey, string>>

/** Saved overrides and the launch values restored when a field is left empty. */
export interface WelcomeEnvironmentState {
  readonly overrides: WelcomeEnvironment
  readonly inherited: WelcomeEnvironment
}

/** Outcome of saving settings and scheduling the app restart. */
export type WelcomeEnvironmentResult =
  | { readonly ok: true; readonly restarting: boolean }
  | { readonly ok: false; readonly reason: 'invalid'; readonly field?: WelcomeEnvironmentKey }
  | { readonly ok: false; readonly reason: 'home' | 'cancelled' | 'unavailable' | 'write' }

export interface RuneLogoState {
  readonly revision: number
  readonly customized: boolean
}

export type RuneLogoChange =
  | { readonly ok: true; readonly logo: RuneLogoState }
  | { readonly ok: false; readonly reason: 'cancelled' | 'invalid' | 'write' }

interface WelcomeLogoActions {
  runeLogo(): Promise<RuneLogoState>
  chooseRuneLogo(): Promise<RuneLogoChange>
  resetRuneLogo(): Promise<RuneLogoChange>
}

/** Host-owned operations used by the welcome window. */
export interface WelcomeOperations {
  runeLogo(): RuneLogoState
  saveRuneLogo(path: string): Promise<RuneLogoState>
  resetRuneLogo(): Promise<RuneLogoState>
  /** @returns The display-only values for the welcome startup settings form. */
  startupEnvironment(): Promise<WelcomeEnvironmentState>
  /**
   * @param values - Proposed override fields.
   * @returns The restart or refusal outcome.
   */
  applyStartupEnvironment(values: unknown, restart?: boolean): Promise<WelcomeEnvironmentResult>
}

/** The renderer receives localized copy and startup settings operations. */
export type WelcomeApi = DesktopLocale & Omit<WelcomeOperations, 'applyStartupEnvironment' | 'runeLogo' | 'saveRuneLogo' | 'resetRuneLogo'>
  & WelcomeLogoActions & {
  /**
   * @param values - Complete replacement of the overrides.
   * @param restart - Restart even when the overrides are unchanged, after a logo change.
   * @returns The restart or refusal outcome.
   */
    applyStartupEnvironment(values: WelcomeEnvironment, restart?: boolean): Promise<WelcomeEnvironmentResult>
  }
