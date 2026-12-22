import { positiveNumber } from './github.js'

const string = (description, required = false) => ({ type: 'string', description, ...(required ? { required: true } : {}) })
const integer = (description, required = false) => ({ type: 'integer', description, ...(required ? { required: true } : {}) })
const bool = (description) => ({ type: 'boolean', description })
const repo = string('Repository as owner/name; omit to use default_repo.')
const number = integer('Issue or pull request number.', true)
const limit = integer('Maximum number of results, 1–100.')
const state = { type: 'string', enum: ['open', 'closed', 'all'] }
const labels = { type: 'array', items: { type: 'string' }, description: 'Label names.' }

export const toolSpecs = [
  { name: 'github_whoami', description: 'Show the GitHub account for the configured token.', parameters: {} },
  { name: 'github_get_repo', description: 'Get repository metadata.', parameters: { repo } },
  { name: 'github_create_repo', description: 'Create a repository for the authenticated account.', write: true, parameters: { name: string('Repository name.', true), description: string('Description.'), private: bool('Private repository.'), auto_init: bool('Create initial README.') } },
  { name: 'github_update_repo', description: 'Update repository settings.', write: true, parameters: { repo, description: string('New description.'), homepage: string('New homepage.'), private: bool('New visibility.'), default_branch: string('New default branch.') } },
  { name: 'github_search_issues', description: 'Search issues and pull requests across GitHub; supports GitHub search qualifiers.', parameters: { query: string('GitHub search query.', true), limit } },
  { name: 'github_list_issues', description: 'List repository issues (GitHub may include pull requests).', parameters: { repo, state, labels: string('Comma separated labels.'), limit } },
  { name: 'github_get_issue', description: 'Get an issue or pull request including its body and state.', parameters: { repo, number } },
  { name: 'github_create_issue', description: 'Create an issue.', write: true, parameters: { repo, title: string('Issue title.', true), body: string('Markdown body.'), labels } },
  { name: 'github_comment_issue', description: 'Comment on an issue or pull request.', write: true, parameters: { repo, number, body: string('Comment body.', true) } },
  { name: 'github_update_issue', description: 'Update issue title, body, labels or state.', write: true, parameters: { repo, number, state: { type: 'string', enum: ['open', 'closed'] }, title: string('New title.'), body: string('New body.'), labels } },
  { name: 'github_list_pulls', description: 'List pull requests.', parameters: { repo, state, limit } },
  { name: 'github_get_pull', description: 'Get pull request details.', parameters: { repo, number } },
  { name: 'github_create_pull', description: 'Open a pull request.', write: true, parameters: { repo, title: string('Pull request title.', true), head: string('Source branch.', true), base: string('Target branch.', true), body: string('Markdown body.'), draft: bool('Open as draft.') } },
  { name: 'github_merge_pull', description: 'Merge a pull request.', write: true, parameters: { repo, number, commit_title: string('Merge commit title.'), merge_method: { type: 'string', enum: ['merge', 'squash', 'rebase'] } } },
  { name: 'github_list_workflow_runs', description: 'List Actions workflow runs.', parameters: { repo, workflow_id: string('Workflow file name or ID.'), branch: string('Branch filter.'), status: string('Status filter.'), limit } },
  { name: 'github_dispatch_workflow', description: 'Trigger an Actions workflow_dispatch.', write: true, parameters: { repo, workflow_id: string('Workflow file name or ID.', true), ref: string('Branch or tag.', true), inputs: { type: 'object', additionalProperties: true, description: 'Workflow input values.' } } },
  { name: 'github_get_file', description: 'Read decoded text from a repository file or list a directory.', parameters: { repo, path: string('Repository relative path.', true), ref: string('Branch, tag or commit.') } },
  { name: 'github_put_file', description: 'Create or update a repository file with a commit.', write: true, parameters: { repo, path: string('Repository relative path.', true), content: string('Full UTF-8 content.', true), message: string('Commit message.', true), branch: string('Target branch.') } },
]

export const writeToolNames = new Set(toolSpecs.filter((item) => item.write).map((item) => item.name))

function required(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} is required`)
  return value.trim()
}

function pageSize(args, client) {
  const size = Number(args.limit ?? client.pageSize)
  return Number.isSafeInteger(size) ? Math.min(100, Math.max(1, size)) : client.pageSize
}

function values(args) { return { number: positiveNumber(args.number) } }
function compact(body) { return Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined && value !== null)) }

export async function runOperation(name, args, client, signal) {
  const a = args || {}
  const request = (method, path, options = {}) => client.requestText(method, path, { repo: a.repo, signal, ...options })
  switch (name) {
    case 'github_whoami': return request('GET', '/user', { brief: true })
    case 'github_get_repo': return request('GET', '/repos/{owner}/{repo}')
    case 'github_create_repo': return request('POST', '/user/repos', { body: { name: required(a.name, 'name'), description: a.description, private: a.private, auto_init: a.auto_init }, brief: true })
    case 'github_update_repo': {
      const body = compact({ description: a.description, homepage: a.homepage, private: a.private, default_branch: a.default_branch })
      if (!Object.keys(body).length) throw new Error('at least one repository setting is required')
      return request('PATCH', '/repos/{owner}/{repo}', { body, brief: true })
    }
    case 'github_search_issues': return request('GET', '/search/issues', { params: { q: required(a.query, 'query'), per_page: pageSize(a, client) }, brief: true })
    case 'github_list_issues': return request('GET', '/repos/{owner}/{repo}/issues', { params: { state: a.state || 'open', labels: a.labels, per_page: pageSize(a, client) }, brief: true })
    case 'github_get_issue': return request('GET', '/repos/{owner}/{repo}/issues/{number}', { values: values(a) })
    case 'github_create_issue': return request('POST', '/repos/{owner}/{repo}/issues', { body: { title: required(a.title, 'title'), body: a.body, labels: a.labels }, brief: true })
    case 'github_comment_issue': return request('POST', '/repos/{owner}/{repo}/issues/{number}/comments', { values: values(a), body: { body: required(a.body, 'body') }, brief: true })
    case 'github_update_issue': {
      const body = compact({ state: a.state, title: a.title, body: a.body, labels: a.labels })
      if (!Object.keys(body).length) throw new Error('at least one issue field is required')
      return request('PATCH', '/repos/{owner}/{repo}/issues/{number}', { values: values(a), body, brief: true })
    }
    case 'github_list_pulls': return request('GET', '/repos/{owner}/{repo}/pulls', { params: { state: a.state || 'open', per_page: pageSize(a, client) }, brief: true })
    case 'github_get_pull': return request('GET', '/repos/{owner}/{repo}/pulls/{number}', { values: values(a) })
    case 'github_create_pull': return request('POST', '/repos/{owner}/{repo}/pulls', { body: { title: required(a.title, 'title'), head: required(a.head, 'head'), base: required(a.base, 'base'), body: a.body, draft: a.draft }, brief: true })
    case 'github_merge_pull': return request('PUT', '/repos/{owner}/{repo}/pulls/{number}/merge', { values: values(a), body: { commit_title: a.commit_title, merge_method: a.merge_method } })
    case 'github_list_workflow_runs': return request('GET', a.workflow_id ? '/repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs' : '/repos/{owner}/{repo}/actions/runs', { values: a.workflow_id ? { workflow_id: a.workflow_id } : {}, params: { branch: a.branch, status: a.status, per_page: pageSize(a, client) }, brief: true })
    case 'github_dispatch_workflow': {
      await request('POST', '/repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches', { values: { workflow_id: required(a.workflow_id, 'workflow_id') }, body: { ref: required(a.ref, 'ref'), inputs: a.inputs || {} } })
      return 'workflow dispatch accepted (GitHub returns 204 No Content)'
    }
    case 'github_get_file': return client.getFile(a.repo, required(a.path, 'path'), a.ref, signal)
    case 'github_put_file': {
      if (a.content === undefined || a.content === null) throw new Error('content is required')
      return client.putFile(a.repo, required(a.path, 'path'), String(a.content), required(a.message, 'message'), a.branch, signal)
    }
    default: throw new Error(`Unknown GitHub operation: ${name}`)
  }
}
