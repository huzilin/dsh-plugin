import assert from 'node:assert/strict';
import test from 'node:test';

import * as mod from '../src/index.mjs';
import { apply, isRootAgent, name } from '../src/index.mjs';
import { AUTHOR_CONTRACT, DISPATCH_CONTRACT, SECTIONS } from '../src/contract.mjs';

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

test('包声明：名字，且不声明必需服务（否则无委派能力的进程整条不激活）', () => {
  assert.equal(name, 'dsh-lead-contract');
  assert.equal(mod.inject, undefined);
});

test('root agent 拿到两段契约，顺序、名字、不插值', () => {
  const root = { id: 'lead' };
  const h = harness((agent) => agent); // 顶层 agent 解析为自身
  apply(h.ctx);
  const agent = h.makeAgent('lead');
  const got = h.created(agent);

  assert.equal(got.length, 2);
  assert.deepEqual(got.map((s) => s.name), ['lead:author-contract', 'lead:dispatch-contract']);
  assert.deepEqual(got.map((s) => s.order), [10250, 10251]);
  assert.equal(got[0].text, AUTHOR_CONTRACT);
  assert.equal(got[1].text, DISPATCH_CONTRACT);
  assert.ok(got.every((s) => s.interpolate === false));
  void root;
});

test('子代理（rootOf 解析到 lead）什么都不拿', () => {
  const root = { id: 'lead' };
  const h = harness(() => root); // 子代理解析到 root，不等于自身
  apply(h.ctx);
  const child = h.makeAgent('reviewer');
  assert.deepEqual(h.created(child), []);
});

test('没有 subagents 服务时按 root 注入（无委派能力⇒不存在子代理）', () => {
  const h = harness(undefined);
  apply(h.ctx);
  const agent = h.makeAgent('lead');
  assert.equal(h.created(agent).length, 2);
  assert.equal(isRootAgent(h.ctx, agent), true);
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

test('rootOf 抛错（未托管的委派 agent）按「不是 root」处理，不注入也不炸', () => {
  const h = harness(() => {
    throw new Error('UNMANAGED_AGENT');
  });
  apply(h.ctx);
  const stranger = h.makeAgent('stranger');
  assert.deepEqual(h.created(stranger), []);
  assert.equal(isRootAgent(h.ctx, stranger), false);
});

test('契约正文逐字：作者判界两块与派单结构三段都在，且没有内部编号泄露', () => {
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
    '回报：subagent 收工必给五项',
    '合并：lead 侧固定动作',
    '只提交不 push 不合并',
  ]) {
    assert.ok(DISPATCH_CONTRACT.includes(anchor), `派单范式缺：${anchor}`);
  }
  assert.deepEqual(
    SECTIONS.map((s) => s.name),
    ['lead:author-contract', 'lead:dispatch-contract'],
  );
});
