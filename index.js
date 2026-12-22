import { defineTool } from '@deepseek-ai/dsh-tools'
import { GitHubClient } from './github.js'
import { loadConfig, publicConfig, saveConfig } from './config.js'
import { toolSpecs, runOperation } from './operations.js'
import { help, parseCommand } from './commands.js'

export const name = 'github-controller'
export const inject = ['tools', 'commands']

function errorText(error) { return error instanceof Error ? error.message : String(error) }
function client() { return new GitHubClient(loadConfig()) }

export function apply(ctx) {
  ctx.commands.register({
    name: 'gh',
    description: 'GitHub 控制器：发送 /gh 查看子指令',
    input: { hint: '<子指令> [参数]' },
    handler: async ({ rawInput, signal }) => {
      try {
        const parsed = parseCommand(rawInput)
        if (!parsed) return { kind: 'success', text: help }
        const [operation, args] = parsed
        return { kind: 'success', text: await runOperation(operation, args, client(), signal) }
      } catch (error) { return { kind: 'error', text: `GitHub 操作失败：${errorText(error)}` } }
    },
  })

  const definitions = toolSpecs.map((spec) => defineTool({
    name: spec.name,
    description: spec.description,
    parameters: spec.parameters,
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      if (!loadConfig().enableTools) throw new Error('GitHub 模型工具已关闭')
      return runOperation(spec.name, args, client(), exec.signal)
    },
  }))
  let disposers = []
  function syncTools() {
    const config = publicConfig()
    const shouldRegister = config.enableTools && config.tokenConfigured
    if (!shouldRegister && disposers.length) {
      for (const dispose of disposers) dispose?.()
      disposers = []
    } else if (shouldRegister && !disposers.length) {
      disposers = definitions.map((definition) => ctx.tools.register(definition))
    }
  }
  syncTools()

  ctx.inject?.(['connection'], (connectionCtx) => {
    const disposeRpc = connectionCtx.connection.rpc.handle('/dsh-github-controller', async (endpoint, payload) => {
      try {
        if (endpoint === 'status') return { ok: true, value: publicConfig() }
        if (endpoint === 'save') {
          const value = saveConfig(payload?.args ?? payload)
          syncTools()
          return { ok: true, value }
        }
        return { ok: false, error: { code: 'not_found', message: '未知配置操作' } }
      } catch (error) { return { ok: false, error: { code: 'invalid_config', message: errorText(error) } } }
    })
    return async () => { await disposeRpc() }
  })
}
