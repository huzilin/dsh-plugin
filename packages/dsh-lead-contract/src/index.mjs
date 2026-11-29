/**
 * dsh-lead-contract — 把两段工作契约只送进 root agent 的系统提示。
 *
 * 判据是 `ctx.subagents.rootOf(agent) === agent`（`@deepseek-ai/dsh-subagent` 的公开
 * 查询）：普通顶层 agent 解析为自身，子代理解析到它的 root（DSH 里 root 名恒为 lead），
 * 未托管的委派 agent 直接抛错。所以同一条判据同时做到三件事——给 lead 注入、不给子代理
 * 注入、遇到来历不明的 agent 老实不注入而不是猜。
 *
 * 为什么监听 `agent/created`：它的分发是 serial 且被 await 之后创建才 resolve，
 * AgentLoop 在那之前一直压着排队输入，所以注册进去的 section 一定赶得上第一次请求；
 * 而 `agent.ctx` 上的注册随该 agent 释放自动卸载，不需要自己收尾。
 *
 * 为什么不挂 preset：见 cordis.patch.yml 头注。
 *
 * @module dsh-lead-contract
 */
import { SECTIONS } from './contract.mjs';

export const name = 'dsh-lead-contract';

/** 依赖 subagents 服务做 root 判定；没有它就不该激活（会静默不注入，比报错更难查）。 */
export const inject = ['subagents'];

export function apply(ctx) {
  ctx.on('agent/created', ({ agent }) => {
    if (!isRootAgent(ctx, agent)) return;
    for (const { name: sectionName, order, text } of SECTIONS) {
      agent.ctx.systemPrompt.section({
        name: sectionName,
        order,
        text,
        interpolate: false,
      });
    }
  });
}

/**
 * 顶层 agent 解析为自身、子代理解析到 root。`rootOf` 对未托管的委派 agent 抛错，
 * 那类 agent 不在本插件的目标里，按「不是 root」处理。
 */
export function isRootAgent(ctx, agent) {
  try {
    return ctx.subagents.rootOf(agent) === agent;
  } catch {
    return false;
  }
}
