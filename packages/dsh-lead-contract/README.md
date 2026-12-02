# dsh-lead-contract

按受众把三段工作契约送进对应的系统提示：

| 契约 | 受众 | 内容 |
|:--|:--|:--|
| `lead:author-contract` | 只给 root（lead） | 作者 ↔ lead 判界（哪些事必须交给作者，其余自决） |
| `lead:dispatch-contract` | 只给 root（lead） | lead → subagent 派发范式（派单五块／合并动作） |
| `subagent:report-contract` | 只给 subagent | 收工回报五项（落稿／覆盖／验证／渠道／偏离） |

回报五项原属派发范式，2026-12-01 按作者要求拆出、改投 subagent：它是「subagent 收工怎么回报」的规范，受众是干活的 subagent，不是 lead。正文逐字未改，仅整段搬迁。

可见性靠「按受众写正文／对另一受众写空遮蔽」实现：每个 agent 都注册三段同名 section，受众匹配写正文、不匹配写空串。DSH 的 section 沿作用域链向下继承且近层胜出，空 text 在 `renderPrompt` 时被丢弃，于是每段只在目标受众的系统提示里出现。

## 为什么是 Host 层插件，而不是一个 preset

判据是运行时算的：`ctx.subagents.rootOf(agent) === agent`。普通顶层 agent 解析为自身，子代理解析到它的 root（DSH 里 root 名恒为 `lead`），未托管的委派 agent 抛错（本插件按「不是 root」处理）。

遮蔽之所以成立：DSH 渲染系统提示时用 `layers.merge(scope)` 合并各作用域的同名 section，近层胜出；空 text 的 section 在 `renderPrompt` 时被丢弃。子代理自己的 `agent.ctx` 层比 root 层近，所以同名空段盖住 root-only 正文；root 侧写空串兜底，盖住从任何子层继承来的回报段。这是从 `dsh-claude-preset` 的 `agent.ctx` 遮蔽手法借鉴来的。

做成 preset 就得整份照抄那个 preset 的 `config.plugins` 字面清单（preset 的覆盖是**整份替换**），于是第三方 preset（如 `dsh-claude-preset`）一升级，我们那份就静默过期。Host 层判据自己算，preset 怎么升都不影响。

代价：契约对本进程**每个 root agent** 生效，不再是「某一个 preset 的会话」。

## 挂载点

`agent/created`（serial，创建 resolve 前被 await）→ `agent.ctx.systemPrompt.section(...)`。
每个 agent 都注册三段同名 section，`text` 按受众决定正文或空串。`agent.ctx` 上的注册随该 agent 释放自动卸载，无需自己收尾。

| section | order | audience | root text | 非 root text |
|:--|:--|:--|:--|:--|
| `lead:author-contract` | 10250 | root | 契约正文 | `''`（遮蔽） |
| `lead:dispatch-contract` | 10251 | root | 契约正文 | `''`（遮蔽） |
| `subagent:report-contract` | 10252 | subagent | `''`（遮蔽） | 契约正文 |

三段都 `interpolate: false`（正文不做 prompt 变量解析）。遮蔽段同名同 order，靠作用域近层胜出覆盖。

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

- `subagent_fork` 与 workflow 内部起的子代理都走 `rootOf` 判为非 root：看不到作者判界与派发范式，看得到回报五项——与 preset 继承无关。
- 遮蔽依赖「子作用域层比 root 层近」。若某天 DSH 改成把子代理的 scope 脱离 root 链，遮蔽就无对象可盖，但那时子代理本也继承不到正文，隔离仍成立。
- 本插件**不声明 `inject`**。cordis 的 `inject` 只有必需形态，声明 `subagents` 会让「没有委派能力的进程」整条不激活；改成惰性取用后，`ctx.subagents` 缺席时按 root 注入——委派必须经过该服务，它缺席就不可能存在子代理，故等价判据成立。
- 任何把 persona 设成 `complete: true` 的 preset 会压掉本契约（它会压掉除自身外的所有 section）。

## License

MIT
