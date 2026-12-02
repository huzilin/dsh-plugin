/**
 * dsh-lead-contract — 按受众把三段工作契约送进对应的系统提示：
 * - 作者判界 + 派单/合并范式 → 只给 root（lead）
 * - 收工回报五项             → 只给 subagent
 *
 * 判 root 的首选判据是 `ctx.subagents.rootOf(agent) === agent`（`@deepseek-ai/dsh-subagent`
 * 的公开查询）：普通顶层 agent 解析为自身，子代理解析到它的 root（DSH 里 root 名恒为 lead），
 * 未托管的委派 agent 直接抛错。
 *
 * 可见性靠「按受众写正文／对另一受众写空遮蔽」+ 作用域链近层胜出实现：每个 agent 都注册
 * 三段同名 section，受众匹配写正文、不匹配写空串。root 注册的正文会被子代理继承，所以
 * 子代理必须用同名空段盖掉 root-only 段；subagent 注册的回报段自己层胜出、root 侧写空串
 * 兜底。空 text 在 renderPrompt 时被丢弃，故另一受众最终看不到该段。对称注册不依赖
 * 「父看不到子层」的方向假设。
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
    const root = isRootAgent(ctx, agent);
    for (const { name: sectionName, order, text, audience } of SECTIONS) {
      const visible = audience === 'root' ? root : !root;
      agent.ctx.systemPrompt.section({
        name: sectionName,
        order,
        // 受众匹配写正文、不匹配写空遮蔽。作用域链向下继承 + 近层胜出 +
        // 空 text 渲染丢弃，三者合起来让每段只在目标受众的系统提示里出现。
        text: visible ? text : '',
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
