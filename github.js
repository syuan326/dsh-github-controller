const BRIEF_FIELDS = ['id', 'number', 'name', 'title', 'full_name', 'login', 'state', 'status', 'conclusion', 'merged', 'draft', 'private', 'description', 'default_branch', 'language', 'stargazers_count', 'updated_at', 'created_at']
const COLLECTION_KEYS = ['items', 'workflow_runs', 'workflows', 'jobs', 'pull_requests']
const MAX_RESULT_CHARS = 6000

export class GitHubError extends Error {
  constructor(message, status) { super(message); this.status = status }
}

export function splitRepo(repo, defaultRepo = '') {
  const value = String(repo || defaultRepo || '').trim()
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(value) || value.includes('..')) {
    throw new GitHubError(`Invalid repository '${value}'. Use owner/name or configure default_repo.`)
  }
  return value.split('/')
}

function pathPart(value, allowSlash = false) {
  const raw = String(value ?? '').trim()
  const parts = allowSlash ? raw.split('/') : [raw]
  if (!raw || parts.some((part) => !part || part === '.' || part === '..' || /[\\?#\0\r\n]/.test(part))) throw new GitHubError('Invalid GitHub path or identifier')
  return parts.map(encodeURIComponent).join('/')
}

export function buildPath(template, repo, defaultRepo = '', values = {}) {
  const [owner, name] = template.includes('{owner}') ? splitRepo(repo, defaultRepo) : ['', '']
  const replacements = { owner: encodeURIComponent(owner), repo: encodeURIComponent(name) }
  for (const [key, value] of Object.entries(values)) replacements[key] = pathPart(value, key === 'path')
  return template.replace(/\{(\w+)\}/g, (_, key) => {
    if (!(key in replacements)) throw new GitHubError(`Missing path parameter: ${key}`)
    return replacements[key]
  })
}

export function positiveNumber(value) {
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number <= 0) throw new GitHubError('number must be a positive integer')
  return number
}

export function briefItem(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return item
  const brief = Object.fromEntries(BRIEF_FIELDS.filter((key) => item[key] != null).map((key) => [key, item[key]]))
  for (const key of ['user', 'owner']) if (item[key]?.login) brief[key] = item[key].login
  for (const key of ['head', 'base']) if (item[key]?.ref) brief[key] = item[key].ref
  if (item.html_url) brief.url = item.html_url
  if ('pull_request' in item) brief.is_pull_request = true
  return brief
}

function truncate(text) { return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}...(truncated)` : text }

export function renderPayload(data, brief = false) {
  if (brief) {
    if (Array.isArray(data)) data = data.map(briefItem)
    else if (data && typeof data === 'object') {
      const key = COLLECTION_KEYS.find((key) => Array.isArray(data[key]))
      data = key ? { total_count: data.total_count, [key]: data[key].map(briefItem) } : briefItem(data)
    }
  }
  return truncate(JSON.stringify(data ?? {}, null, 0))
}

export function renderContent(data) {
  if (Array.isArray(data)) return renderPayload(data, true)
  if (typeof data?.content === 'string') {
    if (data.encoding !== 'base64') throw new GitHubError('Unsupported GitHub file encoding')
    return truncate(Buffer.from(data.content.replace(/\s/g, ''), 'base64').toString('utf8'))
  }
  return renderPayload(data, true)
}

function errorDetail(status, body) {
  let message = ''
  try { message = JSON.parse(body)?.message || '' } catch {}
  const hints = {
    401: 'token missing, expired or revoked',
    403: 'permission denied or rate limit reached',
    404: 'resource missing or inaccessible',
    409: 'empty repository or conflict',
    422: 'invalid request payload',
  }
  return `${String(message || body || 'no response body').slice(0, 300)}${hints[status] ? ` (${hints[status]})` : ''}`
}

export class GitHubClient {
  constructor(config, fetchImpl = fetch) {
    this.token = config.token || ''
    this.defaultRepo = config.defaultRepo || ''
    this.apiBase = (config.apiBase || 'https://api.github.com').replace(/\/$/, '')
    this.timeout = Number(config.timeout || 20)
    this.pageSize = Number(config.pageSize || 10)
    this.fetchImpl = fetchImpl
  }

  path(template, repo, values) { return buildPath(template, repo, this.defaultRepo, values) }

  async request(method, path, { params, body, signal } = {}) {
    if (!this.token) throw new GitHubError('GitHub token is not configured')
    const url = new URL(`${this.apiBase}${path}`)
    for (const [key, value] of Object.entries(params || {})) if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    const cleanBody = body && Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined && value !== null))
    const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(this.timeout * 1000)]) : AbortSignal.timeout(this.timeout * 1000)
    let response
    try {
      response = await this.fetchImpl(url, {
        method, redirect: 'error', signal: requestSignal,
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dsh-github-controller', ...(cleanBody ? { 'Content-Type': 'application/json' } : {}) },
        ...(cleanBody ? { body: JSON.stringify(cleanBody) } : {}),
      })
      const text = await response.text()
      if (!response.ok) throw new GitHubError(`GitHub API ${response.status}: ${errorDetail(response.status, text)}`, response.status)
      if (!text.trim()) return {}
      try { return JSON.parse(text) } catch { throw new GitHubError('GitHub returned non-JSON data') }
    } catch (error) {
      if (error instanceof GitHubError) throw error
      if (signal?.aborted) throw signal.reason || error
      throw new GitHubError(`GitHub request failed: ${error.message}`)
    }
  }

  async requestText(method, template, { repo, values, params, body, brief = false, signal } = {}) {
    const data = await this.request(method, this.path(template, repo, values), { params, body, signal })
    return renderPayload(data, brief)
  }

  async getFile(repo, path, ref, signal) {
    const data = await this.request('GET', this.path('/repos/{owner}/{repo}/contents/{path}', repo, { path }), { params: { ref }, signal })
    return renderContent(data)
  }

  async putFile(repo, path, content, message, branch, signal) {
    const apiPath = this.path('/repos/{owner}/{repo}/contents/{path}', repo, { path })
    const body = { message, content: Buffer.from(content, 'utf8').toString('base64'), branch }
    try {
      const current = await this.request('GET', apiPath, { params: { ref: branch }, signal })
      if (current?.sha) body.sha = current.sha
    } catch (error) {
      if (!(error instanceof GitHubError) || error.status !== 404) throw error
    }
    const result = await this.request('PUT', apiPath, { body, signal })
    return renderPayload({ path: result.content?.path, url: result.content?.html_url, commit_sha: result.commit?.sha, commit_message: result.commit?.message })
  }
}
