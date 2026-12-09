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
    /** Composer scope control copy. */
    xiaoshiScope: string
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
/** Namespace of the composer scope control. */
export const SCOPE_NS = 'xiaoshiScope'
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

const SCOPE: Record<'en' | 'zh', Dict> = {
  en: {
    pickCluster: 'Select cluster', pickWorkspace: 'Select workspace', pickScope: 'Select scope',
    noClusters: 'No clusters available', noWorkspaces: 'No workspaces available',
    pickClusterFirst: 'Select a cluster first', clear: 'Clear selection', retry: 'Retry',
    cloudAuthentication: 'Cloud requires a new sign-in (HTTP 401)',
    cloudPermission: 'Cloud denied access to this list (HTTP 403)',
    cloudUnreachable: 'Could not connect to the Cloud service',
    cloudResponse: 'Cloud returned an invalid list',
    cloudHttp: 'Cloud request failed (HTTP {status})',
    hostHttp: 'Harness Host request failed (HTTP {status})',
    hostUnreachable: 'Could not connect to the Harness Host',
    updateHost: 'Restart Desktop to load the updated scope service',
    unavailable: 'Could not load this list',
  },
  zh: {
    pickCluster: '选择集群', pickWorkspace: '选择工作空间', pickScope: '选择作用域',
    noClusters: '没有可用集群', noWorkspaces: '没有可用工作空间',
    pickClusterFirst: '请先选择集群', clear: '清除选择', retry: '重试',
    cloudAuthentication: 'Cloud 要求重新登录（HTTP 401）',
    cloudPermission: '当前账号没有此列表的访问权限（HTTP 403）',
    cloudUnreachable: '无法连接 Cloud 服务',
    cloudResponse: 'Cloud 返回的列表格式无效',
    cloudHttp: 'Cloud 请求失败（HTTP {status}）',
    hostHttp: 'Harness Host 请求失败（HTTP {status}）',
    hostUnreachable: '无法连接 Harness Host',
    updateHost: '请重启桌面端以加载更新后的范围服务',
    unavailable: '无法加载此列表',
  },
}

const IAM: Record<'en' | 'zh', Dict> = {
  en: {
    title: 'Account',
    hint: 'Sign in with your XiaoShi account to let model services and platform tools act as you.',
    statusSignedIn: 'Signed in', editProfile: 'Edit display name', displayName: 'Display name',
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
    expires: 'Expires',
  },
  zh: {
    title: '账号',
    hint: '使用晓石账号登录后，模型服务与平台工具会以你的身份调用接口。',
    statusSignedIn: '已登录', editProfile: '修改显示名称', displayName: '显示名称',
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
    expires: '过期时间',
  },
}

const AIROUTER: Record<'en' | 'zh', Dict> = {
  en: {
    title: 'Usage overview',
    models: 'Models',
    modelsEmpty: 'No models are available in the selected tenant.',
    vision: 'Text and images', textOnly: 'Text', input: 'Inputs', tenant: 'Tenant', visibility: 'Visibility',
    allModels: 'All visibility levels', privateModels: 'Private', tenantModels: 'Tenant', publicModels: 'Public',
    findModel: 'Search models', noMatches: 'No matching models.', refresh: 'Refresh',
    usageTimeout: 'AIRouter did not finish loading usage in time. Try again.',
    success: 'Succeeded', failure: 'Failed', usage: 'Usage summary',
    requests: 'Requests',
    tokens: 'Tokens',
    cost: 'Cost',
    errorRate: 'Error rate',
    latency: 'Avg latency',
    audit: 'Recent requests',
    auditEmpty: 'No audit records yet.',
    model: 'Model',
    result: 'Result',
    time: 'Time',
    loading: 'Loading…',
    retry: 'Retry',
    failed: 'Could not read AIRouter data.',
    range24h: 'Last 24 hours',
    seconds: 's',
    modelTotal: 'Models', visionModels: 'Image input', recommended: 'Recommended',
    contextWindow: 'Context', maxOutput: 'Max output', channel: 'Route', vendorOther: 'Other',
  },
  zh: {
    title: '用量概览',
    models: '模型',
    modelsEmpty: '当前租户没有可用模型。',
    vision: '文本和图片', textOnly: '文本', input: '输入', tenant: '租户', visibility: '可见性',
    allModels: '全部可见性', privateModels: '私有', tenantModels: '租户内公开', publicModels: '公开',
    findModel: '搜索模型', noMatches: '没有匹配的模型。', refresh: '刷新',
    usageTimeout: 'AIRouter 查询用量超时，请重试。',
    success: '成功', failure: '失败', usage: '用量概览',
    requests: '请求数',
    tokens: 'Token',
    cost: '费用',
    errorRate: '错误率',
    latency: '平均延迟',
    audit: '最近请求',
    auditEmpty: '暂无审计记录。',
    model: '模型',
    result: '结果',
    time: '时间',
    loading: '加载中…',
    retry: '重试',
    failed: '无法读取 AIRouter 数据。',
    range24h: '最近 24 小时',
    seconds: '秒',
    modelTotal: '模型总数', visionModels: '支持图片', recommended: '推荐',
    contextWindow: '上下文', maxOutput: '最大输出', channel: '线路', vendorOther: '其他',
  },
}

const ACCOUNT_EN: Dict = {
  plans: 'Plans and billing', keys: 'API keys (inference)', rates: 'Model pricing',
  overview: 'Overview', offers: 'Available plans', viewPlans: 'Browse plans', planDetails: 'Plan details',
  account: 'Account', inactive: 'No active subscription',
  quotaHint: 'Remaining / limit', manageSubscription: 'Manage subscription', setting: 'Setting',
  order: 'Order', actions: 'Actions',
  turnOn: 'Turn on', turnOff: 'Turn off', filterRates: 'Search model or channel', resultCount: 'Results',
  noMatches: 'No matching rates.', keyActive: 'Active', keyInactive: 'Disabled', advanced: 'Advanced settings',
  createShort: 'Create', disableShort: 'Disable', enableShort: 'Enable', deleteShort: 'Delete',
  tenant: 'Tenant', refresh: 'Refresh', retry: 'Retry', loading: 'Loading…',
  failed: 'Could not load AIRouter data.',
  empty: 'No records yet.', noPlan: 'No active subscription.', noPlans: 'No plans available in this tenant.',
  noBillingAccount: 'Billing has not been opened for this tenant.', balance: 'Available balance',
  subscription: 'Current subscription',
  quota: 'Quota', credits: 'Credits', expiry: 'Expires', coupons: 'Reset coupons', renew: 'Auto-renew',
  overage: 'Charge for overage',
  enabled: 'On', disabled: 'Off', purchase: 'Subscribe', upgrade: 'Upgrade', current: 'Current plan',
  unavailable: 'Unavailable',
  reset: 'Purchase a new period', resetQuota: 'Use a reset coupon', cancelPlan: 'Cancel subscription',
  confirm: 'Confirm', back: 'Back',
  amount: 'Amount', orders: 'Purchase history', payment: 'Payment', fulfillment: 'Activation', details: 'Details',
  previous: 'Previous', next: 'Next', cost: 'Cost', time: 'Time', status: 'Status', model: 'Model',
  requests: 'Requests', 'total-tokens': 'Total tokens',
  'input-tokens': 'Input tokens', 'output-tokens': 'Output tokens',
  monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly', daily: 'Daily', weekly: 'Weekly',
  once: 'One-time', waitingOrder: 'The latest purchase is being processed.',
  active: 'Active', expired: 'Expired', pending: 'Pending', paying: 'Paying', paid: 'Paid',
  failedState: 'Failed', processing: 'Processing', price_missing: 'Pricing unavailable',
  canceled: 'Canceled', completed: 'Completed', renewKind: 'Renewal',
  creditReset: 'Credit reset', never: 'Never', recommended: 'Recommended', exclusive: 'Tenant offer',
  paymentNotice: 'AIRouter will charge the tenant billing balance. Payment and activation are tracked separately.',
  resetNotice: 'A new period replaces the remaining credits. Unused credits will be forfeited.',
  couponNotice: 'This will use one reset coupon to clear usage for the eligible quota.',
  cancelNotice: 'This ends the current subscription. Review the selected subscription before confirming.',
  overageNotice: 'When enabled, usage above the subscription quota may be charged to the tenant balance.',
  insufficient: 'AIRouter could not charge this tenant. Check the billing balance and account status.',
  saved: 'Saved', createKey: 'Create API key', keyName: 'Name', expiresAt: 'Expiration', noExpiry: 'No expiration',
  ipAllowlist: 'Allowed IPs and CIDR ranges', optional: 'Optional limits', enableKey: 'Enable key',
  disableKey: 'Disable key',
  deleteKey: 'Delete key', adminDisabled: 'Disabled by an administrator',
  deleteNotice: 'Clients using this key will lose access.',
  keysHint: 'No API keys yet. Create a key to use the models in this tenant.',
  concurrency: 'Concurrency', weeklyQuota: 'Weekly token quota', quotaDays: 'Quota period in days',
  inputPrice: 'Input', outputPrice: 'Output', cacheRead: 'Cache read', cacheWrite: 'Cache write',
  requestPrice: 'Per request',
  ratesUnit: 'CNY per million tokens for token rates. Request rates are CNY per successful request.',
  noRates: 'No model pricing is associated with this account.',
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
  plans: '套餐与账单', keys: 'API Key（模型推理）', rates: '模型费率',
  overview: '概览', offers: '可购套餐', viewPlans: '查看套餐', planDetails: '套餐详情',
  account: '账户', inactive: '无生效订阅',
  quotaHint: '剩余 / 上限', manageSubscription: '管理订阅', setting: '设置项', order: '订单', actions: '操作',
  turnOn: '开启', turnOff: '关闭', filterRates: '搜索模型或渠道', resultCount: '结果',
  noMatches: '没有匹配的费率。', keyActive: '已启用', keyInactive: '已停用', advanced: '高级设置',
  createShort: '创建', disableShort: '停用', enableShort: '启用', deleteShort: '删除',
  tenant: '租户', refresh: '刷新', retry: '重试', loading: '加载中…', failed: '无法读取 AIRouter 数据。',
  empty: '暂无记录。', noPlan: '当前没有生效的订阅。', noPlans: '当前租户没有可购套餐。',
  noBillingAccount: '此租户尚未开通 Billing 账户。', balance: '可用余额', subscription: '当前订阅',
  quota: '额度', credits: '点数', expiry: '到期时间', coupons: '重置券', renew: '自动续费', overage: '超额扣费',
  enabled: '开启', disabled: '关闭', purchase: '订阅', upgrade: '升级', current: '当前套餐', unavailable: '不可选',
  reset: '付费开启新周期', resetQuota: '使用额度重置券', cancelPlan: '取消订阅', confirm: '确认', back: '返回',
  amount: '金额', orders: '购买记录', payment: '支付状态', fulfillment: '开通状态', details: '详情',
  previous: '上一页', next: '下一页', cost: '费用', time: '时间', status: '状态', model: '模型',
  requests: '请求次数', 'total-tokens': '总 Token',
  'input-tokens': '输入 Token', 'output-tokens': '输出 Token',
  monthly: '月付', quarterly: '季付', yearly: '年付', daily: '按天', weekly: '按周', once: '一次性',
  waitingOrder: '最近一笔订单正在处理。',
  active: '生效中', expired: '已过期', pending: '待处理', paying: '支付中', paid: '已支付', failedState: '失败',
  processing: '计价中', price_missing: '缺少费率',
  canceled: '已取消', completed: '已完成', renewKind: '续费',
  creditReset: '点数重置', never: '从不', recommended: '推荐', exclusive: '租户专属',
  paymentNotice: 'AIRouter 将从租户账单余额扣款。支付状态与套餐开通状态分别显示。',
  resetNotice: '开启新周期会替换现有点数，未使用的点数将作废。',
  couponNotice: '此操作使用一张重置券，清零符合条件的额度用量。',
  cancelNotice: '此操作结束当前订阅，确认前请核对套餐。',
  overageNotice: '开启后，超出订阅额度的用量可能从租户账单余额扣费。',
  insufficient: 'AIRouter 无法从此租户扣款，请检查账单余额和账户状态。',
  saved: '已保存', createKey: '创建 API Key', keyName: '名称', expiresAt: '有效期', noExpiry: '永不过期',
  ipAllowlist: '允许的 IP 和 CIDR', optional: '可选限额', enableKey: '启用 Key', disableKey: '停用 Key',
  deleteKey: '删除 Key', adminDisabled: '由管理员停用', deleteNotice: '使用此 Key 的客户端将失去访问权限。',
  keysHint: '当前租户没有 API Key。创建后即可调用此租户的模型。',
  concurrency: '并发数', weeklyQuota: '每周 Token 额度', quotaDays: '额度周期天数',
  inputPrice: '输入', outputPrice: '输出', cacheRead: '缓存读取', cacheWrite: '缓存写入', requestPrice: '按次',
  ratesUnit: 'Token 费率为人民币元 / 百万 Token。按次费率为人民币元 / 成功请求。',
  noRates: '此账户没有关联模型费率。',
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
    gatewayHint: 'Platform operations, your account and model services all use this address. Change it in Startup settings.',
    startupSettings: 'Startup settings',
    source: 'Source', sourceEnv: 'Startup environment', sourceConfig: 'Bundle configuration',
    sourceDefault: 'Built-in default',
    check: 'Check connection', checking: 'Checking…', reachable: 'Reachable', unreachable: 'Unreachable',
    latency: 'Latency', version: 'APIServer version', health: 'Health',
    timeout: 'The gateway did not answer in time.',
    notGateway: 'This address answered with a web page, not an APIServer.',
    scope: 'Current scope',
    scopeHint: 'Platform tools use this tenant, cluster and workspace unless a request names another one.',
    tenant: 'Tenant', cluster: 'Cluster', workspace: 'Workspace', pickClusterFirst: 'Select a cluster first',
    noTenants: 'No tenants available', noClusters: 'No clusters available',
    noWorkspaces: 'No workspaces available',
    clear: 'Clear selection', signedOut: 'Sign in to select a tenant, cluster and workspace.',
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
    gatewayHint: '平台操作、账号与模型服务都通过该地址调用接口。可在「启动设置」中修改。',
    startupSettings: '启动设置',
    source: '来源', sourceEnv: '启动环境', sourceConfig: 'Bundle 配置', sourceDefault: '内置默认值',
    check: '检查连接', checking: '检查中…', reachable: '可达', unreachable: '不可达',
    latency: '延迟', version: 'APIServer 版本', health: '健康检查', timeout: '网关未在超时时间内响应。',
    notGateway: '该地址返回的是网页，不是 APIServer 接口响应。',
    scope: '当前作用域',
    scopeHint: '未显式指定时，平台工具使用此租户、集群和工作空间。',
    tenant: '租户', cluster: '集群', workspace: '工作空间', pickClusterFirst: '请先选择集群',
    noTenants: '没有可用租户', noClusters: '没有可用集群', noWorkspaces: '没有可用工作空间',
    clear: '清除选择', signedOut: '登录后才能选择租户、集群和工作空间。',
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
  [SCOPE_NS, SCOPE],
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
