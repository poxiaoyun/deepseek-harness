/** AIRouter conversation card copy, registered in English and Chinese. */
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** AIRouter result cards. */
    xiaoshiAirouter: string
  }
}

/** Namespace of the AIRouter result cards. */
export const AIROUTER_NS = 'xiaoshiAirouter'

/** One language's flat dictionary. */
type Dict = Record<string, string>

const EN: Dict = {
  bossRequired: 'Enable Rune Boss and sign in as admin to view this dashboard.',
  searchChannel: 'Search channels, providers or tenants', dailyDetails: 'Daily details',
  usageTitle: 'My usage',
  auditTitle: 'AIRouter recent calls',
  balanceTitle: 'AIRouter balance',
  operationsTitle: 'AIRouter operations',
  channelsTitle: 'AIRouter channels',
  range_24h: 'Last 24 hours', range_7d: 'Last 7 days', range_30d: 'Last 30 days',
  updatedAt: 'Updated {time}',
  requests: 'Requests', successRate: 'Success rate', failedPair: 'Success / Failed',
  rpm: 'RPM', tpm: 'TPM', tokens: 'Total Tokens', tokenBreakdown: 'Input / Output',
  avgLatency: 'Avg latency', p95Latency: 'P95 latency', cost: 'Cost',
  summaryTable: 'Usage summary', metric: 'Metric', value: 'Value',
  time: 'Time', model: 'Model', result: 'Result', status: 'Status', latency: 'Latency', provider: 'Provider',
  totalRecords: '{total} records · page {page} ({size} per page)',
  empty: 'No records returned.',
  available: 'Available balance', prepaid: 'Prepaid balance', outstanding: 'Outstanding amount',
  organization: 'Billing organization', unavailable: 'No billing account is configured for this tenant.',
  unavailableUnsupported: 'Balance is unavailable on this deployment.',
  login: 'Sign in with the account that produced this result to see it.',
  hidden: 'Switch back to the original account and tenant to see this result.',
  ms: '{value} ms', sec: '{value} s',
  totalUsers: 'Total users', activeUsers: 'Active users', payable: 'Payable', recharge: 'Recharge',
  subscribers: 'Subscribers', date: 'Date', app: 'Application', tool: 'Tool', calls: 'Calls',
  modelRanking: 'Top models', toolRanking: 'Top tools', appRanking: 'Top applications', dailyTrend: 'Daily trend',
  operationsMonth: '{month} monthly report',
  operationsNotReady: 'This month is still aggregating; monthly analytics are not ready yet.',
  channelsTotal: 'Channels', healthy: 'Healthy', degraded: 'Degraded', circuitOpen: 'Circuit open',
  halfOpen: 'Half open', idle: 'Idle', disabled: 'Disabled', multiChannelModels: 'Multi-channel models',
  statusHealthy: 'Healthy', statusDegraded: 'Degraded', statusCircuitOpen: 'Circuit open',
  statusHalfOpen: 'Half open', statusIdle: 'Idle', statusDisabled: 'Disabled', statusUnknown: 'Unknown',
  routing: 'Routing selector', sessionAffinity: 'Session affinity', preferredProviders: 'Preferred providers',
  blockedProviders: 'Blocked providers', on: 'On', off: 'Off',
  models: 'Models', channelList: 'Channels', channel: 'Channel', priority: 'Priority',
  errorRate: 'Error rate', ttft: 'TTFT P95', channelCount: '{shown} of {total} channels',
  metricsUnavailable: 'Traffic metrics are unavailable for this window.',
  formatLocale: 'en',
}

const ZH: Dict = {
  bossRequired: '请启用 Rune Boss 插件并使用 admin 账号登录后查看此看板。',
  searchChannel: '搜索渠道、上游或租户', dailyDetails: '每日明细',
  usageTitle: '模型网关 · 个人用量',
  auditTitle: '模型网关 · 最近调用记录',
  balanceTitle: '模型网关 · 账户余额',
  operationsTitle: '模型网关 · 运营看板',
  channelsTitle: '模型网关 · 渠道看板',
  range_24h: '近 24 小时', range_7d: '近 7 天', range_30d: '近 30 天',
  updatedAt: '更新于 {time}',
  requests: '请求总数', successRate: '成功率', failedPair: '成功 / 失败',
  rpm: 'RPM', tpm: 'TPM', tokens: '总 Token', tokenBreakdown: '输入 / 输出',
  avgLatency: '平均延迟', p95Latency: 'P95 延迟', cost: '费用',
  summaryTable: '使用汇总', metric: '指标', value: '数值',
  time: '时间', model: '模型', result: '结果', status: '状态', latency: '延迟', provider: '上游',
  totalRecords: '共 {total} 条 · 第 {page} 页（每页 {size} 条）',
  empty: '暂无调用记录。',
  available: '可用余额', prepaid: '预付费余额', outstanding: '待付金额',
  organization: '计费组织', unavailable: '当前租户尚未开通账单账户。',
  unavailableUnsupported: '当前部署暂不支持读取余额。',
  login: '请登录产生此结果的账号后查看。',
  hidden: '请切换回原账号与租户查看此结果。',
  ms: '{value} 毫秒', sec: '{value} 秒',
  totalUsers: '用户总数', activeUsers: '活跃用户', payable: '应付金额', recharge: '充值金额',
  subscribers: '订阅数', date: '日期', app: '应用', tool: '工具', calls: '调用次数',
  modelRanking: '模型排行', toolRanking: '工具排行', appRanking: '应用排行', dailyTrend: '每日趋势',
  operationsMonth: '{month}',
  operationsNotReady: '本月数据仍在汇总，运营指标暂未就绪。',
  channelsTotal: '渠道总数', healthy: '健康', degraded: '降级', circuitOpen: '已熔断',
  halfOpen: '半开', idle: '空闲', disabled: '已禁用', multiChannelModels: '多渠道模型',
  statusHealthy: '健康', statusDegraded: '降级', statusCircuitOpen: '已熔断',
  statusHalfOpen: '半开', statusIdle: '空闲', statusDisabled: '已禁用', statusUnknown: '未知',
  routing: '路由选择', sessionAffinity: '会话亲和', preferredProviders: '优先上游',
  blockedProviders: '屏蔽上游', on: '开启', off: '关闭',
  models: '模型', channelList: '渠道列表', channel: '渠道', priority: '优先级',
  errorRate: '错误率', ttft: 'TTFT P95', channelCount: '共 {total} 个渠道，展示 {shown} 个',
  metricsUnavailable: '当前时间窗暂无流量指标。',
  formatLocale: 'zh-CN',
}

export { EN as AIRROUTER_EN, ZH as AIRROUTER_ZH }
