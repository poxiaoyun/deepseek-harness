import { expect, it, vi } from 'vitest'
import { runWorkflow, type WorkflowRuntime } from '../src/workflows.ts'

it('reads the selected chart and renders deployment choices before preparing an Apps write', async () => {
  const schema = {
    type: 'object',
    required: ['flavor'],
    properties: {
      flavor: { type: 'object', title: '资源规格', 'x-resource-enum': { resource: 'flavors', type: 'cpu,gpu' } },
      runtime: { type: 'object', properties: {
        version: { type: 'string', default: '1.24', 'x-enum': [{ name: 'Go 1.24', value: '1.24' }] },
      } },
    },
  }
  const reference = 'system/golang:1.4.1'
  const runtime = {
    input: vi.fn<WorkflowRuntime['input']>(async (_route, input) => ({
      ...input, pathParams: { tenant: 'team', cluster: 'develop', workspace: 'lab' },
    })),
    readDeploymentChart: vi.fn<WorkflowRuntime['readDeploymentChart']>(async request => ({
      status: 200,
      etag: undefined,
      data: request.version !== undefined ? { id: request.version, reference, schema: Buffer.from(JSON.stringify(schema)).toString('base64') }
        : request.application !== undefined ? { items: [{ id: '1.4.1' }] }
          : { items: request.owner === 'system' ? [{ id: 'golang', latestVersion: { displayName: 'Go 开发环境' } }] : [] },
    })),
    read: vi.fn<WorkflowRuntime['read']>(async () => ({ status: 200, etag: undefined, data: { items: [{ id: 'cpu-small', name: '小型 CPU' }] } })),
    collect: vi.fn<WorkflowRuntime['collect']>(async questions => Object.fromEntries(questions.map(question => [
      question.id, question.options?.[0]?.label ?? 'Go 开发服务',
    ]))),
    submit: vi.fn<WorkflowRuntime['submit']>(async () => ({ outcome: 'submitted', steps: [] })),
  }
  const services = { ...runtime, readMirrorEndpoints: vi.fn() } satisfies WorkflowRuntime
  await runWorkflow(services, { id: 'apps.instance.create', fields: { application: 'golang' } }, ['team'])
  expect(runtime.collect).not.toHaveBeenCalled()
  expect(runtime.read.mock.calls[0]).toMatchObject([
    { path: '/api/cloud/tenants/{tenant}/clusters/{cluster}/workspaces/{workspace}/flavors' },
    { pathParams: { tenant: 'team', cluster: 'develop', workspace: 'lab' } },
  ])
  const [steps, , options] = runtime.submit.mock.calls[0] ?? [[]]
  expect(options).toEqual({ preview: false, editable: true })
  expect(steps[0]?.input.body).toMatchObject({
    name: 'Go 开发环境', application: reference,
    values: { flavor: { id: 'cpu-small', name: '小型 CPU' }, runtime: { version: '1.24' } },
  })
  expect(steps[0]?.input.body).toHaveProperty('id', expect.stringMatching(/^go-kai-fa-huan-jing-[a-f0-9]{8}$/u))
})
