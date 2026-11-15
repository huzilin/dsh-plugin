/**
 * 图进度百分比的口径回归钉（2026-10-02 用户拍板两条变更）。
 *
 * 变更① 四类单据全计：分母从「只数工单」扩为 `ticket`/`approval`/`ledger`/
 *        `qa-defect` 全计，完成判据**各按自己坐标系**（协议明文「四套状态机互不
 *        套用」）：ticket=displayStatus 判 done（收口节或正文 `**Status:**` 行）；
 *        approval=不再 pending；ledger=已销/已转票；qa-defect=已关闭。
 * 变更② 实施图缺 `qa/cases.md` → 完成度**封顶 80%**（用户选定「封顶」而非加权）。
 * 变更③（2026-10-03 用户需求）有测例但缺执行验收记录 `qa/test.md` → **封顶 90%**，
 *        `lockPct/lockKind` 标出锁档（20=cases / 10=test），两档互斥取深。
 *
 * 另钉住票态推导已切到**唯一真相源**（plan-protocol §三 推导形态）：只看正文
 * 收束节，不再读 frontmatter `status` 别名词表（done/closed/complete/… 已删）。
 *
 * 被测实现从构建产物抽取（`.tsx` 无法被 node 直接 import），
 * 跑之前需先 `npx tsdown --config tsdown.standalone.ts`。跑 `node --test test/`。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectSnapshot } from '../lib/server.js'

// 从产物里抽取实现所需的一整套函数与常量。抽取失败要**显式报错**——静默抽空会
// 变成「测试恒过」的假保护（本次开发中真的踩过：漏抽 isPending 导致 ticketKind
// 抛错、漏抽常量导致全部判成 note，都被错误地当成「结果是 0%」）。
async function loadImpl() {
  const b = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  const grab = (n) => {
    const i = b.indexOf(`function ${n}(`)
    if (i >= 0) {
      let d = 0
      for (let k = b.indexOf('{', i); k < b.length; k++) {
        if (b[k] === '{') d++
        else if (b[k] === '}') { d--; if (d === 0) return b.slice(i, k + 1) }
      }
    }
    // 箭头函数：`const n = (...) => (...)`，表达式里可能含 `??`、分号等，
    // 故按「到该行末的分号」截取，不能用 `[^;]+` 草率匹配。
    const m = b.match(new RegExp(`const ${n} = \\([^)]*\\) => [^\\n]*;`))
    if (m) return m[0]
    throw new Error(`产物里抽不到 ${n} —— 客户端未重建？先跑 tsdown`)
  }
  const cut = (marker, end) => {
    const i = b.indexOf(marker)
    assert.ok(i >= 0, `产物里找不到常量 ${marker}`)
    return b.slice(i, b.indexOf(end, i) + end.length)
  }
  let code = ''
  code += cut('const LEDGER_STATES = [', ']') + ';'
  code += cut('const DEFECT_CLOSED =', ');') + ';'
  code += cut('const TICKET_TYPES =', ');') + ';'
  code += cut('const ROOT_GROUP =', ';') + ';'
  for (const n of ['stripFences', 'hasSection', 'statusWord', 'isPending', 'displayStatus',
    'parseLedgerEntries', 'parseDefectEntries', 'parseDefectFile', 'defectStateWord',
    'ticketKind', 'isSettled', 'isSpecArchived', 'effortProgress',
    // 2026-10-02 载体迁移新增：票的 status 现从正文读取，解析链需要这两个。
    'bodyField']) code += grab(n) + '\n'
  code += 'return { effortPct: (o,d,c,t,k,s) => effortProgress(o,d,c,t,k,s).pct, effortProgress, displayStatus, ticketKind, hasSection, isSpecArchived, bodyField, isSettled }'
  return new Function(code)()
}

const W = async (root, rel, content) => {
  const p = join(root, rel)
  await mkdir(join(p, '..'), { recursive: true })
  await writeFile(p, content)
}
const ANSWER = '---\ntype: task\n---\n\n# t\n\n## Answer\n\n做完了\n'
const OPEN = '---\ntype: task\n---\n\n# t\n\n正文\n'

// 建真实临时仓并跑真实收集器；再把 snapshot 复原成客户端形态的票对象。
// status 走**与生产同一套规则**（2026-10-02：正文 `**Status:**` 优先，frontmatter
// 回退）——用 extractor 里那份 bodyField，别在测试里另写一份正则（两处会漂移）。
async function fixture(files) {
  const M = await loadImpl()
  const root = await mkdtemp(join(tmpdir(), 'effort-pct-'))
  // 治理根（2026-11-15 拍板 B 全量迁移）：`.scratch/`、`.plan/`、`.archive/`、
  // `docs/`、`CONTEXT.md` 全部落 wiki 的 project 层，项目仓不再有 plan 目录。
  const governanceRoot = join(root, 'wiki', 'pct-proj')
  await mkdir(governanceRoot, { recursive: true })
  await W(governanceRoot, '.scratch/alpha/map.md', '# map\n')
  for (const [rel, c] of files) {
    await W(governanceRoot, rel, c)
  }
  const snap = await collectSnapshot(root, null, { project: 'pct-proj', wikiRoot: join(root, 'wiki'), governanceRoot })
  const dir = snap.efforts[0].dir // 真实 effort dir 是绝对路径
  const tickets = snap.files.filter(f => /\.md$/.test(f.name)).map(f => {
    const m = f.content.match(/^---\n([\s\S]*?)\n---/)
    const fm = m ? m[1] : ''
    const body = m ? f.content.slice(m[0].length) : f.content
    const gv = (k) => fm.match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1]?.trim()
    return {
      file: f.name, id: f.name.replace(/\.md$/, ''), title: f.name,
      type: gv('type'), status: M.bodyField(body, 'Status') ?? gv('status'), body,
      claimedBy: gv('claimed_by'), outOfScope: false, blockedBy: [], assets: [],
      effort: dir,
    }
  })
  return { dir, tickets }
}

const pctOf = async (files) => {
  const M = await loadImpl()
  const { dir, tickets } = await fixture(files)
  const cases = tickets.filter(t => /cases\.md$/.test(t.file))
  const tests = tickets.filter(t => /^test(-.*)?\.md$/.test(t.file))
  return M.effortPct(tickets, dir, cases, tests, 'impl')
}

test('all four document types count toward the denominator', async () => {
  // 每例都是「2 张 done 工单 + 1 张未结案单据」→ 2/3 = 67%。
  // 旧口径只数工单，三例都会算成 100%——正是本条要钉的差别。
  const UNSETTLED = [
    ['pending 待拍板', '.plan/approval/待拍板-x.md', '---\ntype: approval\nstatus: pending\n---\n\n# t\n'],
    ['在挂台账', '.scratch/alpha/ledger/挂账-01.md', '---\ntype: ledger\n---\n\n# 挂账-01 x\n- 状态: 在挂\n- 卡点: y\n'],
    ['待修复缺陷', '.scratch/alpha/qa/DEF-x-01.md', '---\ntype: qa-defect\n---\n\n# DEF-01 x\n- 严重度: 高\n- 状态: 待修复\n'],
  ]
  for (const [name, rel, content] of UNSETTLED) {
    const pct = await pctOf([
      ['.scratch/alpha/tickets/01-a.md', ANSWER],
      ['.scratch/alpha/tickets/02-b.md', ANSWER],
      [rel, content],
    ])
    assert.equal(pct, 67, `未结案的${name}必须计入分母（旧口径只数工单 = 100%）`)
  }
})

test('settled forms of each type count as complete', async () => {
  // 工单 done + 审批 closed + 缺陷已关闭 → 三者全结案 = 100% 票分；
  // 但该图缺 cases.md，实施图封顶 80%。
  const pct = await pctOf([
    ['.scratch/alpha/tickets/01-a.md', ANSWER],
    ['.plan/approval/已拍板-x.md', '---\ntype: approval\nstatus: closed\n---\n\n# t\n'],
    ['.scratch/alpha/qa/DEF-x-01.md', '---\ntype: qa-defect\n---\n\n# DEF-01 x\n- 状态: 已关闭\n'],
  ])
  assert.equal(pct, 80, '三者都已结案 → 票分 100%，但缺 cases.md 封顶 80')
  // 对照：把审批换成仍 pending，应掉到 67%
  const mixed = await pctOf([
    ['.scratch/alpha/tickets/01-a.md', ANSWER],
    ['.plan/approval/待拍板-x.md', '---\ntype: approval\nstatus: pending\n---\n\n# t\n'],
    ['.scratch/alpha/qa/DEF-x-01.md', '---\ntype: qa-defect\n---\n\n# DEF-01 x\n- 状态: 已关闭\n'],
  ])
  assert.equal(mixed, 67, 'pending 审批应把已结案的 3 项拉低到 2/3')
})

test('implementation map without qa/cases.md caps at 80%', async () => {
  const capped = await pctOf([
    ['.scratch/alpha/tickets/01-a.md', ANSWER],
    ['.scratch/alpha/tickets/02-b.md', ANSWER],
  ])
  assert.equal(capped, 80, '实施图缺测例：全做完也只有 80%')
  // 有 cases.md 但没有执行验收记录（test.md）→ 放开一半，封顶 90（2026-10-03 需求）
  const halfOpen = await pctOf([
    ['.scratch/alpha/tickets/01-a.md', ANSWER],
    ['.scratch/alpha/tickets/02-b.md', ANSWER],
    ['.scratch/alpha/qa/cases.md', '# cases\n\n| A-1 | x |\n'],
  ])
  assert.equal(halfOpen, 90, '有测例缺测试文档：封顶 90')
  // cases.md 与 test.md 齐了才放开到 100%
  const full = await pctOf([
    ['.scratch/alpha/tickets/01-a.md', ANSWER],
    ['.scratch/alpha/tickets/02-b.md', ANSWER],
    ['.scratch/alpha/qa/cases.md', '# cases\n\n| A-1 | x |\n'],
    ['.scratch/alpha/qa/test.md', '# test\n\n验收结论：通过\n'],
  ])
  assert.equal(full, 100, '测例与执行验收记录齐备时应达 100%')
})

test('closure is read first: a closing section outranks the Status line', async () => {
  const M = await loadImpl()
  // 正文 `**Status:** resolved` 但**无收束节** → 仍算完成（写手的意图明确）。
  const { dir, tickets } = await fixture([
    ['.scratch/alpha/tickets/01-a.md', '# t\n\n**Status:** resolved\n\n正文\n'],
  ])
  const t = tickets[0]
  assert.equal(M.displayStatus(t), 'done', '正文 Status: resolved 应被识别为完成')
  // 反之：有 `## Answer` 时，`Status:` 行是惰性残留，不得把它拉回 open
  const { tickets: t2 } = await fixture([
    ['.scratch/alpha/tickets/02-b.md', '# t\n\n**Status:** open\n\n## Answer\n结论\n'],
  ])
  assert.equal(M.displayStatus(t2[0]), 'done', '收束节优先于 Status 行')
})

test('legacy frontmatter status is still read (pre-migration docs must not break)', async () => {
  const M = await loadImpl()
  // 迁移前的票把状态写在 frontmatter；回扫完成前页面不能瞎。
  const { tickets } = await fixture([
    ['.scratch/alpha/tickets/01-a.md', '---\ntype: task\nstatus: open\n---\n\n# t\n\n正文\n'],
  ])
  assert.equal(M.displayStatus(tickets[0]), 'open', '存量 frontmatter status: open 仍可读')
})

test('hasSection ignores headings quoted inside fenced code blocks', async () => {
  const M = await loadImpl()
  // 协议点名的坑：讨论票格式的票会在正文里引用 `## Answer`
  const quoted = '# t\n\n## Question\n格式例如：\n\n```\n## Answer\n结论\n```\n'
  assert.equal(M.hasSection(quoted, 'Answer'), false, '围栏内引用的 ## Answer 不得让票自我收口')
  // 单向豁免：收束节整块是围栏仍算写过
  const fencedBody = '# t\n\n## Question\nq\n\n## Answer\n```\n交付要点\n```\n'
  assert.equal(M.hasSection(fencedBody, 'Answer'), true, '收束节整块为围栏仍算写过')
})

// ─── 2026-10-02 新增两条（第一条口径已于 2026-10-05 翻转） ──────────────────

const SPEC_ARCHIVED = '---\ntype: spec\ndate: 2026-09-27\nstatus: superseded-by:docs/architecture.md\norigin: retrospective\n---\n\n# spec\n'
const SPEC_OPEN = '# spec\n\n## Problem Statement\n正文\n'

test('spec.md never enters the progress reading, archived or not', async () => {
  const M = await loadImpl()
  const T = (body) => ({
    file: 'x.md', id: 'x', title: 'x', type: 'task', status: undefined, body,
    claimedBy: undefined, outOfScope: false, effort: 'D', blockedBy: [], assets: [],
  })
  const ANS = T('# t\n\n## Answer\n\nx')
  const cases = [{ effort: 'D' }]
  const tests = [{ effort: 'D' }]
  const p = (n, spec) => M.effortProgress(Array.from({ length: n }, () => ANS), 'D', cases, tests, 'impl', spec).pct

  // 2026-10-05 用户拍板「spec 不算在进度里」，翻转 2026-10-02 的「占一个名额」：
  // 分子分母同去，票全做完即 100%，与 spec 归档与否无关。
  assert.equal(p(4, SPEC_OPEN), 100, '4 票全完 + spec 未归档 = 4/4（spec 不进进度）')
  assert.equal(p(4, SPEC_ARCHIVED), 100, 'spec 归档与否同读数')
  assert.equal(p(2, SPEC_OPEN), 100, '2 票全完 = 2/2')
  assert.equal(p(2, undefined), 100, '无 spec 文件同样不占名额')
  // 提醒仍在：字段保留供卡片那行「📄 spec 未归档」使用，只是不再影响百分比。
  const open = M.effortProgress([ANS], 'D', cases, tests, 'impl', SPEC_OPEN)
  assert.equal(open.specCounted, true, '实施图有 spec 时 specCounted=true（提醒要用）')
  assert.equal(open.specArchived, false, '未归档')
  assert.equal(open.pct, 100, '提醒不得回灌进度')
  // 推演图无 spec.md，字段恒 false。
  const spec = M.effortProgress([ANS, ANS], 'D', cases, tests, 'speculation', SPEC_OPEN)
  assert.equal(spec.pct, 100, '推演图不计 spec')
  assert.equal(spec.specCounted, false, '推演图 specCounted 应为 false')
})

test('isSpecArchived only honours the two protocol-sanctioned locations', async () => {
  const M = await loadImpl()
  assert.equal(M.isSpecArchived(SPEC_ARCHIVED), true, 'frontmatter status: superseded-by 应判为已归档')
  assert.equal(M.isSpecArchived(SPEC_OPEN), false, '无标记应判为未归档')
  assert.equal(M.isSpecArchived(undefined), false, '无 spec 文件不算已归档')
  // 头部 10 行内的引用块形态（协议允许的第二处）。
  assert.equal(M.isSpecArchived('# spec\n\n> superseded-by: docs/architecture.md\n\n## P\n'), true, '头部引用块应判为已归档')
  // 协议明写「埋正文深处不算」——否则一份「提及」别人被取代的 spec 会自我误判。
  const buried = '# spec\n\n' + 'x\n'.repeat(20) + 'status: superseded-by:y\n'
  assert.equal(M.isSpecArchived(buried), false, '10 行之后的标记不算（协议明写）')
})

test('locked flag marks a structural ceiling that cannot be reached', async () => {
  const M = await loadImpl()
  const T = (body) => ({
    file: 'x.md', id: 'x', title: 'x', type: 'task', status: undefined, body,
    claimedBy: undefined, outOfScope: false, effort: 'D', blockedBy: [], assets: [],
  })
  const ANS = T('# t\n\n## Answer\n\nx')
  // 缺测例 → 锁 20 档（lockKind 'cases'），且封顶 80%
  const noCases = M.effortProgress([ANS, ANS], 'D', [], [], 'impl', SPEC_ARCHIVED)
  assert.equal(noCases.locked, true, '缺测例应置 locked')
  assert.equal(noCases.lockPct, 20, '缺测例锁右 20%')
  assert.equal(noCases.lockKind, 'cases', '缺测例档位标识为 cases')
  assert.equal(noCases.pct, 80, '缺测例封顶 80')
  // 有测例缺测试文档 → 锁 10 档（lockKind 'test'），封顶 90%（2026-10-03 需求）
  const noTest = M.effortProgress([ANS, ANS], 'D', [{ effort: 'D' }], [], 'impl', SPEC_ARCHIVED)
  assert.equal(noTest.locked, true, '有测例缺测试文档也应 locked')
  assert.equal(noTest.lockPct, 10, '缺测试文档锁右 10%')
  assert.equal(noTest.lockKind, 'test', '缺测试文档档位标识为 test')
  assert.equal(noTest.pct, 90, '缺测试文档封顶 90')
  // 两档不叠加：缺测例的图即便同时缺测试文档也只锁 20
  const both = M.effortProgress([ANS, ANS], 'D', [], [], 'impl', SPEC_ARCHIVED)
  assert.equal(both.lockPct, 20, '两档互斥，取深的那档')
  // 测例与测试文档齐备 → 不 locked
  const withBoth = M.effortProgress([ANS, ANS], 'D', [{ effort: 'D' }], [{ effort: 'D' }], 'impl', SPEC_ARCHIVED)
  assert.equal(withBoth.locked, false, '测例与测试文档齐备不应 locked')
  assert.equal(withBoth.pct, 100)
  // 推演图不参与测例口径
  const spec = M.effortProgress([ANS], 'D', [], [], 'speculation', undefined)
  assert.equal(spec.locked, false, '推演图不置 locked')
  assert.equal(spec.lockPct, 0, '推演图锁区为 0')
  // 当前进度低于上限时，locked 仍应为 true——它标的是「结构性缺口存在」，
  // 而非「此刻被截断」；后者会让标识在半途忽然消失，读作问题已解决。
  // 1 done + 1 open ⇒ 分子 1 / 分母 2 = 50%（spec 自 2026-10-05 起不进进度，
  // 故不再是旧的 2/3——分子里那 1 分曾来自「已归档的 spec」）。
  const low = M.effortProgress([ANS, T('# t\n\n正文')], 'D', [], [], 'impl', SPEC_ARCHIVED)
  assert.equal(low.pct, 50, '1/2：spec 归档与否都不再充数')
  assert.equal(low.locked, true, '进度低于上限也要标出结构性缺口')
  // 10% 档同理：进度 50% 低于 90 上限时锁区仍要标出
  const lowTest = M.effortProgress([ANS, T('# t\n\n正文')], 'D', [{ effort: 'D' }], [], 'impl', SPEC_ARCHIVED)
  assert.equal(lowTest.pct, 50, '进度 1/2 低于 90% 封顶，数值不被改写')
  assert.equal(lowTest.locked, true, '低于上限同样标出缺测试文档的结构性缺口')
})

// ─── 2026-10-04 新增：全局件不进图分母 ──────────────────────────────────────
//
// 缺陷成因（用户 2026-10-04 实测指出）：effortProgress 的两处调用点旧写法
// `t.effort === e.dir || t.effort === ROOT_GROUP` 把 `.plan/` 根层的全局件
// （全局台账 / 全局缺陷 / 根层审批档）算进了每一张图的分母，导致图进度被
// 与图无关的全局存量稀释。协议依据＝plan-protocol「全局件」条·判据归属：
// 「全局件目录（approval/ qa/ ledger/）不参与 effort 判据」＋ 2026-09-25 拍板
// 「全局台账不进地图页」。修法＝收窄写在 effortProgress 函数内部，调用点
// 即便仍传含全局件的集合也不会再被污染（本测试即钉这一点）。

test('global-scope documents (ROOT_GROUP) never enter a map denominator', async () => {
  const M = await loadImpl()
  const ROOT = '\u0000root'
  // status 走与生产同一套规则（正文 `**Status:**` 优先）——不要在这里手写
  // status 字段：生产对象的 t.status 是 deriveTicketStatus 解析出来的，测试若
  // 直接塞 undefined 会绕过解析链，把「未结案」单据误判成已结案。
  const T = (type, body, effort) => ({
    file: 'x.md', id: 'x', title: 'x', type, status: M.bodyField(body, 'Status'),
    body, claimedBy: undefined, outOfScope: false, effort, blockedBy: [], assets: [],
  })
  const ANS = T('task', '# t\n\n## Answer\n\nx', 'D')
  const cases = [{ effort: 'D' }], tests = [{ effort: 'D' }]

  // 全局件三种形态各一（全局台账在挂 / 全局缺陷待修复 / 根层审批档 pending），
  // 全部「未结案」——旧口径会拉到极低。
  const globalDocs = [
    T('ledger', '# 挂账-01 x\n- 状态: 在挂\n- 卡点: y\n', ROOT),
    T('qa-defect', '# DEF-01 x\n- 状态: 待修复\n', ROOT),
    T('approval', '# 待拍板-x\n\n**Status:** pending\n', ROOT),
  ]
  // 前置自检：三种全局件必须确实是「未结案」形态，否则本用例证明不了剔除行为。
  for (const d of globalDocs) {
    assert.equal(M.isSettled(d, M.ticketKind(d)), false, `${d.type} 构造为未结案，前置自检`)
  }
  // 调用点仍按旧写法传入含全局件的集合（回归防线：函数内部必须兜底剔除）。
  const withGlobals = M.effortProgress([ANS, ...globalDocs], 'D', cases, tests, 'impl', SPEC_ARCHIVED)
  assert.equal(withGlobals.pct, 100, '3 个全局件不得计入本图分母（1 票 done + spec 已归档 = 1/1）')

  // 对照：全局件换成同样形态但归属本图的单据，就必须计入（证明剔除的是归属、不是类型）。
  // 分母 = 1 done + 3 未结案 = 4；分子 = 1 done = 1 → 25%（spec 不进进度后不再是 2/5）。
  const localDocs = [
    T('ledger', '# 挂账-01 x\n- 状态: 在挂\n- 卡点: y\n', 'D'),
    T('qa-defect', '# DEF-01 x\n- 状态: 待修复\n', 'D'),
    T('approval', '# 待拍板-x\n\n**Status:** pending\n', 'D'),
  ]
  for (const d of localDocs) {
    assert.equal(M.isSettled(d, M.ticketKind(d)), false, `${d.type} 构造为未结案，前置自检`)
  }
  const withLocals = M.effortProgress([ANS, ...localDocs], 'D', cases, tests, 'impl', SPEC_ARCHIVED)
  assert.equal(withLocals.pct, 25, '本图自有的未结案单据必须计入（1/4 = 25%）')

  // 已结案的全局件同样不进分母——剔除是双向的，不只看它扣不扣分。
  const settledGlobals = [
    T('ledger', '# 挂账-01 x\n- 状态: 已销\n', ROOT),
    T('qa-defect', '# DEF-01 x\n- 状态: 已关闭\n', ROOT),
  ]
  for (const d of settledGlobals) {
    assert.equal(M.isSettled(d, M.ticketKind(d)), true, `${d.type} 构造为已结案，前置自检`)
  }
  const mixed = M.effortProgress([ANS, ...settledGlobals], 'D', cases, tests, 'impl', SPEC_ARCHIVED)
  assert.equal(mixed.pct, 100, '已结案的全局件也不得被算作本图成绩')
})

