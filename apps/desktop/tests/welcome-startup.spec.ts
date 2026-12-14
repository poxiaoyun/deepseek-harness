vi.mock('../src/web-document.ts', () => ({
  serveWebDocument: vi.fn(), forwardWebRequest: vi.fn(), removeLegacyHostCookies: async () => {},
}))
/** Desktop startup, browser authorization, and account updates. */

import { afterEach, expect, it, vi } from 'vitest'
import type { BrowserWindowConstructorOptions } from 'electron'
import type { DesktopLocale } from '../src/locale.ts'
import type { AccountView } from '@deepseek-ai/dsh-deepseek-account/types'
import type { WelcomeEnvironment, WelcomeOperations } from '../src/welcome-api.ts'
import { DESKTOP_IPC } from '../src/ipc.ts'

const state = vi.hoisted(() => ({
  appListeners: new Map<string, (...args: unknown[]) => void>(),
  dialogLocale: undefined as (() => DesktopLocale) | undefined,
  beforeRead: vi.fn(async () => {}),
  beforeWelcome: vi.fn(async () => {}),
  copy: vi.fn(),
  expiryListener: undefined as (() => void) | undefined,
  accountListener: undefined as ((value: AccountView) => void) | undefined,
  accountState: vi.fn<() => Promise<AccountView>>().mockResolvedValue({
    status: 'signed-out', attempt: null, links: { usageUrl: '', topUpUrl: '' },
  }),
  quit: vi.fn(),
  relaunch: vi.fn(),
  messageBox: vi.fn(async () => ({ response: 0, checkboxChecked: false })),
  startupEnvironment: vi.fn<() => Promise<WelcomeEnvironment>>(async () => ({})),
  writeStartupEnvironment: vi.fn(async () => {}),
  startHost: vi.fn().mockResolvedValue({ url: 'http://127.0.0.1:3080/', injections: [], authenticationCookie: 'dsh-desktop-session=fixture' }),
  stopHost: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  loadWorkspace: vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined),
  showWorkspace: vi.fn(),
  showInactiveWorkspace: vi.fn(),
  focusWorkspace: vi.fn(),
  moveTopWorkspace: vi.fn(),
  openDevTools: vi.fn(),
  closeWelcome: vi.fn(),
  welcomeLocale: undefined as DesktopLocale | undefined,
  iamStatus: vi.fn(async () => ({ signedIn: false, tenantSelected: false })),
  external: vi.fn(async () => {}),
  iamBrowserOrigin: vi.fn(async () => 'https://rune.test'),
  iamBrowserLogin: vi.fn(async (_token: string, _tenant: string | undefined, _signal: AbortSignal) => ({
    signedIn: true as const, user: { name: 'member' }, tenant: { id: 'team', name: 'Team', enabled: true },
  })),
  acceptBrowserSignIn: undefined as ((token: string, tenant: string | undefined, signal: AbortSignal) => Promise<void>) | undefined,
  cancelBrowserSignIn: vi.fn(),
  iamSelectTenant: vi.fn(async (tenantId: string) => ({
    signedIn: true as const, user: { name: 'member' }, tenant: { id: tenantId, name: 'Other tenant', enabled: true },
  })),
  iamLogout: vi.fn(async () => {}),
  preference: 'zh',
  themePreference: 'system',
  hasApiKey: false,
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  listeners: new Map<string, (...args: unknown[]) => void>(),
  contents: undefined as { mainFrame: { url: string } } | undefined,
  windowOptions: undefined as BrowserWindowConstructorOptions | undefined,
  menu: vi.fn(),
  operations: undefined as WelcomeOperations | undefined,
  nativeTheme: { themeSource: 'system', shouldUseDarkColors: false, on: vi.fn(), removeListener: vi.fn() },
}))

vi.mock('../src/crash-report.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../src/crash-report.ts')>(),
  writeCrashReport: vi.fn(async () => undefined),
  pruneCrashReports: vi.fn(async () => {}),
}))
vi.mock('electron', () => ({
  clipboard: { writeText: state.copy },
  app: {
    isPackaged: false,
    name: 'Rune Harness',
    commandLine: { hasSwitch: (name: string) => name === 'user-data-dir' },
    requestSingleInstanceLock: () => true,
    setAsDefaultProtocolClient: vi.fn(),
    whenReady: () => Promise.resolve(),
    getLocale: () => 'en',
    getVersion: () => '1.0.0',
    setAboutPanelOptions: vi.fn(),
    getAppPath: () => '/development-app',
    getPath: (name: string) => name === 'userData' ? '/desktop-user-data' : `/development-${name}`,
    setAppLogsPath: vi.fn(),
    getPreferredSystemLanguages: () => ['en-US'],
    on: (name: string, callback: (...args: unknown[]) => void) => { state.appListeners.set(name, callback) },
    quit: state.quit,
    relaunch: state.relaunch,
    exit: vi.fn(),
  },
  powerMonitor: { on: vi.fn(), off: vi.fn() },
  BrowserWindow: class {
    constructor(options: BrowserWindowConstructorOptions) { state.windowOptions = options }
    private ready: (() => void) | undefined
    webContents = { mainFrame: { url: 'dsh-app://app/' }, setWindowOpenHandler: vi.fn(),
      on: vi.fn(), once: vi.fn(), send: vi.fn(), openDevTools: state.openDevTools }
    static getAllWindows() { return [] }
    once(name: string, callback: () => void) { if (name === 'ready-to-show') this.ready = callback; return this }
    on() { return this }
    isDestroyed() { return false }
    isMinimized() { return false }
    destroy() {}
    restore = vi.fn()
    focus = state.focusWorkspace
    moveTop = state.moveTopWorkspace
    hide = vi.fn()
    setBackgroundColor = vi.fn()
    show = state.showWorkspace
    showInactive = state.showInactiveWorkspace
    async loadURL(url: string) { state.contents = this.webContents; await state.loadWorkspace(url); this.ready?.() }
  },
  nativeTheme: state.nativeTheme,
  shell: { openExternal: state.external },
  session: { defaultSession: {
    on: vi.fn(), cookies: {},
    setPermissionCheckHandler: vi.fn(), setPermissionRequestHandler: vi.fn(), webRequest: { onBeforeSendHeaders: vi.fn() },
  } },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
  ipcMain: {
    handle: (name: string, callback: (...args: unknown[]) => unknown) => { state.handlers.set(name, callback) },
    on: (name: string, callback: (...args: unknown[]) => void) => { state.listeners.set(name, callback) },
  },
  dialog: { showErrorBox: vi.fn(), showMessageBox: state.messageBox },
  Menu: { buildFromTemplate: state.menu, setApplicationMenu: vi.fn() },
  nativeImage: { createFromPath: (path: string) => ({ path }) },
}))
// The Windows tray relabels through Menu as well; keep the menu call counts below platform-neutral.
vi.mock('../src/tray.ts', () => ({ DesktopTray: class { relabel() {} dispose() {} } }))

vi.mock('../src/paths.ts', () => ({ resolveDesktopPaths: () => ({ profile: '/profile' }) }))
vi.mock('../src/settings.ts', () => ({ readDesktopSettings: () => ({ updates: { allowTestAuthPopupWindow: false } }) }))
vi.mock('../src/login-shell-environment.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../src/login-shell-environment.ts')>(),
  readDesktopLoginShellEnvironment: async (base: NodeJS.ProcessEnv) => ({ environment: base, failures: [] }),
}))
vi.mock('../src/project-manager.ts', () => ({ DesktopProjectManager: class {
  applyRelease = vi.fn(async () => {})
  canRecoverProfile = vi.fn(() => true)
} }))
vi.mock('../src/host-process.ts', () => ({
  DesktopHostProcess: class {
    start = state.startHost
    stop = state.stopHost
    inspectQuit = async () => ({ activeTasks: false, scheduledTasks: false })
    fetch() {
      return Promise.resolve(Response.json({
        loggedIn: false, hasApiKey: state.hasApiKey, writable: true, localePreference: state.preference,
        themePreference: state.themePreference,
      }))
    }
  },
}))
vi.mock('../src/welcome-backend.ts', () => ({
  connectDesktopWelcome: () => ({
    analyticsEnabled: async () => false,
    readLocalePreference: async () => state.preference,
    read: async () => {
      await state.beforeRead()
      return { loggedIn: false, hasApiKey: state.hasApiKey, writable: true,
        localePreference: state.preference, themePreference: state.themePreference }
    },
    save: async () => ({ ok: true }),
    account: {
      watch: (listener: (value: AccountView) => void, _failed: () => void, expired: () => void) => {
        state.accountListener = listener
        state.expiryListener = expired
        return () => {}
      },
      state: state.accountState,
    },
    iamStatus: state.iamStatus,
    iamBrowserOrigin: state.iamBrowserOrigin,
    iamBrowserLogin: state.iamBrowserLogin,
    iamSelectTenant: state.iamSelectTenant,
    iamLogout: state.iamLogout,
  }),
}))
vi.mock('node:fs/promises', async importOriginal => ({
  ...await importOriginal<typeof import('node:fs/promises')>(),
  readFile: vi.fn(async () => '{}'),
}))
vi.mock('../src/startup-environment.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../src/startup-environment.ts')>(),
  readStartupEnvironment: state.startupEnvironment,
  prepareStartupHome: vi.fn(async () => {}),
  writeStartupEnvironment: state.writeStartupEnvironment,
}))
vi.mock('../src/update-dialog.ts', () => ({ DesktopUpdateDialog: class {
  constructor(_preload: string, locale: () => DesktopLocale) { state.dialogLocale = locale }
  dispose() {}
} }))
vi.mock('../src/update-coordinator.ts', () => ({ DesktopUpdateCoordinator: class {
  state = { phase: 'idle' }
  check = vi.fn(async () => this.state)
  dispose = vi.fn()
} }))
vi.mock('../src/rune-browser-sign-in.ts', () => ({
  beginRuneBrowserSignIn: async (origin: string, callback: NonNullable<typeof state.acceptBrowserSignIn>) => {
    state.acceptBrowserSignIn = callback
    return { url: `${origin}/authorize`, close: state.cancelBrowserSignIn }
  },
}))
vi.mock('../src/welcome-window.ts', () => ({
  openWelcomeWindow: async (locale: DesktopLocale, operations: WelcomeOperations) => {
    state.welcomeLocale = locale
    state.operations = operations
    await state.beforeWelcome()
    return { once: vi.fn(), close: state.closeWelcome, isDestroyed: () => false,
      show: vi.fn(), focus: vi.fn(), webContents: { send: vi.fn() } }
  },
}))

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function configureDesktopDevelopment(): void {
  vi.stubEnv('DSH_CLIENT_VERSION', '1.2.3')
  vi.stubEnv('DSH_DESKTOP_DEV_PROJECT_DIR', '/development-profile')
  vi.stubEnv('DSH_DESKTOP_NODE_BINARY', '/runtime/node')
  vi.stubEnv('DSH_DESKTOP_PNPM_ENTRY', '/runtime/pnpm')
  vi.stubEnv('DSH_DESKTOP_DSH_DIR', '/runtime/dsh')
  vi.stubEnv('DSH_DESKTOP_PRIMARY_RUNTIME_DIR', '/runtime/primary-runtime')
  vi.stubEnv('DSH_DESKTOP_HOST_INSPECT_PORT', undefined)
  vi.stubEnv('DSH_DESKTOP_OPEN_DEVTOOLS', '0')
  vi.stubEnv('DSH_DESKTOP_MANDATORY_UPDATE_CONFIG', undefined)
  vi.stubEnv('DSH_DESKTOP_UPDATE_JOURNAL_DIR', undefined)
}

it('saves a changed APIServer from the settings form and restarts without another dialog', async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.useFakeTimers()
  configureDesktopDevelopment()
  state.preference = 'zh'
  const saved = { DSH_HOME: '/saved-harness', XIAOSHI_APISERVER_URL: 'https://current.rune.test' }
  state.startupEnvironment.mockResolvedValueOnce(saved)
  await import('../src/main.ts')
  await vi.waitFor(() => { expect(state.showWorkspace).toHaveBeenCalledOnce() })
  const contents = state.contents!
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const open = state.handlers.get(DESKTOP_IPC.openStartupSettings)!

  expect(() => open({ ...event, senderFrame: {} })).toThrow()
  await open(event)
  const operations = state.operations!
  expect(await operations.startupEnvironment()).toMatchObject({ overrides: saved })
  const unchanged = await operations.applyStartupEnvironment({ ...saved, XIAOSHI_APISERVER_URL: 'https://current.rune.test/' })
  expect(unchanged).toEqual({ ok: true, restarting: false })
  const invalid = await operations.applyStartupEnvironment({ ...saved, XIAOSHI_APISERVER_URL: 'https://next.rune.test/api' })
  expect(invalid).toMatchObject({ ok: false, reason: 'invalid' })
  expect(state.writeStartupEnvironment).not.toHaveBeenCalled()
  expect(state.relaunch).not.toHaveBeenCalled()

  const changed = await operations.applyStartupEnvironment({ ...saved, XIAOSHI_APISERVER_URL: 'https://next.rune.test/' })
  expect(changed).toEqual({ ok: true, restarting: true })
  expect(state.writeStartupEnvironment).toHaveBeenCalledExactlyOnceWith('/desktop-user-data', {
    ...saved, XIAOSHI_APISERVER_URL: 'https://next.rune.test',
  })
  await vi.advanceTimersByTimeAsync(1)
  expect(state.messageBox).not.toHaveBeenCalled()
  expect(state.relaunch).toHaveBeenCalledOnce()
  expect(state.quit).toHaveBeenCalledOnce()
})

it.each([false, true])('opens the home while signed out and updates the existing window after browser login (Windows update=%s)', async (updated) => {
  vi.resetModules()
  vi.clearAllMocks()
  state.preference = 'zh'
  state.themePreference = updated ? 'dark' : 'light'
  state.hasApiKey = false
  state.operations = undefined
  if (updated) vi.stubGlobal('process', { ...process, platform: 'win32', argv: ['desktop', '--updated'] })
  vi.useFakeTimers()
  configureDesktopDevelopment()
  const reading = Promise.withResolvers<undefined>()
  state.beforeRead.mockReturnValueOnce(reading.promise)
  const activate = () => {
    state.appListeners.get('second-instance')!()
    state.appListeners.get('open-url')!({ preventDefault: vi.fn() }, 'dsh://open')
  }
  await import('../src/main.ts')
  await vi.waitFor(() => { expect(state.beforeRead).toHaveBeenCalledOnce() })
  try {
    activate()
    expect(state.showWorkspace).not.toHaveBeenCalled()
  } finally {
    reading.resolve(undefined)
  }
  await vi.waitFor(() => { expect(state.showWorkspace).toHaveBeenCalledOnce() })
  expect(state.startHost).toHaveBeenCalledOnce()
  expect(state.loadWorkspace).toHaveBeenCalledExactlyOnceWith('dsh-app://app/')
  expect(state.beforeWelcome).not.toHaveBeenCalled()
  expect(state.dialogLocale!().id).toBe('zh-CN')
  expect(state.nativeTheme.themeSource).toBe(state.themePreference)
  expect(state.windowOptions).toMatchObject({
    webPreferences: { contextIsolation: true, sandbox: true },
  })
  expect(state.moveTopWorkspace).toHaveBeenCalledTimes(updated ? 1 : 0)

  const contents = state.contents as { mainFrame: { url: string }; send: ReturnType<typeof vi.fn> }
  expect(contents.send).toHaveBeenCalledWith(DESKTOP_IPC.enterWorkspace)
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const signIn = state.handlers.get(DESKTOP_IPC.iamSignIn)!
  expect(() => signIn({ ...event, senderFrame: {} })).toThrow()
  await signIn(event)
  expect(state.external).toHaveBeenCalledExactlyOnceWith('https://rune.test/authorize')
  const signal = new AbortController().signal
  await state.acceptBrowserSignIn!('credential', 'team', signal)
  expect(state.iamBrowserLogin).toHaveBeenCalledExactlyOnceWith('credential', 'team', signal)
  expect(contents.send).toHaveBeenLastCalledWith(DESKTOP_IPC.iamIdentity, {
    signedIn: true, user: { name: 'member' }, tenant: { id: 'team', name: 'Team', enabled: true },
  })
  const selectTenant = state.handlers.get(DESKTOP_IPC.iamSelectTenant)!
  await expect(selectTenant({ ...event, senderFrame: {} }, 'other')).rejects.toThrow()
  await selectTenant(event, 'other')
  expect(state.iamSelectTenant).toHaveBeenCalledExactlyOnceWith('other')
  expect(contents.send).toHaveBeenLastCalledWith(DESKTOP_IPC.iamIdentity, {
    signedIn: true, user: { name: 'member' }, tenant: { id: 'other', name: 'Other tenant', enabled: true },
  })
  expect(state.showWorkspace).toHaveBeenCalledTimes(2)
  activate()
  expect(state.showWorkspace).toHaveBeenCalledTimes(4)

  const bootstrap = state.handlers.get(DESKTOP_IPC.localeBootstrap)!
  expect(await bootstrap(event)).toEqual({ languages: ['en-US'], preference: 'zh' })
  state.preference = 'en'
  expect(await bootstrap(event)).toEqual({ languages: ['en-US'], preference: 'en' })
  const changed = state.listeners.get(DESKTOP_IPC.localeChanged)!
  const initialMenus = state.menu.mock.calls.length
  changed({ ...event, senderFrame: {} }, 'en')
  changed(event, 42)
  expect(state.menu).toHaveBeenCalledTimes(initialMenus)
  changed(event, 'en')
  expect(state.dialogLocale!().id).toBe('en')
  expect(state.menu).toHaveBeenCalledTimes(initialMenus + 1)
  expect(await bootstrap(event)).toEqual({ languages: ['en-US'], preference: 'en' })

  await state.handlers.get(DESKTOP_IPC.iamSignOut)!(event)
  expect(state.iamLogout).toHaveBeenCalledOnce()
  expect(state.cancelBrowserSignIn).toHaveBeenCalledOnce()
  expect(contents.send).toHaveBeenLastCalledWith(DESKTOP_IPC.iamIdentity, undefined)
  expect(state.loadWorkspace).toHaveBeenCalledOnce()
  expect(state.iamStatus).toHaveBeenCalled()
  expect(state.beforeWelcome).not.toHaveBeenCalled()
  expect(state.quit).not.toHaveBeenCalled()
  expect(state.stopHost).not.toHaveBeenCalled()
  await state.handlers.get(DESKTOP_IPC.openStartupSettings)!(event)
  expect(state.beforeWelcome).toHaveBeenCalledOnce()
  expect(state.operations).toBeDefined()
})
