// @vitest-environment jsdom
/** Exercise the home actions with the desktop identity and local session stores. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { HeroQuickStart } from '../src/client/HeroQuickStart.tsx'
import { PLATFORM_NS, registerDictionaries } from '../src/client/locales.ts'
import type { DesktopIdentity } from '../src/client/desktop.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function mount(draft = '') {
  let changed: ((identity: DesktopIdentity | undefined) => void) | undefined
  const signIn = vi.fn().mockRejectedValue(new Error('private transport error'))
  vi.stubGlobal('dshDesktop', {
    xiaoshiSignIn: signIn,
    xiaoshiIdentity: () => ({ tenant: { id: 'demo' } }),
    subscribeXiaoshiIdentity(listener: typeof changed) {
      changed = listener
      return () => { changed = undefined }
    },
  })
  const copy: Record<string, string> = {}
  registerDictionaries((ns, locale, dict) => {
    if (ns === PLATFORM_NS && locale === 'zh') Object.assign(copy, dict)
    return () => {}
  })
  const inputActions = { setDraft: vi.fn(), persistDraft: vi.fn() }
  const openLocalSession = vi.fn()
  const ids = ['new', 'approval', 'question', 'run', 'done', 'old', 'child', 'other']
  const byId = Object.fromEntries(ids.map((id, updatedAt) => [id, { id, title: id, updatedAt, origin: id === 'child' ? 'subagent' : undefined }]))
  const props = {
    session: { blank: true }, sessionId: 'new', input: { draft }, inputActions, openLocalSession,
    useConversation: () => false,
    useSessions: () => ({ byId }),
    useWorkspaces: (select: (state: unknown) => unknown) => select({
      items: [{ sessionIds: ids.slice(0, -1) }, { sessionIds: ['other'] }], archivedSessionIds: ['old'],
    }),
    useSessionStatus: () => new Map([
      ['approval', { pendingInteraction: { kind: 'plan-review' } }],
      ['question', { pendingInteraction: { kind: 'question' } }],
      ['run', { running: true }],
      ...['old', 'child', 'other'].map(id => [id, { pendingInteraction: { kind: 'approval' } }] as const),
    ]),
    t: (key: string, values?: { tenant: string }) => copy[key]?.replace('{tenant}', values?.tenant ?? ''),
  } as unknown as Parameters<typeof HeroQuickStart>[0]
  render(<HeroQuickStart {...props} />)
  return { inputActions, openLocalSession, signIn, signOut: () => { changed?.(undefined) } }
}

it('keeps business actions editable and removes them when signed out', () => {
  const { inputActions, signOut } = mount()
  expect(screen.getByText('已连接 demo')).toBeTruthy()
  for (const name of ['部署服务', '资源监控', '同步数据集', '批处理任务']) {
    fireEvent.click(screen.getByRole('button', { name }))
  }
  expect(inputActions.setDraft).toHaveBeenNthCalledWith(3, expect.stringContaining('镜像站'))
  expect(inputActions.setDraft).toHaveBeenNthCalledWith(4, expect.stringContaining('批处理任务'))
  expect(inputActions.persistDraft).toHaveBeenCalledTimes(4)
  fireEvent.click(screen.getByText('更多操作'))
  expect(screen.getByRole('button', { name: '检索集群与配额' })).toBeTruthy()
  act(signOut)
  expect(screen.queryByText('部署服务')).toBeNull()
})

it('resumes the original local session without replacing a draft or showing archived and unrelated rows', () => {
  const { openLocalSession, inputActions } = mount()
  expect(screen.getAllByRole('button', { name: /→/u }).map(button => button.firstChild?.textContent))
    .toEqual(['approval', 'question', 'run'])
  fireEvent.click(screen.getByText('approval'))
  expect(openLocalSession).toHaveBeenCalledWith('approval')
  expect(inputActions.setDraft).not.toHaveBeenCalled()
})

it('does not offer replacement actions while composing', () => {
  mount('my draft')
  expect(screen.queryByText('部署服务')).toBeNull()
})

it('offers browser login after signing out and keeps transport details private', async () => {
  const { signOut, signIn } = mount()
  act(signOut)
  fireEvent.click(screen.getByRole('button', { name: '登录 Rune' }))
  expect(signIn).toHaveBeenCalledOnce()
  expect((await screen.findByRole('alert')).textContent).toContain('检查平台连接')
  expect(screen.queryByText('private transport error')).toBeNull()
})
