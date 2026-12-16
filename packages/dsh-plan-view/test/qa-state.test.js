/**
 * effort 级 QA 三态聚合口径钉（2026-12-16）。
 *
 * 判断源 = 票面 frontmatter 三标记（qa_cases/qa_tested/qa_accepted，to/run-qa
 * 环按契约回写），不解析 qa/test.md 自由文本——执行记录只作详情入口。
 * accepted 只对被测票（qa_cases）判全验收：收口/探针等非被测票不参与，
 * 免得一张未写 qa_accepted 的非被测票永远挡住图级绿。
 *
 * 实现从构建产物抽取；跑之前需先 `npx tsdown --config tsdown.standalone.ts`。
 * 跑 `node --test test/qa-state.test.js`。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

async function loadImpl() {
  const b = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  const i = b.indexOf('function qaStateOf(')
  assert.ok(i >= 0, '产物里抽不到 qaStateOf —— 客户端未重建？先跑 tsdown')
  let d = 0
  for (let k = b.indexOf('{', i); k < b.length; k++) {
    if (b[k] === '{') d++
    else if (b[k] === '}') { d--; if (d === 0) return new Function(`${b.slice(i, k + 1)}; return qaStateOf`)() }
  }
  throw new Error('qaStateOf 函数体未闭合')
}

const T = (qaCases, qaTested, qaAccepted) => ({ qaCases, qaTested, qaAccepted })

test('no QA tickets: all three states false', async () => {
  const qaStateOf = await loadImpl()
  assert.deepEqual(qaStateOf([]), { cases: false, tested: false, accepted: false })
  assert.deepEqual(qaStateOf([T(false, false, false)]), { cases: false, tested: false, accepted: false })
})

test('cases built but not run: cases only', async () => {
  const qaStateOf = await loadImpl()
  const s = qaStateOf([T(true, false, false), T(false, false, false)])
  assert.deepEqual(s, { cases: true, tested: false, accepted: false })
})

test('any tested ticket marks the effort as run', async () => {
  const qaStateOf = await loadImpl()
  const s = qaStateOf([T(true, false, false), T(true, true, false)])
  assert.equal(s.cases, true)
  assert.equal(s.tested, true, '任一被测票 qa_tested 即已跑批')
  assert.equal(s.accepted, false, '未全验收不得判 accepted')
})

test('accepted requires every qa_cases ticket accepted; non-QA tickets do not block', async () => {
  const qaStateOf = await loadImpl()
  const s = qaStateOf([T(true, true, true), T(false, false, false), T(true, true, true)])
  assert.equal(s.accepted, true, '非被测票（收口/探针）不参与全验收判定')
  const partial = qaStateOf([T(true, true, true), T(true, true, false)])
  assert.equal(partial.accepted, false, '一张被测票未验收即不绿')
  const stray = qaStateOf([T(false, false, true)])
  assert.equal(stray.accepted, false, '只有非被测票带 qa_accepted 不算图级验收（qa 集为空）')
})
