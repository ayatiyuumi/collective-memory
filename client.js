window.__ModuleLoader__.load({
  id: '@local/collective-memory',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const styles = {
      insert(css) {
        const node = document.createElement('style')
        node.textContent = css
        document.head.appendChild(node)
      },
    }

    const sessionBox = { id: '' }
    function request(path, body) {
      const joiner = path.includes('?') ? '&' : '?'
      const target = path + joiner + 'session=' + encodeURIComponent(sessionBox.id)
      return fetch(target, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      }).then(response => response.json().then(value => {
        if (!response.ok) throw new Error(value && value.error ? value.error : '请求失败')
        return value
      }))
    }

    styles.insert([
      '.cm-page{height:100%;overflow:auto;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);}',
      '.cm-wrap{max-width:760px;margin:0 auto;padding:28px 24px 64px;display:flex;flex-direction:column;gap:22px;}',
      '.cm-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;}',
      '.cm-title{margin:0;font-size:22px;line-height:1.3;font-weight:600;}',
      '.cm-sub{margin:6px 0 0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1.5;}',
      '.cm-card{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:16px;}',
      '.cm-label{font-size:13px;font-weight:600;margin-bottom:8px;}',
      '.cm-row{display:flex;gap:8px;align-items:center;}',
      '.cm-input,.cm-area,.cm-select{width:100%;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border-radius:8px;padding:8px 10px;font:inherit;font-size:14px;}',
      '.cm-area{min-height:88px;resize:vertical;}',
      '.cm-btn{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-radius:8px;padding:7px 12px;font:inherit;font-size:13px;cursor:pointer;}',
      '.cm-btn:disabled{opacity:.5;cursor:default;}',
      '.cm-primary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);border-color:transparent;}',
      '.cm-item{display:flex;gap:12px;align-items:flex-start;padding:12px 0;border-top:1px solid var(--dsw-alias-border-l1);}',
      '.cm-item:first-child{border-top:0;padding-top:0;}',
      '.cm-grow{flex:1;min-width:0;}',
      '.cm-meta{color:var(--dsw-alias-label-secondary);font-size:12px;margin-top:4px;}',
      '.cm-tag{display:inline-block;font-size:11px;line-height:1;padding:3px 6px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);margin-right:6px;}',
      '.cm-done{opacity:.55;text-decoration:line-through;}',
      '.cm-empty{color:var(--dsw-alias-label-secondary);font-size:13px;}',
      '.cm-error{color:var(--dsw-alias-state-error-primary);font-size:13px;}',
      '.cm-note{font-size:14px;line-height:1.5;white-space:pre-wrap;word-break:break-word;}',
      '.cm-actions{display:flex;gap:6px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;}',
      '.cm-filters{display:flex;gap:8px;align-items:center;margin-bottom:8px;}',
      '.cm-filters .cm-input{max-width:280px;}',
      '.cm-chip{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:999px;padding:4px 9px;font:inherit;font-size:12px;cursor:pointer;}',
      '.cm-chip[aria-pressed="true"]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2);}',
    ].join(''))

    const SECTIONS = [
      ['fact', '事实'],
      ['decision', '决定'],
      ['task', '任务'],
      ['preference', '偏好'],
    ]
    const SECTION_LABEL = Object.fromEntries(SECTIONS)

    function Page() {
      const state = React.useState({ memories: [], context: '', notes: [] })
      const data = state[0]
      const setData = state[1]
      const errorState = React.useState('')
      const error = errorState[0]
      const setError = errorState[1]
      const busyState = React.useState(false)
      const busy = busyState[0]
      const setBusy = busyState[1]
      const draft = React.useState({ section: 'fact', title: '', body: '' })
      const memory = draft[0]
      const setMemory = draft[1]
      const contextState = React.useState('')
      const contextText = contextState[0]
      const setContextText = contextState[1]
      const noteState = React.useState('')
      const note = noteState[0]
      const setNote = noteState[1]
      const savedState = React.useState(false)
      const saved = savedState[0]
      const setSaved = savedState[1]
      const queryState = React.useState('')
      const query = queryState[0]
      const setQuery = queryState[1]
      const noteQueryState = React.useState('')
      const noteQuery = noteQueryState[0]
      const setNoteQuery = noteQueryState[1]
      const filterState = React.useState('all')
      const filter = filterState[0]
      const setFilter = filterState[1]
      const editingState = React.useState(null)
      const editing = editingState[0]
      const setEditing = editingState[1]
      const seenContext = React.useRef(null)

      const refresh = React.useCallback(() => {
        return request('/collective-memory/state').then(value => {
          setData(value)
          if (seenContext.current !== value.context) {
            seenContext.current = value.context
            setContextText(value.context || '')
          }
          setError('')
        }).catch(reason => {
          setError(reason && reason.message ? reason.message : '读取失败')
        })
      }, [])

      React.useEffect(() => {
        let alive = true
        const tick = () => {
          if (!alive) return
          refresh().finally(() => {
            if (alive) window.setTimeout(tick, 2000)
          })
        }
        tick()
        return () => { alive = false }
      }, [refresh])

      function run(action, input) {
        setBusy(true)
        return request('/collective-memory/mutate', { action, ...input }).then(result => {
          if (action === 'set_context') {
            seenContext.current = input.text || ''
            setSaved(true)
          }
          return refresh().then(() => result)
        }).catch(reason => {
          setError(reason && reason.message ? reason.message : '保存失败')
        }).finally(() => setBusy(false))
      }

      const needle = query.trim().toLowerCase()
      const memories = data.memories.filter(item => {
        if (filter !== 'all' && item.section !== filter && item.status !== filter) return false
        if (!needle) return true
        return (item.title + '\n' + item.body).toLowerCase().includes(needle)
      }).reverse()
      const noteNeedle = noteQuery.trim().toLowerCase()
      const notes = data.notes.filter(item => !noteNeedle || item.text.toLowerCase().includes(noteNeedle)).reverse()
      const activity = (data.activity || []).slice().reverse().slice(0, 8)

      return h('div', { className: 'cm-page' }, h('div', { className: 'cm-wrap' },
        h('header', { className: 'cm-head' },
          h('div', null,
            h('h1', { className: 'cm-title' }, '协同记忆'),
            h('p', { className: 'cm-sub' }, '当前工作区里的所有 agent 读写同一份记忆、上下文和协作记录。内容会保存下来，重启后仍然在。'),
          ),
        ),
        error ? h('div', { className: 'cm-error', role: 'alert' }, error) : null,
        h('section', { className: 'cm-card' },
          h('div', { className: 'cm-label' }, '共享上下文'),
          h('textarea', {
            className: 'cm-area',
            value: contextText,
            placeholder: '所有 agent 在每次思考前都会看到这段话。',
            onChange: event => { setContextText(event.target.value); setSaved(false) },
          }),
          h('div', { className: 'cm-row', style: { marginTop: '8px', justifyContent: 'flex-end' } },
            h('button', {
              className: 'cm-btn cm-primary',
              disabled: busy,
              onClick: () => run('set_context', { text: contextText }),
            }, saved ? '已保存' : '保存上下文'),
          ),
        ),
        h('section', { className: 'cm-card' },
          h('div', { className: 'cm-label' }, '新增记忆'),
          h('div', { className: 'cm-row' },
            h('select', {
              className: 'cm-select',
              style: { maxWidth: '120px' },
              value: memory.section,
              onChange: event => setMemory({ ...memory, section: event.target.value }),
            }, SECTIONS.map(pair => h('option', { key: pair[0], value: pair[0] }, pair[1]))),
            h('input', {
              className: 'cm-input',
              value: memory.title,
              placeholder: '一句话标题',
              onChange: event => setMemory({ ...memory, title: event.target.value }),
            }),
          ),
          h('textarea', {
            className: 'cm-area',
            style: { marginTop: '8px', minHeight: '64px' },
            value: memory.body,
            placeholder: '补充细节，可留空。',
            onChange: event => setMemory({ ...memory, body: event.target.value }),
          }),
          h('div', { className: 'cm-row', style: { marginTop: '8px', justifyContent: 'flex-end' } },
            h('button', {
              className: 'cm-btn cm-primary',
              disabled: busy || !memory.title.trim(),
              onClick: () => run('remember', memory).then(() => setMemory({ section: memory.section, title: '', body: '' })),
            }, '记下来'),
          ),
        ),
        h('section', null,
          h('div', { className: 'cm-label' }, '记忆（' + memories.length + '/' + data.memories.length + '）'),
          h('div', { className: 'cm-filters' },
            h('input', {
              className: 'cm-input',
              value: query,
              placeholder: '搜索标题或内容',
              onChange: event => setQuery(event.target.value),
            }),
            [['all', '全部'], ['open', '未完成'], ['done', '已完成'], ...SECTIONS].map(pair => h('button', {
              key: pair[0],
              className: 'cm-chip',
              'aria-pressed': filter === pair[0] ? 'true' : 'false',
              onClick: () => setFilter(pair[0]),
            }, pair[1])),
          ),
          memories.length === 0
            ? h('div', { className: 'cm-empty' }, data.memories.length === 0 ? '还没有记忆。你或任意 agent 写下的内容会出现在这里。' : '没有符合条件的记忆。')
            : h('div', { className: 'cm-card' }, memories.map(item => h('article', { key: item.id, className: 'cm-item' },
              h('div', { className: 'cm-grow' },
                editing && editing.id === item.id
                  ? h('div', null,
                    h('input', { className: 'cm-input', value: editing.title, onChange: event => setEditing({ ...editing, title: event.target.value }) }),
                    h('textarea', { className: 'cm-area', style: { marginTop: '8px', minHeight: '64px' }, value: editing.body, onChange: event => setEditing({ ...editing, body: event.target.value }) }),
                  )
                  : h('div', null,
                    h('div', { className: item.status === 'done' ? 'cm-done' : '' },
                      h('span', { className: 'cm-tag' }, SECTION_LABEL[item.section] || item.section),
                      item.title,
                    ),
                    item.body ? h('div', { className: 'cm-note', style: { marginTop: '4px' } }, item.body) : null,
                  ),
                h('div', { className: 'cm-meta' }, item.author + ' · ' + new Date(item.updatedAt).toLocaleString()),
              ),
              h('div', { className: 'cm-actions' },
                editing && editing.id === item.id
                  ? h('button', {
                    className: 'cm-btn cm-primary',
                    disabled: busy || !editing.title.trim(),
                    onClick: () => run('update', editing).then(() => setEditing(null)),
                  }, '保存')
                  : h('button', { className: 'cm-btn', disabled: busy, onClick: () => setEditing({ id: item.id, title: item.title, body: item.body }) }, '编辑'),
                h('button', {
                  className: 'cm-btn',
                  disabled: busy,
                  onClick: () => run('update', { id: item.id, status: item.status === 'done' ? 'open' : 'done' }),
                }, item.status === 'done' ? '重新打开' : '完成'),
                h('button', {
                  className: 'cm-btn',
                  disabled: busy,
                  onClick: () => { if (window.confirm('删除这条记忆？此操作不能撤销。')) run('forget', { id: item.id }) },
                }, '删除'),
              ),
            ))),
        ),
        h('section', { className: 'cm-card' },
          h('div', { className: 'cm-label' }, '给其他 agent 留一条（' + notes.length + '）'),
          h('input', {
            className: 'cm-input',
            style: { marginBottom: '8px' },
            value: noteQuery,
            placeholder: '搜索协作记录',
            onChange: event => setNoteQuery(event.target.value),
          }),
          h('div', { className: 'cm-row' },
            h('input', {
              className: 'cm-input',
              value: note,
              placeholder: '例如：接口约定改成按会话隔离。',
              onChange: event => setNote(event.target.value),
              onKeyDown: event => {
                if (event.key === 'Enter' && note.trim()) run('post', { text: note }).then(() => setNote(''))
              },
            }),
            h('button', {
              className: 'cm-btn',
              disabled: busy || !note.trim(),
              onClick: () => run('post', { text: note }).then(() => setNote('')),
            }, '发送'),
          ),
          notes.length === 0
            ? h('div', { className: 'cm-empty', style: { marginTop: '12px' } }, '还没有协作记录。')
            : notes.map(item => h('div', { key: item.id, className: 'cm-item' },
              h('div', { className: 'cm-grow' },
                h('div', { className: 'cm-note' }, item.text),
                h('div', { className: 'cm-meta' }, item.author + ' · ' + new Date(item.createdAt).toLocaleString()),
              ),
              h('button', {
                className: 'cm-btn',
                disabled: busy,
                onClick: () => run('remove_note', { id: item.id }),
              }, '删除'),
            )),
        ),
        activity.length > 0 ? h('section', { className: 'cm-card' },
          h('div', { className: 'cm-label' }, '最近改动'),
          activity.map(item => h('div', { key: item.id, className: 'cm-item' },
            h('div', { className: 'cm-grow' },
              h('div', { className: 'cm-note' }, item.summary),
              h('div', { className: 'cm-meta' }, item.action + ' · ' + item.author + ' · ' + new Date(item.createdAt).toLocaleString()),
            ),
          )),
        ) : null,
      ))
    }

    function Icon(props) {
      const active = props && props.active
      return h('svg', {
        viewBox: '0 0 24 24', width: props.size || 24, height: props.size || 24,
        'aria-hidden': true, fill: 'none',
      },
      h('circle', { cx: 7, cy: 9, r: 2.4, fill: active ? 'var(--dsw-alias-brand-primary)' : 'currentColor' }),
      h('circle', { cx: 17, cy: 9, r: 2.4, fill: 'currentColor' }),
      h('circle', { cx: 12, cy: 16, r: 2.6, fill: active ? 'var(--dsw-alias-brand-primary)' : 'currentColor' }))
    }

    return {
      inject: ['slots', 'layout'],
      apply(ctx) {
        const sessions = ctx.get('sessions')
        const pickSession = () => {
          if (!sessions || !sessions.list) return
          const listed = sessions.list()
          const current = listed.find(item => item && item.retainedBy && (item.retainedBy.mainView || 0) > 0) || listed[0]
          sessionBox.id = current && current.id ? String(current.id) : ''
        }
        pickSession()
        ctx.effect(() => {
          const timer = setInterval(pickSession, 2000)
          return () => clearInterval(timer)
        })
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'collective-memory',
        }, Page))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'collective-memory',
          order: 20,
          label: () => '协同记忆',
        }, Icon))
      },
    }
  },
})
