/**
 * Endpoints, constants and file locations.
 * @module dsh-connect-doubao/paths
 */
import { homedir } from 'node:os'
import { join } from 'node:path'

export const CHAT_ENDPOINT = 'https://www.doubao.com/chat/completion'
/**
 * The client identity that makes a request the DESKTOP app's.
 *
 * Upstream reads these fields to decide which product a request came from, and
 * the answer changes what it will do: `agent_mode: 1` (「工作任务」) is accepted
 * only under this identity, and a request without `a_bogus` is accepted only
 * here too. The values are frozen, non-secret ids taken from a captured desktop
 * request; they are identical for every account, so they belong in code rather
 * than in the sealed credential.
 */
export const DESKTOP_QUERY = {
  aid: '582478',
  real_aid: '582478',
  version_code: '20800',
  pc_version: '2.39.20',
  device_id: '2697515174213273',
  tea_uuid: '2697515174213273',
  web_id: '7677868049198630415',
  fp: 'verify_2697515174213273',
  chromium_version: '147.0.7727.149',
  runtime_version: '3.48.6',
  channel: 'win',
  language: 'zh',
  region: 'CN',
  sys_region: 'CN',
  tz_name: 'Asia/Shanghai',
  pkg_type: 'release_version',
  client_platform: 'pc_client',
  device_platform: 'web',
  doubao_device_platform: 'desktop',
  web_platform: 'desktop',
  samantha_web: '1',
  'use-olympus-account': '1'
}
export const QUOTA_ENDPOINT = 'https://www.doubao.com/alice/commerce/sale/subscription/quota/summary/'
export const ACCOUNT_ENDPOINT = 'https://www.doubao.com/passport/account/info/v2/'
export const BRIEF_LIST_ENDPOINT = 'https://www.doubao.com/alice/slot/action_bar_v3/brief_list'

export const DEFAULT_BOT_ID = '7338286299411103781'

export const PROVIDER = 'doubao'
export const PROVIDER_NAME = '豆包（Doubao）'
export const SETTINGS_NS = 'dsh-connect-doubao'

export const FALLBACK_QUERY = {
  version_code: '20800',
  language: 'zh',
  device_platform: 'web',
  doubao_device_platform: 'web',
  aid: '497858',
  os: 'windows',
  real_aid: '497858',
  pkg_type: 'release_version',
  region: 'CN',
  sys_region: 'CN',
  samantha_web: '1',
  web_platform: 'browser',
  'use-olympus-account': '1'
}

export const FALLBACK_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36'

export const ROUTE_BASE = '/plugins/dsh-connect-doubao'

export const MAX_BODY_BYTES = 262144

export const REASONING_LEVELS = [
  // `off` is a real wire value: upstream accepts reasoning_effort 0 and then
  // emits no thinking blocks at all (measured: 0 thinking frames at level 0
  // versus 2 at level 3). Omitting the field is NOT the same request — the
  // model falls back to its own default, which thinks.
  { id: 'off', name: '关闭', level: 0, rank: 0 },
  // `minimal` is the harness's own thinnest tier; upstream has no separate
  // value for it, so it shares 低 rather than being dropped.
  { id: 'minimal', name: '最低', level: 3, rank: 1 },
  { id: 'low', name: '低', level: 3, rank: 1 },
  { id: 'medium', name: '中', level: 4, rank: 2 },
  { id: 'mid', name: '中', level: 4, rank: 2 },
  { id: 'high', name: '高', level: 5, rank: 3 },
  { id: 'xhigh', name: '极高', level: 6, rank: 4 },
  { id: 'max', name: '最高', level: 7, rank: 5 }
]

export const CONTEXT_WINDOW = 128000
export const DEFAULT_MAX_TOKENS = 8192

export function dshPath(...parts) {
  return join(homedir(), '.dsh', ...parts)
}

export const CREDENTIALS_FILE = () => dshPath('doubao-credentials-browser.dpapi')
export const FINGERPRINT_FILE = () => dshPath('doubao-browser-fingerprint.json')
export const SETTINGS_FILE = () => dshPath('dsh-connect-doubao.plugin-settings.json')
export const CATALOG_FILE = () => dshPath('dsh-connect-doubao.catalog.json')