/**
 * Collective memory: one durable store shared by every agent in the profile.
 * Agents read and write it through the collective_memory tool; the page uses
 * the same operations over host.call.
 */

const LIMITS = {
  title: 120,
  body: 4000,
  context: 8000,
  note: 2000,
  list: 200,
}
const SECTIONS = ['fact', 'decision', 'task', 'preference']

function emptyStore() {
  return { memories: [], context: '', notes: [] }
}

function now() {
  return Date.now()
}

function clip(value, max) {
  const text = String(value ?? '').replace(/\r\n/g, '\n').trim()
  if (text.length <= max) return text
  return text.slice(0, max)
}

function id(prefix) {
  return prefix + '-' + now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}

function agentLabel(exec) {
  const raw = exec && exec.agent && exec.agent.id
  return typeof raw === 'string' && raw.length > 0 ? raw.slice(0, 12) : 'agent'
}

export const inject = ['tools', 'systemPrompt', 'agents', 'webServer']

export function apply(ctx) {
  let queue = Promise.resolve()
  let cache = emptyStore()
  const listeners = new Set()

  function notify() {
    for (const listener of listeners) {
      try { listener() } catch { /* a page listener must not break writes */ }
    }
  }

  function locked(work) {
    const run = queue.then(work, work)
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  function snapshot() {
    return {
      memories: cache.memories.map(item => ({ ...item })),
      context: cache.context,
      notes: cache.notes.map(item => ({ ...item })),
      updatedAt: now(),
    }
  }

  function digest() {
    const lines = []
    if (cache.context) {
      lines.push('共享上下文：', cache.context, '')
    }
    const open = cache.memories.filter(item => item.status !== 'done')
    if (open.length > 0) {
      lines.push('共享记忆：')
      for (const item of open.slice(0, 12)) {
        lines.push('- [' + item.section + '] ' + item.title + (item.body ? '：' + item.body : ''))
      }
      if (open.length > 12) lines.push('- 另有 ' + (open.length - 12) + ' 条，用 collective_memory 的 list 查看。')
      lines.push('')
    }
    const recent = cache.notes.slice(-4)
    if (recent.length > 0) {
      lines.push('最近协作：')
      for (const note of recent) lines.push('- ' + note.text)
    }
    if (lines.length === 0) {
      return '协同记忆目前是空的。有跨会话要记住的事实、决定、任务或偏好时，用 collective_memory 写入。'
    }
    return lines.join('\n').trim()
  }

  async function remember(input, author) {
    const title = clip(input.title, LIMITS.title)
    if (!title) throw new Error('title 不能为空')
    const section = SECTIONS.includes(input.section) ? input.section : 'fact'
    const item = {
      id: id('mem'),
      section,
      title,
      body: clip(input.body, LIMITS.body),
      status: 'open',
      author,
      createdAt: now(),
      updatedAt: now(),
    }
    cache.memories.push(item)
    if (cache.memories.length > LIMITS.list) cache.memories.splice(0, cache.memories.length - LIMITS.list)
    notify()
    return item
  }

  async function updateMemory(input) {
    const item = cache.memories.find(entry => entry.id === input.id)
    if (!item) throw new Error('找不到记忆 ' + input.id)
    if (input.title !== undefined) {
      const title = clip(input.title, LIMITS.title)
      if (!title) throw new Error('title 不能为空')
      item.title = title
    }
    if (input.body !== undefined) item.body = clip(input.body, LIMITS.body)
    if (input.section !== undefined && SECTIONS.includes(input.section)) item.section = input.section
    if (input.status === 'open' || input.status === 'done') item.status = input.status
    item.updatedAt = now()
    notify()
    return item
  }

  async function forget(memoryId) {
    const before = cache.memories.length
    cache.memories = cache.memories.filter(item => item.id !== memoryId)
    if (cache.memories.length === before) throw new Error('找不到记忆 ' + memoryId)
    notify()
    return { deleted: memoryId }
  }

  async function setContext(text, author) {
    cache.context = clip(text, LIMITS.context)
    notify()
    return { context: cache.context }
  }

  async function post(text, author) {
    const note = { id: id('note'), text: clip(text, LIMITS.note), author, createdAt: now() }
    if (!note.text) throw new Error('text 不能为空')
    cache.notes.push(note)
    if (cache.notes.length > LIMITS.list) cache.notes.splice(0, cache.notes.length - LIMITS.list)
    notify()
    return note
  }

  async function operate(action, input, author) {
    return locked(async () => {
      if (action === 'list') return snapshot()
      if (action === 'remember') return remember(input || {}, author)
      if (action === 'update') return updateMemory(input || {})
      if (action === 'forget') return forget(String((input || {}).id || ''))
      if (action === 'set_context') return setContext((input || {}).text, author)
      if (action === 'post') return post((input || {}).text, author)
      throw new Error('未知操作 ' + action)
    })
  }

  ctx.effect(() => ctx.systemPrompt.section({
    name: 'collective-memory',
    order: 900,
    text: () => [
      '协同记忆是所有会话、所有 agent 共用的一份记忆。',
      '写下来的事实、决定、任务和偏好，别的会话里的 agent 也能读到。',
      '用 collective_memory：remember 记下一条，update 改状态或内容，forget 删除，',
      'set_context 替换所有人都能看到的共享上下文，post 给其他 agent 留一条协作记录，list 查看全部。',
      '只记跨会话仍然有用的内容，不要把当前对话复述进去。',
    ].join(''),
  }))

  ctx.effect(() => ctx.systemPrompt.context({
    name: 'collective-memory',
    order: 900,
    text: () => '协同记忆（所有 agent 共享）\n' + digest(),
  }))

  ctx.effect(() => ctx.tools.register({
    name: 'collective_memory',
    description: '读写所有 agent 共享的记忆、上下文和协作记录。remember 新增，update 修改，forget 删除，set_context 替换共享上下文，post 留协作记录，list 查看全部。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'remember', 'update', 'forget', 'set_context', 'post'],
          description: '要执行的操作。',
        },
        title: { type: 'string', description: 'remember 或 update 的标题，120 字以内。' },
        body: { type: 'string', description: 'remember 或 update 的正文，4000 字以内。' },
        section: {
          type: 'string',
          enum: SECTIONS,
          description: 'remember 或 update 的分类：fact、decision、task、preference。',
        },
        status: { type: 'string', enum: ['open', 'done'], description: 'update 时的状态。' },
        id: { type: 'string', description: 'update 或 forget 的记忆 id。' },
        text: { type: 'string', description: 'set_context 的全文，或 post 的一条协作记录。' },
      },
      required: ['action'],
    },
    async execute(args, exec) {
      const input = args || {}
      return operate(input.action, input, agentLabel(exec))
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value) }]
      },
    },
  }))

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/collective-memory/state',
    auth: 'required',
    handler: (_req, res) => {
      locked(() => snapshot()).then(value => sendJson(res, 200, value), error => {
        sendJson(res, 500, { error: error && error.message ? error.message : '读取失败' })
      })
    },
  }))

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/collective-memory/mutate',
    auth: 'required',
    handler: async (req, res) => {
      try {
        const input = await readBody(req)
        const value = await operate(input.action, input, 'page')
        sendJson(res, 200, value)
      } catch (error) {
        sendJson(res, 400, { error: error && error.message ? error.message : '保存失败' })
      }
    },
  }))
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > 200000) {
        reject(new Error('请求过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text ? JSON.parse(text) : {})
      } catch {
        reject(new Error('请求不是 JSON'))
      }
    })
    req.on('error', reject)
  })
}
