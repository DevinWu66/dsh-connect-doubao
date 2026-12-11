/**
 * Endpoints, constants and file locations.
 * @module dsh-connect-doubao/paths
 */
import { homedir } from 'node:os'
import { join } from 'node:path'

export const CHAT_ENDPOINT = 'https://www.doubao.com/chat/completion'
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
  { id: 'low', name: '低', level: 3, rank: 1 },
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