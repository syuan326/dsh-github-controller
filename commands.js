export const help = `GitHub 指令：
/gh whoami
/gh repo [owner/name]
/gh new-repo <名称> [private]
/gh edit-repo [owner/name] description=... private=true
/gh issues [owner/name] [open|closed|all]
/gh issue [owner/name] <编号>
/gh new-issue [owner/name] <标题>
/gh comment [owner/name] <编号> <内容>
/gh close [owner/name] <编号>
/gh search <关键词>
/gh prs [owner/name] [open|closed|all]
/gh pr [owner/name] <编号>
/gh new-pr [owner/name] <head> <base> <标题>
/gh merge [owner/name] <编号>
/gh runs [owner/name] [workflow_id]
/gh run [owner/name] <workflow_id> <ref>
/gh file [owner/name] <路径>
/gh write-file [owner/name] <路径> <内容>
可在仓库参数位置使用 --repo owner/name。模型写操作会逐次审批；指令由已登录的 Web 用户执行。`

function parseRepo(tokens, minimumRest = 0) {
  if (tokens[0] === '--repo') {
    if (!tokens[1]) throw new Error('--repo requires owner/name')
    return [tokens[1], tokens.slice(2)]
  }
  if (tokens.length > minimumRest && /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(tokens[0])) return [tokens[0], tokens.slice(1)]
  return [undefined, tokens]
}

function requireArgs(tokens, count, usage) {
  if (tokens.length < count) throw new Error(`用法：/gh ${usage}`)
}

export function parseCommand(raw) {
  const [sub, ...input] = String(raw || '').trim().split(/\s+/).filter(Boolean)
  if (!sub || sub === 'help') return null
  if (sub === 'whoami') return ['github_whoami', {}]
  if (sub === 'search') { requireArgs(input, 1, 'search <关键词>'); return ['github_search_issues', { query: input.join(' ') }] }
  if (sub === 'new-repo') { requireArgs(input, 1, 'new-repo <名称> [private]'); return ['github_create_repo', { name: input[0], private: input.slice(1).some((token) => ['private', '私有'].includes(token.toLowerCase())) }] }
  const minRest = ['file'].includes(sub) ? 1 : ['write-file'].includes(sub) ? 2 : 0
  const [repo, tokens] = parseRepo(input, minRest)
  const args = { repo }
  switch (sub) {
    case 'repo': return ['github_get_repo', args]
    case 'edit-repo': {
      for (const token of tokens) {
        const [key, value] = token.split('=', 2)
        if (['description', 'homepage', 'default_branch'].includes(key) && value) args[key] = value
        if (key === 'private' && value) args.private = ['true', '1', 'yes', 'on'].includes(value.toLowerCase())
      }
      return ['github_update_repo', args]
    }
    case 'issues': return ['github_list_issues', { ...args, state: tokens[0] || 'open' }]
    case 'issue': requireArgs(tokens, 1, 'issue [owner/name] <编号>'); return ['github_get_issue', { ...args, number: tokens[0] }]
    case 'new-issue': requireArgs(tokens, 1, 'new-issue [owner/name] <标题>'); return ['github_create_issue', { ...args, title: tokens.join(' ') }]
    case 'comment': requireArgs(tokens, 2, 'comment [owner/name] <编号> <内容>'); return ['github_comment_issue', { ...args, number: tokens[0], body: tokens.slice(1).join(' ') }]
    case 'close': requireArgs(tokens, 1, 'close [owner/name] <编号>'); return ['github_update_issue', { ...args, number: tokens[0], state: 'closed' }]
    case 'prs': return ['github_list_pulls', { ...args, state: tokens[0] || 'open' }]
    case 'pr': requireArgs(tokens, 1, 'pr [owner/name] <编号>'); return ['github_get_pull', { ...args, number: tokens[0] }]
    case 'new-pr': requireArgs(tokens, 3, 'new-pr [owner/name] <head> <base> <标题>'); return ['github_create_pull', { ...args, head: tokens[0], base: tokens[1], title: tokens.slice(2).join(' ') }]
    case 'merge': requireArgs(tokens, 1, 'merge [owner/name] <编号>'); return ['github_merge_pull', { ...args, number: tokens[0] }]
    case 'runs': return ['github_list_workflow_runs', { ...args, workflow_id: tokens[0] }]
    case 'run': requireArgs(tokens, 2, 'run [owner/name] <workflow_id> <ref>'); return ['github_dispatch_workflow', { ...args, workflow_id: tokens[0], ref: tokens[1] }]
    case 'file': requireArgs(tokens, 1, 'file [owner/name] <路径>'); return ['github_get_file', { ...args, path: tokens[0] }]
    case 'write-file': requireArgs(tokens, 2, 'write-file [owner/name] <路径> <内容>'); return ['github_put_file', { ...args, path: tokens[0], content: tokens.slice(1).join(' '), message: `chore: update ${tokens[0]} via DeepSeek Harness` }]
    default: throw new Error(`未知 GitHub 指令：${sub}。发送 /gh 查看帮助。`)
  }
}
