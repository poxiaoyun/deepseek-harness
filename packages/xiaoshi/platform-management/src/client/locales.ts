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
    /** AIRouter account page copy. */
    xiaoshiAirouterAccount: string
    /** Platform connection page copy. */
    xiaoshiPlatform: string
    /** Conversational resource monitoring card. */
    xiaoshiMonitoring: string
  }
}

/** Namespace of the brand marks' accessible names. */
export const BRAND_NS = 'xiaoshiBrand'
/** Namespace of the IAM sign-in page. */
export const IAM_NS = 'xiaoshiIam'
/** Namespace of the AIRouter usage and model pages. */
/** Namespace of the AIRouter account pages. */
export const ACCOUNT_NS = 'xiaoshiAirouterAccount'
/** Namespace of the platform connection page. */
export const PLATFORM_NS = 'xiaoshiPlatform'
/** Namespace of the resource monitoring card. */
export const MONITORING_NS = 'xiaoshiMonitoring'

/** One language's flat dictionary. */
type Dict = Record<string, string>

const BRAND: Record<'en' | 'zh', Dict> = {
  en: { logoAlt: 'Rune Harness', heroHeadline: 'What would you like to do in Rune?' },
  zh: { logoAlt: 'Rune Harness', heroHeadline: '今天想在 Rune 做什么？' },
}

const IAM: Record<'en' | 'zh', Dict> = {
  en: {
    title: 'Account',
    accountHint: 'Manage your Rune Harness profile, session, and business tenant.',
    authMethod: 'Authentication', iamMethod: 'Rune IAM',
    copyTenant: 'Copy tenant ID', tenantCopied: 'Tenant ID copied', tenantCopyFailed: 'Could not copy the tenant ID',
    clusterCount: '{count} available clusters', scopeDefault: 'Default platform scope', scopeNoDefault: 'A scope is remembered after you choose one.',
    scopeCluster: 'Cluster', scopeWorkspace: 'Workspace', scopeClear: 'Clear selection',
    scopeLoadFailed: 'Could not load the platform scope', scopeSaveFailed: 'Could not update the platform scope',
    hint: 'Sign in with your Rune Harness account to use models and platform tools.',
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
    accountHint: '管理 Rune Harness 个人资料、登录会话与当前业务租户。',
    authMethod: '认证方式', iamMethod: 'Rune IAM',
    copyTenant: '复制租户 ID', tenantCopied: '已复制租户 ID', tenantCopyFailed: '无法复制租户 ID',
    clusterCount: '{count} 个可用集群', scopeDefault: '默认平台作用域', scopeNoDefault: '选择集群和工作空间后，后续业务请求会复用。',
    scopeCluster: '集群', scopeWorkspace: '工作空间', scopeClear: '清除选择',
    scopeLoadFailed: '无法加载平台作用域', scopeSaveFailed: '无法更新平台作用域',
    hint: '登录 Rune Harness 后即可使用模型和平台工具。',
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
    signInRequired: 'Sign in to your Rune Harness account to continue.',
    signIn: 'Sign in',
    openSignInFailed: 'Could not open the Rune Harness sign-in page.',
    tenantRequired: 'Select a Rune tenant to continue.',
  },
  zh: {
    signInRequired: '请先登录 Rune Harness 账号。',
    signIn: '登录',
    openSignInFailed: '无法打开 Rune Harness 登录页面。',
    tenantRequired: '请先选择 Rune 租户。',
  },
}

const ACCOUNT_EN: Dict = {
  ...AIROUTER_ACCESS.en,
  billingWindows: 'Tenant periodic allowances',
  billingWindowsHint: 'Each package has its own limits. Remaining amounts include pending reservations.',
  billingWindowsFailed: 'Could not load periodic allowances. Check Billing access and try again.',
  billingWindowsEmpty: 'No active periodic allowances were returned for this tenant.',
  billingPackage: 'Entitlement package · {id}',
  fiveHourQuota: '5-hour allowance', billingWeeklyQuota: 'Weekly allowance', pointsUnit: 'points',
  quotaPercentRemaining: '{percent}% remaining', quotaReserved: 'Reserved · {amount}',
  quotaStartsOnUse: 'The period starts on first use', quotaResetUnknown: 'Reset time unavailable',
  quotaNextReset: 'Next reset · {time}', quotaUpdatedAt: 'Updated · {time}',
  quotaStaleAt: 'Refresh failed. Showing data from {time}',
  quotaMorePackages: 'More packages are available. Use the platform query to view the next page.',
  plans: 'Plans and billing', keys: 'API keys',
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
  confirm: 'Confirm', cancel: 'Cancel', close: 'Close',
  keyActionFailed: 'Could not update the API key. Try again.',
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
  keyInUse: 'Current AIRouter key', noCurrentKey: 'No usable AIRouter key in this tenant.',
  inferenceKey: 'Current model gateway key',
  inferenceKeyHint: 'The model gateway uses this key for chat. Custom models use their own API keys.',
  manageKeys: 'Manage keys in Rune Console',
  allowedIPs: 'Allowed IPs {addresses}',
  voiceDropHint: 'Drop an audio file here or choose a file up to 8 MiB.',
  voiceRecording: 'Recording',
  currentKeyUnavailable: 'Could not determine the current inference key.',
  concurrency: 'Concurrency', weeklyQuota: 'Weekly token quota', quotaDays: 'Quota period in days',
  voice: 'Voice', transcribe: 'Transcribe', speech: 'Read aloud', voiceFile: 'Audio file',
  voiceChooseFile: 'Choose audio file', voiceNoFile: 'No file selected', voiceRecord: 'Record',
  voiceRunFailed: 'Could not process the audio or text. Try again.',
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
  billingWindows: '租户周期额度',
  billingWindowsHint: '各权益包独立计量，剩余量已扣除待结算预占',
  billingWindowsFailed: '无法获取周期额度，请检查 Billing 访问权限后重试',
  billingWindowsEmpty: '当前租户未返回生效中的周期权益额度',
  billingPackage: '权益包 · {id}',
  fiveHourQuota: '5 小时额度', billingWeeklyQuota: '每周额度', pointsUnit: '点数',
  quotaPercentRemaining: '剩余 {percent}%', quotaReserved: '待结算预占 · {amount}',
  quotaStartsOnUse: '首次使用后开始计时', quotaResetUnknown: '暂无重置时间',
  quotaNextReset: '下次重置 · {time}', quotaUpdatedAt: '更新于 {time}',
  quotaStaleAt: '刷新失败，当前展示 {time} 的数据',
  quotaMorePackages: '还有更多权益包，可通过平台查询查看下一页',
  plans: '套餐与账单', keys: 'API Key',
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
  confirm: '确认', cancel: '取消', close: '关闭',
  keyActionFailed: '无法更新 API Key，请重试',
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
  keyInUse: 'AIRouter 当前使用', noCurrentKey: '当前租户没有可用的 AIRouter API Key。',
  inferenceKey: '当前模型网关密钥',
  inferenceKeyHint: '模型网关在对话中使用此密钥。自定义模型使用各自配置的 API Key。',
  manageKeys: '在 Rune Console 管理密钥',
  allowedIPs: 'IP 白名单 {addresses}',
  voiceDropHint: '将音频文件拖到这里，或选择不超过 8 MiB 的文件。',
  voiceRecording: '正在录音',
  currentKeyUnavailable: '暂时无法确认当前使用的推理 API Key。',
  concurrency: '并发数', weeklyQuota: '每周 Token 额度', quotaDays: '额度周期天数',
  voice: '语音', transcribe: '语音转写', speech: '朗读', voiceFile: '音频文件',
  voiceChooseFile: '选择音频文件', voiceNoFile: '未选择文件', voiceRecord: '录音',
  voiceRunFailed: '无法处理音频或文本，请重试',
  voiceStop: '停止录音', voiceText: '要朗读的文本', voiceName: '音色名称（可选）', transcript: '转写结果',
  voiceNoModels: '当前租户没有可用于此功能的语音模型。', insertDraft: '插入草稿',
  voiceDraftError: '无法插入草稿，转写结果仍保留在这里。',
  voiceBilled: '需要转写的音频和需要朗读的文字会提交给所选 AIRouter 模型，可能产生费用。',
  voiceFileLimit: '请选择不超过 8 MiB 的受支持音频',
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
    notPublished: 'Not published by the gateway',
    billingFallback: 'Billing uses the built-in business catalogue. Operations require the selected tenant’s permissions.',
    toolGuide: 'What the assistant can do',
    toolGuideHint: 'Discover operations, check monitoring, or run a guided workflow with confirmation for writes.',
    toolCatalog: 'Browse the catalogue', toolCatalogHint: 'List the available operations and their parameters',
    toolCall: 'Call an operation', toolCallHint: 'Read data; a write shows a confirmation card first',
    toolMonitor: 'Read resource monitoring', toolMonitorHint: 'Check utilization and recent trends for a workspace or instance',
    toolWorkflow: 'Run a guided workflow',
    toolWorkflowHint: 'Create a dataset, deploy an app instance or submit a batch job step by step',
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
    quickSignIn: 'Sign in to Rune', quickCustom: 'Or add a custom model in Settings → Models',
    quickSignInFailed: 'Could not open sign-in. Check the platform connection and try again.',
    activeLocal: 'Local conversations in progress',
    quickLocal: 'Continue in this local workspace', quickApproval: 'Awaiting approval', quickAnswer: 'Needs input',
    quickRunning: 'Running', quickResume: 'Resume', quickUntitled: 'Untitled chat',
    quickMore: 'More actions',
    quickDatasetTitle: 'Sync dataset',
    quickDatasetHint: 'Choose a dataset mirror and destination',
    quickDatasetPrompt: 'Help me sync a dataset from a mirror. Check the source and destination before preparing the plan.',
    quickBatchTitle: 'Batch job',
    quickBatchHint: 'Choose compute resources and prepare a job',
    quickBatchPrompt: 'Help me submit a batch job. Check the available compute resources first.',
    quickStart: 'Get started', connectedTenant: 'Connected to {tenant}',
    quickMonitorTitle: 'Resource monitoring',
    quickMonitorHint: 'Check CPU, GPU, memory and storage trends for workspaces or instances',
    quickMonitorPrompt: 'Check the resource utilization trends of my current workspace over the past 24 hours.',
    quickDeployTitle: 'Deploy app instance',
    quickDeployHint: 'Pick an application Chart and configure flavor settings step by step',
    quickDeployPrompt: 'Help me deploy an application instance in the current workspace.',
    quickClusterTitle: 'Clusters & quotas',
    quickClusterHint: 'Inspect available clusters, workspaces and compute flavors in this tenant',
    quickClusterPrompt: 'List the available clusters, workspaces, and resource flavors in my current tenant.',
    quickUsageTitle: 'Model usage & balance',
    quickUsageHint: 'Summarize recent 7-day AIRouter token consumption and tenant balance',
    quickUsagePrompt: 'Show my AIRouter model usage over the last 7 days and current account balance.',
    milliseconds: 'ms',
    refresh: 'Refresh', retry: 'Retry', loading: 'Loading…', failed: 'Could not read platform data.',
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
    notPublished: '网关未发布该目录',
    billingFallback: 'Billing 通过内置业务目录提供能力，操作以当前租户权限为准',
    toolGuide: 'AI 在对话里能做什么',
    toolGuideHint: '查询接口和资源监控，或通过引导式流程执行已确认的操作。',
    toolCatalog: '查询接口目录', toolCatalogHint: '列出当前可用的平台接口与参数',
    toolCall: '调用平台接口', toolCallHint: '读取数据；写操作会先弹出确认卡',
    toolMonitor: '查询资源监控', toolMonitorHint: '查看工作空间或实例的资源使用情况与趋势',
    toolWorkflow: '引导式业务流程', toolWorkflowHint: '按步骤创建数据集、部署应用实例、提交批处理任务',
    svc_apps: '应用实例', svc_apps_hint: '部署、启停、扩缩容应用实例，查看事件与资源',
    svc_cloud: '集群与工作空间', svc_cloud_hint: '查询集群、工作空间、配额与规格',
    svc_iam: '账号与租户', svc_iam_hint: '读取当前用户资料和可用租户',
    svc_moha: '数据集与模型仓库', svc_moha_hint: '管理数据集、模型、空间，以及镜像同步',
    svc_airouter: '模型与用量', svc_airouter_hint: '模型目录、账户、订阅、额度与用量',
    svc_batch: '批处理任务', svc_batch_hint: '提交、取消、恢复并跟踪批处理作业',
    svc_alerting: '告警规则', svc_alerting_hint: '查询与维护实例告警规则',
    svc_billing: '账单与订阅', svc_billing_hint: '余额、流水、订单、订阅与用量汇总',
    quickSignIn: '登录 Rune', quickCustom: '也可以在「设置 → 模型」中添加自定义模型',
    quickSignInFailed: '无法打开登录页面，请检查平台连接后重试。',
    activeLocal: '待处理与运行中的本地会话',
    quickLocal: '继续处理 · 当前本地工作区', quickApproval: '待审批', quickAnswer: '待回答',
    quickRunning: '进行中', quickResume: '继续对话', quickUntitled: '未命名对话',
    quickMore: '更多操作',
    quickDatasetTitle: '同步数据集',
    quickDatasetHint: '选择镜像站和目标数据集',
    quickDatasetPrompt: '帮我从镜像站同步一个数据集，确认来源和目标后生成同步计划。',
    quickBatchTitle: '批处理任务',
    quickBatchHint: '检查可用规格并准备批处理任务',
    quickBatchPrompt: '帮我提交一个批处理任务，先检查可用的算力规格。',
    quickStart: '快速开始', connectedTenant: '已连接 {tenant}',
    quickMonitorTitle: '资源监控',
    quickMonitorHint: '查询工作空间与实例的 CPU、GPU 及存储趋势',
    quickMonitorPrompt: '帮我查看当前工作空间过去 24 小时的 CPU、内存与 GPU 资源监控趋势。',
    quickDeployTitle: '部署服务',
    quickDeployHint: '从应用目录选择 Chart 并引导配置规格部署',
    quickDeployPrompt: '帮我在当前工作空间部署一个应用实例。',
    quickClusterTitle: '检索集群与配额',
    quickClusterHint: '查看当前租户下的可用集群、工作空间与算力规格',
    quickClusterPrompt: '列出当前租户下可用的集群、工作空间与算力资源规格。',
    quickUsageTitle: '模型用量与余额',
    quickUsageHint: '统计近 7 天 AIRouter 模型调用消耗与账户余额',
    quickUsagePrompt: '查看我最近 7 天的 AIRouter 模型调用消耗与当前租户账户余额。',
    milliseconds: '毫秒',
    refresh: '刷新', retry: '重试', loading: '加载中…', failed: '无法读取平台数据。',
  },
}

const MONITORING: Record<'en' | 'zh', Dict> = {
  en: {
    tasks: 'Task center', resources: 'Resources', recent: 'Latest 10 platform receipts', check: 'Check outcome',
    loginPanel: 'Sign in to Rune to access tenant resources and receipts.', problem: 'Unable to load. Check the tenant and connection.',
    missingRow: 'The instance is no longer on this page.',
    reading: 'Loading…', datasets: 'Datasets', flavors: 'Resource flavors',
    instances: 'Instances', jobs: 'Batch jobs', cluster: 'Cluster', workspace: 'Workspace', choose: 'Choose',
    none: 'None available', previous: 'Previous', next: 'Next', events: 'Recent events', detail: 'Details',
    back: 'Back to instances', follow: 'Ask about this metric', emptyTasks: 'No platform operations recorded for this tenant yet.',
    draft: 'Analyze {metric} over the past {minutes} minutes for instance {instance} in tenant {tenant}, cluster {cluster}, workspace {workspace}. Focus on {at}. Check events and suggest next steps without making changes.',
    showSteps: 'View steps', hideSteps: 'Collapse', partial: 'Partial submission', fresh: 'Submitted',
    refreshReport: 'Refresh', stopTracking: 'Stop tracking', inspect: 'Monitor', hidePlot: 'Hide monitor',
    moreRows: 'Partial results. Request the next page to see more.', noRows: 'No records returned.',
    resultFailed: 'Refresh failed. Showing the last result.', upgradePlan: 'Upgrade plan ↗',
    hiddenReport: 'Switch to the original account and tenant to see this result.', preview: 'Preview only',
    submitted: 'Submitted', pending: 'Not submitted', unknown: 'Verify outcome', taskFailed: 'Failed',
    waitingStatus: 'Pending', verifyLater: 'Unavailable', notFound: 'Not found yet', observed: 'Found', tracking: 'Checking status…',
    title: 'Resource monitoring', range: 'Time range', metrics: 'Resource metrics', plot: '{metric} trend',
    minutes: 'Last {count} min', hours: 'Last {count} hr', days: 'Last {count} d',
    cpu: 'CPU', memory: 'Memory utilization', accelerator: 'GPU / Accelerator', acceleratorMemory: 'Accelerator memory',
    storage: 'Storage', cpuCores: 'CPU cores', memoryBytes: 'Memory used', networkRx: 'Receive rate', networkTx: 'Transmit rate',
    latest: 'Latest', average: 'Average', peak: 'Peak',
    cores: '{value} cores',
    loading: 'Loading monitoring data…', empty: 'No measurements in this time range',
    failed: 'Could not load monitoring data', retry: 'Retry',
    login: 'Sign in to Rune Harness to query a new time range', tenant: 'Switch to this card’s tenant to query a new time range',
    formatLocale: 'en',
  },
  zh: {
    tasks: '任务中心', resources: '资源中心', recent: '当前租户 · 最近 10 条平台回执', check: '核对结果',
    loginPanel: '登录 Rune 后即可查看租户资源和平台回执。', problem: '加载失败，请检查租户和平台连接。',
    missingRow: '当前列表中已找不到该实例，已收起详情。',
    reading: '加载中…', datasets: '数据集', flavors: '资源规格',
    instances: '应用实例', jobs: '批处理任务', cluster: '集群', workspace: '工作空间', choose: '请选择',
    none: '暂无可用项', previous: '上一页', next: '下一页', events: '最近事件', detail: '查看详情',
    back: '返回实例列表', follow: '带着指标追问', emptyTasks: '当前租户暂无平台操作记录。',
    draft: '请分析租户 {tenant}、集群 {cluster}、工作空间 {workspace} 中实例 {instance} 最近 {minutes} 分钟的{metric}变化，重点关注 {at}，结合实例事件提供排查建议，先不要执行变更。',
    showSteps: '查看步骤', hideSteps: '收起', partial: '部分提交', fresh: '已受理',
    refreshReport: '刷新', stopTracking: '停止跟踪', inspect: '查看监控', hidePlot: '收起监控',
    moreRows: '仅展示部分结果，可继续查询下一页。', noRows: '当前范围暂无记录。',
    resultFailed: '刷新失败，已保留上次结果。', upgradePlan: '升级套餐 ↗',
    hiddenReport: '请切换至原账号和租户查看此结果。', preview: '仅预览 · 未提交',
    submitted: '已受理', pending: '未提交', unknown: '结果待核对', taskFailed: '执行失败',
    waitingStatus: '等待处理', verifyLater: '暂时无法读取', notFound: '暂未查到', observed: '已查到资源', tracking: '正在核对状态…',
    title: '资源监控', range: '时间范围', metrics: '资源指标', plot: '{metric}趋势',
    minutes: '最近 {count} 分钟', hours: '最近 {count} 小时', days: '最近 {count} 天',
    cpu: 'CPU', memory: '内存使用率', accelerator: 'GPU / 加速卡', acceleratorMemory: '加速卡显存',
    storage: '存储', cpuCores: 'CPU 核数', memoryBytes: '内存用量', networkRx: '网络接收速率', networkTx: '网络发送速率',
    latest: '最新', average: '平均', peak: '峰值',
    cores: '{value} 核',
    loading: '正在加载监控数据…', empty: '该时间范围内暂无采样',
    failed: '无法读取监控数据', retry: '重试',
    login: '请先登录 Rune Harness，再查询新的时间范围', tenant: '请切换到此卡片所属的租户，再查询新的时间范围',
    formatLocale: 'zh-CN',
  },
}

/** Every namespace with its two shipped dictionaries, in registration order. */
const NAMESPACES: readonly (readonly [string, Record<'en' | 'zh', Dict>])[] = [
  [BRAND_NS, BRAND],
  [IAM_NS, IAM],
  [ACCOUNT_NS, { en: ACCOUNT_EN, zh: ACCOUNT_ZH }],
  [PLATFORM_NS, PLATFORM],
  [MONITORING_NS, MONITORING],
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
