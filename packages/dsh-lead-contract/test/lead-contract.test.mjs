import assert from 'node:assert/strict';
import test from 'node:test';

import * as mod from '../src/index.mjs';
import { apply, isRootAgent, name } from '../src/index.mjs';
import {
  AUTHOR_CONTRACT,
  DISPATCH_CONTRACT,
  REPORT_CONTRACT,
  SECTIONS,
} from '../src/contract.mjs';

/** 造一个能被 apply 监听、并按 agent 分别收集 section 的假 ctx。 */
function harness(rootOf) {
  const listeners = [];
  const sectionsByAgent = new Map();
  const ctx = {
    on(event, cb) {
      if (event === 'agent/created') listeners.push(cb);
    },
    subagents: rootOf ? { rootOf } : undefined,
  };
  const makeAgent = (id) => {
    const registered = [];
    sectionsByAgent.set(id, registered);
    return {
      id,
      ctx: {
        systemPrompt: {
          section(section) {
            registered.push(section);
          },
        },
      },
    };
  };
  const created = (agent) => {
    for (const cb of listeners) cb({ agent, source: { kind: 'fresh' } });
    return sectionsByAgent.get(agent.id);
  };
  return { ctx, makeAgent, created };
}

/** root-only 段：作者判界 + 派单范式（受众 root）。 */
const ROOT_ONLY = ['lead:author-contract', 'lead:dispatch-contract'];
/** report 段：收工回报五项（受众 subagent）。 */
const REPORT = 'subagent:report-contract';

test('包声明：名字，且不声明必需服务（否则无委派能力的进程整条不激活）', () => {
  assert.equal(name, 'dsh-lead-contract');
  assert.equal(mod.inject, undefined);
});

test('root agent 拿到两段 root-only 正文 + report 空遮蔽', () => {
  const h = harness((agent) => agent); // 顶层 agent 解析为自身
  apply(h.ctx);
  const got = h.created(h.makeAgent('lead'));

  assert.equal(got.length, 3);
  assert.deepEqual(got.map((s) => s.name), [...ROOT_ONLY, REPORT]);
  assert.deepEqual(got.map((s) => s.order), [10250, 10251, 10252]);
  assert.deepEqual(got.map((s) => s.text), [AUTHOR_CONTRACT, DISPATCH_CONTRACT, '']);
  assert.ok(got.every((s) => s.interpolate === false));
});

test('子代理拿到 report 正文 + 两段 root-only 空遮蔽（名、序对称一致）', () => {
  const root = { id: 'lead' };
  const h = harness(() => root); // 子代理解析到 root，不等于自身
  apply(h.ctx);
  const got = h.created(h.makeAgent('reviewer'));

  assert.equal(got.length, 3);
  assert.deepEqual(got.map((s) => s.name), [...ROOT_ONLY, REPORT]);
  assert.deepEqual(got.map((s) => s.order), [10250, 10251, 10252]);
  assert.deepEqual(got.map((s) => s.text), ['', '', REPORT_CONTRACT]);
  assert.ok(got.every((s) => s.interpolate === false));
});

test('同一 ctx 下 root 与子代理三段对称、互不污染', () => {
  const lead = { id: 'lead' };
  const h = harness((agent) => (agent.id === 'lead' ? agent : lead));
  apply(h.ctx);
  const gotRoot = h.created(h.makeAgent('lead'));
  const gotChild = h.created(h.makeAgent('reviewer'));

  assert.deepEqual(gotRoot.map((s) => s.text), [AUTHOR_CONTRACT, DISPATCH_CONTRACT, '']);
  assert.deepEqual(gotChild.map((s) => s.text), ['', '', REPORT_CONTRACT]);
  // 同名同序是对称遮蔽的前提，否则覆盖关系错位。
  assert.deepEqual(gotRoot.map((s) => s.name), gotChild.map((s) => s.name));
  assert.deepEqual(gotRoot.map((s) => s.order), gotChild.map((s) => s.order));
});

test('遮蔽在 agent/created 同步注册：created 返回时已就绪（赶得上首次请求）', () => {
  const root = { id: 'lead' };
  const h = harness(() => root);
  apply(h.ctx);
  const child = h.makeAgent('reviewer');
  const got = h.created(child);
  assert.equal(got.length, 3);
  assert.equal(got[0].name, ROOT_ONLY[0]);
  assert.equal(got[2].name, REPORT);
});

test('没有 subagents 服务时按 root 注入（无委派能力⇒不存在子代理）', () => {
  const h = harness(undefined);
  apply(h.ctx);
  const got = h.created(h.makeAgent('lead'));
  assert.deepEqual(got.map((s) => s.text), [AUTHOR_CONTRACT, DISPATCH_CONTRACT, '']);
  assert.equal(isRootAgent(h.ctx, { id: 'lead' }), true);
});

test('subagents 服务在但取用时抛错，同样按 root 处理', () => {
  const ctx = {
    on() {},
    get subagents() {
      throw new Error('SERVICE_UNAVAILABLE');
    },
  };
  assert.equal(isRootAgent(ctx, { id: 'lead' }), true);
});

test('rootOf 抛错（未托管的委派 agent）按「不是 root」处理，只拿 report 正文不炸', () => {
  const h = harness(() => {
    throw new Error('UNMANAGED_AGENT');
  });
  apply(h.ctx);
  const stranger = h.makeAgent('stranger');
  const got = h.created(stranger);
  assert.equal(got.length, 3);
  assert.deepEqual(got.map((s) => s.text), ['', '', REPORT_CONTRACT]);
  assert.equal(isRootAgent(h.ctx, stranger), false);
});

test('正文逐字：作者两块、派单两段、回报五项都在，且回报已从派发范式移出', () => {
  for (const anchor of [
    '我的前置动作固定三步',
    '文档没定义的内容不得自行扩展设定，一律列进待拍板清单',
    '只有三类事必须交给作者，其余我自己拍',
    '推翻既有设计（改既有口径、语义、优先级链）',
    '扩大设计边界（新数据模型、新端点、新台账语义、新键位、把某层从"诊断件"升为"载体"）',
    '改变既有验收口径（把已被接受的判据换掉）',
  ]) {
    assert.ok(AUTHOR_CONTRACT.includes(anchor), `作者契约缺：${anchor}`);
  }
  for (const anchor of [
    '派单：给 subagent 的 prompt 必含五块',
    '合并：lead 侧固定动作',
    '只提交不 push 不合并',
  ]) {
    assert.ok(DISPATCH_CONTRACT.includes(anchor), `派单范式缺：${anchor}`);
  }
  for (const anchor of [
    '回报：subagent 收工必给五项',
    '落稿／产出（逐字）',
    '覆盖范围（改了哪些面、抽在哪一处）',
    '验证结果（跑了什么、通过数）',
    '产出渠道结果（呈现通道／协议通道）',
    '任何偏离票面之处',
  ]) {
    assert.ok(REPORT_CONTRACT.includes(anchor), `回报契约缺：${anchor}`);
  }
  // 回报五项已从派发范式整段移出，不得残留。
  assert.ok(!DISPATCH_CONTRACT.includes('回报：subagent 收工必给五项'));
  assert.deepEqual(
    SECTIONS.map((s) => s.name),
    [...ROOT_ONLY, REPORT],
  );
  assert.deepEqual(
    SECTIONS.map((s) => s.audience),
    ['root', 'root', 'subagent'],
  );
});
