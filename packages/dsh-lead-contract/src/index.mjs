/**
 * dsh-lead-contract — 把两段工作契约只送进 root agent 的系统提示。
 *
 * 判 root 的首选判据是 `ctx.subagents.rootOf(agent) === agent`（`@deepseek-ai/dsh-subagent`
 * 的公开查询）：普通顶层 agent 解析为自身，子代理解析到它的 root（DSH 里 root 名恒为 lead），
 * 未托管的委派 agent 直接抛错。
 *
 * 为什么不在 `inject` 里声明 subagents：cordis 的 `inject` 只有「必需」一种形态，声明了就等于
 * 「没有委派能力的进程里本插件整条不激活」——而恰恰那种进程里契约最该在。改成惰性取用后，
 * 没有 `ctx.subagents` 时按 root 注入：委派必须经过 `ctx.subagents`，该服务缺席就不可能存在
 * 子代理，于是每个 agent 都是 root，这不是兜底猜测而是等价判据。
 *
 * 为什么监听 `agent/created`：它的分发是 serial 且被 await 之后创建才 resolve，AgentLoop 在
 * 那之前一直压着排队输入，所以注册进去的 section 一定赶得上第一次请求；而 `agent.ctx` 上的
 * 注册随该 agent 释放自动卸载，不需要自己收尾。
 *
 * 为什么不挂 preset：见 cordis.patch.yml 头注。
 *
 * @module dsh-lead-contract
 */
import { SECTIONS } from './contract.mjs';

export const name = 'dsh-lead-contract';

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

/** 取 subagents 服务；未挂该服务时 cordis 的 ctx 访问可能抛错，按缺席处理。 */
function subagentsOf(ctx) {
  try {
    return ctx.subagents;
  } catch {
    return undefined;
  }
}

/**
 * 顶层 agent 解析为自身、子代理解析到 root。`rootOf` 对未托管的委派 agent 抛错，
 * 那类 agent 不在本插件的目标里，按「不是 root」处理。
 * 没有委派能力（无 subagents 服务）时不存在子代理，每个 agent 都是 root。
 */
export function isRootAgent(ctx, agent) {
  const subagents = subagentsOf(ctx);
  if (typeof subagents?.rootOf !== 'function') return true;
  try {
    return subagents.rootOf(agent) === agent;
  } catch {
    return false;
  }
}
