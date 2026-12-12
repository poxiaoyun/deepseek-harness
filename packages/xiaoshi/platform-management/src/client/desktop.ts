/** The slice of the Desktop preload bridge the XiaoShi surface reads. */

/** Identity snapshot the Desktop shell publishes to the workspace renderer. */
export interface DesktopIdentity {
  readonly user?: { readonly name?: string }
  /** Tenant the session acts in, when one is selected. */
  readonly tenant?: { readonly id?: string; readonly name?: string }
}

/** Identity and sign-out operations the Desktop preload exposes. */
export interface DesktopIdentityBridge {
  /** Start the external browser sign-in. */
  xiaoshiSignIn?: () => Promise<void>
  /** Select a verified tenant and publish the refreshed Desktop identity. */
  xiaoshiSelectTenant?: (tenantId: string) => Promise<void>
  /** Open the Desktop APIServer settings form. */
  openStartupSettings?: () => Promise<void>
  /** Read the current identity snapshot. */
  xiaoshiIdentity?: () => DesktopIdentity | undefined
  /**
   * Observe identity changes.
   * @param listener - called with the current and every later identity.
   * @returns disposer removing the listener.
   */
  subscribeXiaoshiIdentity?: (listener: (identity: DesktopIdentity | undefined) => void) => () => void
  /** Sign out through the Desktop shell. */
  xiaoshiSignOut?: () => Promise<void>
}

/**
 * Read the Desktop bridge, when this page runs inside the Desktop shell.
 * @returns the bridge, or undefined in a plain browser.
 */
export function desktopBridge(): DesktopIdentityBridge | undefined {
  return (globalThis as { dshDesktop?: DesktopIdentityBridge }).dshDesktop
}

/**
 * Whether this page runs inside the Desktop shell.
 * @returns true when the preload exposed the product bridge.
 */
export function hasDesktop(): boolean {
  return 'dshDesktop' in globalThis
}
