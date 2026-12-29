// dsh-recent-sessions — Client half.
//
// Inserts a cross-workspace "最近会话" section directly above the native
// "工作区" header in DSH's left sidebar.
//
// Architecture:
//   - Registers a renderless bridge into `shell.overlay` (list/root), which
//     receives DSH's root standard hooks (`useSessions`, `useWorkspaces`,
//     `useSessionStatus`, `usePanelInfo`, `useContextMenu`) and crash isolation.
//   - Portals the section into a `<div data-dsh-recent-sessions="mount">`
//     inserted directly before `[data-slot="sidebar.workspaces"]` inside
//     `.regionArea`, preserving `.scrollArea`'s 4-row grid and native
//     wheel-scroll hand-off.
//   - Automatically detaches while the sidebar is collapsed to the 56px rail
//     (no `[data-sidebar-scrollport]`) or when DS Bot mode replaces the
//     workspace browser (no `[data-sidebar-workspace-header]`).
//   - Never calls `sessions.retain()`; clicking a row navigates directly via
//     `ctx.uiWorkspace.openSession(sessionId)`.
window.__ModuleLoader__.load({
  id: 'dsh-recent-sessions',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const {
      useState,
      useEffect,
      useLayoutEffect,
      useCallback,
      useMemo,
      useRef,
    } = React

    const PLUGIN_ID = 'dsh-recent-sessions'
    const OVERLAY_ID = 'recent-sessions'
    const MOUNT_ATTR = 'data-dsh-recent-sessions'
    const MOUNT_VALUE = 'mount'
    const STYLE_VALUE = 'style'
    const POPOVER_ATTR = 'data-drs-popover'
    const PREFS_KEY = 'dsh-recent-sessions:prefs:v1'
    const LIMIT_OPTIONS = [5, 8, 12]
    const SORT_OPTIONS = [
      ['active-first', '活跃优先'],
      ['updated', '仅按时间'],
    ]
    const DENSITY_OPTIONS = [
      ['compact', '紧凑单行'],
      ['two-line', '双行含工作区'],
    ]
    const DEFAULT_PREFS = Object.freeze({
      collapsed: false,
      limit: 5,
      sortMode: 'active-first',
      density: 'compact',
    })
    const EXPAND_STEP = 5
    const TICK_MS = 60 * 1000
    const UNGROUPED_LABEL = '未分组'
    const DEFAULT_WORKSPACE_LABEL = '默认工作区'

    // ----------------------------------------------------------- preferences

    function normalizePrefs(raw) {
      const src = raw && typeof raw === 'object' ? raw : {}
      const limit = LIMIT_OPTIONS.includes(src.limit) ? src.limit : DEFAULT_PREFS.limit
      const sortMode = src.sortMode === 'updated' ? 'updated' : 'active-first'
      const density = src.density === 'two-line' ? 'two-line' : 'compact'
      const collapsed = src.collapsed === true
      return { collapsed, limit, sortMode, density }
    }

    function readPrefs() {
      try {
        if (typeof localStorage === 'undefined') return { ...DEFAULT_PREFS }
        const text = localStorage.getItem(PREFS_KEY)
        if (!text) return { ...DEFAULT_PREFS }
        return normalizePrefs(JSON.parse(text))
      } catch {
        return { ...DEFAULT_PREFS }
      }
    }

    function writePrefs(prefs) {
      try {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(PREFS_KEY, JSON.stringify(normalizePrefs(prefs)))
      } catch {
        // Persisting UI preferences is best effort.
      }
    }

    // ------------------------------------------------------------- path / ws

    function basenameOfPath(input) {
      if (typeof input !== 'string') return ''
      const trimmed = input.trim()
      if (trimmed === '') return ''
      const normalized = trimmed.replaceAll('\\', '/').replace(/\/+$/, '')
      if (normalized === '') return trimmed
      const slash = normalized.lastIndexOf('/')
      const base = slash === -1 ? normalized : normalized.slice(slash + 1)
      return base !== '' ? base : trimmed
    }

    function buildWorkspaceIndex(workspacesSnapshot) {
      const index = new Map()
      const items = workspacesSnapshot && Array.isArray(workspacesSnapshot.items)
        ? workspacesSnapshot.items
        : []
      const environments = workspacesSnapshot && Array.isArray(workspacesSnapshot.environments)
        ? workspacesSnapshot.environments
        : []
      for (const ws of items) {
        if (!ws || typeof ws !== 'object') continue
        const rawTitle = typeof ws.title === 'string' ? ws.title.trim() : ''
        let wsPath = typeof ws.path === 'string' ? ws.path.trim() : ''
        if (wsPath === '' && typeof ws.defaultEnvironmentId === 'string' && ws.defaultEnvironmentId !== '') {
          const env = environments.find((entry) => entry && entry.environmentId === ws.defaultEnvironmentId)
          const firstDir = env && Array.isArray(env.resources)
            ? env.resources.find((resource) => resource && typeof resource.path === 'string' && resource.path.trim() !== '')
            : null
          if (firstDir !== null) wsPath = firstDir.path.trim()
        }
        const label = rawTitle !== '' ? rawTitle : (basenameOfPath(wsPath) || DEFAULT_WORKSPACE_LABEL)
        const info = {
          workspaceId: typeof ws.workspaceId === 'string' ? ws.workspaceId : null,
          label,
          path: wsPath,
        }
        if (Array.isArray(ws.sessionIds)) {
          for (const sessionId of ws.sessionIds) {
            if (typeof sessionId === 'string' && sessionId !== '' && !index.has(sessionId)) {
              index.set(sessionId, info)
            }
          }
        }
      }
      return index
    }

    function workspaceMetaFor(summary, wsIndex) {
      if (summary && typeof summary.id === 'string' && wsIndex instanceof Map) {
        const hit = wsIndex.get(summary.id)
        if (hit) return hit
      }
      const cwd = summary && typeof summary.cwd === 'string' ? summary.cwd.trim() : ''
      return {
        workspaceId: null,
        label: basenameOfPath(cwd) || UNGROUPED_LABEL,
        path: cwd,
      }
    }

    // --------------------------------------------------------- session model

    function visiblePendingKind(kind) {
      if (kind === 'approval' || kind === 'plan-review' || kind === 'question') return kind
      return undefined
    }

    function pendingCompactLabel(kind) {
      switch (kind) {
        case 'approval': return '审批'
        case 'plan-review': return '确认'
        case 'question': return '提问'
        default: return ''
      }
    }

    function pendingLongLabel(kind) {
      switch (kind) {
        case 'approval': return '等待审批'
        case 'plan-review': return '等待计划确认'
        case 'question': return '等待回答'
        default: return ''
      }
    }

    function statusLongLabel(row) {
      if (row.pendingInteraction) return pendingLongLabel(row.pendingInteraction)
      if (row.running) return '运行中'
      if (row.runningSubagentCount > 0) return `${row.runningSubagentCount} 个子代理运行中`
      if (row.completed) return row.failed ? '执行失败（未读）' : '已完成（未读）'
      return ''
    }

    function currentRowSessionId(list) {
      const byId = list && list.byId && typeof list.byId === 'object' ? list.byId : null
      if (!byId) return undefined
      const values = Object.values(byId)
      let session = values.find((row) => row && row.retainedBy && (row.retainedBy.mainView ?? 0) > 0)
      const seen = new Set()
      while (
        session
        && (session.origin === 'subagent' || session.origin === 'side')
        && typeof session.parentId === 'string'
        && session.parentId !== ''
        && !seen.has(session.id)
      ) {
        seen.add(session.id)
        const parent = byId[session.parentId]
        if (!parent) break
        session = parent
      }
      return session ? session.id : undefined
    }

    function runningChildCount(list, parentId, statuses) {
      const catalog = list
        && list.projectionsBySession
        && list.projectionsBySession[parentId]
        && list.projectionsBySession[parentId].values
        ? list.projectionsBySession[parentId].values.subagentCatalog
        : null
      if (!Array.isArray(catalog) || catalog.length === 0) return 0
      const hasStatusMap = statuses && typeof statuses.get === 'function'
      const byId = list && list.byId && typeof list.byId === 'object' ? list.byId : {}
      let count = 0
      for (const child of catalog) {
        if (!child || typeof child.id !== 'string') continue
        const status = hasStatusMap ? statuses.get(child.id) : undefined
        const summary = byId[child.id]
        const running = status && typeof status.running === 'boolean'
          ? status.running
          : (summary ? summary.running === true : false)
        if (running) count += 1
      }
      return count
    }

    function deriveRecentSessions(list, workspaces, statuses, options) {
      const byId = list && list.byId && typeof list.byId === 'object' ? list.byId : null
      const ids = list && Array.isArray(list.ids) ? list.ids : []
      if (!byId || ids.length === 0) return []
      const archived = new Set(
        workspaces && Array.isArray(workspaces.archivedSessionIds) ? workspaces.archivedSessionIds : [],
      )
      const wsIndex = buildWorkspaceIndex(workspaces)
      const hasStatusMap = statuses && typeof statuses.get === 'function'
      const sortMode = options && options.sortMode === 'updated' ? 'updated' : 'active-first'

      const items = []
      const seen = new Set()
      for (const id of ids) {
        if (typeof id !== 'string' || id === '' || seen.has(id)) continue
        seen.add(id)
        const summary = byId[id]
        if (!summary || typeof summary !== 'object') continue
        if (summary.blank === true) continue
        if (archived.has(id)) continue
        if (summary.origin === 'subagent' || summary.origin === 'side') continue

        const status = hasStatusMap ? statuses.get(id) : undefined
        const pendingInteraction = visiblePendingKind(
          status && status.pendingInteraction ? status.pendingInteraction.kind : undefined,
        )
        const running = (status && typeof status.running === 'boolean' ? status.running : summary.running) === true
        const runningSubagentCount = runningChildCount(list, id, statuses)
        const completed = status ? status.completionUnread === true : false
        const failed = status ? status.completionFailed === true : false

        const activityTier = pendingInteraction !== undefined
          ? 0
          : (running || runningSubagentCount > 0 ? 1 : 2)
        const statusState = pendingInteraction !== undefined
          ? 'warning'
          : (running || runningSubagentCount > 0
              ? 'ongoing'
              : (completed ? (failed ? 'error' : 'done') : 'idle'))

        const rawTitle = typeof summary.title === 'string' ? summary.title.trim() : ''
        const displayTitle = typeof summary.displayTitle === 'string' ? summary.displayTitle.trim() : ''
        const title = rawTitle !== '' ? rawTitle : (displayTitle !== '' ? displayTitle : id)
        const updatedAt = typeof summary.updatedAt === 'number' && Number.isFinite(summary.updatedAt)
          ? summary.updatedAt
          : 0
        const ws = workspaceMetaFor(summary, wsIndex)

        items.push({
          id,
          title,
          updatedAt,
          pendingInteraction,
          running,
          runningSubagentCount,
          completed,
          failed,
          activityTier,
          statusState,
          workspaceId: ws.workspaceId,
          workspaceLabel: ws.label,
          workspacePath: ws.path,
        })
      }

      items.sort((a, b) => {
        if (sortMode !== 'updated') {
          const tierDelta = a.activityTier - b.activityTier
          if (tierDelta !== 0) return tierDelta
        }
        if (a.updatedAt !== b.updatedAt) return b.updatedAt - a.updatedAt
        if (a.id < b.id) return -1
        if (a.id > b.id) return 1
        return 0
      })

      return items
    }

    // --------------------------------------------------------- time helpers

    function pad2(value) {
      return value < 10 ? '0' + value : String(value)
    }

    function formatRelativeTime(ms, now = Date.now()) {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return ''
      const diff = Math.max(0, now - ms)
      if (diff < 60 * 1000) return '刚刚'
      const minutes = Math.floor(diff / (60 * 1000))
      if (minutes < 60) return `${minutes}m`
      const hours = Math.floor(minutes / 60)
      if (hours < 24) return `${hours}h`
      const days = Math.floor(hours / 24)
      if (days < 7) return `${days}d`
      const date = new Date(ms)
      const current = new Date(now)
      if (date.getFullYear() === current.getFullYear()) {
        return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
      }
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
    }

    function formatFullDateTime(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return ''
      const d = new Date(ms)
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
    }

    // ---------------------------------------------------------- mount anchor

    function findMountAnchor(doc) {
      if (!doc || typeof doc.querySelector !== 'function') return null
      const header = doc.querySelector('[data-sidebar-workspace-header]')
      if (!header || typeof header.closest !== 'function') return null
      const workspacesSlot = header.closest('[data-slot="sidebar.workspaces"]')
      if (!workspacesSlot || typeof workspacesSlot.closest !== 'function') return null
      const scrollport = workspacesSlot.closest('[data-sidebar-scrollport]')
      if (!scrollport) return null
      const regionArea = workspacesSlot.parentElement
      if (!regionArea) return null
      return { regionArea, workspacesSlot }
    }

    function isInsideMount(node, mountEl) {
      if (!node || !mountEl) return false
      if (node === mountEl) return true
      return typeof mountEl.contains === 'function' && mountEl.contains(node)
    }

    function isOnlySelfMutation(mutations, mountEl) {
      if (!Array.isArray(mutations) || mutations.length === 0) return false
      for (const m of mutations) {
        if (!m) continue
        if (isInsideMount(m.target, mountEl)) continue
        if (m.type === 'childList') {
          const added = m.addedNodes ? Array.from(m.addedNodes) : []
          const removed = m.removedNodes ? Array.from(m.removedNodes) : []
          const nodes = added.concat(removed)
          if (nodes.length > 0 && nodes.every((n) => n === mountEl)) continue
        }
        return false
      }
      return true
    }

    // ----------------------------------------------------------------- icons

    function glyph(paths) {
      return function Glyph(props) {
        const size = props && typeof props.size === 'number' ? props.size : 14
        const extra = props && typeof props.className === 'string' && props.className !== '' ? ' ' + props.className : ''
        return h('svg', {
          className: 'drs-icon' + extra,
          width: size,
          height: size,
          viewBox: '0 0 20 20',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          focusable: false,
        }, paths.map((d, index) => h('path', { key: index, d })))
      }
    }

    const IconChevron = glyph(['M6 8l4 4 4-4'])
    const IconSettings = glyph([
      'M10 12.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z',
      'M10 3.2v1.6M10 15.2v1.6M3.2 10h1.6M15.2 10h1.6',
      'M5.2 5.2l1.1 1.1M13.7 13.7l1.1 1.1M14.8 5.2l-1.1 1.1M6.3 13.7l-1.1 1.1',
    ])
    const IconFolder = glyph(['M3.2 6.2h4.6l1.5 1.8h7.5v7.4H3.2z'])
    const IconCheck = glyph(['M4.5 10.5l3.6 3.6 7.4-8'])

    // -------------------------------------------------------- error boundary

    function safe(label, Component) {
      if (typeof React.Component !== 'function') return Component
      class Guard extends React.Component {
        constructor(props) {
          super(props)
          this.state = { error: null }
        }
        static getDerivedStateFromError(error) {
          return { error }
        }
        componentDidCatch(error) {
          try {
            console.error(`[${PLUGIN_ID}] ${label} crashed:`, error)
          } catch {
            // Ignore console errors.
          }
        }
        render() {
          if (this.state.error !== null) return null
          return h(Component, this.props)
        }
      }
      return Guard
    }

    // ------------------------------------------------------------ components

    function StatusIndicator({ state }) {
      if (state === 'ongoing') {
        return h('span', { className: 'drs-status-cell', 'aria-hidden': true },
          h('span', { className: 'drs-spinner' }))
      }
      if (state === 'warning' || state === 'done' || state === 'error') {
        return h('span', { className: 'drs-status-cell', 'aria-hidden': true },
          h('span', { className: 'drs-dot drs-dot-' + state }))
      }
      return h('span', { className: 'drs-status-cell', 'aria-hidden': true })
    }

    function SettingsPopover({ anchorRef, prefs, onUpdate, onClose }) {
      const popRef = useRef(null)
      const [pos, setPos] = useState(null)

      useLayoutEffect(() => {
        const update = () => {
          const anchor = anchorRef.current
          if (!anchor || typeof anchor.getBoundingClientRect !== 'function') return
          const rect = anchor.getBoundingClientRect()
          const pop = popRef.current
          const width = pop && pop.offsetWidth ? pop.offsetWidth : 188
          const height = pop && pop.offsetHeight ? pop.offsetHeight : 230
          const viewW = window.innerWidth || 1280
          const viewH = window.innerHeight || 800
          let left = rect.right - width
          if (left < 8) left = 8
          if (left + width > viewW - 8) left = Math.max(8, viewW - width - 8)
          let top = rect.bottom + 4
          if (top + height > viewH - 8 && rect.top - height - 4 >= 8) {
            top = rect.top - height - 4
          }
          setPos({ left: Math.round(left), top: Math.round(top) })
        }
        update()
        const onScroll = (event) => {
          const pop = popRef.current
          if (pop && event && event.target && pop.contains(event.target)) return
          onClose()
        }
        window.addEventListener('resize', update)
        document.addEventListener('scroll', onScroll, true)
        return () => {
          window.removeEventListener('resize', update)
          document.removeEventListener('scroll', onScroll, true)
        }
      }, [anchorRef, onClose])

      useEffect(() => {
        const onPointerDown = (event) => {
          const target = event.target
          if (popRef.current && popRef.current.contains(target)) return
          if (anchorRef.current && anchorRef.current.contains(target)) return
          onClose()
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          }
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        window.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          window.removeEventListener('keydown', onKeyDown, true)
        }
      }, [anchorRef, onClose])

      const style = pos
        ? { left: pos.left + 'px', top: pos.top + 'px', visibility: 'visible' }
        : { left: '-9999px', top: '-9999px', visibility: 'hidden' }

      const menuItem = (key, label, active, onClick) => h('button', {
        key,
        type: 'button',
        role: 'menuitemradio',
        'aria-checked': active,
        className: 'drs-pop-item' + (active ? ' drs-pop-item-active' : ''),
        onClick,
      }, [
        h('span', { key: 'label', className: 'drs-pop-label' }, label),
        active ? h(IconCheck, { key: 'check', size: 13 }) : null,
      ])

      const popover = h('div', {
        ref: popRef,
        className: 'drs-popover',
        role: 'dialog',
        'aria-label': '最近会话显示设置',
        [POPOVER_ATTR]: 'true',
        style,
      }, [
        h('div', { key: 'sort-title', className: 'drs-pop-group-label' }, '排序方式'),
        ...SORT_OPTIONS.map(([value, label]) => menuItem(
          'sort-' + value,
          label,
          prefs.sortMode === value,
          () => onUpdate({ sortMode: value }),
        )),
        h('div', { key: 'sep-1', className: 'drs-pop-sep' }),
        h('div', { key: 'density-title', className: 'drs-pop-group-label' }, '行样式'),
        ...DENSITY_OPTIONS.map(([value, label]) => menuItem(
          'density-' + value,
          label,
          prefs.density === value,
          () => onUpdate({ density: value }),
        )),
        h('div', { key: 'sep-2', className: 'drs-pop-sep' }),
        h('div', { key: 'limit-title', className: 'drs-pop-group-label' }, '默认显示条数'),
        h('div', { key: 'limits', className: 'drs-pop-limits' },
          LIMIT_OPTIONS.map((count) => h('button', {
            key: count,
            type: 'button',
            role: 'menuitemradio',
            'aria-checked': prefs.limit === count,
            className: 'drs-pop-limit-btn' + (prefs.limit === count ? ' drs-pop-limit-btn-active' : ''),
            onClick: () => onUpdate({ limit: count }),
          }, `${count} 条`))),
      ])

      if (typeof document !== 'undefined' && document.body && typeof ReactDOM.createPortal === 'function') {
        return ReactDOM.createPortal(popover, document.body)
      }
      return popover
    }

    function RecentSessionRow({ row, selected, density, now, contextMenu, onOpen }) {
      const statusText = statusLongLabel(row)
      const fullTime = formatFullDateTime(row.updatedAt)
      const tooltipParts = [
        row.title,
        `工作区：${row.workspaceLabel}${row.workspacePath ? ` (${row.workspacePath})` : ''}`,
        fullTime,
        statusText,
      ].filter((part) => part !== '')
      const pendingText = row.pendingInteraction ? pendingCompactLabel(row.pendingInteraction) : ''
      const timeText = formatRelativeTime(row.updatedAt, now)
      const trailingText = pendingText !== '' ? pendingText : timeText

      const handleActivate = () => {
        onOpen(row.id)
      }
      const handleKeyDown = (event) => {
        if (event.target !== event.currentTarget) return
        if (event.key !== 'Enter' && event.key !== ' ') return
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        event.preventDefault()
        handleActivate()
      }
      const triggerProps = contextMenu && typeof contextMenu.getTriggerProps === 'function'
        ? contextMenu.getTriggerProps(
            { kind: 'session', value: { sessionId: row.id, displayTitle: row.title } },
            { onKeyDown: handleKeyDown },
          )
        : { onKeyDown: handleKeyDown, tabIndex: 0 }

      const isTwoLine = density === 'two-line'
      const className = 'drs-row'
        + (isTwoLine ? ' drs-row-two-line' : ' drs-row-compact')
        + (selected ? ' drs-row-selected' : '')

      const rowProps = {
        ...triggerProps,
        className,
        role: 'option',
        'aria-selected': selected,
        'aria-current': selected ? 'page' : undefined,
        'data-drs-session-id': row.id,
        title: tooltipParts.join('\n'),
        onClick: handleActivate,
      }

      if (isTwoLine) {
        return h('div', rowProps, [
          h('div', { key: 'main', className: 'drs-row-main' }, [
            h(StatusIndicator, { key: 'dot', state: row.statusState }),
            h('span', { key: 'title', className: 'drs-row-title' }, row.title),
            trailingText !== ''
              ? h('span', {
                  key: 'trailing',
                  className: 'drs-row-time' + (pendingText !== '' ? ' drs-row-time-pending' : ''),
                }, trailingText)
              : null,
          ]),
          h('div', { key: 'sub', className: 'drs-row-sub' }, [
            h(IconFolder, { key: 'icon', size: 11, className: 'drs-ws-icon' }),
            h('span', { key: 'ws', className: 'drs-ws-text' }, row.workspaceLabel),
          ]),
        ])
      }

      return h('div', rowProps, [
        h(StatusIndicator, { key: 'dot', state: row.statusState }),
        h('span', { key: 'title', className: 'drs-row-title' }, row.title),
        h('span', { key: 'ws', className: 'drs-ws-pill' }, row.workspaceLabel),
        trailingText !== ''
          ? h('span', {
              key: 'trailing',
              className: 'drs-row-time' + (pendingText !== '' ? ' drs-row-time-pending' : ''),
            }, trailingText)
          : null,
      ])
    }

    function RecentSessionsSection({
      useSessions,
      useWorkspaces,
      useSessionStatus,
      usePanelInfo,
      useContextMenu,
      openSession,
    }) {
      const list = useSessions((s) => s)
      const workspaces = useWorkspaces((s) => s)
      const statuses = useSessionStatus((s) => s)
      const panelActive = usePanelInfo((info) => info.activePanelId !== null)
      const contextMenu = typeof useContextMenu === 'function' ? useContextMenu() : null

      const [prefs, setPrefs] = useState(readPrefs)
      const [extraShown, setExtraShown] = useState(0)
      const [menuOpen, setMenuOpen] = useState(false)
      const [now, setNow] = useState(() => Date.now())
      const settingsBtnRef = useRef(null)

      useEffect(() => {
        if (typeof setInterval !== 'function') return undefined
        const timer = setInterval(() => {
          if (typeof document !== 'undefined' && document.hidden === true) return
          setNow(Date.now())
        }, TICK_MS)
        if (timer && typeof timer.unref === 'function') timer.unref()
        return () => {
          clearInterval(timer)
        }
      }, [])

      const updatePrefs = useCallback((patch) => {
        setPrefs((prev) => {
          const next = normalizePrefs({ ...prev, ...patch })
          writePrefs(next)
          if (patch.limit !== undefined && patch.limit !== prev.limit) {
            setExtraShown(0)
          }
          return next
        })
      }, [])

      const closeMenu = useCallback(() => {
        setMenuOpen(false)
      }, [])

      const archivedIds = workspaces && Array.isArray(workspaces.archivedSessionIds)
        ? workspaces.archivedSessionIds
        : []
      const archivedRef = useRef(archivedIds)
      archivedRef.current = archivedIds

      const items = useMemo(
        () => deriveRecentSessions(list, workspaces, statuses, { sortMode: prefs.sortMode }),
        [list, workspaces, statuses, prefs.sortMode],
      )

      const currentId = useMemo(
        () => (panelActive ? undefined : currentRowSessionId(list)),
        [panelActive, list],
      )

      const handleOpen = useCallback((sessionId) => {
        if (archivedRef.current.includes(sessionId)) return
        openSession(sessionId)
      }, [openSession])

      if (!list || list.phase !== 'ready' || items.length === 0) return null

      const pendingCount = items.reduce((n, item) => n + (item.pendingInteraction !== undefined ? 1 : 0), 0)
      const runningCount = items.reduce(
        (n, item) => n + (item.pendingInteraction === undefined && (item.running || item.runningSubagentCount > 0) ? 1 : 0),
        0,
      )
      const activeCount = pendingCount + runningCount
      const activeTooltipParts = []
      if (pendingCount > 0) activeTooltipParts.push(`${pendingCount} 个待交互`)
      if (runningCount > 0) activeTooltipParts.push(`${runningCount} 个运行中`)

      const shownCount = Math.min(items.length, prefs.limit + extraShown)
      const visibleItems = items.slice(0, shownCount)
      const remaining = items.length - shownCount
      const hasOverflow = !prefs.collapsed && items.length > prefs.limit

      return h('section', { className: 'drs-section', 'aria-label': '最近会话' }, [
        h('div', { key: 'header', className: 'drs-header' }, [
          h('button', {
            key: 'toggle',
            type: 'button',
            className: 'drs-header-toggle',
            'aria-expanded': !prefs.collapsed,
            title: prefs.collapsed ? '展开最近会话' : '收起最近会话',
            onClick: () => updatePrefs({ collapsed: !prefs.collapsed }),
          }, [
            h(IconChevron, {
              key: 'chev',
              size: 13,
              className: 'drs-header-chevron' + (prefs.collapsed ? ' drs-header-chevron-closed' : ''),
            }),
            h('span', { key: 'label', className: 'drs-header-label' }, '最近会话'),
            activeCount > 0
              ? h('span', {
                  key: 'badge',
                  className: 'drs-active-badge' + (pendingCount > 0 ? ' drs-active-badge-warn' : ''),
                  title: activeTooltipParts.join('，'),
                  'aria-label': activeTooltipParts.join('，'),
                }, [
                  h('span', { key: 'bdot', className: 'drs-active-badge-dot', 'aria-hidden': true }),
                  String(activeCount),
                ])
              : null,
          ]),
          h('button', {
            key: 'settings',
            ref: settingsBtnRef,
            type: 'button',
            className: 'drs-settings-btn' + (menuOpen ? ' drs-settings-btn-open' : ''),
            title: '最近会话显示设置',
            'aria-label': '最近会话显示设置',
            'aria-haspopup': 'dialog',
            'aria-expanded': menuOpen,
            onClick: (event) => {
              event.stopPropagation()
              setMenuOpen((prev) => !prev)
            },
          }, h(IconSettings, { size: 13 })),
        ]),
        !prefs.collapsed
          ? h('div', { key: 'list', className: 'drs-list', role: 'listbox', 'aria-label': '最近会话' },
              visibleItems.map((row) => h(RecentSessionRow, {
                key: row.id,
                row,
                selected: row.id === currentId,
                density: prefs.density,
                now,
                contextMenu,
                onOpen: handleOpen,
              })))
          : null,
        hasOverflow
          ? h('button', {
              key: 'more',
              type: 'button',
              className: 'drs-overflow-btn',
              onClick: () => {
                if (remaining > 0) setExtraShown((prev) => prev + EXPAND_STEP)
                else setExtraShown(0)
              },
            }, remaining > 0 ? `展开更多 (${remaining})` : '收起')
          : null,
        menuOpen
          ? h(SettingsPopover, {
              key: 'popover',
              anchorRef: settingsBtnRef,
              prefs,
              onUpdate: updatePrefs,
              onClose: closeMenu,
            })
          : null,
      ])
    }

    // --------------------------------------------------------- portal bridge

    function createPortalBridge(ctx, openSession) {
      return function PortalBridge(props) {
        const [mountNode, setMountNode] = useState(null)

        useEffect(() => {
          if (typeof document === 'undefined') return undefined
          const mountEl = document.createElement('div')
          mountEl.setAttribute(MOUNT_ATTR, MOUNT_VALUE)
          mountEl.className = 'drs-mount'

          let frame = 0
          let disposed = false

          const detach = () => {
            if (mountEl.parentElement) {
              try {
                mountEl.parentElement.removeChild(mountEl)
              } catch {
                // Already detached.
              }
            }
            setMountNode((prev) => (prev === null ? prev : null))
          }

          const sync = () => {
            if (disposed) return
            const anchor = findMountAnchor(document)
            if (!anchor) {
              detach()
              return
            }
            if (mountEl.parentElement !== anchor.regionArea || mountEl.nextSibling !== anchor.workspacesSlot) {
              try {
                anchor.regionArea.insertBefore(mountEl, anchor.workspacesSlot)
              } catch {
                detach()
                return
              }
            }
            setMountNode((prev) => (prev === mountEl ? prev : mountEl))
          }

          const scheduleSync = () => {
            if (disposed || frame !== 0) return
            if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
              frame = window.requestAnimationFrame(() => {
                frame = 0
                sync()
              })
            } else {
              sync()
            }
          }

          sync()

          let observer = null
          if (typeof MutationObserver === 'function' && document.body) {
            observer = new MutationObserver((mutations) => {
              if (isOnlySelfMutation(mutations, mountEl)) return
              scheduleSync()
            })
            observer.observe(document.body, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: [
                'data-sidebar-scrollport',
                'data-sidebar-workspace-header',
                'data-sidebar-collapsed',
              ],
            })
          }

          let unsubscribeSlot = null
          try {
            if (ctx && ctx.slots && typeof ctx.slots.subscribe === 'function') {
              unsubscribeSlot = ctx.slots.subscribe('sidebar.workspaces', scheduleSync)
            }
          } catch {
            // Slot subscription is optional fallback.
          }

          return () => {
            disposed = true
            if (frame !== 0 && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
              window.cancelAnimationFrame(frame)
              frame = 0
            }
            if (observer) {
              observer.disconnect()
              observer = null
            }
            if (typeof unsubscribeSlot === 'function') {
              try {
                unsubscribeSlot()
              } catch {
                // Ignore.
              }
            }
            if (mountEl.parentElement) {
              try {
                mountEl.parentElement.removeChild(mountEl)
              } catch {
                // Already detached.
              }
            }
          }
        }, [])

        if (!mountNode) return null
        if (typeof ReactDOM.createPortal !== 'function') return null

        return ReactDOM.createPortal(
          h(RecentSessionsSection, {
            useSessions: props.useSessions,
            useWorkspaces: props.useWorkspaces,
            useSessionStatus: props.useSessionStatus,
            usePanelInfo: props.usePanelInfo,
            useContextMenu: props.useContextMenu,
            openSession,
          }),
          mountNode,
        )
      }
    }

    // ---------------------------------------------------------------- styles

    const CSS_TEXT = `
    .drs-mount {
      flex: none;
      container-type: inline-size;
      box-sizing: border-box;
      min-width: 0;
    }
    .drs-mount:empty {
      display: none;
    }
    .drs-section {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      padding-bottom: 6px;
      margin-bottom: 4px;
      border-bottom: 0.5px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.18));
      box-sizing: border-box;
    }
    .drs-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      height: 32px;
      padding-left: var(--dsh-sidebar-row-padding, 10px);
      padding-right: 1px;
      box-sizing: border-box;
      color: var(--dsw-alias-label-tertiary, #81858c);
    }
    .drs-header-toggle {
      flex: 1 1 auto;
      min-width: 0;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 26px;
      padding: 0 4px 0 0;
      border: none;
      border-radius: var(--dsw-radius-sm, 6px);
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 13px;
      line-height: 18px;
      text-align: left;
      cursor: pointer;
    }
    @media (hover: hover) {
      .drs-header-toggle:hover {
        color: var(--dsw-alias-label-primary, #1f2329);
      }
    }
    .drs-header-toggle:focus-visible {
      outline: var(--dsw-focus-ring-width, 1.5px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
      outline-offset: -2px;
    }
    .drs-header-chevron {
      flex: none;
      color: var(--dsw-alias-label-caption, #adb2b8);
      transition: transform 140ms ease;
    }
    .drs-header-chevron-closed {
      transform: rotate(-90deg);
    }
    .drs-header-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .drs-active-badge {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 16px;
      padding: 0 5px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 500;
      line-height: 16px;
      font-variant-numeric: tabular-nums;
      color: var(--dsw-alias-state-business-primary, #4d6bfe);
      background: rgba(77, 107, 254, 0.12);
      background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 12%, transparent);
    }
    .drs-active-badge-dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: currentColor;
      flex: none;
    }
    .drs-active-badge-warn {
      color: var(--dsw-alias-state-warn-primary, #d29922);
      background: rgba(210, 153, 34, 0.14);
      background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d29922) 14%, transparent);
    }
    .drs-settings-btn {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      padding: 0;
      border: none;
      border-radius: var(--dsw-radius-sm, 6px);
      background: transparent;
      color: var(--dsw-alias-label-secondary, #6b7280);
      cursor: pointer;
      opacity: 0.7;
      transition: background-color 120ms ease, opacity 120ms ease, color 120ms ease;
    }
    @media (hover: hover) {
      .drs-section:hover .drs-settings-btn,
      .drs-settings-btn-open {
        opacity: 1;
      }
      .drs-settings-btn:hover,
      .drs-settings-btn-open {
        background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12));
        color: var(--dsw-alias-label-primary, #1f2329);
      }
    }
    .drs-settings-btn:focus-visible {
      opacity: 1;
      outline: var(--dsw-focus-ring-width, 1.5px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
      outline-offset: -2px;
    }

    .drs-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .drs-row {
      display: flex;
      border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent;
      border-radius: var(--dsw-radius-md, 10px);
      background-clip: padding-box;
      box-sizing: border-box;
      padding: 0 8px;
      padding-inline-start: calc(var(--dsh-sidebar-row-padding, 10px) - var(--dsh-sidebar-paint-inset, 3px));
      color: var(--dsw-alias-label-primary, #1f2329);
      cursor: pointer;
      -webkit-user-select: none;
      user-select: none;
      outline: none;
    }
    .drs-row-compact {
      height: 32px;
      align-items: center;
      gap: var(--dsh-sidebar-label-gap, 6px);
    }
    .drs-row-two-line {
      flex-direction: column;
      justify-content: center;
      gap: 1px;
      min-height: 42px;
      padding-top: 4px;
      padding-bottom: 4px;
    }
    .drs-row-main {
      display: flex;
      align-items: center;
      gap: var(--dsh-sidebar-label-gap, 6px);
      min-width: 0;
    }
    .drs-row-sub {
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      padding-left: calc(16px + var(--dsh-sidebar-label-gap, 6px));
      color: var(--dsw-alias-label-tertiary, #81858c);
      font-size: 11px;
      line-height: 15px;
    }
    .drs-ws-icon {
      flex: none;
      opacity: 0.85;
    }
    .drs-ws-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    @media (hover: hover) {
      .drs-row:hover {
        background-color: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.1));
      }
    }
    .drs-row-selected {
      background-color: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.14));
    }
    .drs-row:focus-visible {
      outline: var(--dsw-focus-ring-width, 1.5px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
      outline-offset: -2px;
    }
    .drs-status-cell {
      flex: none;
      width: 16px;
      height: 16px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .drs-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      flex: none;
    }
    .drs-dot-warning {
      background: var(--dsw-alias-state-warn-primary, #d29922);
    }
    .drs-dot-done {
      background: var(--dsw-alias-state-success-primary, #3fb950);
    }
    .drs-dot-error {
      background: var(--dsw-alias-state-error-primary, #e5534b);
    }
    .drs-spinner {
      width: 11px;
      height: 11px;
      box-sizing: border-box;
      border-radius: 50%;
      border: 1.5px solid rgba(129, 133, 140, 0.28);
      border-top-color: var(--dsw-alias-label-tertiary, #81858c);
      animation: drs-spin 1s linear infinite;
    }
    .drs-row-title {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 13.5px;
      line-height: 20px;
    }
    .drs-ws-pill {
      flex: 0 1 auto;
      max-width: 72px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 10.5px;
      line-height: 16px;
      padding: 0 5px;
      border-radius: 4px;
      background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.1));
      color: var(--dsw-alias-label-tertiary, #81858c);
    }
    .drs-row-time {
      flex: none;
      font-size: 10px;
      line-height: 16px;
      color: var(--dsw-alias-label-tertiary, #81858c);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .drs-row-time-pending {
      color: var(--dsw-alias-state-warn-primary, #d29922);
      font-weight: 500;
    }
    .drs-overflow-btn {
      align-self: flex-start;
      height: 26px;
      margin: 2px 0 0 calc(var(--dsh-sidebar-row-padding, 10px) + 16px + var(--dsh-sidebar-label-gap, 6px) - var(--dsh-sidebar-paint-inset, 3px));
      padding: 0 6px;
      border: none;
      border-radius: var(--dsw-radius-sm, 6px);
      background: transparent;
      color: var(--dsw-alias-label-tertiary, #81858c);
      font: inherit;
      font-size: 12px;
      line-height: 18px;
      cursor: pointer;
    }
    @media (hover: hover) {
      .drs-overflow-btn:hover {
        color: var(--dsw-alias-label-primary, #1f2329);
        background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.1));
      }
    }
    .drs-overflow-btn:focus-visible {
      outline: var(--dsw-focus-ring-width, 1.5px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #4d6bfe));
      outline-offset: -2px;
    }

    /* popover rendered in document.body to escape scrollport overflow clipping */
    .drs-popover {
      position: fixed;
      z-index: 2147482200;
      width: 188px;
      padding: 6px;
      box-sizing: border-box;
      border-radius: var(--dsw-radius-md, 10px);
      border: 0.5px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.28));
      background: var(--dsw-alias-menu-bg, var(--dsw-alias-bg-layer-1, #ffffff));
      color: var(--dsw-alias-label-primary, #1f2329);
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.18), 0 2px 6px rgba(0, 0, 0, 0.08);
      font-size: 12px;
      line-height: 18px;
    }
    .drs-pop-group-label {
      padding: 4px 8px 2px;
      font-size: 11px;
      color: var(--dsw-alias-label-tertiary, #81858c);
      user-select: none;
    }
    .drs-pop-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      height: 28px;
      padding: 0 8px;
      box-sizing: border-box;
      border: none;
      border-radius: var(--dsw-radius-sm, 6px);
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    @media (hover: hover) {
      .drs-pop-item:hover {
        background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12));
      }
    }
    .drs-pop-item-active {
      color: var(--dsw-alias-state-business-primary, #4d6bfe);
      font-weight: 500;
    }
    .drs-pop-label {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .drs-pop-sep {
      height: 0.5px;
      margin: 5px 6px;
      background: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.2));
    }
    .drs-pop-limits {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 4px;
      padding: 2px 4px 2px;
    }
    .drs-pop-limit-btn {
      height: 26px;
      padding: 0;
      border: 0.5px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.24));
      border-radius: var(--dsw-radius-sm, 6px);
      background: transparent;
      color: var(--dsw-alias-label-secondary, #6b7280);
      font: inherit;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }
    @media (hover: hover) {
      .drs-pop-limit-btn:hover {
        background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12));
        color: var(--dsw-alias-label-primary, #1f2329);
      }
    }
    .drs-pop-limit-btn-active {
      border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
      color: var(--dsw-alias-state-business-primary, #4d6bfe);
      background: rgba(77, 107, 254, 0.1);
      background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 10%, transparent);
      font-weight: 500;
    }

    @container (max-width: 205px) {
      .drs-ws-pill {
        display: none;
      }
    }
    @keyframes drs-spin {
      to { transform: rotate(360deg); }
    }
    @media (prefers-reduced-motion: reduce) {
      .drs-header-chevron,
      .drs-settings-btn,
      .drs-spinner {
        transition: none !important;
        animation: none !important;
      }
    }
    `

    // ----------------------------------------------------------------- apply

    function apply(ctx) {
      try {
        const installStyle = () => {
          const style = document.createElement('style')
          style.setAttribute(MOUNT_ATTR, STYLE_VALUE)
          style.textContent = CSS_TEXT
          document.head.appendChild(style)
          return () => {
            try {
              if (style.parentNode) style.parentNode.removeChild(style)
            } catch {
              // Already removed.
            }
          }
        }
        if (ctx && typeof ctx.effect === 'function') ctx.effect(installStyle, `${PLUGIN_ID}: styles`)
        else installStyle()
      } catch {
        // Styling failure should not crash registration.
      }

      const openSession = (sessionId) => {
        try {
          const uiWorkspace = ctx && typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : null
          if (uiWorkspace && typeof uiWorkspace.openSession === 'function') {
            uiWorkspace.openSession(sessionId)
          }
        } catch (error) {
          try {
            console.error(`[${PLUGIN_ID}] openSession failed:`, error)
          } catch {
            // Ignore.
          }
        }
      }

      const PortalBridge = safe('PortalBridge', createPortalBridge(ctx, openSession))

      try {
        ctx.effect(
          () => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
            name: 'shell.overlay',
            id: OVERLAY_ID,
            order: 40,
          }, PortalBridge)),
          `${PLUGIN_ID}: sidebar mount bridge`,
        )
      } catch (error) {
        try {
          console.error(`[${PLUGIN_ID}] overlay registration failed:`, error)
        } catch {
          // Ignore.
        }
      }
    }

    return {
      inject: ['slots', 'uiWorkspace'],
      apply,
      __test__: {
        PLUGIN_ID,
        OVERLAY_ID,
        PREFS_KEY,
        DEFAULT_PREFS,
        LIMIT_OPTIONS,
        normalizePrefs,
        readPrefs,
        writePrefs,
        basenameOfPath,
        buildWorkspaceIndex,
        workspaceMetaFor,
        visiblePendingKind,
        pendingCompactLabel,
        runningChildCount,
        currentRowSessionId,
        deriveRecentSessions,
        formatRelativeTime,
        formatFullDateTime,
        findMountAnchor,
        isOnlySelfMutation,
      },
    }
  },
})
