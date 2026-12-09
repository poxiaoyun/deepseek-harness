/**
 * XiaoShi client copy, one dictionary per namespace and language. English and
 * Chinese are the two shipped languages; every other registered locale falls
 * back to English through the locale runtime's per-key fallback chain.
 */
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Brand mark accessible names. */
    xiaoshiBrand: string
    /** IAM sign-in page copy. */
    xiaoshiIam: string
    /** AIRouter usage and model page copy. */
    xiaoshiAirouter: string
    /** AIRouter account page copy. */
    xiaoshiAirouterAccount: string
    /** Platform connection page copy. */
    xiaoshiPlatform: string
  }
}

/** Namespace of the brand marks' accessible names. */
export const BRAND_NS = 'xiaoshiBrand'
/** Namespace of the IAM sign-in page. */
export const IAM_NS = 'xiaoshiIam'
/** Namespace of the AIRouter usage and model pages. */
export const AIROUTER_NS = 'xiaoshiAirouter'
/** Namespace of the AIRouter account pages. */
export const ACCOUNT_NS = 'xiaoshiAirouterAccount'
/** Namespace of the platform connection page. */
export const PLATFORM_NS = 'xiaoshiPlatform'

/** One language's flat dictionary. */
type Dict = Record<string, string>

const BRAND: Record<'en' | 'zh', Dict> = {
  en: { logoAlt: 'Rune' },
  zh: { logoAlt: 'Rune' },
}

const IAM: Record<'en' | 'zh', Dict> = {
  en: {
    title: 'Account',
    hint: 'Sign in with your Rune account to use models and platform tools.',
    profile: 'Profile', statusSignedIn: 'Signed in', editProfile: 'Edit display name', displayName: 'Display name',
    saveProfile: 'Save', cancelEdit: 'Cancel',
    username: 'Username',
    password: 'Password',
    apiKey: 'API Key',
    signIn: 'Sign in',
    signOut: 'Sign out',
    passwordMode: 'Password',
    apiKeyMode: 'API Key',
    loading: 'Loading…',
    failed: 'Sign-in failed.',
    expires: 'Session expires',
    tenant: 'Current tenant', tenantId: 'Tenant ID', selectTenant: 'Select a tenant', noTenants: 'No available tenants',
    tenantLoadFailed: 'Could not load your tenants.', tenantSwitchFailed: 'Could not switch tenants. Try again.', retry: 'Retry',
  },
  zh: {
    title: '账号',
    hint: '登录 Rune 后即可使用模型和平台工具。',
    profile: '个人资料', statusSignedIn: '已登录', editProfile: '修改显示名称', displayName: '显示名称',
    saveProfile: '保存', cancelEdit: '取消',
    username: '用户名',
    password: '密码',
    apiKey: 'API Key',
    signIn: '登录',
    signOut: '退出登录',
    passwordMode: '用户名密码',
    apiKeyMode: 'API Key',
    loading: '加载中…',
    failed: '登录失败。',
    expires: '会话到期',
    tenant: '当前租户', tenantId: '租户 ID', selectTenant: '请选择租户', noTenants: '没有可用租户',
    tenantLoadFailed: '无法加载租户列表。', tenantSwitchFailed: '切换租户失败，请重试。', retry: '重试',
  },
}

const AIROUTER_ACCESS: Record<'en' | 'zh', Dict> = {
  en: {
    signInRequired: 'Sign in to your Rune account to continue.',
    signIn: 'Sign in',
    openSignInFailed: 'Could not open the Rune sign-in page.',
    tenantRequired: 'Select a Rune tenant to continue.',
  },
  zh: {
    signInRequired: '请先登录 Rune 账号。',
    signIn: '登录',
    openSignInFailed: '无法打开 Rune 登录页面。',
    tenantRequired: '请先选择 Rune 租户。',
  },
}

const AIROUTER: Record<'en' | 'zh', Dict> = {
  en: {
    ...AIROUTER_ACCESS.en,
    models: 'Models',
    modelsEmpty: 'No models are available in the selected tenant.',
    vision: 'Text and images', textOnly: 'Text', input: 'Inputs', tenant: 'Tenant', visibility: 'Visibility',
    allModels: 'All visibility levels', privateModels: 'Private', tenantModels: 'Tenant', publicModels: 'Public',
    findModel: 'Search models', noMatches: 'No matching models.', refresh: 'Refresh',
    loading: 'Loading…',
    retry: 'Retry',
    failed: 'Could not read AIRouter data.',
    modelTotal: 'Models', visionModels: 'Image input', recommended: 'Recommended',
    contextWindow: 'Context', maxOutput: 'Max output', channel: 'Route', vendorOther: 'Other',
  },
  zh: {
    ...AIROUTER_ACCESS.zh,
    models: '模型',
    modelsEmpty: '当前租户没有可用模型。',
    vision: '文本和图片', textOnly: '文本', input: '输入', tenant: '租户', visibility: '可见性',
    allModels: '全部可见性', privateModels: '私有', tenantModels: '租户内公开', publicModels: '公开',
    findModel: '搜索模型', noMatches: '没有匹配的模型。', refresh: '刷新',
    loading: '加载中…',
    retry: '重试',
    failed: '无法读取 AIRouter 数据。',
    modelTotal: '模型总数', visionModels: '支持图片', recommended: '推荐',
    contextWindow: '上下文', maxOutput: '最大输出', channel: '线路', vendorOther: '其他',
  },
}

const ACCOUNT_EN: Dict = {
  ...AIROUTER_ACCESS.en,
  plans: 'Plans and billing', keys: 'API keys (inference)',
  subscription: 'Current subscription', noPlan: 'No active subscription', expiry: 'Expires', renew: 'Auto-renew',
  upgradePlan: 'Upgrade plan',
  remainingCredits: 'Remaining subscription credits', creditLimit: 'Period allowance',
  tenantBalance: 'Available tenant balance', frozenBalance: 'On hold', outstandingBalance: 'Outstanding',
  noBillingAccount: 'This tenant does not have a billing account.',
  billingDetails: 'Billing details', quotaOverview: 'Quota overview', consumption: 'Consumption',
  noQuota: 'AIRouter has no quota for this account.', subscriptionCredits: 'Subscription credits',
  quotaRemaining: '{remaining} / {limit} remaining', modelAndTime: 'Model and time', payableCost: 'Payable cost',
  partialBilling: 'Some billing data could not be loaded. Refresh to try again.',
  order: 'Order', actions: 'Actions',
  keyActive: 'Active', keyInactive: 'Disabled',
  disableShort: 'Disable', enableShort: 'Enable',
  tenant: 'Tenant', refresh: 'Refresh', retry: 'Retry', loading: 'Loading…',
  failed: 'Could not load AIRouter data.',
  empty: 'No records yet.',
  enabled: 'On', disabled: 'Off', purchase: 'Subscription purchase', upgrade: 'Upgrade', reset: 'New period',
  confirm: 'Confirm', back: 'Back',
  amount: 'Amount', orders: 'Purchase history', payment: 'Payment', fulfillment: 'Activation', details: 'Details',
  previous: 'Previous', next: 'Next', cost: 'Cost', time: 'Time', status: 'Status', model: 'Model',
  requests: 'Requests', 'total-tokens': 'Total tokens',
  'input-tokens': 'Input tokens', 'output-tokens': 'Output tokens',
  active: 'Active', expired: 'Expired', pending: 'Pending', paying: 'Paying', paid: 'Paid',
  failedState: 'Failed', processing: 'Processing', calculated: 'Priced', 'price-missing': 'Pricing unavailable',
  canceled: 'Canceled', completed: 'Completed', renewKind: 'Renewal',
  insufficient: 'AIRouter could not charge this tenant. Check the billing balance and account status.',
  saved: 'Saved', keyName: 'Name', expiresAt: 'Expiration', noExpiry: 'No expiration',
  optional: 'Optional limits', enableKey: 'Enable key', disableKey: 'Disable key',
  adminDisabled: 'Disabled by an administrator',
  keysHint: 'This tenant has no API keys. Manage keys in the Rune Console.',
  keyInUse: 'Current inference key', noCurrentKey: 'No usable inference key in this tenant.',
  currentKeyUnavailable: 'Could not determine the current inference key.',
  concurrency: 'Concurrency', weeklyQuota: 'Weekly token quota', quotaDays: 'Quota period in days',
  voice: 'Voice', transcribe: 'Transcribe', speech: 'Read aloud', voiceFile: 'Audio file',
  voiceRecord: 'Record',
  voiceStop: 'Stop recording', voiceText: 'Text to read', voiceName: 'Voice name (optional)',
  transcript: 'Transcript',
  voiceNoModels: 'No matching voice model is available in this tenant.', insertDraft: 'Insert into draft',
  voiceDraftError: 'Could not insert into the draft. The transcript is still available here.',
  voiceBilled: 'Audio sent for transcription and text sent for speech are processed by the selected AIRouter model. Usage may incur charges.',
  voiceFileLimit: 'Select a supported audio file up to 8 MiB.',
  voiceRecordingFailed: 'Could not record audio. Check microphone access or select a file.',
}

const ACCOUNT_ZH: Dict = {
  ...AIROUTER_ACCESS.zh,
  plans: '套餐与账单', keys: 'API Key（模型推理）',
  subscription: '当前订阅', noPlan: '当前没有生效的订阅', expiry: '到期时间', renew: '自动续费',
  upgradePlan: '升级套餐',
  remainingCredits: '订阅剩余点数', creditLimit: '本周期上限',
  tenantBalance: '租户可用余额', frozenBalance: '冻结金额', outstandingBalance: '待付金额',
  noBillingAccount: '此租户尚未开通账单账户。',
  billingDetails: '账单明细', quotaOverview: '额度概览', consumption: '消耗明细',
  noQuota: '当前账号暂无额度数据。', subscriptionCredits: '订阅点数',
  quotaRemaining: '剩余 {remaining} / {limit}', modelAndTime: '模型与时间', payableCost: '应付费用',
  partialBilling: '部分账单数据暂未加载，请刷新重试。',
  order: '订单', actions: '操作',
  keyActive: '已启用', keyInactive: '已停用',
  disableShort: '停用', enableShort: '启用',
  tenant: '租户', refresh: '刷新', retry: '重试', loading: '加载中…', failed: '无法读取 AIRouter 数据。',
  empty: '暂无记录。',
  enabled: '开启', disabled: '关闭', purchase: '购买订阅', upgrade: '升级套餐', reset: '开启新周期',
  confirm: '确认', back: '返回',
  amount: '金额', orders: '购买记录', payment: '支付状态', fulfillment: '开通状态', details: '详情',
  previous: '上一页', next: '下一页', cost: '费用', time: '时间', status: '状态', model: '模型',
  requests: '请求次数', 'total-tokens': '总 Token',
  'input-tokens': '输入 Token', 'output-tokens': '输出 Token',
  active: '生效中', expired: '已过期', pending: '待处理', paying: '支付中', paid: '已支付', failedState: '失败',
  processing: '计价中', calculated: '已计价', 'price-missing': '缺少费率',
  canceled: '已取消', completed: '已完成', renewKind: '续费',
  insufficient: 'AIRouter 无法从此租户扣款，请检查账单余额和账户状态。',
  saved: '已保存', keyName: '名称', expiresAt: '有效期', noExpiry: '永不过期',
  optional: '可选限额', enableKey: '启用 Key', disableKey: '停用 Key', adminDisabled: '由管理员停用',
  keysHint: '当前租户没有 API Key。可在 Rune Console 管理。',
  keyInUse: '当前推理使用', noCurrentKey: '当前租户没有可用的推理 API Key。',
  currentKeyUnavailable: '暂时无法确认当前使用的推理 API Key。',
  concurrency: '并发数', weeklyQuota: '每周 Token 额度', quotaDays: '额度周期天数',
  voice: '语音', transcribe: '语音转写', speech: '朗读', voiceFile: '音频文件', voiceRecord: '录音',
  voiceStop: '停止录音', voiceText: '要朗读的文本', voiceName: '音色名称（可选）', transcript: '转写结果',
  voiceNoModels: '当前租户没有可用于此功能的语音模型。', insertDraft: '插入草稿',
  voiceDraftError: '无法插入草稿，转写结果仍保留在这里。',
  voiceBilled: '需要转写的音频和需要朗读的文字会提交给所选 AIRouter 模型，可能产生费用。',
  voiceFileLimit: '请选择不超过 8 MiB 的受支持音频。',
  voiceRecordingFailed: '无法录音。请检查麦克风权限，或选择音频文件。',
}

const PLATFORM: Record<'en' | 'zh', Dict> = {
  en: {
    title: 'Platform connection',
    gateway: 'APIServer',
    gatewayHint: 'Platform operations, your account and model services all use this address.',
    gatewaySettings: 'APIServer settings', gatewaySettingsFailed: 'Could not open APIServer settings. Try again.',
    source: 'Source', sourceEnv: 'Startup environment', sourceConfig: 'Bundle configuration',
    sourceDefault: 'Built-in default',
    check: 'Check connection', checking: 'Checking…', reachable: 'Reachable', unreachable: 'Unreachable',
    latency: 'Latency', version: 'APIServer version', health: 'Health',
    timeout: 'The gateway did not answer in time.',
    notGateway: 'This address answered with a web page, not an APIServer.',
    scope: 'Cluster and workspace',
    scopeHint: 'Platform tools can use these selections within the current tenant.',
    cluster: 'Cluster', workspace: 'Workspace', pickClusterFirst: 'Select a cluster first',
    noClusters: 'No clusters available', noWorkspaces: 'No workspaces available',
    signedOut: 'Sign in to select a cluster and workspace.',
    selectTenantInAccount: 'Select a tenant in Account settings first.',
    operations: 'Platform operations',
    writes: 'Allow platform writes (create / update / delete / start and stop)',
    writesHint: 'When off, platform tools only read catalogues, resources and workflow status. Every request that changes platform state — create, update, delete, start, stop, sync, cancel — is refused, and confirmed plans are never submitted.',
    writesReadonly: 'This build cannot switch this setting here. Change allowWrites in the bundle configuration.',
    writesSaved: 'Saved', writesFailed: 'The Host refused the change. Reload and try again.',
    capabilities: 'Platform capabilities',
    capabilitiesHint: 'What the assistant can use in a conversation.',
    capabilitiesSummary: '{capabilities} capabilities · {operations} operations',
    capabilitiesUnit: 'capabilities',
    capabilitiesSignedOut: 'Sign in and select a tenant to read the gateway catalogue.',
    operationsUnit: 'operations', partiallyLimited: 'Partly limited',
    notPublished: 'Not published by the gateway', viaApps: 'Through app instances',
    billingFallback: 'The Billing catalogue could not be read, so only the built-in read-only routes are available.',
    toolGuide: 'What the assistant can do',
    toolGuideHint: 'Three tools: browse the catalogue, call one operation (writes wait for your confirmation), and run a guided workflow.',
    toolCatalog: 'Browse the catalogue', toolCatalogHint: 'List the available operations and their parameters',
    toolCall: 'Call an operation', toolCallHint: 'Read data; a write shows a confirmation card first',
    toolWorkflow: 'Run a guided workflow',
    toolWorkflowHint: 'Create a dataset, deploy an app instance or submit a batch job step by step',
    workflows: 'Available workflows',
    wfDataset: 'Create or sync a dataset', wfInstance: 'Deploy an app instance', wfBatch: 'Submit a batch job',
    svc_apps: 'App instances', svc_apps_hint: 'Deploy, start, stop and scale instances; read events and resources',
    svc_cloud: 'Clusters and workspaces', svc_cloud_hint: 'Read clusters, workspaces, quotas and flavours',
    svc_iam: 'Account and tenants', svc_iam_hint: 'Read the signed-in profile and the tenants you can use',
    svc_moha: 'Datasets and model repositories',
    svc_moha_hint: 'Manage datasets, models, spaces and mirror sync',
    svc_airouter: 'Models and usage',
    svc_airouter_hint: 'Model catalogue, account, subscriptions, quota and usage',
    svc_batch: 'Batch jobs', svc_batch_hint: 'Submit, cancel, resume and track batch jobs',
    svc_alerting: 'Alert rules', svc_alerting_hint: 'Read and maintain instance alert rules',
    svc_billing: 'Billing and subscriptions',
    svc_billing_hint: 'Balance, transactions, orders, subscriptions and summaries',
    svc_installer: 'App installation', svc_installer_hint: 'Installed and operated through app instances',
    milliseconds: 'ms',
    refresh: 'Refresh', retry: 'Retry', loading: 'Loading…', failed: 'Could not read platform data.',
    unavailable: 'Could not load this list',
    cloudAuthentication: 'Cloud requires a new sign-in (HTTP 401)',
    cloudPermission: 'Cloud denied access to this list (HTTP 403)',
    cloudUnreachable: 'Could not connect to the Cloud service',
    cloudResponse: 'Cloud returned an invalid list',
    cloudHttp: 'Cloud request failed (HTTP {status})',
    hostHttp: 'Harness Host request failed (HTTP {status})',
    hostUnreachable: 'Could not connect to the Harness Host',
    updateHost: 'Restart Desktop to load the updated scope service',
  },
  zh: {
    title: '平台连接',
    gateway: 'APIServer',
    gatewayHint: '平台操作、账号和模型服务均使用此地址。',
    gatewaySettings: 'APIServer 设置', gatewaySettingsFailed: '无法打开 APIServer 设置，请重试。',
    source: '来源', sourceEnv: '启动环境', sourceConfig: 'Bundle 配置', sourceDefault: '内置默认值',
    check: '检查连接', checking: '检查中…', reachable: '可达', unreachable: '不可达',
    latency: '延迟', version: 'APIServer 版本', health: '健康检查', timeout: '网关未在超时时间内响应。',
    notGateway: '该地址返回的是网页，不是 APIServer 接口响应。',
    scope: '集群与工作空间',
    scopeHint: '平台工具可在当前租户内使用这里选择的集群和工作空间。',
    cluster: '集群', workspace: '工作空间', pickClusterFirst: '请先选择集群',
    noClusters: '没有可用集群', noWorkspaces: '没有可用工作空间',
    signedOut: '登录后可选择集群和工作空间。',
    selectTenantInAccount: '请先在账号设置中选择租户。',
    operations: '平台操作',
    writes: '允许平台写操作（创建 / 修改 / 删除 / 启停）',
    writesHint: '关闭后平台工具只能查询目录、资源与流程状态；创建、修改、删除、启停、同步、取消等会改变平台状态的请求一律拒绝，已确认的操作计划也不会提交。',
    writesReadonly: '当前构建无法在设置中切换该开关，请在 Bundle 配置中修改 allowWrites。',
    writesSaved: '已保存', writesFailed: 'Host 拒绝了本次修改，请刷新后重试。',
    capabilities: '平台能力',
    capabilitiesHint: '对话中 AI 可以使用的平台功能。',
    capabilitiesSummary: '共 {capabilities} 项功能 · {operations} 个接口',
    capabilitiesUnit: '项功能',
    capabilitiesSignedOut: '登录并选择租户后可读取网关目录。',
    operationsUnit: '个接口', partiallyLimited: '部分受限',
    notPublished: '网关未发布该目录', viaApps: '通过应用实例提供',
    billingFallback: '未能读取 Billing 目录，当前仅提供内置的只读接口。',
    toolGuide: 'AI 在对话里能做什么',
    toolGuideHint: '三类工具：查接口目录、调用接口（写操作先由你确认）、走引导式业务流程。',
    toolCatalog: '查询接口目录', toolCatalogHint: '列出当前可用的平台接口与参数',
    toolCall: '调用平台接口', toolCallHint: '读取数据；写操作会先弹出确认卡',
    toolWorkflow: '引导式业务流程', toolWorkflowHint: '按步骤创建数据集、部署应用实例、提交批处理任务',
    workflows: '可用流程',
    wfDataset: '创建数据集或从镜像站同步', wfInstance: '部署应用实例', wfBatch: '提交批处理任务',
    svc_apps: '应用实例', svc_apps_hint: '部署、启停、扩缩容应用实例，查看事件与资源',
    svc_cloud: '集群与工作空间', svc_cloud_hint: '查询集群、工作空间、配额与规格',
    svc_iam: '账号与租户', svc_iam_hint: '读取当前用户资料和可用租户',
    svc_moha: '数据集与模型仓库', svc_moha_hint: '管理数据集、模型、空间，以及镜像同步',
    svc_airouter: '模型与用量', svc_airouter_hint: '模型目录、账户、订阅、额度与用量',
    svc_batch: '批处理任务', svc_batch_hint: '提交、取消、恢复并跟踪批处理作业',
    svc_alerting: '告警规则', svc_alerting_hint: '查询与维护实例告警规则',
    svc_billing: '账单与订阅', svc_billing_hint: '余额、流水、订单、订阅与用量汇总',
    svc_installer: '应用安装', svc_installer_hint: '通过应用实例完成安装与运维',
    milliseconds: '毫秒',
    refresh: '刷新', retry: '重试', loading: '加载中…', failed: '无法读取平台数据。',
    unavailable: '无法加载此列表',
    cloudAuthentication: 'Cloud 要求重新登录（HTTP 401）',
    cloudPermission: '当前账号没有此列表的访问权限（HTTP 403）',
    cloudUnreachable: '无法连接 Cloud 服务',
    cloudResponse: 'Cloud 返回的列表格式无效',
    cloudHttp: 'Cloud 请求失败（HTTP {status}）',
    hostHttp: 'Harness Host 请求失败（HTTP {status}）',
    hostUnreachable: '无法连接 Harness Host',
    updateHost: '请重启桌面端以加载更新后的范围服务',
  },
}

/** Every namespace with its two shipped dictionaries, in registration order. */
const NAMESPACES: readonly (readonly [string, Record<'en' | 'zh', Dict>])[] = [
  [BRAND_NS, BRAND],
  [IAM_NS, IAM],
  [AIROUTER_NS, AIROUTER],
  [ACCOUNT_NS, { en: ACCOUNT_EN, zh: ACCOUNT_ZH }],
  [PLATFORM_NS, PLATFORM],
]

/**
 * Register every XiaoShi namespace with the locale runtime, one language at a
 * time so the shipped pair stays the whole dictionary surface.
 * @param register - the runtime's single-language registration.
 * @returns disposer removing every registration this call made.
 */
export function registerDictionaries(
  register: (ns: string, locale: string, dict: Dict) => () => void,
): () => void {
  const disposers = NAMESPACES.flatMap(([ns, dicts]) => [
    register(ns, 'en', dicts.en),
    register(ns, 'zh', dicts.zh),
  ])
  return () => { for (const dispose of disposers) dispose() }
}

/**
 * Whether one wire status names a key of the account dictionary, so an
 * unknown status is shown verbatim instead of through a missing key.
 * @param key - wire status value.
 * @returns true when the account dictionary owns the key.
 */
export function isAccountKey(key: string): boolean {
  return Object.hasOwn(ACCOUNT_EN, key)
}
