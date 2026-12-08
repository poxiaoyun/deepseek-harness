import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveDesktopLocale } from '../src/locale.ts'
import { needsWelcome, WELCOME_IPC, type WelcomeOperations } from '../src/welcome-api.ts'

const electron = vi.hoisted(() => ({
  create: vi.fn<(options: unknown) => ReturnType<typeof createWindow>>(),
  root: '/desktop-app',
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>(),
  openDialog: vi.fn<(window: unknown, options: unknown) => Promise<{ canceled: boolean; filePaths: string[] }>>(),
}))
vi.mock('electron', () => ({
  app: { getAppPath: () => electron.root },
  BrowserWindow: vi.fn(function (options: unknown) { return electron.create(options) }),
  dialog: { showOpenDialog: electron.openDialog },
  ipcMain: {
    handle: (name: string, handler: (event: unknown, ...args: unknown[]) => Promise<unknown>) => {
      if (electron.handlers.has(name)) throw new Error(`duplicate IPC handler: ${name}`)
      electron.handlers.set(name, handler)
    },
    removeHandler: (name: string) => electron.handlers.delete(name),
  },
}))

const { openWelcomeWindow, welcomeWindowOptions } = await import('../src/welcome-window.ts')

function createWindow() {
  return {
    webContents: {
      mainFrame: {},
      setWindowOpenHandler: vi.fn<(handler: () => { action: string }) => void>(),
      on: vi.fn<(name: string, handler: (event: { preventDefault(): void }) => void) => void>(),
    },
    loadFile: vi.fn<(path: string) => Promise<undefined>>().mockResolvedValue(undefined),
    isDestroyed: vi.fn().mockReturnValue(false),
    destroy: vi.fn(),
    show: vi.fn(),
    once: vi.fn<(name: string, callback: () => void) => void>(),
  }
}

beforeEach(() => {
  electron.create.mockReset()
  electron.handlers.clear()
  electron.openDialog.mockReset().mockResolvedValue({ canceled: true, filePaths: [] })
})

const operations: WelcomeOperations = {
  runeLogo: () => ({ revision: 1, customized: false }),
  saveRuneLogo: async () => ({ revision: 2, customized: true }),
  resetRuneLogo: async () => ({ revision: 3, customized: false }),
  signIn: async () => ({ ok: true }),
  tenants: async () => ({ ok: true, signedIn: true, tenants: [{ id: 'tenant-1', name: 'Tenant One', enabled: true }] }),
  selectTenant: async () => ({ ok: true }),
  signOut: async () => {},
  startupEnvironment: async () => ({ overrides: {}, inherited: { DSH_HOME: '/home' } }),
  applyStartupEnvironment: async () => ({ ok: true, restarting: true }),
}

describe('desktop welcome window', () => {
  it.each(['darwin', 'win32', 'linux'] as const)('keeps the %s preview fixed-size and sandboxed', (platform) => {
    const options = welcomeWindowOptions(platform, resolveDesktopLocale('zh-CN'))
    expect(options).toMatchObject({
      width: 600, height: 700, useContentSize: true, center: true, show: false,
      resizable: false, maximizable: false, fullscreenable: false,
      webPreferences: {
        nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true,
        additionalArguments: ['--dsh-welcome-locale=zh-CN'],
      },
    })
    expect(options.webPreferences?.preload).toMatch(/preload-welcome\.cjs$/u)
    if (platform === 'darwin') {
      expect(options.vibrancy).toBe('menu')
      expect(options.visualEffectState).toBe('active')
      expect(options.trafficLightPosition).toEqual({ x: 21, y: 21 })
    } else if (platform === 'win32') {
      expect(options.backgroundMaterial).toBe('acrylic')
      expect(options.titleBarOverlay).toMatchObject({ height: 42 })
    } else {
      expect(options.backgroundColor).toBe('#FFFFFF')
      expect(options.vibrancy).toBeUndefined()
      expect(options.backgroundMaterial).toBeUndefined()
    }
  })

  it('waits for its local document and blocks renderer navigation', async () => {
    const window = createWindow()
    const loaded = Promise.withResolvers<undefined>()
    window.loadFile.mockReturnValue(loaded.promise)
    electron.create.mockReturnValue(window)
    const opening = openWelcomeWindow(resolveDesktopLocale('en'), operations)
    expect(window.show).not.toHaveBeenCalled()
    expect(window.loadFile).toHaveBeenCalledWith(join(electron.root, 'renderer', 'welcome.html'))
    expect(window.webContents.setWindowOpenHandler.mock.calls[0]![0]()).toEqual({ action: 'deny' })
    const event = { preventDefault: vi.fn() }
    window.webContents.on.mock.calls[0]![1](event)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    loaded.resolve(undefined)
    expect(await opening).toBe(window)
    expect(window.show).toHaveBeenCalledOnce()
  })

  it('destroys a window whose document fails to load', async () => {
    const window = createWindow()
    window.loadFile.mockRejectedValue(new Error('missing welcome document'))
    electron.create.mockReturnValue(window)
    await expect(openWelcomeWindow(resolveDesktopLocale('en'), operations)).rejects.toThrow('missing welcome document')
    expect(window.destroy).toHaveBeenCalledOnce()
    expect(electron.handlers.size).toBe(0)
    expect(window.show).not.toHaveBeenCalled()
  })

  it('does not show a window closed while its document was loading', async () => {
    const window = createWindow()
    window.isDestroyed.mockReturnValue(true)
    electron.create.mockReturnValue(window)
    await openWelcomeWindow(resolveDesktopLocale('en'), operations)
    expect(window.show).not.toHaveBeenCalled()
    expect(window.destroy).not.toHaveBeenCalled()
  })

  it('accepts IAM actions only from its own top frame and removes handlers on close', async () => {
    const window = createWindow()
    electron.create.mockReturnValue(window)
    const signIn = vi.fn(operations.signIn)
    const tenants = vi.fn(operations.tenants)
    const selectTenant = vi.fn(operations.selectTenant)
    const signOut = vi.fn(operations.signOut)
    const startupEnvironment = vi.fn(operations.startupEnvironment)
    const applyStartupEnvironment = vi.fn(operations.applyStartupEnvironment)
    await openWelcomeWindow(resolveDesktopLocale('en'), {
      ...operations, signIn, tenants, selectTenant, signOut, startupEnvironment, applyStartupEnvironment,
    })
    const own = { sender: window.webContents, senderFrame: window.webContents.mainFrame }
    const foreign = { sender: {}, senderFrame: {} }

    const login = electron.handlers.get(WELCOME_IPC.signIn)!
    await expect(login({ ...own, senderFrame: {} }, 'user', 'secret')).rejects.toThrow('unowned frame')
    expect(signIn).not.toHaveBeenCalled()
    // Empty credentials never reach the Host; the renderer shows the refusal.
    expect(await login(own, '   ', 'secret')).toEqual({ ok: false, message: 'Enter your IAM username and password.' })
    expect(await login(own, 'user', '')).toEqual({ ok: false, message: 'Enter your IAM username and password.' })
    expect(signIn).not.toHaveBeenCalled()
    expect(await login(own, '  user  ', 'secret')).toEqual({ ok: true })
    expect(signIn).toHaveBeenCalledExactlyOnceWith('user', 'secret')

    const membership = electron.handlers.get(WELCOME_IPC.tenants)!
    expect(() => membership(foreign)).toThrow('unowned frame')
    expect(await membership(own)).toEqual({ ok: true, signedIn: true, tenants: [{ id: 'tenant-1', name: 'Tenant One', enabled: true }] })
    expect(tenants).toHaveBeenCalledOnce()

    const select = electron.handlers.get(WELCOME_IPC.selectTenant)!
    expect(() => select(foreign, 'tenant-1')).toThrow('unowned frame')
    expect(await select(own, '')).toEqual({ ok: false, message: '' })
    expect(await select(own, 42)).toEqual({ ok: false, message: '' })
    expect(selectTenant).not.toHaveBeenCalled()
    expect(await select(own, 'tenant-1')).toEqual({ ok: true })
    expect(selectTenant).toHaveBeenCalledExactlyOnceWith('tenant-1')

    await electron.handlers.get(WELCOME_IPC.signOut)!(own)
    expect(signOut).toHaveBeenCalledOnce()

    const environment = electron.handlers.get(WELCOME_IPC.startupEnvironment)!
    expect(() => environment(foreign)).toThrow('unowned frame')
    expect(await environment(own)).toEqual({ overrides: {}, inherited: { DSH_HOME: '/home' } })
    expect(startupEnvironment).toHaveBeenCalledOnce()

    const apply = electron.handlers.get(WELCOME_IPC.applyStartupEnvironment)!
    expect(() => apply(foreign, { DSH_HOME: '/elsewhere' }, true)).toThrow('unowned frame')
    expect(await apply(own, { DSH_HOME: '/elsewhere' }, true)).toEqual({ ok: true, restarting: true })
    expect(applyStartupEnvironment).toHaveBeenCalledExactlyOnceWith({ DSH_HOME: '/elsewhere' }, true)

    window.once.mock.calls[0]![1]()
    expect(electron.handlers.size).toBe(0)
  })

  it('reads the served logo and changes it only through its own frame', async () => {
    const window = createWindow()
    electron.create.mockReturnValue(window)
    const saveRuneLogo = vi.fn(operations.saveRuneLogo)
    const resetRuneLogo = vi.fn(operations.resetRuneLogo)
    await openWelcomeWindow(resolveDesktopLocale('en'), { ...operations, saveRuneLogo, resetRuneLogo })
    const own = { sender: window.webContents, senderFrame: window.webContents.mainFrame }

    expect(await electron.handlers.get(WELCOME_IPC.runeLogo)!(own)).toEqual({ revision: 1, customized: false })
    const choose = electron.handlers.get(WELCOME_IPC.chooseRuneLogo)!
    await expect(choose({ sender: {}, senderFrame: {} })).rejects.toThrow('unowned frame')
    // A cancelled picker leaves the served logo untouched.
    expect(await choose(own)).toEqual({ ok: false, reason: 'cancelled' })
    expect(saveRuneLogo).not.toHaveBeenCalled()
    electron.openDialog.mockResolvedValueOnce({ canceled: false, filePaths: ['/pictures/logo.png'] })
    expect(await choose(own)).toEqual({ ok: true, logo: { revision: 2, customized: true } })
    expect(saveRuneLogo).toHaveBeenCalledExactlyOnceWith('/pictures/logo.png')
    expect(await electron.handlers.get(WELCOME_IPC.resetRuneLogo)!(own)).toEqual({ ok: true, logo: { revision: 3, customized: false } })
    expect(resetRuneLogo).toHaveBeenCalledOnce()
  })

  it('refuses a second logo change while one is in flight and reports a failed write', async () => {
    const window = createWindow()
    electron.create.mockReturnValue(window)
    const picking = Promise.withResolvers<{ canceled: boolean; filePaths: string[] }>()
    electron.openDialog.mockReturnValueOnce(picking.promise)
    const saveRuneLogo = vi.fn(operations.saveRuneLogo)
    await openWelcomeWindow(resolveDesktopLocale('en'), { ...operations, saveRuneLogo })
    const own = { sender: window.webContents, senderFrame: window.webContents.mainFrame }
    const choose = electron.handlers.get(WELCOME_IPC.chooseRuneLogo)!
    const pending = choose(own)
    expect(await choose(own)).toEqual({ ok: false, reason: 'cancelled' })
    picking.resolve({ canceled: false, filePaths: ['/pictures/logo.png'] })
    expect(await pending).toEqual({ ok: true, logo: { revision: 2, customized: true } })
    saveRuneLogo.mockRejectedValueOnce(new Error('read-only volume'))
    electron.openDialog.mockResolvedValueOnce({ canceled: false, filePaths: ['/pictures/other.png'] })
    expect(await choose(own)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('does not show a superseded window when its delayed document finishes loading', async () => {
    const previous = createWindow()
    const current = createWindow()
    const loaded = Promise.withResolvers<undefined>()
    previous.loadFile.mockReturnValue(loaded.promise)
    electron.create.mockReturnValueOnce(previous).mockReturnValueOnce(current)
    const opening = openWelcomeWindow(resolveDesktopLocale('en'), operations)
    await openWelcomeWindow(resolveDesktopLocale('en'), operations)
    loaded.resolve(undefined)
    await opening
    expect(previous.show).not.toHaveBeenCalled()
    expect(current.show).toHaveBeenCalledOnce()
    previous.once.mock.calls[0]![1]()
    current.once.mock.calls[0]![1]()
  })

  it('replaces handlers before the previous native window emits closed', async () => {
    const previous = createWindow()
    const current = createWindow()
    electron.create.mockReturnValueOnce(previous).mockReturnValueOnce(current)
    const previousSignIn = vi.fn(operations.signIn)
    const currentSignIn = vi.fn(operations.signIn)
    await openWelcomeWindow(resolveDesktopLocale('en'), { ...operations, signIn: previousSignIn })
    const previousHandler = electron.handlers.get(WELCOME_IPC.signIn)!
    const previousSender = { sender: previous.webContents, senderFrame: previous.webContents.mainFrame }
    await openWelcomeWindow(resolveDesktopLocale('en'), { ...operations, signIn: currentSignIn })
    const currentHandler = electron.handlers.get(WELCOME_IPC.signIn)!
    await expect(previousHandler(previousSender, 'user', 'secret')).rejects.toThrow('unowned frame')
    await expect(currentHandler(previousSender, 'user', 'secret')).rejects.toThrow('unowned frame')
    previous.once.mock.calls[0]![1]()
    expect(electron.handlers.get(WELCOME_IPC.signIn)).toBe(currentHandler)
    await currentHandler({ sender: current.webContents, senderFrame: current.webContents.mainFrame }, 'user', 'secret')
    expect(currentSignIn).toHaveBeenCalledOnce()
    expect(previousSignIn).not.toHaveBeenCalled()
    current.once.mock.calls[0]![1]()
    expect(electron.handlers.size).toBe(0)
  })

  it('shows the entry until both the IAM session and the tenant admission exist', () => {
    expect(needsWelcome({ iamSignedIn: true, iamTenantSelected: true })).toBe(false)
    expect(needsWelcome({ iamSignedIn: true, iamTenantSelected: false })).toBe(true)
    expect(needsWelcome({ iamSignedIn: false, iamTenantSelected: false })).toBe(true)
    expect(needsWelcome({ iamSignedIn: false, iamTenantSelected: true })).toBe(true)
  })
})
