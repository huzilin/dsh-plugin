/**
 * 挂账台账筛选回归钉（2026-12-03）：`ledgerStage` 只收两个参数
 * `(entry, mapTickets)`，三处调用曾误插 `effort` 作为第二实参，使
 * `mapTickets` 收到字符串；带 `- 阻塞:` 的条目会 `.find is not a function`
 * 崩溃，不带阻塞的条目阶段也算错——现象就是四个细分筛选全空白。
 *
 * 被测物是构建产物 `lib/client.js`（lazy-CJS bundle，源码 .tsx 无法直接 import）。
 * 跑前需 `npx tsdown --config tsdown.standalone.ts`。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const bundle = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

function extractFn(name) {
  const m = bundle.match(new RegExp(`function ${name}\\(([^)]*)\\)\\s*\\{`))
  assert.ok(m, `lib/client.js 里找不到 ${name}——客户端未重建？先跑 tsdown`)
  const brace = m.index + m[0].length - 1
  let depth = 0, i = brace
  for (; i < bundle.length; i++) {
    if (bundle[i] === '{') depth++
    else if (bundle[i] === '}') { depth--; if (depth === 0) break }
  }
  return bundle.slice(m.index, i + 1)
}

test('ledgerStage 签名恰为两个形参 (e, mapTickets)', () => {
  const m = bundle.match(/function ledgerStage\(([^)]*)\)/)
  assert.ok(m, '找不到 ledgerStage 定义')
  const params = m[1].split(',').map(s => s.trim()).filter(Boolean)
  assert.deepEqual(params, ['e', 'mapTickets'],
    'ledgerStage 形参数量或名字变了——三处调用与阶段计算需要同步复核')
})

test('三处 ledgerStage 调用都只传两个实参（无错位 effort）', () => {
  // 取出源码里所有 `ledgerStage(...)` 调用，排除函数定义本身。
  const calls = [...bundle.matchAll(/(?<!function )\bledgerStage\(([^()]*)\)/g)]
    .map(m => m[1].trim())
  assert.ok(calls.length >= 3, `只找到 ${calls.length} 处 ledgerStage 调用，预期至少 3 处`)
  for (const args of calls) {
    const n = args === '' ? 0 : args.split(',').length
    assert.equal(n, 2,
      `发现 ${n} 实参的 ledgerStage 调用 (${args})——effort 不该作为第二实参传入，mapTickets 会被字符串顶掉`)
  }
})

test('四个细分筛选把英文枚举映射到中文阶段词，不再直接 s === filter', () => {
  // 事故（2026-12-03）：stageOf 返回中文阶段，counts 用中文比对所以数字正常，
  // 但 shown 拿 s 直接比英文枚举 ready/blocked/spawned/closed，四个细分全空白。
  const i = bundle.indexOf('function LedgerView(')
  assert.ok(i >= 0, '找不到 LedgerView 定义')
  const fn = bundle.slice(i, bundle.indexOf('const stageCount', i))
  // 2026-12-16：standalone 构建把单次使用的 stageByFilter 内联为
  // `s === ({ready:"可启动",…}[filter] ?? filter)`，命名提取落空——两种形态都认，
  // 钉的是「英文枚举经映射表比对」这一行为，不钉变量名。
  const map = fn.match(/stageByFilter\s*=\s*\{([^}]*)\}/)
    ?? fn.match(/s === \(\{([^}]*)\}\[filter\]/)
  assert.ok(map, 'LedgerView.shown 缺少 stageByFilter 映射表（或其内联形态）')
  for (const [en, zh] of [['ready', '可启动'], ['blocked', '阻塞中'], ['spawned', '已转票'], ['closed', '已销']]) {
    assert.match(map[1], new RegExp(`${en}:\\s*["']${zh}["']`), `${en} 未映射到 ${zh}`)
  }
  assert.ok(!/return s === filter/.test(fn), 'shown 仍在直接拿中文阶段比英文枚举——点击必空白')
})

test('ledgerStage 行为：销账态原样保留，在挂态按依赖票实时判定', () => {
  const src = [
    'function hasSection(){ return false }',
    extractFn('displayStatus'),
    extractFn('ledgerStage'),
  ].join('\n')
  const { ledgerStage } = new Function(`${src}; return { ledgerStage }`)()
  const tickets = [
    { file: '07-ticket.md', status: 'done' },
    { file: '14-ticket.md', status: 'open' },
  ]
  const entry = (state, blocked) => ({ state, blocked })
  assert.equal(ledgerStage(entry('已销', []), tickets), '已销')
  assert.equal(ledgerStage(entry('已转票', []), tickets), '已转票')
  assert.equal(ledgerStage(entry('在挂', []), tickets), '可启动')
  assert.equal(ledgerStage(entry('在挂', ['07']), tickets), '可启动')
  assert.equal(ledgerStage(entry('阻塞中', ['14']), tickets), '阻塞中')
  assert.equal(ledgerStage(entry('阻塞中', ['07']), tickets), '可启动')
})
