/**
 * 治理根解析与 wiki 仓读取的回归钉（2026-11-15 拍板 B：wiki 独立仓 + project 层级）。
 *
 * 被测的是 lib/server.js 的三个纯/半纯函数：
 *   - projectOfRemote：git remote URL → project 名（末段去 .git）；
 *   - resolveGovernance：cwd → 治理根（**硬切无回落**：解析不到就报错）；
 *   - collectSnapshot 的治理根读取面（.plan/.archive/docs/adr/CONTEXT.md 全在
 *     wiki 的 project 目录下，只有 .scratch 仍在项目仓）。
 *
 * 以及围栏扩展：原型预览与写回允许落 cwd **或** 治理根内，跨 project 仍拒。
 * 跑 `node --test test/`。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  collectSnapshot, projectOfRemote, resolveGovernance, wikiRoot,
  prototypePathError, writePathError,
} from '../lib/server.js'

const w = async (root, rel, content = '') => {
  const p = join(root, rel)
  await mkdir(join(p, '..'), { recursive: true })
  await writeFile(p, content)
}

// ─── projectOfRemote ────────────────────────────────────────────────────────

test('projectOfRemote takes the last segment, dropping .git', () => {
  // 三种 remote 形态（scp 风格 / https / ssh URL）都落在末段上。
  assert.equal(projectOfRemote('git@github.com:huzilin/dsh-plugin'), 'dsh-plugin')
  assert.equal(projectOfRemote('git@github.com:huzilin/dsh-plugin.git'), 'dsh-plugin')
  assert.equal(projectOfRemote('https://gitlab.huzilin.com/github/my-wiki.git'), 'my-wiki')
  assert.equal(projectOfRemote('https://gitlab.huzilin.com/github/my-wiki'), 'my-wiki')
  assert.equal(projectOfRemote('ssh://host/org/repo.git'), 'repo')
  // 尾部斜杠不改变结果（clone URL 手抄时常见）。
  assert.equal(projectOfRemote('https://host/org/repo.git/'), 'repo')
})

test('projectOfRemote returns null for unusable remotes', () => {
  assert.equal(projectOfRemote(''), null)
  assert.equal(projectOfRemote('   '), null)
  assert.equal(projectOfRemote(undefined), null)
  assert.equal(projectOfRemote('/'), null)
  // 只有 .git 没有仓名：不是合法 project 名。
  assert.equal(projectOfRemote('git@host:org/.git'), null)
})

// ─── wikiRoot ───────────────────────────────────────────────────────────────

test('wikiRoot honours DSH_PLAN_WIKI_ROOT and defaults under ~/workdir/my-wiki', () => {
  assert.equal(wikiRoot({ DSH_PLAN_WIKI_ROOT: '/srv/wiki' }), '/srv/wiki')
  // 空串视同未设（部署脚本常写 `DSH_PLAN_WIKI_ROOT=`）。
  const fallback = wikiRoot({ DSH_PLAN_WIKI_ROOT: '' })
  assert.match(fallback, /workdir\/my-wiki$/)
})

// ─── resolveGovernance：硬切无回落 ──────────────────────────────────────────

test('resolveGovernance resolves <wikiRoot>/<project> and fails loudly when absent', async () => {
  const wiki = await mkdtemp(join(tmpdir(), 'planview-wiki-'))
  const repo = await mkdtemp(join(tmpdir(), 'planview-repo-'))
  await mkdir(join(wiki, 'my-proj'), { recursive: true })

  const ok = await resolveGovernance(repo, { wikiRoot: wiki, project: 'my-proj' })
  assert.equal(ok.project, 'my-proj')
  assert.equal(ok.governanceRoot, join(wiki, 'my-proj'))
  assert.equal(ok.wikiRoot, wiki)

  // 硬切（拍板 B）：wiki 下没有这个 project 就报错，**不回落项目仓内 .plan**——
  // 哪怕项目仓里真有一个 .plan/ 也一样。
  await w(repo, '.plan/approval/待拍板-old.md', '---\nstatus: pending\n---\n')
  await assert.rejects(
    () => resolveGovernance(repo, { wikiRoot: wiki, project: 'ghost' }),
    /wiki 仓中缺少 project "ghost"/,
  )
})

test('resolveGovernance reports an unusable cwd instead of guessing a project', async () => {
  const repo = await mkdtemp(join(tmpdir(), 'planview-nogit-'))
  // 非 git 仓：gitOriginUrl 返回 null → 显式报错，不拿目录名当 project 兜底。
  await assert.rejects(() => resolveGovernance(repo), /无法确定 project/)
})

// ─── collectSnapshot：全部 plan 产物都在 wiki 的 project 层 ──────────────────

test('collectSnapshot reads .scratch/.plan/.archive/docs/CONTEXT from the governance root', async () => {
  const wiki = await mkdtemp(join(tmpdir(), 'planview-wiki-'))
  const repo = await mkdtemp(join(tmpdir(), 'planview-repo-'))
  const gov = join(wiki, 'my-proj')

  // 工作面也在 wiki（2026-11-15 二次拍板：.scratch 一并迁入）。
  await w(gov, '.scratch/wayfinder/map.md', '# map\n')
  await w(gov, '.scratch/wayfinder/issues/01-a.md', '---\ntype: task\n---\n# 01\n')

  // 治理件（wiki 的 project 层）：审批档、台账、qa、ADR、CONTEXT、归档轮。
  await w(gov, '.plan/approval/待拍板-a-20260930.md', '---\nstatus: pending\n---\n')
  await w(gov, '.plan/ledger/L1.md', '---\ntype: ledger\n---\n')
  await w(gov, '.plan/qa/cases-sop.md', '---\ntype: qa-cases\n---\n')
  await w(gov, 'docs/adr/0007-adr-storage.md', '---\nstatus: accepted\n---\n# ADR-0007\n')
  await w(gov, 'CONTEXT.md', '# 词汇表\n')
  await w(gov, '.archive/rounds/2026-09-01-r1/map.md', '# old map\n')
  await w(gov, '.archive/README.md', '| round-id | 主题 |\n|:--|:--|\n| `2026-09-01-r1` | 首轮 |\n')

  // 项目仓里的 .plan/.scratch/CONTEXT 是历史残留：硬切后**一条都不得**被读进来
  // （否则同一份账两处真相）。
  await w(repo, '.plan/approval/待拍板-stale.md', '---\nstatus: pending\n---\n')
  await w(repo, '.scratch/stale-effort/map.md', '# 仓内残留图\n')
  await w(repo, 'CONTEXT.md', '# 项目仓旧词表\n')

  const snap = await collectSnapshot(repo, null, await resolveGovernance(repo, { wikiRoot: wiki, project: 'my-proj' }))

  assert.deepEqual(snap.governance, { project: 'my-proj', wikiRoot: wiki, root: gov })
  // 工作面也来自 wiki
  assert.equal(snap.efforts.length, 1)
  assert.ok(snap.efforts[0].dir.startsWith(join(gov, '.scratch')))
  // 治理件来自 wiki
  assert.equal(snap.contextRaw, '# 词汇表\n')
  assert.deepEqual(snap.rounds.ids, ['2026-09-01-r1'])
  const paths = snap.files.map(f => f.path)
  assert.ok(paths.includes(join(gov, '.plan/approval/待拍板-a-20260930.md')))
  assert.ok(paths.includes(join(gov, '.plan/ledger/L1.md')))
  assert.ok(paths.includes(join(gov, 'docs/adr/0007-adr-storage.md')))
  // 残留的仓内 .plan/.scratch/CONTEXT 一条都不进来
  assert.ok(!paths.some(p => p.startsWith(join(repo, '.plan'))))
  assert.ok(!paths.some(p => p.startsWith(join(repo, '.scratch'))))
  assert.ok(!paths.some(p => p === join(repo, 'CONTEXT.md')))
  // ADR 组与审批组的分流不变
  assert.equal(snap.files.find(f => f.group === 'adr')?.name, '0007-adr-storage.md')
})

test('collectSnapshot reads a historical round from the wiki archive root', async () => {
  const wiki = await mkdtemp(join(tmpdir(), 'planview-wiki-'))
  const repo = await mkdtemp(join(tmpdir(), 'planview-repo-'))
  const gov = join(wiki, 'my-proj')
  await w(gov, '.archive/rounds/2026-09-01-r1/map.md', '# old map\n')
  await w(gov, '.archive/rounds/2026-09-01-r1/old-effort/spec.md', '# old spec\n')
  // 项目仓里同名轮目录不存在——轮快照整份在 wiki 里。
  const snap = await collectSnapshot(repo, '2026-09-01-r1', await resolveGovernance(repo, { wikiRoot: wiki, project: 'my-proj' }))
  assert.equal(snap.efforts.length, 2) // 轮根自身（hasMapHere）+ 子目录 effort
  assert.ok(snap.efforts.every(e => e.dir.startsWith(join(gov, '.archive'))))
})

// ─── 围栏：只有治理根，跨 project 仍拒 ─────────────────────────────────────

test('prototypePathError admits only the governance root', () => {
  const gov = '/work/my-wiki/my-proj'
  // 现行 effort 原型与历史轮原型现在都在治理根下
  assert.equal(prototypePathError('/work/my-wiki/my-proj/.scratch/e1/prototype/flow.html', gov), null)
  assert.equal(prototypePathError('/work/my-wiki/my-proj/.archive/rounds/2026-09-01-r1/e1/prototype/flow.html', gov), null)
  // 形状/位置都不对
  assert.match(prototypePathError('/etc/passwd', gov), /outside workspace/)
  // 项目仓里的残留 .scratch 不再是合法读面
  assert.match(prototypePathError('/work/repo/.scratch/e1/prototype/flow.html', gov), /outside workspace/)
  assert.match(prototypePathError('/work/my-wiki/other-proj/.archive/rounds/r/e/prototype/x.html', gov), /outside workspace/)
  assert.match(prototypePathError('/work/my-wiki/my-proj/.scratch/e1/spec.md', gov), /not an effort prototype/)
  // 治理根未知（null）= 一切拒
  assert.match(prototypePathError('/work/my-wiki/my-proj/.scratch/e1/prototype/flow.html', null), /outside workspace/)
})

test('writePathError admits only the governance root, not sibling projects', () => {
  const gov = '/work/my-wiki/my-proj'
  assert.equal(writePathError('/work/my-wiki/my-proj/.scratch/e1/issues/01.md', gov), null)
  assert.equal(writePathError('/work/my-wiki/my-proj/.plan/approval/待拍板-a.md', gov), null)
  // 兄弟 project 是另一个治理根：跨 project 写仍在围栏外。
  assert.match(writePathError('/work/my-wiki/other/.plan/approval/x.md', gov), /outside workspace/)
  // 项目仓 cwd 不再是合法写面（全量迁移后那里没有 plan 产物）
  assert.match(writePathError('/work/repo/.scratch/e1/issues/01.md', gov), /outside workspace/)
  // 只共享前缀的路径不是内部路径
  assert.match(writePathError('/work/my-wiki/my-proj-2/x.md', gov), /outside workspace/)
})
