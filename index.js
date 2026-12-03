/**
 * dsh-proxy-console — Host half.
 *
 * A loopback HTTP/HTTPS forward proxy (plain requests forwarded, CONNECT
 * tunnelled) whose upstream is one of the saved proxy profiles, plus the JSON
 * control API the browser panel drives:
 *
 *   GET  /dsh-proxy-console/api/state            running flag, listener, profiles, counters, log
 *   GET  /dsh-proxy-console/api/scan             detect system/env/local-port proxies and probe each
 *   POST /dsh-proxy-console/api/probe            { ids } reachability of saved profiles ('' = direct)
 *   POST /dsh-proxy-console/api/start            { port?, autostart? } start / restart the listener
 *   POST /dsh-proxy-console/api/stop             stop the listener
 *   POST /dsh-proxy-console/api/config           { port?, autostart? } persist without restarting
 *   POST /dsh-proxy-console/api/profiles         { name, url } append a profile
 *   POST /dsh-proxy-console/api/profiles/update  { id, name, url } rename / re-address one
 *   POST /dsh-proxy-console/api/profiles/delete  { id } remove one
 *   POST /dsh-proxy-console/api/profiles/select  { id } make one the live upstream ('direct' turns it off)
 *
 * Settings live in <profile>/proxy-console/settings.json. The listener binds
 * 127.0.0.1 only: a proxy reachable from the LAN would be an open relay.
 */
import { execFile } from 'node:child_process'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { createServer, request as httpRequest } from 'node:http'
import { connect as netConnect } from 'node:net'
import { homedir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const NAME = 'dsh-proxy-console'
const API = '/dsh-proxy-console/api'
const DIAG = '/tmp/dsh-proxy-console.log'
const LOG_LIMIT = 120
const BODY_LIMIT = 64 * 1024
const DEFAULT_PORT = 17891
const BIND_HOST = '127.0.0.1'
const DIRECT_ID = 'direct'
const PROBE_TIMEOUT_MS = 1800
const PROBE_TARGETS = [{ host: 'example.com', port: 443 }, { host: 'www.baidu.com', port: 443 }]
/** Local ports a local proxy client commonly listens on; scanned, never assumed. */
const SCAN_PORTS = [7890, 7891, 7892, 7893, 7897, 1080, 1087, 10808, 10809, 6152, 6153, 8080, 8888, 8889, 9910]

/** One diagnostic line; a logging failure never affects the proxy. */
function diag(line) {
  try { appendFileSync(DIAG, new Date().toISOString() + ' ' + line + '\n', 'utf8') } catch { /* ignore */ }
}

/**
 * Resolve the running profile's directory.
 *
 * A profile-launched Host sets no profile environment variable in the Desktop
 * application, so the order is: the explicit variable, the Host home-path
 * service, the Loader's own include file, then an install scan of `profiles/*`
 * for this package. The last fallback names a directory rather than failing, so
 * settings still persist somewhere inspectable instead of vanishing.
 */
function resolveProfileDir(ctx) {
  const fromEnv = process.env.DSH_PROFILE_DIR
  if (typeof fromEnv === 'string' && fromEnv !== '') return fromEnv

  try {
    const homePath = ctx.get('dshHomePath')
    if (typeof homePath === 'function') {
      const resolved = homePath('profiles', process.env.DSH_PROFILE || 'desktop')
      if (typeof resolved === 'string' && resolved !== '') return resolved
    }
  } catch { /* service not mounted */ }

  try {
    const include = ctx.get('loader')?.resolve?.('include')
    const filename = include?.fiber?.runtime?.callback?.filename
    if (typeof filename === 'string' && filename !== '') return dirname(filename)
  } catch { /* loader shape changed */ }

  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  const profiles = join(home, 'profiles')
  try {
    const own = typeof import.meta.dirname === 'string' ? realpathSync(import.meta.dirname) : ''
    for (const name of readdirSync(profiles)) {
      const root = join(profiles, name)
      if (own !== '' && (own === root || own.startsWith(root + sep))) return root
      try {
        if (own !== '' && realpathSync(join(root, 'node_modules', NAME)) === own) return root
      } catch { /* not installed in this profile */ }
    }
  } catch { /* unreadable home or unresolvable own directory */ }
  return join(profiles, process.env.DSH_PROFILE || 'desktop')
}

/** Profile-scoped state directory for this plugin's settings file. */
function stateDir(ctx) {
  return join(resolveProfileDir(ctx), 'proxy-console')
}

/** Parse an upstream hop: `host:port`, `http://host:port`, or with credentials. */
function parseUpstream(raw) {
  const text = String(raw ?? '').trim()
  if (text === '') return null
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'http://' + text
  let url
  try { url = new URL(candidate) } catch { throw new Error('代理地址无法解析：' + text) }
  if (url.protocol !== 'http:') throw new Error('代理目前只支持 http:// 协议，收到 ' + url.protocol)
  const port = Number(url.port || 80)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('代理端口无效：' + url.port)
  const auth = url.username === ''
    ? ''
    : decodeURIComponent(url.username) + ':' + decodeURIComponent(url.password)
  return { hostname: url.hostname, port, auth }
}

/** Validate and normalize a listen port. */
function parsePort(value) {
  const port = Number(value)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口必须是 1-65535 的整数')
  return port
}

/** Normalize any accepted proxy spelling to one comparable `http://host:port` form. */
function normalizeProxyUrl(raw) {
  const text = String(raw ?? '').trim()
  if (text === '') return null
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'http://' + text
  let url
  try { url = new URL(candidate) } catch { return null }
  if (url.protocol !== 'http:' && url.protocol !== 'socks:' && url.protocol !== 'socks5:') return null
  const port = Number(url.port || (url.protocol === 'http:' ? 80 : 1080))
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  const auth = url.username === ''
    ? ''
    : decodeURIComponent(url.username) + ':' + decodeURIComponent(url.password) + '@'
  return (url.protocol === 'http:' ? 'http://' : 'socks5://') + auth + url.hostname + ':' + port
}

/** Split `host:port`, tolerating IPv6 in brackets; the port defaults to 443. */
function splitHostPort(authority) {
  const text = String(authority ?? '')
  if (text.startsWith('[')) {
    const close = text.indexOf(']')
    if (close > 0) {
      const host = text.slice(1, close)
      const rest = text.slice(close + 1)
      const port = rest.startsWith(':') ? Number(rest.slice(1)) : 443
      return { host, port: Number.isInteger(port) && port > 0 ? port : 443 }
    }
  }
  const index = text.lastIndexOf(':')
  if (index < 1) return { host: text, port: 443 }
  const port = Number(text.slice(index + 1))
  return { host: text.slice(0, index), port: Number.isInteger(port) && port > 0 ? port : 443 }
}

/** Resolve on a TCP connection, reject on error or timeout. */
function tcpConnect(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = netConnect({ host, port })
    let done = false
    const finish = (error) => {
      if (done) return
      done = true
      try { socket.destroy() } catch { /* ignore */ }
      if (error === undefined) resolve()
      else reject(error)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish())
    socket.once('timeout', () => finish(new Error('连接超时')))
    socket.once('error', error => finish(error))
  })
}

/** Ask one HTTP proxy to open a tunnel; a 200 answer is the reachability proof. */
function tunnelThrough(proxy, target, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = netConnect({ host: proxy.hostname, port: proxy.port })
    let buffer = Buffer.alloc(0)
    let settled = false
    const finish = (error) => {
      if (settled) return
      settled = true
      try { socket.destroy() } catch { /* ignore */ }
      if (error === undefined) resolve()
      else reject(error)
    }
    socket.setTimeout(timeoutMs)
    socket.once('error', error => finish(error))
    socket.once('timeout', () => finish(new Error('代理无响应')))
    socket.once('connect', () => {
      const authorization = proxy.auth === ''
        ? ''
        : 'Proxy-Authorization: Basic ' + Buffer.from(proxy.auth).toString('base64') + '\r\n'
      socket.write('CONNECT ' + target.host + ':' + target.port + ' HTTP/1.1\r\nHost: '
        + target.host + ':' + target.port + '\r\n' + authorization + '\r\n')
    })
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk])
      if (buffer.length > 32768) { finish(new Error('响应头过长')); return }
      const end = buffer.indexOf('\r\n\r\n')
      if (end < 0) return
      const head = buffer.toString('latin1', 0, Math.min(buffer.length, 256))
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(head)
      if (status !== null && status[1] === '200') { finish(); return }
      finish(new Error('代理拒绝隧道：' + (head.split('\r\n')[0] || '无响应行')))
    })
    socket.once('close', () => finish(new Error('连接被关闭')))
  })
}

/**
 * Probe one endpoint: `''` tests direct egress, an `http://` URL tests that the
 * proxy can still open a tunnel to the internet.
 * @returns reachability, elapsed time, and a human-readable detail.
 */
async function probeEndpoint(url, timeoutMs = PROBE_TIMEOUT_MS) {
  const started = Date.now()
  let proxy = null
  if (url !== '' && url !== null && url !== undefined) {
    try { proxy = parseUpstream(url) } catch (error) {
      return { reachable: false, latencyMs: 0, detail: String(error.message || error) }
    }
  }
  let lastError = new Error('没有可用的探测目标')
  for (const target of PROBE_TARGETS) {
    try {
      if (proxy === null) await tcpConnect(target.host, target.port, timeoutMs)
      else await tunnelThrough(proxy, target, timeoutMs)
      return {
        reachable: true,
        latencyMs: Date.now() - started,
        detail: (proxy === null ? '直连 ' : '隧道 ') + target.host + ':' + target.port,
      }
    } catch (error) { lastError = error }
  }
  return { reachable: false, latencyMs: Date.now() - started, detail: String(lastError.message || lastError) }
}

/** Read the macOS system proxy configuration; other platforms report nothing. */
async function detectSystemProxy() {
  if (process.platform !== 'darwin') return []
  let stdout
  try {
    const result = await execFileAsync('scutil', ['--proxy'], { timeout: 2500 })
    stdout = result.stdout
  } catch { return [] }
  const read = (key) => {
    const match = new RegExp('\\b' + key + '\\s*:\\s*(.+)').exec(stdout)
    return match === null ? '' : match[1].trim()
  }
  const found = []
  for (const [prefix, label] of [['HTTP', '系统设置 · HTTP'], ['HTTPS', '系统设置 · HTTPS']]) {
    if (read(prefix + 'Enable') !== '1') continue
    const host = read(prefix + 'Proxy')
    const port = read(prefix + 'Port')
    if (host === '' || port === '') continue
    found.push({ url: 'http://' + host + ':' + port, kind: 'system', label, unsupported: false })
  }
  if (read('SOCKSEnable') === '1' && read('SOCKSProxy') !== '' && read('SOCKSPort') !== '') {
    found.push({
      url: 'socks5://' + read('SOCKSProxy') + ':' + read('SOCKSPort'),
      kind: 'system',
      label: '系统设置 · SOCKS',
      unsupported: true,
    })
  }
  return found
}

/** Read proxy environment variables the Host process itself would honor. */
function detectEnvProxy() {
  const found = []
  for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']) {
    const url = normalizeProxyUrl(process.env[key])
    if (url === null) continue
    found.push({
      url,
      kind: 'env',
      label: '环境变量 · ' + key,
      unsupported: url.startsWith('socks5://'),
    })
  }
  return found
}

/** Scan the loopback ports a local proxy client usually listens on. */
async function detectLocalPorts(excluded) {
  const found = []
  await Promise.all(SCAN_PORTS.filter(port => port !== excluded).map(async (port) => {
    try { await tcpConnect(BIND_HOST, port, 350) } catch { return }
    found.push({ url: 'http://' + BIND_HOST + ':' + port, kind: 'port', label: '本机端口 ' + port, unsupported: false })
  }))
  return found.sort((left, right) => left.url.localeCompare(right.url))
}

/** One proxy runtime: settings, profiles, listener, counters, and the recent-request ring. */
function createRuntime(dir) {
  const settingsFile = join(dir, 'settings.json')
  const settings = { port: DEFAULT_PORT, upstream: '', autostart: false, profiles: [], activeId: DIRECT_ID }

  /** Read settings, migrating a v1 file that only had `port`/`upstream`. */
  function load() {
    let stored = null
    try { stored = JSON.parse(readFileSync(settingsFile, 'utf8')) } catch { return }
    if (Number.isInteger(stored.port) && stored.port > 0 && stored.port < 65536) settings.port = stored.port
    if (typeof stored.autostart === 'boolean') settings.autostart = stored.autostart
    const list = Array.isArray(stored.profiles) ? stored.profiles : []
    for (const entry of list) {
      if (entry === null || typeof entry !== 'object') continue
      const url = normalizeProxyUrl(entry.url)
      if (url === null || url.startsWith('socks5://')) continue
      settings.profiles.push({
        id: typeof entry.id === 'string' && entry.id !== '' ? entry.id : newId(),
        name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : url,
        url,
      })
    }
    if (typeof stored.upstream === 'string' && stored.upstream !== '' && settings.profiles.length === 0) {
      const url = normalizeProxyUrl(stored.upstream)
      if (url !== null && !url.startsWith('socks5://')) {
        const profile = { id: newId(), name: url, url }
        settings.profiles.push(profile)
        settings.activeId = profile.id
      }
    }
    const wanted = typeof stored.activeId === 'string' ? stored.activeId : DIRECT_ID
    settings.activeId = wanted === DIRECT_ID || settings.profiles.some(p => p.id === wanted) ? wanted : DIRECT_ID
    applyActive()
  }

  function newId() {
    return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  }

  function activeProfile() {
    return settings.profiles.find(profile => profile.id === settings.activeId) ?? null
  }

  /** Keep the effective upstream in step with the selected profile. */
  function applyActive() {
    settings.upstream = activeProfile()?.url ?? ''
  }

  function persist() {
    try {
      mkdirSync(dir, { recursive: true })
      const tmp = settingsFile + '.tmp'
      writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n', 'utf8')
      renameSync(tmp, settingsFile)
    } catch (error) { diag('persist failed: ' + String(error)) }
  }

  load()

  const counters = { requests: 0, errors: 0, active: 0, bytesUp: 0, bytesDown: 0 }
  const entries = []
  let server = null
  let boundPort = null
  let startedAt = null
  const sockets = new Set()

  /** Append one recent-request row, newest last, bounded to LOG_LIMIT. */
  function record(row) {
    entries.push(row)
    if (entries.length > LOG_LIMIT) entries.splice(0, entries.length - LOG_LIMIT)
  }

  /** Count one request's end and append its log row. */
  function finish(row, code) {
    const entry = { at: Date.now(), ms: Date.now() - row.started, ...row }
    delete entry.started
    if (code !== undefined) entry.status = code
    record(entry)
  }

  /** Pipe both sockets, counting each direction and tearing down the peer. */
  function pipeBoth(client, target) {
    client.on('data', chunk => { counters.bytesUp += chunk.length })
    target.on('data', chunk => { counters.bytesDown += chunk.length })
    client.on('error', () => { try { target.destroy() } catch { /* ignore */ } })
    target.on('error', () => { try { client.destroy() } catch { /* ignore */ } })
    client.on('close', () => { try { target.destroy() } catch { /* ignore */ } })
    target.on('close', () => { try { client.destroy() } catch { /* ignore */ } })
    client.pipe(target)
    target.pipe(client)
  }

  /** Forward one absolute-form HTTP request, directly or through the selected profile. */
  function handleRequest(req, res) {
    const row = { kind: 'http', method: String(req.method || 'GET'), target: String(req.url || ''), started: Date.now() }
    counters.requests += 1
    counters.active += 1
    let settled = false
    const settle = (code) => {
      if (settled) return
      settled = true
      counters.active = Math.max(0, counters.active - 1)
      finish(row, code)
    }
    res.on('close', () => settle(res.statusCode))

    let target
    try { target = new URL(String(req.url || '')) } catch {
      counters.errors += 1
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('dsh-proxy-console: 这是一个正向代理端点，请配置成代理服务器地址使用。\n')
      settle(400)
      return
    }
    if (target.protocol !== 'http:') {
      counters.errors += 1
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('dsh-proxy-console: 只能转发 http:// 绝对地址；https 请使用 CONNECT 隧道。\n')
      settle(400)
      return
    }

    let upstream
    try { upstream = parseUpstream(settings.upstream) } catch (error) {
      counters.errors += 1
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('dsh-proxy-console: ' + error.message + '\n')
      settle(502)
      return
    }

    const headers = { ...req.headers, host: target.host }
    const options = upstream === null
      ? { host: target.hostname, port: Number(target.port || 80), method: req.method, path: target.pathname + target.search, headers }
      : { host: upstream.hostname, port: upstream.port, method: req.method, path: String(req.url), headers }
    if (upstream !== null && upstream.auth !== '') {
      options.headers['proxy-authorization'] = 'Basic ' + Buffer.from(upstream.auth).toString('base64')
    }

    const outbound = httpRequest(options, (inbound) => {
      inbound.on('data', chunk => { counters.bytesDown += chunk.length })
      res.writeHead(inbound.statusCode || 502, inbound.headers)
      inbound.pipe(res)
      inbound.on('end', () => settle(inbound.statusCode || 502))
    })
    outbound.on('error', (error) => {
      counters.errors += 1
      diag('http forward failed ' + row.target + ': ' + String(error))
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
      try { res.end('dsh-proxy-console: 上游请求失败 ' + String(error.message || error) + '\n') } catch { /* ignore */ }
      settle(502)
    })
    req.on('data', chunk => { counters.bytesUp += chunk.length })
    req.pipe(outbound)
  }

  /** Tunnel one CONNECT request to the target, directly or through the selected profile. */
  function handleConnect(req, clientSocket, head) {
    const authority = String(req.url || '')
    const { host, port } = splitHostPort(authority)
    const row = { kind: 'connect', method: 'CONNECT', target: host + ':' + port, started: Date.now() }
    counters.requests += 1
    counters.active += 1
    let settled = false
    const settle = (code) => {
      if (settled) return
      settled = true
      counters.active = Math.max(0, counters.active - 1)
      finish(row, code)
    }
    clientSocket.on('error', () => settle(0))
    clientSocket.on('close', () => settle(0))

    const fail = (note) => {
      counters.errors += 1
      diag('connect failed ' + authority + ': ' + note)
      try { clientSocket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n' + note + '\n') } catch { /* ignore */ }
      settle(502)
    }

    let upstream
    try { upstream = parseUpstream(settings.upstream) } catch (error) { fail(error.message); return }

    if (upstream === null) {
      const target = netConnect(port, host, () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: ' + NAME + '\r\n\r\n')
        if (head !== undefined && head.length > 0) target.write(head)
        pipeBoth(clientSocket, target)
        settle(200)
      })
      target.on('error', error => fail(String(error.message || error)))
      return
    }

    const hop = netConnect(upstream.port, upstream.hostname, () => {
      const authorization = upstream.auth === ''
        ? ''
        : 'Proxy-Authorization: Basic ' + Buffer.from(upstream.auth).toString('base64') + '\r\n'
      hop.write('CONNECT ' + host + ':' + port + ' HTTP/1.1\r\nHost: ' + host + ':' + port + '\r\n' + authorization + '\r\n')
      let buffer = Buffer.alloc(0)
      const onHopData = (chunk) => {
        buffer = Buffer.concat([buffer, chunk])
        const end = buffer.indexOf('\r\n\r\n')
        if (end < 0) {
          if (buffer.length > 16384) { hop.destroy(); fail('上游代理响应头过长') }
          return
        }
        hop.removeListener('data', onHopData)
        const headerText = buffer.toString('latin1', 0, Math.min(buffer.length, 128))
        const status = /^HTTP\/1\.[01] (\d{3})/.exec(headerText)
        if (status === null || status[1] !== '200') {
          hop.destroy()
          fail('上游代理拒绝建立隧道：' + headerText.split('\r\n')[0])
          return
        }
        clientSocket.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: ' + NAME + '\r\n\r\n')
        const rest = buffer.subarray(end + 4)
        if (rest.length > 0) clientSocket.write(rest)
        if (head !== undefined && head.length > 0) hop.write(head)
        pipeBoth(clientSocket, hop)
        settle(200)
      }
      hop.on('data', onHopData)
    })
    hop.on('error', error => fail(String(error.message || error)))
  }

  /** Create the listener on the stored port; rejects on bind failure. */
  async function listen() {
    const instance = createServer()
    instance.on('request', handleRequest)
    instance.on('connect', handleConnect)
    instance.on('connection', (socket) => {
      sockets.add(socket)
      socket.on('close', () => sockets.delete(socket))
    })
    instance.on('clientError', (error, socket) => {
      diag('client error: ' + String(error))
      try { socket.destroy() } catch { /* ignore */ }
    })
    await new Promise((resolve, reject) => {
      const onError = (error) => { instance.removeListener('listening', onListening); reject(error) }
      const onListening = () => { instance.removeListener('error', onError); resolve() }
      instance.once('error', onError)
      instance.once('listening', onListening)
      instance.listen(settings.port, BIND_HOST)
    })
    instance.on('error', error => {
      counters.errors += 1
      diag('listener error: ' + String(error))
    })
    server = instance
    boundPort = instance.address() !== null && typeof instance.address() === 'object'
      ? instance.address().port
      : settings.port
    startedAt = Date.now()
    counters.requests = 0
    counters.errors = 0
    counters.active = 0
    counters.bytesUp = 0
    counters.bytesDown = 0
    entries.length = 0
    diag('listening on ' + BIND_HOST + ':' + boundPort + ' upstream=' + (settings.upstream || '(direct)'))
  }

  /** Tear the listener down and drop every open connection. */
  async function stop() {
    const instance = server
    server = null
    boundPort = null
    startedAt = null
    if (instance === null) return
    for (const socket of sockets) { try { socket.destroy() } catch { /* ignore */ } }
    sockets.clear()
    await new Promise((resolve) => {
      let done = false
      const settle = () => { if (!done) { done = true; resolve() } }
      try { instance.close(settle) } catch { settle() }
      setTimeout(settle, 400).unref?.()
    })
    diag('stopped')
  }

  /** Start (or restart) with optional listener settings, then persist what took effect. */
  async function start(next) {
    if (next !== undefined && next !== null) {
      if (next.port !== undefined && next.port !== null && next.port !== '') settings.port = parsePort(next.port)
      if (typeof next.autostart === 'boolean') settings.autostart = next.autostart
    }
    applyActive()
    await stop()
    try {
      await listen()
    } catch (error) {
      counters.errors += 1
      throw new Error('端口 ' + settings.port + ' 监听失败：' + String(error.message || error))
    }
    persist()
    return state()
  }

  /** Persist listener settings without touching a running listener. */
  function configure(next) {
    if (next.port !== undefined && next.port !== null && next.port !== '') settings.port = parsePort(next.port)
    if (typeof next.autostart === 'boolean') settings.autostart = next.autostart
    persist()
    return state()
  }

  /** Validate one profile address, refusing protocols the forwarder cannot use. */
  function checkedUrl(raw) {
    const url = normalizeProxyUrl(raw)
    if (url === null) throw new Error('代理地址无法解析，示例：127.0.0.1:7890')
    if (url.startsWith('socks5://')) throw new Error('目前只支持 http:// 上游，socks5 尚未实现')
    return url
  }

  /** Append one saved profile. */
  function createProfile(body) {
    const url = checkedUrl(body.url)
    const name = String(body.name ?? '').trim() || url
    const profile = { id: newId(), name, url }
    settings.profiles.push(profile)
    persist()
    return state()
  }

  /**
   * Rename or re-address one saved profile. The request handlers read the
   * effective upstream per request, so an edited selected profile applies to the
   * next request without touching the listener or the connections already open.
   */
  function updateProfile(body) {
    const profile = settings.profiles.find(entry => entry.id === body.id)
    if (profile === undefined) throw new Error('这个代理配置不存在，可能已被删除')
    if (body.url !== undefined) profile.url = checkedUrl(body.url)
    if (body.name !== undefined) profile.name = String(body.name).trim() || profile.url
    if (settings.activeId === profile.id) applyActive()
    persist()
    return state()
  }

  /** Remove one saved profile; a deleted selected profile leaves the proxy direct. */
  function deleteProfile(body) {
    const index = settings.profiles.findIndex(entry => entry.id === body.id)
    if (index < 0) throw new Error('这个代理配置不存在，可能已被删除')
    const wasActive = settings.activeId === settings.profiles[index].id
    settings.profiles.splice(index, 1)
    if (wasActive) {
      settings.activeId = DIRECT_ID
      applyActive()
    }
    persist()
    return state()
  }

  /**
   * Select the live upstream by profile id, or `direct` to stop hopping. Only a
   * listener rebuild (start/port change) touches the socket: the selected
   * upstream is read per request, so switching is immediate and keeps counters,
   * uptime, and open connections intact.
   */
  function selectProfile(body) {
    const wanted = String(body.id ?? '')
    if (wanted !== DIRECT_ID && !settings.profiles.some(entry => entry.id === wanted)) {
      throw new Error('这个代理配置不存在，可能已被删除')
    }
    const changed = settings.activeId !== wanted
    settings.activeId = wanted
    applyActive()
    persist()
    if (changed) diag('upstream -> ' + (settings.upstream || '(direct)'))
    return state()
  }

  /** Reachability of the saved profiles plus the direct connection. */
  async function probeProfiles(body) {
    const wanted = Array.isArray(body.ids) && body.ids.length > 0
      ? body.ids.map(String)
      : [DIRECT_ID, ...settings.profiles.map(entry => entry.id)]
    const targets = []
    for (const id of wanted) {
      if (id === DIRECT_ID) targets.push({ id: DIRECT_ID, url: '' })
      else {
        const profile = settings.profiles.find(entry => entry.id === id)
        if (profile !== undefined) targets.push({ id, url: profile.url })
      }
    }
    const results = {}
    await Promise.all(targets.map(async (target) => {
      results[target.id] = { ...(await probeEndpoint(target.url)), at: Date.now() }
    }))
    return { at: Date.now(), results }
  }

  /** Detect candidate proxies on this machine and probe each one. */
  async function scan() {
    const [system, ports] = await Promise.all([detectSystemProxy(), detectLocalPorts(boundPort === null ? settings.port : boundPort)])
    const seen = new Map()
    for (const candidate of [...system, ...detectEnvProxy(), ...ports]) {
      const key = normalizeProxyUrl(candidate.url)
      if (key === null || seen.has(key)) continue
      seen.set(key, { ...candidate, url: key })
    }
    const candidates = [...seen.values()].slice(0, 12)
    await Promise.all(candidates.map(async (candidate) => {
      candidate.probe = candidate.unsupported === true
        ? { reachable: false, latencyMs: 0, detail: '仅支持 http:// 上游，socks5 未实现' }
        : await probeEndpoint(candidate.url)
      const key = normalizeProxyUrl(candidate.url)
      candidate.saved = settings.profiles.some(profile => normalizeProxyUrl(profile.url) === key)
    }))
    return { at: Date.now(), candidates }
  }

  /** Serializable snapshot for the panel. */
  function state() {
    const proxyUrl = boundPort === null ? '' : 'http://' + BIND_HOST + ':' + boundPort
    const active = activeProfile()
    return {
      running: server !== null,
      port: boundPort === null ? settings.port : boundPort,
      proxyUrl,
      activeId: settings.activeId,
      activeName: active === null ? '直连' : active.name,
      profiles: settings.profiles.map(profile => ({ ...profile })),
      settings: { port: settings.port, upstream: settings.upstream, autostart: settings.autostart },
      stats: {
        requests: counters.requests,
        errors: counters.errors,
        active: counters.active,
        bytesUp: counters.bytesUp,
        bytesDown: counters.bytesDown,
        uptimeMs: startedAt === null ? 0 : Date.now() - startedAt,
      },
      log: entries.slice(-40).reverse(),
    }
  }

  return {
    start, stop, configure, state, scan, probeProfiles,
    createProfile, updateProfile, deleteProfile, selectProfile,
    settings,
  }
}

const inject = ['webServer']
export { inject }

/** Register the control API and leave the listener stopped until asked. */
export function apply(ctx) {
  const webServer = ctx.get('webServer')
  if (webServer === undefined) { diag('webServer unavailable'); return }
  const dir = stateDir(ctx)
  diag('state dir ' + dir)
  const runtime = createRuntime(dir)
  if (runtime.settings.autostart) {
    // A configured autostart brings the listener back after a profile restart.
    void runtime.start().catch(error => diag('autostart failed: ' + String(error)))
  }

  const sendJson = (res, code, data) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(data))
  }
  const readBody = req => new Promise((resolve) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > BODY_LIMIT) { req.destroy(); resolve({}); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (text.trim() === '') { resolve({}); return }
      try { resolve(JSON.parse(text)) } catch { resolve({}) }
    })
    req.on('error', () => resolve({}))
  })
  const pathOf = (req) => {
    try { return new URL(String(req.url || '/'), 'http://local').pathname } catch { return '/' }
  }

  const handlers = {
    '/state': { method: 'GET', run: async () => runtime.state() },
    '/scan': { method: 'GET', run: async () => runtime.scan() },
    '/probe': { method: 'POST', run: async (body) => runtime.probeProfiles(body) },
    '/start': { method: 'POST', run: async (body) => runtime.start(body) },
    '/stop': { method: 'POST', run: async () => { await runtime.stop(); return runtime.state() } },
    '/config': { method: 'POST', run: async (body) => runtime.configure(body) },
    '/profiles': { method: 'POST', run: async (body) => runtime.createProfile(body) },
    '/profiles/update': { method: 'POST', run: async (body) => runtime.updateProfile(body) },
    '/profiles/delete': { method: 'POST', run: async (body) => runtime.deleteProfile(body) },
    '/profiles/select': { method: 'POST', run: async (body) => runtime.selectProfile(body) },
  }

  /** One request entry point; the path selects the endpoint. */
  const serve = async (req, res) => {
    const rest = pathOf(req).slice(API.length)
    const route = handlers[rest]
    try {
      if (route === undefined) { sendJson(res, 404, { error: 'unknown endpoint ' + rest }); return }
      if (req.method !== route.method) {
        res.setHeader('Allow', route.method)
        sendJson(res, 405, { error: 'method not allowed: ' + String(req.method) })
        return
      }
      const body = route.method === 'POST' ? await readBody(req) : {}
      sendJson(res, 200, await route.run(body))
    } catch (error) {
      diag('api error ' + rest + ': ' + String(error))
      sendJson(res, 400, { error: String(error.message || error) })
    }
  }

  const disposers = []
  try {
    disposers.push(webServer.register({ kind: 'prefix', path: API, handler: serve }))
  } catch (error) {
    // A previous generation of this plugin may still hold the prefix route: the
    // Loader can start the replacement before the old fiber unregisters. Exact
    // routes outrank a prefix in the router, so the new generation still answers.
    diag('prefix route held by a previous generation, registering exact routes: ' + String(error))
    for (const path of Object.keys(handlers)) {
      try { disposers.push(webServer.register({ kind: 'exact', path: API + path, handler: serve })) }
      catch (failure) { diag('route registration failed for ' + path + ': ' + String(failure)) }
    }
  }

  return () => {
    for (const dispose of disposers) { try { dispose() } catch { /* ignore */ } }
    void runtime.stop()
  }
}
