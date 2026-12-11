// @vitest-environment jsdom
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots/client'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AccountSection } from '../src/client/account.tsx'
import type { DesktopIdentity } from '../src/client/desktop.ts'
import { IamSection } from '../src/client/iam.tsx'
import type {} from '../src/client/locales.ts'
import type { ChannelConnection } from '../src/client/wire.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('shows sign-in guidance instead of the AIRouter credential error and reloads after browser login', async () => {
  let signedIn = false
  let identityChanged: ((identity: DesktopIdentity | undefined) => void) | undefined
  const signIn = vi.fn(async () => {})
  vi.stubGlobal('dshDesktop', {
    xiaoshiSignIn: signIn,
    subscribeXiaoshiIdentity(listener: typeof identityChanged) {
      identityChanged = listener
      return () => { identityChanged = undefined }
    },
  })
  const call = vi.fn<ChannelConnection['rpc']['call']>(async () => signedIn
    ? { ok: true, value: { tenantId: 'team', tenantName: 'Team', username: 'member' } }
    : {
      ok: false, error: {
        code: 'xiaoshi-airouter/no-credential', message: 'No IAM credential is available for this request.', details: {},
      },
    })
  const copy: Record<string, string> = { signInRequired: '请先登录 Rune 账号。', signIn: '登录' }
  render(<AccountSection t={key => copy[key] ?? key} connection={{ rpc: { call } }} view={() => <p>模型目录</p>} />)

  expect(await screen.findByText('请先登录 Rune 账号。')).toBeDefined()
  expect(screen.queryByText('No IAM credential is available for this request.')).toBeNull()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '登录' })) })
  expect(signIn).toHaveBeenCalledOnce()
  await act(async () => {
    signedIn = true
    identityChanged?.({ tenant: { id: 'team' } })
  })
  expect(await screen.findByText('模型目录')).toBeDefined()
  await act(async () => {
    signedIn = false
    identityChanged?.(undefined)
  })
  expect(await screen.findByText('请先登录 Rune 账号。')).toBeDefined()
  expect(screen.queryByText('模型目录')).toBeNull()
})

it('shows the active tenant and switches through the desktop session', async () => {
  const tenants = [
    { id: 'team', displayName: '团队空间', enabled: true },
    { id: 'member', displayName: '个人空间', enabled: true },
    { id: 'disabled', displayName: '停用空间', enabled: false },
  ]
  let active = tenants[0]
  let identityChanged: ((identity: DesktopIdentity | undefined) => void) | undefined
  const selectTenant = vi.fn(async (tenantId: string) => {
    active = tenants.find(tenant => tenant.id === tenantId)
    identityChanged?.({ tenant: { id: tenantId } })
  })
  vi.stubGlobal('dshDesktop', {
    xiaoshiSelectTenant: selectTenant,
    subscribeXiaoshiIdentity(listener: typeof identityChanged) {
      identityChanged = listener
      return () => { identityChanged = undefined }
    },
  })
  const call = vi.fn<ChannelConnection['rpc']['call']>(async (_channel, endpoint) => ({
    ok: true,
    value: endpoint === 'tenants' ? { tenants }
      : endpoint === 'platformScope' ? { clusters: [], workspaces: [] }
        : { signedIn: true, user: { name: 'user' }, tenant: active },
  }))
  const copy: Record<string, string> = { tenant: '当前租户', tenantId: '租户 ID' }
  render(<IamSection {...({} as GlobalStandardProps)} close={() => {}} t={key => copy[key] ?? key} connection={{ rpc: { call } }} />)

  await screen.findByRole('option', { name: '个人空间' })
  const select = screen.getByRole('combobox', { name: '当前租户' })
  expect(select).toHaveProperty('value', 'team')
  expect(screen.getByRole('option', { name: '团队空间' })).toBeDefined()
  expect(screen.queryByRole('option', { name: '停用空间' })).toBeNull()
  fireEvent.change(select, { target: { value: 'member' } })
  await waitFor(() => { expect(select).toHaveProperty('value', 'member') })
  expect(selectTenant).toHaveBeenCalledExactlyOnceWith('member')
  expect(screen.getByText('member')).toBeDefined()
  expect(call.mock.calls.every(([, endpoint]) => ['status', 'tenants', 'platformScope'].includes(endpoint))).toBe(true)
})
