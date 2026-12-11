/** Billing Console supplement for deployments without a published Billing OpenAPI, and the capability roster. */

import type { OpenApiDocument, OpenApiParameter } from './catalog.ts'

/** The Console capability groups the settings page lists, in display order. */
export const components = ['apps', 'installer', 'cloud', 'iam', 'moha', 'airouter', 'batch', 'alerting', 'billing'] as const

const base = '/api/billing/organizations/{organization}'

/** Build one query parameter definition for Billing's StrictQuery endpoints. */
function queryParam(
  name: string,
  description: string,
  options: { readonly required?: boolean; readonly enum?: readonly string[]; readonly type?: 'integer' | 'boolean' } = {},
): OpenApiParameter {
  return {
    in: 'query',
    name,
    ...(options.required === true ? { required: true } : {}),
    description,
    schema: options.enum === undefined ? { type: options.type ?? 'string' } : { type: 'string', enum: [...options.enum] },
  }
}

/** Build path parameters from a route template's `{placeholder}` segments. */
function pathParamsOf(path: string): OpenApiParameter[] {
  return [...path.matchAll(/\{([^{}]+)\}/g)].map(match => ({
    in: 'path',
    name: match[1] ?? '',
    required: true,
    schema: { type: 'string' },
  }))
}

const cursorParams: readonly OpenApiParameter[] = [
  queryParam('limit', 'Page size (1..1000, default 100); Billing uses limit/continue instead of page/size', { type: 'integer' }),
  queryParam('continue', 'Opaque continuation token from the previous page'),
  queryParam('search', 'Case-insensitive text filter'),
  queryParam('sort', 'Comma-separated sort fields; prefix - for descending'),
]

interface SupplementOperation {
  readonly method: 'get' | 'post' | 'put'
  readonly suffix: string
  readonly operationId: string
  readonly summary: string
  readonly query?: readonly OpenApiParameter[]
  readonly bodySchema?: Record<string, unknown>
}

const bindingsSchema = { type: 'object', additionalProperties: { type: 'string' } }
const purchaseItems = {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object', required: ['sku', 'quantity'], additionalProperties: false,
    properties: {
      sku: { type: 'string' }, quantity: { type: 'string' }, target: { type: 'string' },
      bindings: bindingsSchema, conditions: bindingsSchema,
    },
  },
}
const purchaseProperties = {
  plan: { type: 'string' }, items: purchaseItems, target: { type: 'string' }, bindings: bindingsSchema,
}
const purchaseSelection = {
  oneOf: [
    { required: ['plan'], not: { required: ['items'] } },
    { required: ['items'], not: { required: ['plan'] } },
  ],
}
const subscriptionItems = {
  type: 'array', minItems: 1,
  items: {
    type: 'object', required: ['subject', 'quantity'], additionalProperties: false,
    properties: { subject: { type: 'string' }, quantity: { type: 'string' }, conditions: bindingsSchema },
  },
}
const voucherBody = {
  type: 'object', required: ['externalId'], additionalProperties: false,
  properties: {
    externalId: { type: 'string' }, voucherId: { type: 'string' }, service: { type: 'string' },
    kind: { type: 'string' }, actionKind: { type: 'string' }, window: { type: 'string' },
    targetPackage: { type: 'string' }, bindings: bindingsSchema,
  },
}

const supplementOperations: readonly SupplementOperation[] = [
  {
    method: 'get',
    suffix: '/billing-status',
    operationId: 'GetBillingStatus',
    summary: '查询组织账务开户状态 (GetBillingStatus)',
  },
  {
    method: 'post',
    suffix: '/billing-opening',
    operationId: 'OpenBilling',
    summary: '开通组织账务账户 (OpenBilling)',
    bodySchema: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', description: 'Customer-facing billing book name' },
        description: { type: 'string', description: 'Optional account description' },
        timezone: { type: 'string', description: 'IANA timezone name or UTC offset such as Asia/Shanghai' },
      },
    },
  },
  {
    method: 'get',
    suffix: '/balance',
    operationId: 'GetCustomerBalance',
    summary: '查询组织账户可用余额、冻结金额与欠费状态 (GetCustomerBalance)',
  },
  {
    method: 'get',
    suffix: '/transactions',
    operationId: 'ListTransactions',
    summary: '查询资金流水明细列表 (ListTransactions)',
    query: [
      ...cursorParams,
      queryParam('kind', 'Transaction direction', { enum: ['income', 'expense'] }),
      queryParam('funding', 'Funding category', { enum: ['cash', 'grant', 'correction', 'refund'] }),
      queryParam('externalId', 'Complete external business identity'),
      queryParam('from', 'Inclusive occurrence start time (RFC3339)'),
      queryParam('to', 'Exclusive occurrence end time (RFC3339)'),
      queryParam('related.kind', 'Related business record type'),
      queryParam('related.id', 'Related business record ID'),
    ],
  },
  {
    method: 'get',
    suffix: '/transactions/{transaction}',
    operationId: 'GetTransaction',
    summary: '查询单条资金流水详情 (GetTransaction)',
  },
  {
    method: 'get',
    suffix: '/summaries',
    operationId: 'ListSummaries',
    summary: '按日或按月查询账单收支汇总 (ListSummaries)',
    query: [
      queryParam('granularity', 'Summary period granularity: day or month', { required: true, enum: ['day', 'month'] }),
      queryParam('from', 'Inclusive period start time (RFC3339)'),
      queryParam('to', 'Exclusive period end time (RFC3339)'),
      ...cursorParams,
    ],
  },
  {
    method: 'get',
    suffix: '/usages',
    operationId: 'ListUsages',
    summary: '查询按量计费用量记录列表 (ListUsages)',
    query: [
      ...cursorParams,
      queryParam('service', 'Exact service ID'),
      queryParam('product', 'Exact product ID'),
      queryParam('target', 'Exact billing target ID'),
      queryParam('externalId', 'Exact complete external identity'),
      queryParam('state', 'Settlement state, such as pending or completed'),
    ],
  },
  {
    method: 'get',
    suffix: '/usages/{usage}',
    operationId: 'GetUsage',
    summary: '查询单条按量计费用量详情 (GetUsage)',
  },
  {
    method: 'get',
    suffix: '/usages:resolve',
    operationId: 'GetUsageByModule',
    summary: '按上报模块与事件 ID 解析用量记录 (GetUsageByModule)',
    query: [
      queryParam('module', 'Reporting module identifier', { required: true }),
      queryParam('eventId', 'Source usage event ID', { required: true }),
    ],
  },
  {
    method: 'get',
    suffix: '/orders',
    operationId: 'ListOrders',
    summary: '查询组织订单列表 (ListOrders)',
    query: [
      ...cursorParams,
      queryParam('service', 'Exact service ID'),
      queryParam('product', 'Exact product ID'),
      queryParam('target', 'Exact billing target ID'),
      queryParam('externalId', 'Exact complete external identity'),
      queryParam('state', 'Exact order state'),
      queryParam('related.kind', 'Related record type'),
      queryParam('related.id', 'Related record ID'),
    ],
  },
  {
    method: 'post',
    suffix: '/orders',
    operationId: 'CreateOrder',
    summary: '创建规格购买订单 (CreateOrder)',
    bodySchema: {
      type: 'object',
      required: ['externalId'],
      ...purchaseSelection,
      additionalProperties: false,
      properties: {
        ...purchaseProperties,
        externalId: { type: 'string', description: 'Caller-generated idempotent purchase number' },
        autoPay: { type: 'boolean', description: 'Authorize immediate balance payment' },
        annotations: bindingsSchema,
        deadline: { type: 'string' },
        extensions: { type: 'object' },
      },
    },
  },
  {
    method: 'get',
    suffix: '/orders/{order}',
    operationId: 'GetOrder',
    summary: '查询单个订单详情 (GetOrder)',
  },
  {
    method: 'get',
    suffix: '/orders:resolve',
    operationId: 'ResolveOrder',
    summary: '按外部业务单号查询订单 (ResolveOrder)',
    query: [queryParam('externalId', 'Complete external purchase business identity', { required: true })],
  },
  {
    method: 'post',
    suffix: '/orders/{order}:pay',
    operationId: 'PayOrder',
    summary: '使用账户余额支付待支付订单 (PayOrder)',
  },
  {
    method: 'post',
    suffix: '/orders/{order}:retry-payment',
    operationId: 'RetryOrderPayment',
    summary: '重试失败的订单扣款支付 (RetryOrderPayment)',
  },
  {
    method: 'get',
    suffix: '/orders/{order}/refunds',
    operationId: 'ListOrderRefunds',
    summary: '查询订单关联的退款记录列表 (ListOrderRefunds)',
    query: [...cursorParams, queryParam('externalId', 'Exact complete external refund identity')],
  },
  {
    method: 'get',
    suffix: '/refunds/{refund}',
    operationId: 'GetRefund',
    summary: '查询单笔退款详情 (GetRefund)',
  },
  {
    method: 'get',
    suffix: '/refunds:resolve',
    operationId: 'ResolveRefund',
    summary: '按外部退款单号解析退款记录 (ResolveRefund)',
    query: [queryParam('externalId', 'Stable external refund business number', { required: true })],
  },
  {
    method: 'get',
    suffix: '/subscriptions',
    operationId: 'ListSubscriptions',
    summary: '查询组织周期订阅列表 (ListSubscriptions)',
    query: [...cursorParams, queryParam('externalId', 'Exact complete external subscription identity')],
  },
  {
    method: 'post',
    suffix: '/subscriptions',
    operationId: 'CreateSubscription',
    summary: '创建组织套餐或规格订阅 (CreateSubscription)',
    bodySchema: {
      type: 'object',
      required: ['externalId'],
      ...purchaseSelection,
      additionalProperties: false,
      properties: {
        ...purchaseProperties,
        items: subscriptionItems,
        externalId: { type: 'string', description: 'Caller-generated idempotent subscription business ID' },
        service: { type: 'string', description: 'Service ID owning direct SKU items' },
        cycle: { type: 'string' },
        autoRenew: { type: 'boolean', description: 'Authorize automatic renewal after the first period' },
        annotations: bindingsSchema,
      },
    },
  },
  {
    method: 'get',
    suffix: '/subscriptions/{subscription}',
    operationId: 'GetSubscription',
    summary: '查询单个订阅详情与续费状态 (GetSubscription)',
  },
  {
    method: 'get',
    suffix: '/subscriptions:resolve',
    operationId: 'ResolveSubscription',
    summary: '按外部业务标识解析订阅 (ResolveSubscription)',
    query: [queryParam('externalId', 'Complete external subscription business identity', { required: true })],
  },
  {
    method: 'put',
    suffix: '/subscriptions/{subscription}:cancel',
    operationId: 'CancelSubscription',
    summary: '取消订阅到期自动续费 (CancelSubscription)',
  },
  {
    method: 'put',
    suffix: '/subscriptions/{subscription}:resume',
    operationId: 'ResumeSubscription',
    summary: '恢复当前周期内的订阅自动续费 (ResumeSubscription)',
  },
  {
    method: 'get',
    suffix: '/plans',
    operationId: 'ListPlans',
    summary: '查询租户可购买套餐',
    query: [
      ...cursorParams,
      queryParam('service', 'Exact service ID filter'),
      queryParam('externalId', 'Exact complete external plan identity'),
      queryParam('cycle', 'Exact purchase cycle'),
    ],
  },
  {
    method: 'get',
    suffix: '/plans/{plan}',
    operationId: 'GetPlan',
    summary: '查询可购买套餐详情',
  },
  {
    method: 'get',
    suffix: '/plans:resolve',
    operationId: 'ResolvePlan',
    summary: '按外部业务标识解析可购买套餐',
    query: [queryParam('externalId', 'Complete external plan business identity', { required: true })],
  },
  {
    method: 'get', suffix: '/packages', operationId: 'ListPackages', summary: '查询租户权益包及周期剩余额度',
    query: [...cursorParams, queryParam('service', 'Exact service filter'),
      queryParam('source.kind', 'Source record kind'), queryParam('source.id', 'Source record ID'),
      queryParam('externalId', 'Exact package identity')],
  },
  {
    method: 'get', suffix: '/packages/{package}', operationId: 'GetPackage', summary: '查询权益包及周期重置时间',
  },
  {
    method: 'get', suffix: '/packages/{package}/allocations', operationId: 'ListAllocations',
    summary: '查询权益包消耗记录', query: cursorParams,
  },
  {
    method: 'get', suffix: '/catalog', operationId: 'ListCatalog', summary: '查询可购买规格及当前价格',
    query: [...cursorParams, queryParam('service', 'Exact service filter'), queryParam('product', 'Exact product filter')],
  },
  {
    method: 'get', suffix: '/summary', operationId: 'GetOrganizationSummary', summary: '查询租户累计账单汇总',
    query: [queryParam('realtime', 'Include unsettled daily progress', { type: 'boolean' })],
  },
  {
    method: 'get', suffix: '/period-summaries', operationId: 'ListPeriodSummaries', summary: '查询租户日或月账单汇总',
    query: [...cursorParams, queryParam('granularity', 'Summary period', { required: true, enum: ['day', 'month'] }),
      queryParam('from', 'Inclusive start, RFC3339'), queryParam('to', 'Exclusive end, RFC3339'),
      queryParam('realtime', 'Include unsettled daily progress', { type: 'boolean' })],
  },
  {
    method: 'get', suffix: '/summaries:breakdown', operationId: 'GetExpenseBreakdown', summary: '按服务查询租户支出汇总',
    query: [queryParam('from', 'Inclusive start, RFC3339'), queryParam('to', 'Exclusive end, RFC3339')],
  },
  {
    method: 'post', suffix: '/orders:quote', operationId: 'QuoteOrder', summary: '预览购买报价',
    bodySchema: {
      type: 'object', ...purchaseSelection, additionalProperties: false,
      properties: { ...purchaseProperties, extensions: { type: 'object' } },
    },
  },
  {
    method: 'post', suffix: '/orders/{order}:close', operationId: 'CloseOrder', summary: '关闭未支付订单',
    bodySchema: { type: 'object', required: ['reason'], additionalProperties: false, properties: { reason: { type: 'string' } } },
  },
  {
    method: 'get', suffix: '/subscriptions/{subscription}/termination:quote', operationId: 'QuoteTermination',
    summary: '预览订阅提前终止费用',
  },
  {
    method: 'post', suffix: '/subscriptions/{subscription}:terminate', operationId: 'TerminateSubscription',
    summary: '提前终止当前租户订阅',
    bodySchema: {
      type: 'object', required: ['externalId', 'reason'], additionalProperties: false,
      properties: { externalId: { type: 'string' }, reason: { type: 'string' } },
    },
  },
  {
    method: 'get', suffix: '/vouchers', operationId: 'ListVouchers', summary: '查询租户持有的权益凭证',
    query: [...cursorParams, queryParam('kind', 'Voucher kind'), queryParam('service', 'Exact service filter'),
      queryParam('state', 'Voucher state'), queryParam('source.kind', 'Source record kind'),
      queryParam('source.id', 'Source record ID'), queryParam('externalId', 'Exact external identity')],
  },
  { method: 'get', suffix: '/vouchers/{voucher}', operationId: 'GetVoucher', summary: '查询权益凭证详情' },
  {
    method: 'post', suffix: '/vouchers:use', operationId: 'UseVoucher', summary: '使用当前租户的权益凭证',
    bodySchema: voucherBody,
  },
  {
    method: 'post', suffix: '/vouchers/{voucher}:use', operationId: 'UseSpecificVoucher', summary: '使用指定权益凭证',
    bodySchema: voucherBody,
  },
]

function buildSupplementPaths(): Record<string, Record<string, unknown>> {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const op of supplementOperations) {
    const path = base + op.suffix
    const item = paths[path] ?? {}
    item[op.method] = {
      operationId: op.operationId,
      summary: op.summary,
      parameters: [...pathParamsOf(path), ...(op.query ?? [])],
      ...(op.bodySchema === undefined
        ? {}
        : {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: op.bodySchema } },
          },
        }),
      responses: { 200: { description: 'Response defined by Billing' } },
    }
    paths[path] = item
  }
  return paths
}

/**
 * OpenAPI 3.1 document exposing the tenant-scoped Billing Console surface.
 *
 * The gateway may publish Billing only as a separate document, or not at all
 * until Billing enables its OpenAPI plugin and APIServer aggregates it. This
 * supplement keeps the deployed Billing reads and guarded Console writes
 * reachable through the same catalogue, strict query schema, and approval flow.
 */
export const billingSupplement: OpenApiDocument = {
  openapi: '3.1.0',
  paths: buildSupplementPaths(),
}
