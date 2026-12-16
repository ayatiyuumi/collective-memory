/**
 * Collective memory: one durable store per workspace, shared by every agent
 * working there. Agents use the collective_memory tool; the page uses the same
 * operations over the authenticated HTTP routes.
 */
import { z } from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'

const LIMITS = {
  title: 120,
  body: 4000,
  context: 8000,
  note: 2000,
  list: 200,
}
const SECTIONS = ['fact', 'decision', 'task', 'preference']
const KEY_RE = /^[A-Za-z0-9_-]+$/
const SPEC = defineDomain({
  name: 'collective_memory',
  version: 2,
  compatibleVersions: [1],
  tables: {
    workspaces: domainTable(z.object({
      context: z.string(),
      memories: z.array(z.object({
        id: z.string(),
        section: z.enum(['fact', 'decision', 'task', 'preference']),
        title: z.string(),
        body: z.string(),
        status: z.enum(['open', 'done']),
        author: z.string(),
        createdAt: z.number(),
        updatedAt: z.number(),
      })),
      notes: z.array(z.object({
        id: z.string(),
        text: z.string(),
        author: z.string(),
        createdAt: z.number(),
      })),
      activity: z.array(z.object({
        id: z.string(),
        action: z.string(),
        summary: z.string(),
        author: z.string(),
        createdAt: z.number(),
      })).default([]),
    }).strict()),
  },
})

function emptyStore() {
  return { memories: [], context: '', notes: [], activity: [] }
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

export const inject = ['tools', 'systemPrompt', 'agents', 'webServer', 'storageDomain', 'workingDirectory']

export function apply(ctx) {
  let domain
  let opening = Promise.resolve()
  const cache = new Map()
  let queue = Promise.resolve()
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

  function keyOf(exec) {
    const agent = exec && exec.agent
    return keyOfWorkspace(agent ? ctx.workingDirectory.get(agent.session) : '')
  }

  async function ready() {
    if (domain) return
    await opening
    if (!domain) throw new Error('协同记忆的存储没有打开。')
  }

  function storeOf(key) {
    let store = cache.get(key)
    if (!store) {
      const saved = domain.table('workspaces').get(key)
      store = saved
        ? {
          context: saved.context,
          memories: saved.memories.map(item => ({ ...item })),
          notes: saved.notes.map(item => ({ ...item })),
          activity: (saved.activity || []).map(item => ({ ...item })),
        }
        : emptyStore()
      cache.set(key, store)
    }
    return store
  }

  function record(store, action, summary, author) {
    store.activity.push({ id: id('act'), action, summary: clip(summary, 160), author, createdAt: now() })
    if (store.activity.length > 50) store.activity.splice(0, store.activity.length - 50)
  }

  async function save(key) {
    const store = cache.get(key) || emptyStore()
    await domain.table('workspaces').put(key, {
      context: store.context,
      memories: store.memories.map(item => ({ ...item })),
      notes: store.notes.map(item => ({ ...item })),
      activity: store.activity.map(item => ({ ...item })),
    })
  }

  function snapshot(key) {
    const store = storeOf(key)
    return {
      workspace: key,
      memories: store.memories.map(item => ({ ...item })),
      context: store.context,
      notes: store.notes.map(item => ({ ...item })),
      activity: (store.activity || []).map(item => ({ ...item })),
      updatedAt: now(),
    }
  }

  function digest(key) {
    if (!domain) return '协同记忆正在打开，打开后即可写入。'
    const store = storeOf(key)
    const lines = []
    if (store.context) {
      lines.push('共享上下文：', store.context, '')
    }
    const open = store.memories.filter(item => item.status !== 'done')
    if (open.length > 0) {
      lines.push('共享记忆：')
      for (const item of open.slice(0, 12)) {
        lines.push('- [' + item.section + '] ' + item.title + (item.body ? '：' + item.body : ''))
      }
      if (open.length > 12) lines.push('- 另有 ' + (open.length - 12) + ' 条，用 collective_memory 的 list 查看。')
      lines.push('')
    }
    const recent = store.notes.slice(-4)
    if (recent.length > 0) {
      lines.push('最近协作：')
      for (const note of recent) lines.push('- ' + note.text)
    }
    if (lines.length === 0) {
      return '协同记忆目前是空的。有跨会话要记住的事实、决定、任务或偏好时，用 collective_memory 写入。'
    }
    return lines.join('\n').trim()
  }

  async function remember(key, input, author) {
    const store = storeOf(key)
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
    store.memories.push(item)
    if (store.memories.length > LIMITS.list) store.memories.splice(0, store.memories.length - LIMITS.list)
    record(store, 'remember', item.title, author)
    await save(key)
    notify()
    return item
  }

  async function updateMemory(key, input) {
    const store = storeOf(key)
    const item = store.memories.find(entry => entry.id === input.id)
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
    record(store, 'update', item.title, 'page')
    await save(key)
    notify()
    return item
  }

  async function forget(key, memoryId) {
    const store = storeOf(key)
    const before = store.memories.length
    store.memories = store.memories.filter(item => item.id !== memoryId)
    if (store.memories.length === before) throw new Error('找不到记忆 ' + memoryId)
    record(store, 'forget', memoryId, 'page')
    await save(key)
    notify()
    return { deleted: memoryId }
  }

  async function setContext(key, text) {
    const store = storeOf(key)
    store.context = clip(text, LIMITS.context)
    record(store, 'context', store.context ? '更新了共享上下文' : '清空了共享上下文', 'page')
    await save(key)
    notify()
    return { context: store.context }
  }

  async function post(key, text, author) {
    const store = storeOf(key)
    const note = { id: id('note'), text: clip(text, LIMITS.note), author, createdAt: now() }
    if (!note.text) throw new Error('text 不能为空')
    store.notes.push(note)
    if (store.notes.length > LIMITS.list) store.notes.splice(0, store.notes.length - LIMITS.list)
    record(store, 'post', note.text, author)
    await save(key)
    notify()
    return note
  }

  async function removeNote(key, noteId) {
    const store = storeOf(key)
    const before = store.notes.length
    store.notes = store.notes.filter(item => item.id !== noteId)
    if (store.notes.length === before) throw new Error('找不到协作记录 ' + noteId)
    record(store, 'remove_note', noteId, 'page')
    await save(key)
    notify()
    return { deleted: noteId }
  }

  async function operate(key, action, input, author) {
    await ready()
    return locked(async () => {
      if (action === 'list') return snapshot(key)
      if (action === 'remember') return remember(key, input || {}, author)
      if (action === 'update') return updateMemory(key, input || {})
      if (action === 'forget') return forget(key, String((input || {}).id || ''))
      if (action === 'set_context') return setContext(key, (input || {}).text)
      if (action === 'post') return post(key, (input || {}).text, author)
      if (action === 'remove_note') return removeNote(key, String((input || {}).id || ''))
      throw new Error('未知操作 ' + action)
    })
  }

  ctx.effect(() => {
    let closed = false
    opening = ctx.storageDomain.open(SPEC).then(opened => {
      if (closed) return opened.close()
      domain = opened
      notify()
    })
    return () => {
      closed = true
      void opening.then(() => domain && domain.close())
    }
  })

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
    text: context => '协同记忆（当前工作区的所有 agent 共享，已持久保存）\n' + digest(keyOf(context)),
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
          enum: ['list', 'remember', 'update', 'forget', 'set_context', 'post', 'remove_note'],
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
      return operate(keyOf(exec), input.action, input, agentLabel(exec))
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
      locked(() => snapshot(requestedKey(req, ctx))).then(value => sendJson(res, 200, value), error => {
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
        const value = await operate(requestedKey(req, ctx), input.action, input, 'page')
        sendJson(res, 200, value)
      } catch (error) {
        sendJson(res, 400, { error: error && error.message ? error.message : '保存失败' })
      }
    },
  }))
}

function requestedKey(req, ctx) {
  const query = String(req.url || '').split('?')[1] || ''
  const sessionId = new URLSearchParams(query).get('session') || ''
  const agent = sessionId ? ctx.agents.list().find(item => item.id === sessionId || item.session.id === sessionId) : undefined
  return agent ? keyOfWorkspace(ctx.workingDirectory.get(agent.session)) : 'ws_shared'
}

function keyOfWorkspace(directory) {
  const slug = String(directory || 'shared').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '')
  const key = ('ws_' + (slug || 'shared')).slice(0, 180)
  return KEY_RE.test(key) ? key : 'ws_shared'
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
