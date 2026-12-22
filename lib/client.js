window.__ModuleLoader__.load({
  id: 'dsh-github-controller',
  factory: (require) => {
    const React = require('react')
    const { createElement: h, useEffect, useState } = React
    const channel = '/dsh-github-controller'

    function ConfigCard({ connection }) {
      const [form, setForm] = useState(null)
      const [token, setToken] = useState('')
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState('')

      async function call(endpoint, payload = {}) {
        const result = await connection.rpc.call(channel, endpoint, payload)
        if (!result.ok) throw new Error(result.error?.message || '配置请求失败')
        return result.value
      }
      useEffect(() => {
        let live = true
        call('status').then((value) => { if (live) setForm(value) })
          .catch((error) => { if (live) setMessage(error.message) })
        return () => { live = false }
      }, [connection])
      function update(field, value) { setForm((previous) => ({ ...previous, [field]: value })) }
      async function save(event) {
        event.preventDefault()
        if (busy || !form) return
        setBusy(true)
        setMessage('')
        try {
          const saved = await call('save', {
            token, defaultRepo: form.defaultRepo, apiBase: form.apiBase,
            timeout: Number(form.timeout), pageSize: Number(form.pageSize), enableTools: form.enableTools,
          })
          setForm(saved)
          setToken('')
          setMessage('配置已保存，立即生效。')
        } catch (error) { setMessage(error.message) }
        finally { setBusy(false) }
      }
      const row = { display: 'grid', gap: 6, marginBottom: 16 }
      const input = { width: '100%', maxWidth: 440, padding: '9px 11px', border: '1px solid var(--border-color, #888)', borderRadius: 7, background: 'var(--surface, transparent)', color: 'inherit' }
      if (!form) return h('p', null, message || '正在读取 GitHub 配置…')
      return h('form', { onSubmit: save, style: { maxWidth: 560, padding: '8px 0 24px' } },
        h('h3', null, 'GitHub 控制器配置'),
        h('p', null, '使用具有最小必要权限的 GitHub Token。Token 留空保存会保留已有值，页面不会回显明文。模型写操作将逐次请求审批。'),
        h('label', { style: row }, 'GitHub Token', h('input', { type: 'password', autoComplete: 'off', value: token, onChange: (e) => setToken(e.target.value), placeholder: form.tokenConfigured ? '已配置，留空保留' : '请输入 Token', style: input })),
        h('label', { style: row }, '默认仓库（可选）', h('input', { type: 'text', value: form.defaultRepo, onChange: (e) => update('defaultRepo', e.target.value), placeholder: 'owner/name', style: input })),
        h('label', { style: row }, 'GitHub API 地址', h('input', { type: 'url', required: true, value: form.apiBase, onChange: (e) => update('apiBase', e.target.value), style: input })),
        h('label', { style: row }, '请求超时（秒）', h('input', { type: 'number', min: 5, max: 120, step: 1, required: true, value: form.timeout, onChange: (e) => update('timeout', e.target.value), style: input })),
        h('label', { style: row }, '列表条数', h('input', { type: 'number', min: 1, max: 100, step: 1, required: true, value: form.pageSize, onChange: (e) => update('pageSize', e.target.value), style: input })),
        h('label', { style: { display: 'flex', alignItems: 'center', gap: 9, marginBottom: 18 } }, h('input', { type: 'checkbox', checked: form.enableTools, onChange: (e) => update('enableTools', e.target.checked) }), '启用模型 GitHub 工具（斜杠指令始终可用）'),
        h('button', { type: 'submit', disabled: busy, style: { padding: '9px 20px', borderRadius: 7, cursor: 'pointer' } }, busy ? '保存中…' : '保存配置'),
        message && h('p', { role: 'status', style: { marginTop: 12 } }, message),
      )
    }

    const inject = ['slots', 'connection']
    function apply(ctx) {
      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config', key: 'dsh-github-controller',
      }, () => h(ConfigCard, { connection: ctx.get('connection') })))
    }
    return { inject, apply }
  },
})
