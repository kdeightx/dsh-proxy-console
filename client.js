/**
 * dsh-proxy-console — browser half.
 *
 * Registers the sidebar entry (the `sidebar.panellist` row whose id addresses
 * the `main` panel) and the central page that starts, stops, and inspects the
 * loopback proxy the Host half runs. The page also manages the saved proxy
 * profiles: scanning this machine for candidates, selecting the live upstream,
 * editing or deleting one, and showing each profile's reachability badge.
 */
window.__ModuleLoader__.load({
  id: 'dsh-proxy-console',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const API = '/dsh-proxy-console/api'
    const PANEL = 'proxy'
    const POLL_MS = 2000
    const DIRECT = 'direct'

    /** Theme-token palette; every entry falls back to a readable literal. */
    const C = {
      text: 'var(--dsw-alias-label-primary, #1a1a1a)',
      muted: 'var(--dsw-alias-label-secondary, #6b6b6b)',
      border: 'var(--dsw-alias-border-l1, rgba(0,0,0,.08))',
      borderStrong: 'var(--dsw-alias-border-l2, rgba(0,0,0,.18))',
      card: 'var(--dsw-alias-bg-layer-1, #ffffff)',
      sunken: 'var(--dsw-alias-bg-layer-2, #f5f5f7)',
      ok: 'var(--dsw-alias-state-success-primary, #2e9e5b)',
      warn: 'var(--dsw-alias-state-warn-primary, #c47b00)',
      bad: 'var(--dsw-alias-state-error-primary, #d64545)',
      idle: 'var(--dsw-alias-state-idle-primary, #9a9a9a)',
    }

    const S = {
      page: {
        height: '100%',
        minHeight: 0,
        overflowY: 'auto',
        color: C.text,
        boxSizing: 'border-box',
        padding: '28px clamp(20px, 4vw, 44px) 40px',
      },
      inner: { width: '100%', maxWidth: 980, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 },
      header: { display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap', paddingBottom: 4 },
      headerText: { flex: '1 1 300px', minWidth: 0 },
      title: { margin: 0, fontSize: 20, lineHeight: '28px', fontWeight: 600, letterSpacing: '-0.01em' },
      subtitle: { margin: '4px 0 0', fontSize: 13, lineHeight: '20px', color: C.muted },
      headerActions: { display: 'flex', alignItems: 'center', gap: 8, flex: '0 0 auto' },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, alignItems: 'start' },
      card: {
        background: C.card,
        border: '1px solid ' + C.border,
        borderRadius: 14,
        padding: '16px 18px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        minWidth: 0,
        boxSizing: 'border-box',
      },
      cardHead: { display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' },
      cardHeadText: { flex: '1 1 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 },
      cardTitle: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
      cardHint: { margin: 0, fontSize: 12, lineHeight: '18px', color: C.muted },
      cardActions: { display: 'flex', alignItems: 'center', gap: 6, flex: '0 0 auto', flexWrap: 'wrap' },
      field: { display: 'flex', flexDirection: 'column', gap: 6 },
      label: { fontSize: 12, lineHeight: '18px', color: C.muted },
      input: {
        width: '100%',
        boxSizing: 'border-box',
        height: 34,
        padding: '0 10px',
        fontSize: 13,
        fontFamily: 'inherit',
        color: C.text,
        background: C.sunken,
        border: '1px solid ' + C.border,
        borderRadius: 9,
        outline: 'none',
      },
      button: {
        height: 32,
        padding: '0 14px',
        fontSize: 13,
        fontFamily: 'inherit',
        fontWeight: 500,
        color: C.text,
        background: C.sunken,
        border: '1px solid ' + C.border,
        borderRadius: 9,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      buttonSmall: {
        height: 26,
        padding: '0 9px',
        fontSize: 12,
        fontFamily: 'inherit',
        fontWeight: 500,
        color: C.muted,
        background: 'transparent',
        border: '1px solid transparent',
        borderRadius: 7,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      buttonPrimary: {
        height: 32,
        padding: '0 16px',
        fontSize: 13,
        fontFamily: 'inherit',
        fontWeight: 600,
        // The inverse-label chip: the only fill that stays legible in both themes,
        // because it is defined by two tokens that already invert together.
        color: 'var(--dsw-alias-bg-base, #ffffff)',
        background: 'var(--dsw-alias-label-primary, #1a1a1a)',
        border: '1px solid transparent',
        borderRadius: 9,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      buttonDisabled: { opacity: 0.45, cursor: 'default' },
      pill: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        height: 26,
        padding: '0 10px',
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 500,
        border: '1px solid ' + C.border,
        background: C.sunken,
      },
      dot: { width: 7, height: 7, borderRadius: '50%', flex: '0 0 auto' },
      error: {
        display: 'flex',
        gap: 8,
        alignItems: 'flex-start',
        padding: '10px 12px',
        fontSize: 12.5,
        lineHeight: '19px',
        color: C.bad,
        background: 'color-mix(in srgb, ' + C.bad + ' 10%, transparent)',
        border: '1px solid color-mix(in srgb, ' + C.bad + ' 35%, transparent)',
        borderRadius: 10,
        wordBreak: 'break-word',
      },
      metrics: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(84px, 1fr))', gap: 10 },
      metric: { background: C.sunken, borderRadius: 10, padding: '9px 11px', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 },
      metricValue: { fontSize: 15, lineHeight: '22px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
      metricLabel: { fontSize: 11.5, lineHeight: '16px', color: C.muted },
      addressRow: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
      code: {
        flex: '1 1 200px',
        minWidth: 0,
        display: 'block',
        padding: '8px 10px',
        fontSize: 12.5,
        lineHeight: '19px',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        color: C.text,
        background: C.sunken,
        border: '1px solid ' + C.border,
        borderRadius: 9,
        overflowX: 'auto',
        whiteSpace: 'pre',
        userSelect: 'all',
      },
      codeValue: {
        flex: 'none',
        display: 'block',
        padding: '8px 10px',
        fontSize: 12.5,
        lineHeight: '19px',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        color: C.text,
        background: C.sunken,
        border: '1px solid ' + C.border,
        borderRadius: 9,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        userSelect: 'all',
      },
      codeBlock: {
        flex: 'none',
        display: 'block',
        padding: '9px 10px',
        fontSize: 12,
        lineHeight: '19px',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        color: C.muted,
        background: C.sunken,
        border: '1px solid ' + C.border,
        borderRadius: 9,
        overflowX: 'auto',
        whiteSpace: 'pre',
        userSelect: 'all',
      },
      switchRow: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, lineHeight: '20px' },
      switch: { width: 15, height: 15, margin: 0, accentColor: C.text, cursor: 'pointer' },
      list: { display: 'flex', flexDirection: 'column', border: '1px solid ' + C.border, borderRadius: 11, overflow: 'hidden' },
      row: {
        display: 'grid',
        gridTemplateColumns: '22px minmax(0, 1fr) auto auto',
        alignItems: 'center',
        gap: 10,
        padding: '9px 11px',
        borderTop: '1px solid ' + C.border,
        background: 'transparent',
      },
      rowActive: { background: C.sunken },
      rowMain: { display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 },
      rowName: { fontSize: 13, lineHeight: '20px', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      rowUrl: {
        fontSize: 11.5,
        lineHeight: '17px',
        color: C.muted,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      radio: {
        width: 15,
        height: 15,
        borderRadius: '50%',
        border: '1.5px solid ' + C.borderStrong,
        background: 'transparent',
        cursor: 'pointer',
        padding: 0,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
      },
      radioActive: { borderColor: 'var(--dsw-alias-label-primary, #1a1a1a)' },
      radioDot: { width: 7, height: 7, borderRadius: '50%', background: 'var(--dsw-alias-label-primary, #1a1a1a)' },
      badge: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        height: 22,
        padding: '0 8px',
        borderRadius: 999,
        fontSize: 11.5,
        fontWeight: 500,
        whiteSpace: 'nowrap',
        border: '1px solid ' + C.border,
        background: 'transparent',
      },
      rowActions: { display: 'flex', alignItems: 'center', gap: 2, flex: '0 0 auto' },
      editRow: {
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.3fr) auto',
        alignItems: 'center',
        gap: 8,
        padding: '9px 11px',
        borderTop: '1px solid ' + C.border,
        background: C.sunken,
      },
      inputTight: {
        width: '100%',
        boxSizing: 'border-box',
        height: 28,
        padding: '0 8px',
        fontSize: 12.5,
        fontFamily: 'inherit',
        color: C.text,
        background: C.card,
        border: '1px solid ' + C.border,
        borderRadius: 7,
        outline: 'none',
      },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontVariantNumeric: 'tabular-nums' },
      logWrap: { display: 'flex', flexDirection: 'column', gap: 0, border: '1px solid ' + C.border, borderRadius: 10, overflow: 'hidden' },
      logRow: {
        display: 'grid',
        gridTemplateColumns: '64px 74px minmax(0, 1fr) 46px 58px',
        gap: 10,
        alignItems: 'center',
        padding: '7px 11px',
        fontSize: 12,
        lineHeight: '18px',
        borderTop: '1px solid ' + C.border,
      },
      logHead: {
        display: 'grid',
        gridTemplateColumns: '64px 74px minmax(0, 1fr) 46px 58px',
        gap: 10,
        padding: '8px 11px',
        fontSize: 11.5,
        lineHeight: '16px',
        color: C.muted,
        background: C.sunken,
      },
      logCell: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      empty: { padding: '16px 12px', fontSize: 12.5, color: C.muted, textAlign: 'center' },
    }

    /** Call one control endpoint and surface a Host-reported error verbatim. */
    async function request(path, init) {
      const options = { method: init === undefined || init.method === undefined ? 'GET' : init.method }
      if (options.method === 'POST') {
        options.headers = { 'Content-Type': 'application/json' }
        options.body = JSON.stringify(init.body === undefined ? {} : init.body)
      }
      const response = await fetch(API + path, options)
      let payload = null
      try { payload = await response.json() } catch { payload = null }
      if (!response.ok) throw new Error((payload && payload.error) || ('请求失败：HTTP ' + response.status))
      return payload
    }

    function formatBytes(value) {
      const bytes = Number(value) || 0
      if (bytes < 1024) return bytes + ' B'
      if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'
      if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB'
      return (bytes / 1073741824).toFixed(2) + ' GB'
    }

    function formatUptime(ms) {
      const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
      const hours = Math.floor(total / 3600)
      const minutes = Math.floor((total % 3600) / 60)
      const seconds = total % 60
      const pad = value => String(value).padStart(2, '0')
      return hours > 0 ? hours + ':' + pad(minutes) + ':' + pad(seconds) : pad(minutes) + ':' + pad(seconds)
    }

    function formatClock(at) {
      try { return new Date(at).toLocaleTimeString('zh-CN', { hour12: false }) } catch { return '--:--:--' }
    }

    function formatAge(at) {
      const seconds = Math.max(0, Math.round((Date.now() - Number(at)) / 1000))
      if (seconds < 60) return seconds + ' 秒前'
      const minutes = Math.round(seconds / 60)
      return minutes + ' 分钟前'
    }

    function statusColor(code) {
      const value = Number(code)
      if (!Number.isFinite(value) || value === 0) return C.idle
      if (value >= 200 && value < 400) return C.ok
      if (value >= 400 && value < 500) return C.warn
      return C.bad
    }

    /** Sidebar glyph: two opposed arrows inside a rounded frame. */
    function PanelIcon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, style: { display: 'block', flex: 'none' },
      },
        h('rect', { x: 2.5, y: 2.5, width: 19, height: 19, rx: 5.5 }),
        h('path', { d: 'M7.4 9h6.1' }),
        h('path', { d: 'm11.2 6.8 2.3 2.2-2.3 2.2' }),
        h('path', { d: 'M16.6 15h-6.1' }),
        h('path', { d: 'm12.8 12.8-2.3 2.2 2.3 2.2' }),
      )
    }

    function StatePill({ running }) {
      const color = running ? C.ok : C.idle
      return h('span', { style: S.pill },
        h('span', { style: { ...S.dot, background: color } }),
        h('span', { style: { color } }, running ? '运行中' : '已停止'),
      )
    }

    /** Reachability badge: pending, reachable with latency, or failed. */
    function ReachBadge({ probe, unsupported }) {
      if (unsupported === true) {
        return h('span', { style: S.badge, title: '目前只支持 http:// 上游' },
          h('span', { style: { ...S.dot, background: C.warn } }), '仅 http')
      }
      if (probe === undefined) {
        return h('span', { style: S.badge },
          h('span', { style: { ...S.dot, background: C.idle } }), '未检测')
      }
      if (probe.pending === true) {
        return h('span', { style: S.badge, title: '正在建立测试隧道' },
          h('span', { style: { ...S.dot, background: C.idle } }), '检测中')
      }
      if (probe.reachable === true) {
        return h('span', { style: { ...S.badge, color: C.ok, borderColor: 'color-mix(in srgb, ' + C.ok + ' 40%, transparent)' }, title: probe.detail },
          h('span', { style: { ...S.dot, background: C.ok } }), '可连接 · ' + probe.latencyMs + 'ms')
      }
      return h('span', { style: { ...S.badge, color: C.bad, borderColor: 'color-mix(in srgb, ' + C.bad + ' 40%, transparent)' }, title: probe.detail },
        h('span', { style: { ...S.dot, background: C.bad } }), '无法连接')
    }

    function Card({ title, hint, actions, children }) {
      return h('section', { style: S.card },
        h('div', { style: S.cardHead },
          h('div', { style: S.cardHeadText },
            h('h2', { style: S.cardTitle }, title),
            hint === undefined ? null : h('p', { style: S.cardHint }, hint),
          ),
          actions === undefined ? null : h('div', { style: S.cardActions }, actions),
        ),
        children,
      )
    }

    function Metric({ label, value }) {
      return h('div', { style: S.metric },
        h('div', { style: S.metricValue }, value),
        h('div', { style: S.metricLabel }, label),
      )
    }

    function LogTable({ entries }) {
      if (!Array.isArray(entries) || entries.length === 0) {
        return h('div', { style: S.logWrap }, h('div', { style: S.empty }, '还没有经过代理的请求。'))
      }
      return h('div', { style: S.logWrap },
        h('div', { style: S.logHead },
          h('span', null, '时间'),
          h('span', null, '方法'),
          h('span', null, '目标'),
          h('span', null, '状态'),
          h('span', { style: { textAlign: 'right' } }, '耗时'),
        ),
        entries.map((entry, index) => h('div', {
          key: String(entry.at) + '-' + index,
          style: S.logRow,
        },
          h('span', { style: { ...S.logCell, ...S.mono, color: C.muted } }, formatClock(entry.at)),
          h('span', { style: { ...S.logCell, ...S.mono } }, String(entry.method || '')),
          h('span', { style: { ...S.logCell, ...S.mono }, title: String(entry.target || '') }, String(entry.target || '')),
          h('span', { style: { ...S.logCell, ...S.mono, color: statusColor(entry.status) } }, entry.status === undefined ? '—' : String(entry.status)),
          h('span', { style: { ...S.logCell, ...S.mono, textAlign: 'right', color: C.muted } },
            (Number(entry.ms) || 0) < 1 ? '<1ms' : (Number(entry.ms) || 0) + 'ms'),
        )),
      )
    }

    /** One saved profile row (or the direct row), with inline editing. */
    function ProfileRow({
      id, name, url, active, probe, editing, busy, first, armed, onSelect, onStartEdit, onCancelEdit, onSaveEdit, onDelete, canDelete, canEdit,
    }) {
      if (editing !== undefined && editing !== null) {
        return h('div', { style: S.editRow },
          h('input', {
            style: S.inputTight,
            value: editing.name,
            placeholder: '名称',
            autoFocus: true,
            onChange: event => onSaveEdit('change', { name: event.target.value }),
            onKeyDown: event => {
              if (event.key === 'Enter') onSaveEdit('commit')
              if (event.key === 'Escape') onCancelEdit()
            },
          }),
          h('input', {
            style: { ...S.inputTight, ...S.mono },
            value: editing.url,
            placeholder: '127.0.0.1:7890',
            onChange: event => onSaveEdit('change', { url: event.target.value }),
            onKeyDown: event => {
              if (event.key === 'Enter') onSaveEdit('commit')
              if (event.key === 'Escape') onCancelEdit()
            },
          }),
          h('div', { style: S.rowActions },
            h('button', {
              type: 'button',
              style: { ...S.buttonSmall, color: C.text, borderColor: C.border, background: C.card },
              disabled: busy,
              onClick: () => onSaveEdit('commit'),
            }, '保存'),
            h('button', { type: 'button', style: S.buttonSmall, disabled: busy, onClick: onCancelEdit }, '取消'),
          ),
        )
      }
      return h('div', { style: { ...S.row, ...(first ? { borderTop: 'none' } : {}), ...(active ? S.rowActive : {}) } },
        h('button', {
          type: 'button',
          role: 'radio',
          'aria-checked': active,
          'aria-label': '使用 ' + name,
          style: { ...S.radio, ...(active ? S.radioActive : {}) },
          disabled: busy,
          onClick: () => onSelect(id),
        }, active ? h('span', { style: S.radioDot }) : null),
        h('div', { style: S.rowMain },
          h('span', { style: S.rowName, title: name }, name),
          h('span', { style: S.rowUrl, title: url }, url === '' ? '不使用上游，直接出网' : url),
        ),
        h(ReachBadge, { probe }),
        h('div', { style: S.rowActions },
          h('button', { type: 'button', style: S.buttonSmall, disabled: busy || active, onClick: () => onSelect(id) }, active ? '使用中' : '使用'),
          h('button', {
            type: 'button',
            style: { ...S.buttonSmall, ...(canEdit ? {} : S.buttonDisabled) },
            disabled: busy || !canEdit,
            onClick: () => onStartEdit(),
          }, '编辑'),
          h('button', {
            type: 'button',
            style: {
              ...S.buttonSmall,
              ...(canDelete ? {} : S.buttonDisabled),
              ...(armed ? { color: C.bad, borderColor: 'color-mix(in srgb, ' + C.bad + ' 45%, transparent)' } : {}),
            },
            disabled: busy || !canDelete,
            onClick: () => onDelete(),
          }, armed ? '确认删除' : '删除'),
        ),
      )
    }

    /** The central proxy page. */
    function ProxyPanel() {
      const [state, setState] = React.useState(null)
      const [error, setError] = React.useState('')
      const [busy, setBusy] = React.useState('')
      const [copied, setCopied] = React.useState(false)
      const [draftPort, setDraftPort] = React.useState('')
      const [probes, setProbes] = React.useState({})
      const [editing, setEditing] = React.useState(null)
      const [confirmDelete, setConfirmDelete] = React.useState(null)
      const [scan, setScan] = React.useState(null)
      const [scanning, setScanning] = React.useState(false)
      const seeded = React.useRef(false)
      const scanned = React.useRef(false)

      const applyState = React.useCallback((next) => {
        setState(next)
        if (!seeded.current && next !== null && next.settings !== undefined) {
          seeded.current = true
          setDraftPort(String(next.settings.port))
        }
      }, [])

      React.useEffect(() => {
        let alive = true
        const tick = async () => {
          try {
            const next = await request('/state')
            if (alive) { applyState(next); setError('') }
          } catch (failure) {
            if (alive && !seeded.current) setError(String(failure.message || failure))
          }
        }
        void tick()
        const timer = setInterval(tick, POLL_MS)
        return () => { alive = false; clearInterval(timer) }
      }, [applyState])

      /** Mark every requested id pending, then merge the Host's verdicts. */
      const probeAll = React.useCallback(async (ids) => {
        const unique = [...new Set(ids)]
        if (unique.length === 0) return
        setProbes((current) => {
          const next = { ...current }
          for (const id of unique) next[id] = { pending: true }
          return next
        })
        try {
          const result = await request('/probe', { method: 'POST', body: { ids: unique } })
          setProbes((current) => ({ ...current, ...result.results }))
        } catch (failure) {
          setError('连通性检测失败：' + String(failure.message || failure))
        }
      }, [])

      /** Probe the direct row plus every saved profile. */
      const probeSaved = React.useCallback(async (snapshot) => {
        const current = snapshot === undefined ? state : snapshot
        if (current === null) return
        await probeAll([DIRECT, ...current.profiles.map(profile => profile.id)])
      }, [probeAll, state])

      React.useEffect(() => {
        if (state === null || scanned.current) return
        scanned.current = true
        void probeSaved(state)
        void runScan()
      // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [state])

      /** Detect candidates on this machine and probe each one. */
      async function runScan() {
        setScanning(true)
        setError('')
        try {
          const result = await request('/scan')
          setScan(result)
        } catch (failure) {
          setError('扫描失败：' + String(failure.message || failure))
        } finally {
          setScanning(false)
        }
      }

      const run = React.useCallback(async (kind, fn) => {
        setBusy(kind)
        setError('')
        try {
          const next = await fn()
          if (next !== undefined && next !== null && next.profiles !== undefined) applyState(next)
          return next
        } catch (failure) {
          setError(String(failure.message || failure))
          return undefined
        } finally {
          setBusy('')
        }
      }, [applyState])

      const start = () => run('start', () => request('/start', { method: 'POST', body: { port: draftPort } }))
      const stop = () => run('stop', () => request('/stop', { method: 'POST' }))
      const toggleAutostart = (event) => {
        const autostart = event.target.checked
        return run('autostart', () => request('/config', { method: 'POST', body: { autostart } }))
      }

      const selectProfile = async (id) => {
        setConfirmDelete(null)
        const next = await run('select', () => request('/profiles/select', { method: 'POST', body: { id } }))
        if (next !== undefined) void probeAll([id, DIRECT])
      }
      const deleteProfile = async (id) => {
        if (confirmDelete !== id) {
          // First click arms the row; a second click within the row deletes it.
          setConfirmDelete(id)
          return
        }
        setConfirmDelete(null)
        const next = await run('delete', () => request('/profiles/delete', { method: 'POST', body: { id } }))
        if (next !== undefined) void probeSaved(next)
      }
      const saveEdit = async (mode, patch) => {
        if (mode === 'change') {
          setEditing((current) => (current === null ? current : { ...current, ...patch }))
          return
        }
        const draft = editing
        if (draft === null) return
        const body = { name: draft.name, url: draft.url }
        const next = draft.id === 'new'
          ? await run('save', () => request('/profiles', { method: 'POST', body }))
          : await run('save', () => request('/profiles/update', { method: 'POST', body: { id: draft.id, ...body } }))
        if (next !== undefined) {
          setEditing(null)
          void probeSaved(next)
          setScan((current) => (current === null ? current : {
            ...current,
            candidates: current.candidates.map(candidate => ({
              ...candidate,
              saved: candidate.unsupported === true ? candidate.saved : next.profiles.some(profile => profile.url === candidate.url),
            })),
          }))
        }
      }
      const saveCandidate = async (candidate) => {
        const next = await run('save', () => request('/profiles', {
          method: 'POST',
          body: { name: candidate.label, url: candidate.url },
        }))
        if (next !== undefined) {
          void probeSaved(next)
          setScan((current) => (current === null ? current : {
            ...current,
            candidates: current.candidates.map(entry => (entry.url === candidate.url ? { ...entry, saved: true } : entry)),
          }))
        }
      }

      const copy = async () => {
        if (state === null || state.proxyUrl === '') return
        try {
          await navigator.clipboard.writeText(state.proxyUrl)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch (failure) { setError('复制失败：' + String(failure.message || failure)) }
      }

      const running = state !== null && state.running === true
      const stats = state === null ? {} : (state.stats || {})
      const busyAny = busy !== ''
      const proxyUrl = state === null ? '' : String(state.proxyUrl || '')
      const autostart = state !== null && state.settings !== undefined && state.settings.autostart === true
      const profiles = state === null ? [] : state.profiles
      const activeId = state === null ? DIRECT : state.activeId
      const activeName = state === null ? '直连' : state.activeName
      const upstreamUrl = state === null ? '' : String(state.settings.upstream || '')

      const listRows = [
        h(ProfileRow, {
          key: DIRECT,
          id: DIRECT,
          name: '直连',
          url: '',
          active: activeId === DIRECT,
          probe: probes[DIRECT],
          editing: editing !== null && editing.id === DIRECT ? editing : null,
          busy: busyAny,
          first: true,
          canDelete: false,
          canEdit: false,
          onSelect: selectProfile,
          onStartEdit: () => setEditing({ id: DIRECT, name: '直连', url: '' }),
          onCancelEdit: () => setEditing(null),
          onSaveEdit: saveEdit,
          onDelete: () => {},
        }),
        ...profiles.map(profile => h(ProfileRow, {
          key: profile.id,
          id: profile.id,
          name: profile.name,
          url: profile.url,
          active: activeId === profile.id,
          probe: probes[profile.id],
          editing: editing !== null && editing.id === profile.id ? editing : null,
          busy: busyAny,
          first: false,
          armed: confirmDelete === profile.id,
          canDelete: true,
          canEdit: true,
          onSelect: selectProfile,
          onStartEdit: () => setEditing({ id: profile.id, name: profile.name, url: profile.url }),
          onCancelEdit: () => setEditing(null),
          onSaveEdit: saveEdit,
          onDelete: () => deleteProfile(profile.id),
        })),
      ]
      if (editing !== null && editing.id === 'new') {
        listRows.push(h(ProfileRow, {
          key: 'new',
          id: 'new',
          name: '',
          url: '',
          active: false,
          probe: undefined,
          editing,
          busy: busyAny,
          first: false,
          canDelete: false,
          canEdit: false,
          onSelect: () => {},
          onStartEdit: () => {},
          onCancelEdit: () => setEditing(null),
          onSaveEdit: saveEdit,
          onDelete: () => {},
        }))
      }

      const scanCandidates = scan === null ? [] : scan.candidates

      return h('div', { style: S.page },
        h('div', { style: S.inner },
          h('header', { style: S.header },
            h('div', { style: S.headerText },
              h('h1', { style: S.title }, '本地代理'),
              h('p', { style: S.subtitle }, '本机 HTTP/HTTPS 正向代理入口。下游入口固定，上游从下面的代理配置里选；每条配置都带连通性检测。'),
            ),
            h('div', { style: S.headerActions },
              h(StatePill, { running }),
              h('button', {
                type: 'button',
                style: { ...S.buttonPrimary, ...(busyAny ? S.buttonDisabled : {}) },
                disabled: busyAny,
                onClick: start,
              }, busy === 'start' ? '处理中…' : (running ? '应用并重启' : '启动')),
              h('button', {
                type: 'button',
                style: { ...S.button, ...(busyAny || !running ? S.buttonDisabled : {}) },
                disabled: busyAny || !running,
                onClick: stop,
              }, busy === 'stop' ? '处理中…' : '停止'),
            ),
          ),
          error === '' ? null : h('div', { style: S.error }, h('strong', null, '提示：'), h('span', null, error)),
          h('div', { style: S.grid },
            h(Card, { title: '监听设置', hint: '只绑定 127.0.0.1；上游由下方列表里选中的那条决定' },
              h('div', { style: S.field },
                h('label', { style: S.label, htmlFor: 'dsh-proxy-port' }, '端口'),
                h('input', {
                  id: 'dsh-proxy-port',
                  style: S.input,
                  inputMode: 'numeric',
                  value: draftPort,
                  placeholder: '17891',
                  onChange: event => setDraftPort(event.target.value),
                }),
              ),
              h('div', { style: S.field },
                h('span', { style: S.label }, '当前上游'),
                h('code', { style: S.codeValue, title: upstreamUrl === '' ? '直连' : upstreamUrl },
                  activeName + (upstreamUrl === '' ? '（不使用上游）' : ' · ' + upstreamUrl)),
              ),
              h('label', { style: S.switchRow },
                h('input', { type: 'checkbox', style: S.switch, checked: autostart, onChange: toggleAutostart, disabled: busyAny }),
                h('span', null, 'DSH 启动时自动开代理'),
              ),
              h('div', { style: S.field },
                h('span', { style: S.label }, '代理地址'),
                h('div', { style: S.addressRow },
                  h('code', { style: S.code }, proxyUrl === '' ? '（未运行）' : proxyUrl),
                  h('button', {
                    type: 'button',
                    style: { ...S.button, ...(proxyUrl === '' ? S.buttonDisabled : {}) },
                    disabled: proxyUrl === '',
                    onClick: copy,
                  }, copied ? '已复制' : '复制'),
                ),
              ),
            ),
            h(Card, { title: '运行数据', hint: '本次启动累计，停止后归零' },
              h('div', { style: S.metrics },
                h(Metric, { label: '请求数', value: String(stats.requests || 0) }),
                h(Metric, { label: '活跃连接', value: String(stats.active || 0) }),
                h(Metric, { label: '上行', value: formatBytes(stats.bytesUp) }),
                h(Metric, { label: '下行', value: formatBytes(stats.bytesDown) }),
                h(Metric, { label: '失败', value: String(stats.errors || 0) }),
                h(Metric, { label: '运行时长', value: formatUptime(stats.uptimeMs) }),
              ),
              h('code', { style: S.codeBlock }, 'export HTTPS_PROXY=' + (proxyUrl === '' ? 'http://127.0.0.1:17891' : proxyUrl) + '\ncurl -x ' + (proxyUrl === '' ? 'http://127.0.0.1:17891' : proxyUrl) + ' https://example.com'),
            ),
          ),
          h(Card, {
            title: '代理配置',
            hint: '选中哪条，本机代理就把请求交给哪条；切换立即生效，不中断已建立的连接',
            actions: [
              h('button', {
                key: 'scan',
                type: 'button',
                style: { ...S.button, ...(scanning ? S.buttonDisabled : {}) },
                disabled: scanning,
                onClick: runScan,
              }, scanning ? '扫描中…' : '扫描本机代理'),
              h('button', {
                key: 'probe',
                type: 'button',
                style: { ...S.button, ...(busyAny ? S.buttonDisabled : {}) },
                disabled: busyAny,
                onClick: () => probeSaved(state),
              }, '重新检测'),
              h('button', {
                key: 'add',
                type: 'button',
                style: { ...S.button, ...(busyAny ? S.buttonDisabled : {}) },
                disabled: busyAny,
                onClick: () => setEditing({ id: 'new', name: '', url: '' }),
              }, '手动添加'),
            ],
          },
            h('div', { style: S.list, role: 'radiogroup', 'aria-label': '代理配置' }, listRows),
            profiles.length === 0
              ? h('p', { style: S.cardHint }, '还没有保存的代理。用「扫描本机代理」发现本机在跑的代理，或手动添加一条；不添加也能用，就是直连。')
              : null,
          ),
          scan === null
            ? null
            : h(Card, {
              title: '本机检测结果',
              hint: '扫描自系统设置、环境变量与本机常见端口，' + (scan.at === undefined ? '' : formatAge(scan.at) + '扫描'),
              actions: [
                h('button', { key: 'rescan', type: 'button', style: S.button, disabled: scanning, onClick: runScan }, '重新扫描'),
              ],
            },
              scanCandidates.length === 0
                ? h('div', { style: S.list }, h('div', { style: S.empty }, '没发现本机代理。可能是系统里没设代理，也没有客户端在本地端口监听。'))
                : h('div', { style: S.list },
                  scanCandidates.map((candidate, index) => h('div', {
                    key: candidate.url,
                    style: { ...S.row, ...(index === 0 ? { borderTop: 'none' } : {}) },
                  },
                    h('span', { style: { ...S.dot, background: candidate.probe !== undefined && candidate.probe.reachable === true ? C.ok : C.idle, justifySelf: 'center' } }),
                    h('div', { style: S.rowMain },
                      h('span', { style: { ...S.rowName, fontWeight: 500 } }, candidate.label),
                      h('span', { style: S.rowUrl, title: candidate.url }, candidate.url),
                    ),
                    h(ReachBadge, { probe: candidate.probe, unsupported: candidate.unsupported }),
                    h('div', { style: S.rowActions },
                      candidate.saved === true
                        ? h('span', { style: { ...S.buttonSmall, color: C.muted, cursor: 'default' } }, '已保存')
                        : h('button', {
                          type: 'button',
                          style: { ...S.buttonSmall, ...(candidate.unsupported === true || busyAny ? S.buttonDisabled : {}) },
                          disabled: candidate.unsupported === true || busyAny,
                          onClick: () => saveCandidate(candidate),
                        }, '保存'),
                    ),
                  )),
                ),
            ),
          h(Card, { title: '最近请求', hint: '最多保留 40 条，最新在最上面' },
            h(LogTable, { entries: state === null ? [] : state.log }),
          ),
        ),
      )
    }

    /** Contribute the sidebar row and the page it opens. */
    function apply(ctx) {
      const slots = ctx.get('slots')
      if (slots === undefined) return
      slots.inject('sidebar.panellist', () => slots.register({
        name: 'sidebar.panellist',
        id: PANEL,
        order: 30,
        label: () => '代理',
      }, PanelIcon))
      slots.inject('main', () => slots.register({
        name: 'main',
        key: PANEL,
      }, ProxyPanel))
    }

    return { inject: ['slots'], apply }
  },
})
