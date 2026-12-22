import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'
import { GitHubClient, buildPath, renderContent } from '../github.js'
import { parseCommand } from '../commands.js'
import { toolSpecs, runOperation, writeToolNames } from '../operations.js'

test('client sends authenticated requests, encodes paths and handles GitHub errors', async () => {
  const calls = []
  const client = new GitHubClient({ token: 'secret-token', defaultRepo: 'owner/repo', timeout: 5, pageSize: 10 }, async (url, options) => {
    calls.push({ url: String(url), ...options })
    if (String(url).includes('missing')) return { ok: false, status: 404, text: async () => JSON.stringify({ message: 'Not Found' }) }
    return { ok: true, status: 200, text: async () => JSON.stringify({ content: Buffer.from('hello').toString('base64'), encoding: 'base64' }) }
  })
  assert.equal(await client.getFile(undefined, 'docs/a b.md'), 'hello')
  assert.match(calls[0].url, /\/repos\/owner\/repo\/contents\/docs\/a%20b\.md$/)
  assert.equal(calls[0].headers.Authorization, 'Bearer secret-token')
  assert.equal(calls[0].redirect, 'error')
  await assert.rejects(client.getFile(undefined, 'missing'), /GitHub API 404/)
  assert.throws(() => buildPath('/repos/{owner}/{repo}/contents/{path}', undefined, 'owner/repo', { path: '../secret' }), /Invalid GitHub path/)
  assert.equal(renderContent({ content: Buffer.from('abc').toString('base64'), encoding: 'base64' }), 'abc')
})

test('all AstrBot tool names are present and write tools are approval gated', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-gh-plugin-'))
  const previous = process.env.DSH_GITHUB_CONTROLLER_CONFIG
  const previousFetch = globalThis.fetch
  const active = new Map(), commands = new Map(), hooks = new Map()
  try {
    process.env.DSH_GITHUB_CONTROLLER_CONFIG = join(dir, 'config.json')
    writeFileSync(process.env.DSH_GITHUB_CONTROLLER_CONFIG, JSON.stringify({ github_token: 'test-token', default_repo: 'owner/repo' }))
    apply({
      tools: { register: (tool) => { active.set(tool.name, tool); return () => active.delete(tool.name) } },
      commands: { register: (command) => commands.set(command.name, command) },
      on: (event, handler) => hooks.set(event, handler),
    })
    assert.equal(active.size, 18)
    assert.deepEqual([...active.keys()], toolSpecs.map((spec) => spec.name))
    assert.equal(commands.has('gh'), true)
    const gate = hooks.get('tools/pre-execute')
    for (const spec of toolSpecs) {
      const decision = await gate({ name: spec.name, arguments: { repo: 'owner/repo' } }, async () => ({ kind: 'allow' }))
      assert.equal(decision.kind, writeToolNames.has(spec.name) ? 'ask' : 'allow', spec.name)
    }
    assert.deepEqual(await gate({ name: 'github_merge_pull' }, async () => ({ kind: 'deny', reason: 'blocked' })), { kind: 'deny', reason: 'blocked' })
    const help = await commands.get('gh').handler({ rawInput: '' })
    assert.match(help.text, /\/gh write-file/)
    assert.deepEqual(parseCommand('file docs/readme.md'), ['github_get_file', { repo: undefined, path: 'docs/readme.md' }])
    assert.deepEqual(parseCommand('file owner/repo docs/readme.md'), ['github_get_file', { repo: 'owner/repo', path: 'docs/readme.md' }])
    assert.deepEqual(parseCommand('write-file docs/readme.md hello'), ['github_put_file', { repo: undefined, path: 'docs/readme.md', content: 'hello', message: 'chore: update docs/readme.md via DeepSeek Harness' }])
    globalThis.fetch = async (url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer test-token')
      return { ok: true, status: 200, text: async () => JSON.stringify(String(url).endsWith('/user') ? { login: 'tester' } : { full_name: 'owner/repo' }) }
    }
    assert.match((await commands.get('gh').handler({ rawInput: 'whoami', signal: AbortSignal.timeout(1000) })).text, /tester/)
    assert.match(await active.get('github_get_repo').execute({ repo: 'owner/repo' }, { signal: AbortSignal.timeout(1000) }), /owner\/repo/)
  } finally {
    if (previous === undefined) delete process.env.DSH_GITHUB_CONTROLLER_CONFIG
    else process.env.DSH_GITHUB_CONTROLLER_CONFIG = previous
    globalThis.fetch = previousFetch
    rmSync(dir, { recursive: true, force: true })
  }
})

test('operation routes cover repository, issue, PR, Actions and file writes', async () => {
  const calls = []
  const fake = {
    pageSize: 10,
    requestText: async (method, path, options) => { calls.push({ method, path, options }); return '{}' },
    getFile: async (...args) => { calls.push({ file: args }); return 'content' },
    putFile: async (...args) => { calls.push({ put: args }); return 'written' },
  }
  const signal = AbortSignal.timeout(1000)
  await runOperation('github_search_issues', { query: 'bug', limit: 300 }, fake, signal)
  await runOperation('github_create_issue', { repo: 'owner/repo', title: 'Bug' }, fake, signal)
  await runOperation('github_merge_pull', { repo: 'owner/repo', number: 12 }, fake, signal)
  await runOperation('github_dispatch_workflow', { repo: 'owner/repo', workflow_id: 'ci.yml', ref: 'main' }, fake, signal)
  await runOperation('github_get_file', { path: 'README.md' }, fake, signal)
  await runOperation('github_put_file', { path: 'README.md', content: '', message: 'update' }, fake, signal)
  assert.deepEqual(calls.map((call) => call.path || (call.file ? 'getFile' : 'putFile')), [
    '/search/issues', '/repos/{owner}/{repo}/issues', '/repos/{owner}/{repo}/pulls/{number}/merge',
    '/repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches', 'getFile', 'putFile',
  ])
  assert.equal(calls[0].options.params.per_page, 100)
  assert.equal(calls[2].options.values.number, 12)
  await assert.rejects(runOperation('github_merge_pull', { number: 0 }, fake, signal), /positive integer/)
})
