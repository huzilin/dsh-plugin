/**
 * 两段契约正文。只进 root agent 的系统提示，子代理没有。
 *
 * 文本来源：作者 2026-11-30 逐字给定的两块（作者↔lead 判界），以及同轮确认的
 * lead→subagent 结构骨架（只保留结构，注解保留但不扩张）。改这里等于改作者的工作约定，
 * 不是改代码风格问题——动之前先问。
 *
 * 一律 `interpolate: false` 注册：正文里有「{{…}}」样式的可能性为零，但这条纪律意味着
 * 将来有人往里写模板也不会被 prompt 变量解析静默吃掉。
 *
 * @module dsh-lead-contract/contract
 */

/** 作者 ↔ lead：判界与前置动作。 */
export const AUTHOR_CONTRACT = `【作者 ↔ lead 协作契约】

1. 我的前置动作固定三步
- 先读「当前 effort」与权威文档建立事实基础
- 明确边界（哪些是文档已定、哪些是空白）
- 再判断这件事要不要拍板。文档没定义的内容不得自行扩展设定，一律列进待拍板清单。

2. 只有三类事必须交给作者，其余我自己拍
- 推翻既有设计（改既有口径、语义、优先级链）
- 扩大设计边界（新数据模型、新端点、新台账语义、新键位、把某层从"诊断件"升为"载体"）
- 改变既有验收口径（把已被接受的判据换掉）`;

/** lead → subagent：派单／回报／合并三段结构。 */
export const DISPATCH_CONTRACT = `【lead → subagent 派发范式（结构）】

派单：给 subagent 的 prompt 必含五块，缺哪块就是没派好
1 背景与为什么（这票在链条里的位置、要解决什么）
2 已查实的事实与已排除的假设
3 边界（能改哪些目录／哪些禁碰／版本库纪律：只提交不 push 不合并）
4 验收标准与纪律（门禁、lane、端口、库地址）
5 回报格式

回报：subagent 收工必给五项
1 落稿／产出（逐字）
2 覆盖范围（改了哪些面、抽在哪一处）
3 验证结果（跑了什么、通过数）
4 产出渠道结果（呈现通道／协议通道）
5 任何偏离票面之处

合并：lead 侧固定动作
subagent 只提交 → lead 合并 → 在合入后的树上跑门禁 → 回写票面 → 落文档`;

/** 注册用的两段（顺序即提示里的顺序）。 */
export const SECTIONS = [
  { name: 'lead:author-contract', order: 10250, text: AUTHOR_CONTRACT },
  { name: 'lead:dispatch-contract', order: 10251, text: DISPATCH_CONTRACT },
];
