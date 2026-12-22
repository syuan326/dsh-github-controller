import { readFileSync, writeFileSync, renameSync, chmodSync, mkdirSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export function configPath() {
  return process.env.DSH_GITHUB_CONTROLLER_CONFIG || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'github-controller.json')
}

export function readConfig(path = configPath()) {
  try { return JSON.parse(readFileSync(path, 'utf8')) }
  catch (error) {
    if (error.code === 'ENOENT') return {}
    throw new Error('无法读取 GitHub 配置文件；请检查格式与权限')
  }
}

export function loadConfig(path = configPath()) {
  const data = readConfig(path)
  return {
    token: data.github_token || '',
    defaultRepo: data.default_repo || '',
    apiBase: data.api_base || 'https://api.github.com',
    timeout: data.request_timeout ?? 20,
    pageSize: data.page_size ?? 10,
    enableTools: data.enable_tools !== false,
  }
}

export function publicConfig(path = configPath()) {
  const data = loadConfig(path)
  return {
    tokenConfigured: Boolean(data.token),
    defaultRepo: data.defaultRepo,
    apiBase: data.apiBase,
    timeout: data.timeout,
    pageSize: data.pageSize,
    enableTools: data.enableTools,
  }
}

export function saveConfig(input, path = configPath()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('配置格式无效')
  const prior = readConfig(path)
  const token = input.token === '' || input.token === undefined ? prior.github_token || '' : input.token
  if (typeof token !== 'string' || token.length > 2048 || /[\r\n\0]/.test(token)) throw new Error('Token 格式无效')
  const defaultRepo = String(input.defaultRepo ?? '').trim()
  if (defaultRepo && !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(defaultRepo)) throw new Error('默认仓库须为 owner/name')
  const apiBase = String(input.apiBase ?? '').trim().replace(/\/$/, '')
  let url
  try { url = new URL(apiBase) } catch { throw new Error('GitHub API 地址无效') }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.origin + url.pathname.replace(/\/$/, '') !== apiBase) throw new Error('GitHub API 地址须为 HTTPS 地址')
  const timeout = Number(input.timeout)
  if (!Number.isInteger(timeout) || timeout < 5 || timeout > 120) throw new Error('超时时间需为 5–120 秒')
  const pageSize = Number(input.pageSize)
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new Error('列表条数需为 1–100')
  if (typeof input.enableTools !== 'boolean') throw new Error('模型工具开关格式无效')
  const next = {
    github_token: token.trim(), default_repo: defaultRepo, api_base: apiBase,
    request_timeout: timeout, page_size: pageSize, enable_tools: input.enableTools,
  }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const temp = `${path}.${process.pid}.tmp`
  try {
    writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    chmodSync(temp, 0o600)
    renameSync(temp, path)
  } catch (error) {
    try { unlinkSync(temp) } catch {}
    throw error
  }
  return publicConfig(path)
}
