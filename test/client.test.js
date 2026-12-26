// Drives the browser half without a browser: evaluate client.js against a stub
// ModuleLoader, then exercise the pure helpers, slot registration, disposal,
// and DOM anchor discovery.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'client.js'), 'utf8')

function loadClient() {
  let loaded = null
  const storage = new Map()
  const styles = []
  const localStorage = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => { storage.set(key, String(value)) },
    removeItem: (key) => { storage.delete(key) },
  }
  const head = {
    appendChild: (node) => {
      node.parentNode = head
      styles.push(node)
    },
    removeChild: (node) => {
      const idx = styles.indexOf(node)
      if (idx !== -1) styles.splice(idx, 1)
      node.parentNode = null
    },
  }
  const document = {
    hidden: false,
    head,
    body: {
      appendChild: () => {},
      removeChild: () => {},
    },
    createElement: (tag) => ({
      tag,
      attrs: {},
      className: '',
      textContent: '',
      parentNode: null,
      parentElement: null,
      setAttribute(name, value) { this.attrs[name] = value },
      getAttribute(name) { return this.attrs[name] },
      contains(node) { return node === this },
    }),
    querySelector: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  const context = {
    window: {
      __ModuleLoader__: { load: (definition) => { loaded = definition } },
      addEventListener: () => {},
      removeEventListener: () => {},
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      requestAnimationFrame: (fn) => { fn(); return 1 },
      cancelAnimationFrame: () => {},
      innerWidth: 1280,
      innerHeight: 800,
      localStorage,
    },
    document,
    localStorage,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  }
  vm.runInNewContext(source, context, { filename: 'client.js' })
  assert.ok(loaded !== null, 'client.js must register itself with the ModuleLoader')

  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (initial = null) => ({ current: initial }),
  }
  const reactDom = {
    createPortal: (node, container) => ({ portal: true, node, container }),
  }
  const module = loaded.factory((name) => {
    if (name === 'react') return react
    if (name === 'react-dom') return reactDom
    throw new Error('unexpected module: ' + name)
  })
  return { loaded, module, localStorage, styles, document }
}

test('registers module under dsh-recent-sessions with expected inject list', () => {
  const { loaded, module } = loadClient()
  assert.equal(loaded.id, 'dsh-recent-sessions')
  assert.equal(typeof loaded.factory, 'function')
  assert.deepEqual([...module.inject], ['slots', 'uiWorkspace'])
})

test('apply installs style and shell.overlay entry, and disposes cleanly', () => {
  const { module, styles } = loadClient()
  const registrations = []
  const disposers = []
  let slotDisposed = false
  const ctx = {
    effect: (fn) => {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    get: () => null,
    slots: {
      inject: (key, callback) => {
        assert.equal(key, 'shell.overlay')
        return callback()
      },
      register: (options, component) => {
        registrations.push({ options, component })
        return () => { slotDisposed = true }
      },
    },
  }

  module.apply(ctx)
  assert.equal(styles.length, 1)
  assert.equal(styles[0].getAttribute('data-dsh-recent-sessions'), 'style')
  assert.equal(registrations.length, 1)
  assert.equal(registrations[0].options.name, 'shell.overlay')
  assert.equal(registrations[0].options.id, 'recent-sessions')
  assert.equal(registrations[0].options.order, 40)

  for (const dispose of disposers) dispose()
  assert.equal(styles.length, 0)
  assert.equal(slotDisposed, true)
})

test('deriveRecentSessions filters blank, archived, subagent and side sessions', () => {
  const { module } = loadClient()
  const { deriveRecentSessions } = module.__test__
  const list = {
    phase: 'ready',
    ids: ['s1', 's-blank', 's-archived', 's-sub', 's-side', 's2'],
    byId: {
      s1: { id: 's1', title: '主会话 1', blank: false, updatedAt: 2000, running: false, cwd: 'E:\\proj\\alpha' },
      's-blank': { id: 's-blank', title: '', blank: true, updatedAt: 9000, running: false, cwd: 'E:\\proj\\alpha' },
      's-archived': { id: 's-archived', title: '已归档', blank: false, updatedAt: 8000, running: false, cwd: 'E:\\proj\\alpha' },
      's-sub': { id: 's-sub', title: '子代理', blank: false, origin: 'subagent', parentId: 's1', updatedAt: 7000, running: true },
      's-side': { id: 's-side', title: '旁路', blank: false, origin: 'side', parentId: 's1', updatedAt: 6000, running: false },
      s2: { id: 's2', displayTitle: '主会话 2', blank: false, updatedAt: 3000, running: false, cwd: '/home/dev/beta/' },
    },
    projectionsBySession: {},
  }
  const workspaces = {
    items: [
      { workspaceId: 'ws-a', title: '项目 Alpha', path: 'E:\\proj\\alpha', sessionIds: ['s1'] },
      { workspaceId: 'ws-b', title: '', path: '/home/dev/beta/', sessionIds: [] },
    ],
    archivedSessionIds: ['s-archived'],
  }

  const rows = deriveRecentSessions(list, workspaces, new Map(), { sortMode: 'active-first' })
  assert.deepEqual(Array.from(rows, (r) => r.id), ['s2', 's1'])
  assert.equal(rows[0].workspaceLabel, 'beta')
  assert.equal(rows[0].workspaceId, null)
  assert.equal(rows[1].workspaceLabel, '项目 Alpha')
  assert.equal(rows[1].workspaceId, 'ws-a')
})

test('deriveRecentSessions falls back to 未分组 when session has no workspace or cwd', () => {
  const { module } = loadClient()
  const { deriveRecentSessions } = module.__test__
  const list = {
    phase: 'ready',
    ids: ['s1'],
    byId: { s1: { id: 's1', title: '无路径会话', blank: false, updatedAt: 1000, running: false } },
    projectionsBySession: {},
  }
  const rows = deriveRecentSessions(list, { items: [], archivedSessionIds: [] }, new Map())
  assert.equal(rows.length, 1)
  assert.equal(rows[0].workspaceLabel, '未分组')
  assert.equal(rows[0].workspacePath, '')
})

test('deriveRecentSessions sorts active-first (pending > running/subagent > idle) and supports updated mode', () => {
  const { module } = loadClient()
  const { deriveRecentSessions } = module.__test__
  const list = {
    phase: 'ready',
    ids: ['idle-new', 'idle-b', 'idle-a', 'run-old', 'sub-run', 'pending-oldest', 'child-running'],
    byId: {
      'idle-new': { id: 'idle-new', title: '最新空闲', blank: false, updatedAt: 9000, running: false },
      'idle-b': { id: 'idle-b', title: '同时间 B', blank: false, updatedAt: 5000, running: false },
      'idle-a': { id: 'idle-a', title: '同时间 A', blank: false, updatedAt: 5000, running: false },
      'run-old': { id: 'run-old', title: '运行中较早', blank: false, updatedAt: 2000, running: true },
      'sub-run': { id: 'sub-run', title: '子代理运行中', blank: false, updatedAt: 3000, running: false },
      'pending-oldest': { id: 'pending-oldest', title: '待审批', blank: false, updatedAt: 1000, running: false },
      'child-running': { id: 'child-running', title: '运行子代理', blank: false, origin: 'subagent', parentId: 'sub-run', updatedAt: 9500, running: true },
    },
    projectionsBySession: {
      'sub-run': { values: { subagentCatalog: [{ id: 'child-running' }] } },
    },
  }
  const statuses = new Map([
    ['pending-oldest', { running: false, pendingInteraction: { kind: 'approval' }, completionUnread: false, completionFailed: false }],
    ['idle-new', { running: false, completionUnread: true, completionFailed: false }],
    ['idle-a', { running: false, completionUnread: true, completionFailed: true }],
  ])

  const activeFirst = deriveRecentSessions(list, { items: [], archivedSessionIds: [] }, statuses, { sortMode: 'active-first' })
  assert.deepEqual(
    Array.from(activeFirst, (r) => r.id),
    ['pending-oldest', 'sub-run', 'run-old', 'idle-new', 'idle-a', 'idle-b'],
  )
  assert.equal(activeFirst[0].statusState, 'warning')
  assert.equal(activeFirst[0].activityTier, 0)
  assert.equal(activeFirst[1].statusState, 'ongoing')
  assert.equal(activeFirst[1].runningSubagentCount, 1)
  assert.equal(activeFirst[3].statusState, 'done')
  assert.equal(activeFirst[4].statusState, 'error')

  const byUpdated = deriveRecentSessions(list, { items: [], archivedSessionIds: [] }, statuses, { sortMode: 'updated' })
  assert.deepEqual(
    Array.from(byUpdated, (r) => r.id),
    ['idle-new', 'idle-a', 'idle-b', 'sub-run', 'run-old', 'pending-oldest'],
  )
})

test('currentRowSessionId resolves subagent/side sessions to root parent and guards cycles', () => {
  const { module } = loadClient()
  const { currentRowSessionId } = module.__test__

  const nested = {
    byId: {
      root: { id: 'root', origin: undefined, retainedBy: {} },
      sub: { id: 'sub', origin: 'subagent', parentId: 'root', retainedBy: {} },
      side: { id: 'side', origin: 'side', parentId: 'sub', retainedBy: { mainView: 1 } },
    },
  }
  assert.equal(currentRowSessionId(nested), 'root')

  const cyclic = {
    byId: {
      a: { id: 'a', origin: 'subagent', parentId: 'b', retainedBy: { mainView: 1 } },
      b: { id: 'b', origin: 'side', parentId: 'a', retainedBy: {} },
    },
  }
  const result = currentRowSessionId(cyclic)
  assert.ok(result === 'a' || result === 'b')
})

test('formatRelativeTime formats thresholds and handles invalid timestamps', () => {
  const { module } = loadClient()
  const { formatRelativeTime } = module.__test__
  const now = new Date(2026, 11, 26, 12, 0, 0).getTime()

  assert.equal(formatRelativeTime(0, now), '')
  assert.equal(formatRelativeTime(NaN, now), '')
  assert.equal(formatRelativeTime(now - 30 * 1000, now), '刚刚')
  assert.equal(formatRelativeTime(now - 5 * 60 * 1000, now), '5m')
  assert.equal(formatRelativeTime(now - 3 * 3600 * 1000, now), '3h')
  assert.equal(formatRelativeTime(now - 4 * 86400 * 1000, now), '4d')
  assert.equal(formatRelativeTime(new Date(2026, 10, 5, 9, 0, 0).getTime(), now), '11-05')
  assert.equal(formatRelativeTime(new Date(2025, 0, 9, 9, 0, 0).getTime(), now), '2025-01-09')
})

test('readPrefs and writePrefs default to active-first, compact, limit 5 and recover from corrupt JSON', () => {
  const { module, localStorage } = loadClient()
  const { PREFS_KEY, DEFAULT_PREFS, readPrefs, writePrefs } = module.__test__

  assert.deepEqual({ ...DEFAULT_PREFS }, {
    collapsed: false,
    limit: 5,
    sortMode: 'active-first',
    density: 'compact',
  })
  assert.deepEqual({ ...readPrefs() }, { ...DEFAULT_PREFS })

  writePrefs({ collapsed: true, limit: 12, sortMode: 'updated', density: 'two-line' })
  assert.deepEqual({ ...readPrefs() }, { collapsed: true, limit: 12, sortMode: 'updated', density: 'two-line' })

  writePrefs({ collapsed: 'yes', limit: 99, sortMode: 'bogus', density: 'huge' })
  assert.deepEqual({ ...readPrefs() }, { ...DEFAULT_PREFS })

  localStorage.setItem(PREFS_KEY, '{broken json')
  assert.deepEqual({ ...readPrefs() }, { ...DEFAULT_PREFS })
})

test('findMountAnchor returns anchor only when expanded classic sidebar is mounted', () => {
  const { module } = loadClient()
  const { findMountAnchor } = module.__test__

  const regionArea = { id: 'regionArea' }
  const scrollport = { id: 'scrollport' }
  const workspacesSlot = {
    id: 'wsSlot',
    parentElement: regionArea,
    closest: (sel) => (sel === '[data-sidebar-scrollport]' ? scrollport : null),
  }
  const header = {
    closest: (sel) => (sel === '[data-slot="sidebar.workspaces"]' ? workspacesSlot : null),
  }
  const expandedDoc = {
    querySelector: (sel) => (sel === '[data-sidebar-workspace-header]' ? header : null),
  }
  const anchor = findMountAnchor(expandedDoc)
  assert.ok(anchor !== null)
  assert.equal(anchor.regionArea, regionArea)
  assert.equal(anchor.workspacesSlot, workspacesSlot)

  // Collapsed 56px rail: no [data-sidebar-scrollport] ancestor
  const collapsedSlot = {
    id: 'wsSlot',
    parentElement: regionArea,
    closest: () => null,
  }
  const collapsedHeader = {
    closest: (sel) => (sel === '[data-slot="sidebar.workspaces"]' ? collapsedSlot : null),
  }
  const collapsedDoc = {
    querySelector: (sel) => (sel === '[data-sidebar-workspace-header]' ? collapsedHeader : null),
  }
  assert.equal(findMountAnchor(collapsedDoc), null)

  // DS Bot mode: no [data-sidebar-workspace-header]
  const botDoc = { querySelector: () => null }
  assert.equal(findMountAnchor(botDoc), null)
})

test('isOnlySelfMutation ignores plugin-owned mount mutations', () => {
  const { module } = loadClient()
  const { isOnlySelfMutation } = module.__test__
  const mountEl = {
    contains: (node) => node === mountEl || node === childEl,
  }
  const childEl = {}
  const otherEl = {}

  assert.equal(isOnlySelfMutation([{ type: 'childList', target: mountEl, addedNodes: [childEl], removedNodes: [] }], mountEl), true)
  assert.equal(isOnlySelfMutation([{ type: 'childList', target: otherEl, addedNodes: [mountEl], removedNodes: [] }], mountEl), true)
  assert.equal(isOnlySelfMutation([{ type: 'childList', target: otherEl, addedNodes: [childEl], removedNodes: [] }], mountEl), false)
  assert.equal(isOnlySelfMutation([{ type: 'attributes', target: otherEl }], mountEl), false)
})
