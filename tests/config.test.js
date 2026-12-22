import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { saveConfig, loadConfig, publicConfig } from '../config.js'

test('configuration masks token, preserves blank secret and uses 0600', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-gh-config-'))
  const path = join(dir, 'github.json')
  try {
    const first = saveConfig({ token: 'secret', defaultRepo: 'owner/repo', apiBase: 'https://api.github.com', timeout: 20, pageSize: 10, enableTools: true }, path)
    assert.equal(first.tokenConfigured, true)
    assert.equal(JSON.stringify(first).includes('secret'), false)
    assert.equal(statSync(path).mode & 0o777, 0o600)
    const second = saveConfig({ token: '', defaultRepo: 'owner/other', apiBase: 'https://github.example/api/v3', timeout: 30, pageSize: 15, enableTools: false }, path)
    assert.equal(second.defaultRepo, 'owner/other')
    assert.equal(loadConfig(path).token, 'secret')
    assert.equal(JSON.stringify(publicConfig(path)).includes('secret'), false)
    assert.throws(() => saveConfig({ token: '', defaultRepo: 'owner/other', apiBase: 'http://insecure.example', timeout: 20, pageSize: 10, enableTools: true }, path), /HTTPS/)
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).default_repo, 'owner/other')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('browser bundle registers a configuration page', () => {
  let registration
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  runInNewContext(source, { window: { __ModuleLoader__: { load: (entry) => { registration = entry } } } })
  assert.equal(registration.id, 'dsh-github-controller')
  const client = registration.factory((name) => {
    assert.equal(name, 'react')
    return { createElement() {}, useEffect() {}, useState() {} }
  })
  let slot
  client.apply({ get: () => ({}), slots: { inject: (_name, callback) => callback(), register: (details, component) => { slot = { details, component } } } })
  assert.equal(slot.details.key, 'dsh-github-controller')
  assert.equal(typeof slot.component, 'function')
})
