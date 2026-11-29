# dsh-lead-contract

把两段工作契约**只**送进 root agent 的系统提示：

1. 作者 ↔ lead 协作契约（判界：哪些事必须交给作者，其余自决）
2. lead → subagent 派发范式（派单五块／回报五项／合并动作）

子代理拿不到这两段——它们 `rootOf` 解析到 root，不等于自身。

## 为什么是 Host 层插件，而不是一个 preset

判据是运行时算的：`ctx.subagents.rootOf(agent) === agent`。普通顶层 agent 解析为自身，
子代理解析到它的 root（DSH 里 root 名恒为 `lead`），未托管的委派 agent 抛错（本插件按
「不是 root」处理，不注入）。

做成 preset 就得整份照抄那个 preset 的 `config.plugins` 字面清单（preset 的覆盖是**整份
替换**），于是第三方 preset（如 `dsh-claude-preset`）一升级，我们那份就静默过期。Host 层
判据自己算，preset 怎么升都不影响。

代价：契约对本进程**每个 root agent** 生效，不再是「某一个 preset 的会话」。

## 挂载点

`agent/created`（serial，创建 resolve 前被 await）→ `agent.ctx.systemPrompt.section(...)`。
`agent.ctx` 上的注册随该 agent 释放自动卸载，无需自己收尾。

| section | order |
|:--|:--|
| `lead:author-contract` | 10250 |
| `lead:dispatch-contract` | 10251 |

两段都 `interpolate: false`（正文不做 prompt 变量解析）。

## 安装

```sh
dsh plugin --profile <name> add '/Users/huzilin/workdir/dsh-plugin/packages/dsh-lead-contract'
```

或把它加进 profile 的 `cordis.patch.yml`：

```yaml
- insert:
    - id: dsh-lead-contract
      name: 'dsh-lead-contract'
```

生效需重载 Harness 并**新开会话**（已有会话保留它启动时的提示组成）。

## 改契约正文

正文在 `src/contract.mjs`。那是作者的工作约定，不是代码风格——改之前先问。
`test/lead-contract.test.mjs` 逐字钉住关键行，改了会红。

## 测试

```sh
node --test test/*.test.mjs
```

## 已知边界

- `subagent_fork` 派出的子代理**继承父 preset**，但本插件判的是 `rootOf`，与 preset 无关，
  所以 fork 子代理同样拿不到契约。
- workflow 内部起的子代理同样走 `rootOf`，同样拿不到。
- 本插件**不声明 `inject`**。cordis 的 `inject` 只有必需形态，声明 `subagents` 会让「没有委派
  能力的进程」整条不激活；改成惰性取用后，`ctx.subagents` 缺席时按 root 注入——委派必须经过
  该服务，它缺席就不可能存在子代理，故等价判据成立。
- 任何把 persona 设成 `complete: true` 的 preset 会压掉本契约（它会压掉除自身外的所有 section）。

## License

MIT
