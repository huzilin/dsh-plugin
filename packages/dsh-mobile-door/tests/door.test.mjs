/**
 * dsh-mobile-door 的行为测例。
 *
 * 被测对象是「认证 + 反向代理」：没有有效凭据给页面，有就把请求转发给回环上的
 * DSH。这里用一个真实的回环上游来观察转发出去的样子，而不是断言实现细节。
 */
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import http from 'node:http'
import net from 'node:net'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'

import {
  apply, canonicalAuthority, cookieName, createDoor, doorPage, isSignedHere, mintCookie,
  readSigningSecret,
} from '../lib/index.js'

const SECRET = Buffer.from('0123456789abcdef0123456789abcdef', 'utf8')
const DAYS = 400

/** 写一份最小的 .credentials.yaml，形状与 DSH 自己写出的一致。 */
function writeCredentials(home, secret, records = ['client-connection/browser-session']) {
  const lines = ['records:']
  for (const record of records) {
    lines.push(`  ${record}:`, '    kind: grant', '    payload:', '      version: 1',
      `      secret: ${secret.toString('base64url')}`)
  }
  writeFileSync(join(home, '.credentials.yaml'), `${lines.join('\n')}\n`)
  return home
}

/** 起一个假 DSH，记录每次收到的请求。 */
async function startUpstream() {
  const seen = []
  const server = http.createServer((request, response) => {
    seen.push({ method: request.method, url: request.url, headers: request.headers })
    response.writeHead(200, { 'content-type': 'text/plain', 'x-upstream': 'yes' })
    response.end('from dsh')
  })
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve) })
  const address = server.address()
  return {
    port: typeof address === 'object' && address !== null ? address.port : 0,
    seen,
    close: () => { server.close() },
  }
}

/** 取一个当前空闲的回环端口（避免与其他测试/残留进程撞车）。 */
async function freePort() {
  const server = http.createServer()
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve) })
  const port = server.address().port
  await new Promise(resolve => { server.close(resolve) })
  return port
}

/** 等某个回环端口可建立 TCP 连接（门 listen 完成的判据）。 */
async function waitTcp(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const ok = await new Promise((resolve) => {
      const socket = net.connect({ host: '127.0.0.1', port }, () => { socket.destroy(); resolve(true) })
      socket.on('error', () => { socket.destroy(); resolve(false) })
    })
    if (ok) return
    if (Date.now() > deadline) throw new Error(`端口 ${port} 在 ${timeoutMs}ms 内未 listen`)
    await new Promise(r => setTimeout(r, 25))
  }
}

/** 发一个请求到代理入口。 */
async function call(port, path = '/', options = {}) {
  return await new Promise((resolve, reject) => {
    const request = http.request({
      host: '127.0.0.1',
      port,
      path,
      method: options.method ?? 'GET',
      headers: {
        host: options.host ?? `127.0.0.1:${String(port)}`,
        ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
        ...options.headers,
      },
    }, (response) => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('end', () => resolve({
        status: response.statusCode ?? 0,
        headers: { get: name => response.headers[name.toLowerCase()] ?? null },
        body: Buffer.concat(chunks).toString('utf8'),
      }))
    })
    request.on('error', reject)
    request.end()
  })
}

/** 从页面里取出要写入的 cookie 名值对。 */
function pageCookie(body) {
  const assignment = /document\.cookie = "([^"]+)"/u.exec(body)?.[1]
  assert.ok(assignment, '页面里应有 cookie 赋值')
  return assignment.split('; ')[0]
}

describe('凭据签发与 DSH 的规则一致', () => {
  it('cookie 名是 authority 的 sha256', () => {
    const authority = '192.168.3.197:8899'
    assert.equal(cookieName(authority),
      'dsh-auth-' + createHash('sha256').update(authority).digest('base64url'))
  })

  it('签名、载荷与有效期都对得上', () => {
    const authority = '192.168.3.197:8899'
    const { name, value } = mintCookie(authority, SECRET, DAYS)
    const [version, body, signature] = value.split('.')
    assert.equal(name, cookieName(authority))
    assert.equal(version, 'v1')
    assert.deepEqual(Buffer.from(signature, 'base64url'),
      createHmac('sha256', SECRET).update(body).digest())
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    assert.equal(payload.authority, authority)
    assert.equal(payload.expiresAt - payload.issuedAt, DAYS * 24 * 60 * 60 * 1000)
  })

  it('换了 authority、密钥或改过签名都不认', () => {
    const { value } = mintCookie('a:1', SECRET, DAYS)
    assert.equal(isSignedHere(value, 'a:1', SECRET), true)
    assert.equal(isSignedHere(value, 'b:1', SECRET), false)
    assert.equal(isSignedHere(value, 'a:1', Buffer.alloc(32, 9)), false)
    assert.equal(isSignedHere(`${value}x`, 'a:1', SECRET), false)
    assert.equal(isSignedHere(undefined, 'a:1', SECRET), false)
    assert.equal(isSignedHere('garbage', 'a:1', SECRET), false)
  })

  it('过期的凭据不认', () => {
    const signed = mintCookie('a:1', SECRET, 0)
    assert.equal(isSignedHere(signed.value, 'a:1', SECRET), false)
  })

  it('authority 归一化与 DSH 一致', () => {
    assert.equal(canonicalAuthority('Example.COM:0080'), 'example.com:80')
    assert.equal(canonicalAuthority('[::1]:8899'), '[::1]:8899')
    assert.throws(() => { canonicalAuthority('no-port') }, /不是合法的 authority/u)
  })
})

describe('签名密钥只从凭据文件取', () => {
  it('正常读取', () => {
    process.env.DSH_HOME = writeCredentials(mkdtempSync(join(tmpdir(), 'door-')), SECRET)
    assert.deepEqual(readSigningSecret(), SECRET)
  })

  it('条目缺失时报错', () => {
    process.env.DSH_HOME = writeCredentials(mkdtempSync(join(tmpdir(), 'door-')), SECRET, ['other/record'])
    assert.throws(() => readSigningSecret(), /没有 client-connection\/browser-session 条目/u)
  })

  it('文件不存在时报错', () => {
    process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'door-empty-'))
    assert.throws(() => readSigningSecret(), /读不到凭据文件/u)
  })

  it('密钥长度不对时报错', () => {
    process.env.DSH_HOME = writeCredentials(mkdtempSync(join(tmpdir(), 'door-')), Buffer.from('short'))
    assert.throws(() => readSigningSecret(), /不是 32 字节/u)
  })
})

describe('代理入口', () => {
  let upstream
  let door
  let cookie

  before(async () => {
    upstream = await startUpstream()
    process.env.DSH_HOME = writeCredentials(mkdtempSync(join(tmpdir(), 'door-')), SECRET)
    door = createDoor(
      { door: true, doorPort: 0, days: DAYS, targetPort: upstream.port },
      { webPort: () => upstream.port, log: () => {} },
    )
    await new Promise(resolve => setTimeout(resolve, 60))
  })
  after(() => { door.close(); upstream.close() })

  it('没有凭据时给页面，并把凭据写给当前主机', async () => {
    const port = door.port() ?? 0
    const { status, headers, body } = await call(port, '/', { host: `192.168.3.197:${String(port)}` })
    assert.equal(status, 200)
    assert.equal(headers.get('content-type'), 'text/html; charset=utf-8')
    assert.equal(headers.get('cache-control'), 'no-store')
    assert.equal(pageCookie(body).split('=')[0], cookieName(`192.168.3.197:${String(port)}`))
    assert.match(body, new RegExp(`location\\.replace\\("http://192\\.168\\.3\\.197:${String(port)}/"\\)`))
    assert.equal(upstream.seen.length, 0, '没有凭据的请求不应该打到 DSH')
  })

  it('带上凭据后转发，并把 Host / Origin / Referer 改写成回环', async () => {
    const port = door.port() ?? 0
    const host = `192.168.3.197:${String(port)}`
    const page = await call(port, '/', { host })
    cookie = pageCookie(page.body)
    const forwarded = await call(port, '/api/thing?x=1', {
      host,
      cookie: `${cookie}; other=1`,
      headers: { origin: `http://${host}`, referer: `http://${host}/somewhere` },
    })
    assert.equal(forwarded.status, 200)
    assert.equal(forwarded.body, 'from dsh')
    assert.equal(forwarded.headers.get('x-upstream'), 'yes')

    const seen = upstream.seen.at(-1)
    assert.ok(seen)
    assert.equal(seen.url, '/api/thing?x=1')
    assert.equal(seen.headers.host, `127.0.0.1:${String(upstream.port)}`)
    assert.equal(seen.headers.origin, `http://127.0.0.1:${String(upstream.port)}`)
    assert.equal(seen.headers.referer, `http://127.0.0.1:${String(upstream.port)}/api/thing?x=1`)
    // 浏览器带来的插件凭据要摘掉，换成回环 authority 的凭据 DSH 才认。
    const relayed = seen.headers.cookie.split('; ').find(part => part.startsWith('dsh-auth-'))
    assert.ok(relayed, '要带上回环凭据')
    assert.equal(relayed.split('=')[0], cookieName(`127.0.0.1:${String(upstream.port)}`))
    assert.match(seen.headers.cookie, /other=1/, '其余 cookie 照常转发')
  })

  it('同一 authority 的多次转发复用同一张回环凭据，不每次现铸', async () => {
    const port = door.port() ?? 0
    const host = `192.168.3.197:${String(port)}`
    const relayedValue = (seen) => seen.headers.cookie.split('; ')
      .find(part => part.startsWith('dsh-auth-'))?.split('=')[1]
    await call(port, '/api/reuse-1', { host, cookie })
    const first = relayedValue(upstream.seen.at(-1))
    await new Promise(resolve => setTimeout(resolve, 20))
    await call(port, '/api/reuse-2', { host, cookie })
    const second = relayedValue(upstream.seen.at(-1))
    assert.ok(first, '第一次转发要带回环凭据')
    assert.ok(second, '第二次转发要带回环凭据')
    assert.equal(second, first, '同一 authority 在有效期内应复用同一张凭据')
  })

  it('POST 也会转发', async () => {
    const port = door.port() ?? 0
    const host = `192.168.3.197:${String(port)}`
    const result = await call(port, '/api/submit', { method: 'POST', host, cookie })
    assert.equal(result.status, 200)
    assert.equal(upstream.seen.at(-1)?.method, 'POST')
  })

  it('凭据不对就不转发', async () => {
    const port = door.port() ?? 0
    const host = `192.168.3.197:${String(port)}`
    const before = upstream.seen.length
    const result = await call(port, '/api/thing', { method: 'POST', host, cookie: `${cookieName(host)}=v1.bad.bad` })
    assert.equal(result.status, 403)
    assert.equal(upstream.seen.length, before)
  })

  it('别的主机的凭据不算数', async () => {
    const port = door.port() ?? 0
    const { status, body } = await call(port, '/', { host: `10.0.0.7:${String(port)}`, cookie })
    assert.equal(status, 200)
    assert.match(body, /document\.cookie = /u)
  })

  it('HEAD 请求没有凭据也回页面', async () => {
    const result = await call(door.port() ?? 0, '/', { method: 'HEAD' })
    assert.equal(result.status, 200)
  })

  it('找不到 DSH 端口时明确报错，不转发', async () => {
    const orphan = createDoor(
      { door: true, doorPort: 0, days: DAYS, targetPort: 0 },
      { webPort: () => undefined, log: () => {} },
    )
    await new Promise(resolve => setTimeout(resolve, 60))
    const result = await call(orphan.port() ?? 0, '/')
    assert.equal(result.status, 503)
    orphan.close()
  })

  it('Host 不合法时拒绝', async () => {
    const port = door.port() ?? 0
    assert.equal((await call(port, '/', { host: 'no-port' })).status, 400)
    assert.equal((await call(port, '/', { host: 'a:0' })).status, 400)
    assert.equal((await call(port, '/', { host: 'a:99999' })).status, 400)
  })
})

describe('WebSocket 升级', () => {
  let upstream
  let door
  let cookie

  before(async () => {
    // 上游只接受带正确回环凭据的升级，并回一段数据。
    upstream = http.createServer((_request, response) => { response.writeHead(200); response.end('plain') })
    upstream.on('upgrade', (request, socket) => {
      const relayed = (request.headers.cookie ?? '').split('; ')
        .find(part => part.startsWith('dsh-auth-'))
      const authority = `127.0.0.1:${String(upstream.address().port)}`
      const ok = relayed !== undefined
        && relayed.split('=')[0] === cookieName(authority)
        && request.headers.host === authority
        && request.headers.origin === `http://${authority}`
      if (!ok) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return }
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\n\r\n`)
      setTimeout(() => { socket.write('hello-from-dsh') }, 50)
    })
    await new Promise(resolve => { upstream.listen(0, '127.0.0.1', resolve) })
    process.env.DSH_HOME = writeCredentials(mkdtempSync(join(tmpdir(), 'door-ws-')), SECRET)
    door = createDoor(
      { door: true, doorPort: 0, days: DAYS, targetPort: upstream.address().port },
      { webPort: () => upstream.address().port, log: () => {} },
    )
    await new Promise(resolve => setTimeout(resolve, 60))
    const page = await call(upstream.address().port === 0 ? 0 : door.port(), '/', {
      host: `192.168.3.197:${String(door.port())}`,
    })
    cookie = pageCookie(page.body)
  })
  after(() => { door.close(); upstream.close() })

  it('带凭据时升级成功并双向通', async () => {
    const port = door.port()
    const result = await new Promise((resolve, reject) => {
      const request = http.request({
        host: '127.0.0.1', port, path: '/api/remote.mux',
        headers: {
          host: `192.168.3.197:${String(port)}`,
          cookie,
          origin: `http://192.168.3.197:${String(port)}`,
          connection: 'Upgrade', upgrade: 'websocket',
          'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        },
      })
      request.on('upgrade', (response, socket) => {
        const chunks = []
        socket.on('data', chunk => chunks.push(chunk))
        setTimeout(() => { socket.destroy(); resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString('utf8') }) }, 500)
      })
      request.on('response', response => {
        const chunks = []
        response.on('data', chunk => chunks.push(chunk))
        response.on('end', () => resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString('utf8') }))
      })
      request.on('error', reject)
      request.end()
    })
    assert.equal(result.status, 101, JSON.stringify(result))
    assert.equal(result.body, 'hello-from-dsh')
  })

  it('没有凭据时拒绝升级', async () => {
    const port = door.port()
    const status = await new Promise((resolve, reject) => {
      const request = http.request({
        host: '127.0.0.1', port, path: '/api/remote.mux',
        headers: {
          host: `192.168.3.197:${String(port)}`,
          connection: 'Upgrade', upgrade: 'websocket',
          'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        },
      })
      request.on('upgrade', response => resolve(response.statusCode))
      request.on('response', response => resolve(response.statusCode))
      request.on('error', reject)
      request.end()
    })
    assert.equal(status, 401)
  })
})

describe('页面模板', () => {
  it('把目标与凭据都按字面写进页面', () => {
    const html = doorPage('h:1', { name: 'n', value: 'v' }, 1)
    assert.match(html, /document\.cookie = "n=v; path=\/; max-age=86400/u)
    assert.match(html, /location\.replace\("http:\/\/h:1\/"\)/u)
  })
})

describe('apply 在 webServer 尚未挂载时不炸', () => {
  /**
   * 2026-12-11 生产事故的真实形态：apply() 执行时 `ctx.webServer` 这个**服务对象
   * 本身还不存在**（不是「存在但 port 为 undefined」，而是整个属性缺失——服务尚未
   * 挂载到 ctx 上）。
   *
   * 旧实现 `webPort: () => ctx.webServer.port` 在每个门请求到来时读 `ctx.webServer`，
   * 此时抛 TypeError: Cannot read properties of undefined (reading 'port'）——
   * 落到 respondToDoor 的 catch 分支，对外表现为 503「找不到 DSH 的端口」，
   * 且此后永不恢复（webServer 后来挂上了也不会重试）。
   *
   * 修复改用 ctx.inject(['webServer'], cb) 跟随服务生命周期：服务未就绪时
   * liveWebPort 保持 undefined（门回 503 等人来读，不抛错）；服务就绪后回调赋值，
   * 端口随即可读。
   */
  it('ctx 无 webServer 时 apply 不抛错，且服务就绪后端口可读', async () => {
    const previousHome = process.env.DSH_HOME
    process.env.DSH_HOME = writeCredentials(mkdtempSync(join(tmpdir(), 'door-life-')), SECRET)
    const upstream = await startUpstream()
    const effects = []
    let injectCallback
    // 关键：这里**不给** ctx.webServer 属性，模拟服务尚未挂载。
    const ctx = {
      inject: (_services, cb) => { injectCallback = cb },
      effect: (fn) => { effects.push(fn) },
    }
    const loopbackPort = await freePort()

    try {
      // 旧实现在这一步之后的首次请求就会 TypeError→503 且永不恢复。
      assert.doesNotThrow(
        () => apply(ctx, { door: true, doorPort: loopbackPort, days: DAYS, targetPort: 0 }),
        'webServer 未挂载时 apply 不应抛错',
      )
      await waitTcp(loopbackPort, 3000)
      const authority = `127.0.0.1:${String(loopbackPort)}`

      // ① 服务未就绪：门回 503（明确报错，不是崩溃）
      const before = await call(loopbackPort, '/', { host: authority })
      assert.equal(before.status, 503)
      assert.match(before.body, /找不到 DSH 的端口/)

      // ② 服务挂载就绪（cordis 在依赖就绪时回调 ctx.inject 的 cb）
      assert.equal(typeof injectCallback, 'function', 'ctx.inject 应被调用以跟随服务生命周期')
      injectCallback({ webServer: { port: upstream.port } })

      // ③ 门必须立刻能读到新端口，不再 503
      const after = await call(loopbackPort, '/', { host: authority, headers: { connection: 'close' } })
      assert.equal(after.status, 200, '服务就绪后不应再报找不到端口')
      assert.doesNotMatch(after.body, /找不到 DSH 的端口/)
      assert.match(after.body, /<!doctype html>/i, '应回进门页（无凭据时先给页面再转发）')
    } finally {
      for (const fn of effects) { try { fn() } catch { /* 清理失败不掩盖断言 */ } }
      upstream.close()
      process.env.DSH_HOME = previousHome
    }
  })
})
describe('targetPort 漏写时不误判', () => {
  /**
   * 整体替换式的 patch 若漏写 targetPort，config.targetPort 是 undefined。
   * 旧判断 `config.targetPort !== 0` 对 undefined 为真 → 直接把 undefined 当端口，
   * 绕过 webPort 发现，门恒回 503「找不到 DSH 的端口」。
   * 2026-12-11 生产实证踩到此坑（生产 patch 只写了 door/doorPort 两键）。
   * 修法：只有「配了正整数」才用，否则一律走 webPort 发现。
   */
  it('targetPort 未配置时走 webPort 发现，而非把 undefined 当端口', async () => {
    const previousHome = process.env.DSH_HOME
    process.env.DSH_HOME = writeCredentials(mkdtempSync(join(tmpdir(), 'door-tp-')), SECRET)
    const upstream = await startUpstream()
    const effects = []
    let injectCallback
    const ctx = {
      inject: (_services, cb) => { injectCallback = cb },
      effect: (fn) => { effects.push(fn) },
    }
    const loopbackPort = await freePort()

    try {
      // 刻意**不传** targetPort（模拟 patch 漏写）。
      apply(ctx, { door: true, doorPort: loopbackPort, days: DAYS })
      await waitTcp(loopbackPort, 3000)
      injectCallback({ webServer: { port: upstream.port } })
      await new Promise(r => setTimeout(r, 80))

      const authority = `127.0.0.1:${String(loopbackPort)}`
      const res = await call(loopbackPort, '/', { host: authority, headers: { connection: 'close' } })
      assert.equal(res.status, 200, 'targetPort 漏写时应回退到 webPort 发现，而不是 503')
      assert.doesNotMatch(res.body, /找不到 DSH 的端口/)
      assert.match(res.body, /<!doctype html>/i)
    } finally {
      for (const fn of effects) { try { fn() } catch { /* 清理失败不掩盖断言 */ } }
      upstream.close()
      process.env.DSH_HOME = previousHome
    }
  })
})
