---
name: to-tickets
description: Break a plan, spec, or the current conversation into a set of tracer-bullet tickets, each declaring its blocking edges, saved to `.scratch/<feature-slug>/issues/`.
disable-model-invocation: true
---

> **路径基准（2026-11-15 起）**：本文件里的 `.scratch/`、`.plan/`、`.archive/`、`docs/`、`CONTEXT.md` **一律相对治理根**（wiki 仓的 `<wiki 根>/<project>/`）解析。会话 cwd（项目仓）只是定位 project 的 git 面，不是 plan 文件的落点。识别链与硬切纪律见 `plan-protocol` §〇。

# To Tickets

**本 skill 是 plan 流程的环节之一（落地链第二环）。** 它的上游 / 下游 / 交接契约（输入必须是 spec 或待拍板文档、不得手搓票格式）与文档形态约定，见 `plan-protocol` skill（公共协议层）。Break a plan, spec, or conversation into a set of **tickets** — tracer-bullet vertical slices, each declaring the tickets that **block** it.

## Process

### 1. Gather context

Work from whatever is already in the conversation context. If the user passes a reference (a spec path such as `.scratch/<slug>/spec.md`, or any other document) as an argument, fetch it and read it in full.

### 2. Explore the codebase (optional)

If you have not already explored the codebase, do so to understand the current state of the code. If a `CONTEXT.md` glossary exists in the governance root, ticket titles and descriptions should use its vocabulary; respect ADRs in the governance root's `docs/adr/` in the area you're touching. If neither exists, proceed silently.

Look for opportunities to prefactor the code to make the implementation easier. "Make the change easy, then make the easy change."

### 3. Draft vertical slices

Break the work into **tracer bullet** tickets.

<vertical-slice-rules>

- Each slice cuts a narrow but COMPLETE path through every layer the change touches (e.g. schema, API, UI, tests) — vertical, NOT a horizontal slice of one layer
- A completed slice is demoable or verifiable on its own
- Each slice is sized to fit in a single fresh context window
- Any prefactoring should be done first

</vertical-slice-rules>

Give each ticket its **blocking edges** — the other tickets that must complete before it can start. A ticket with no blockers can start immediately.

**Wide refactors are the exception to vertical slicing.** A **wide refactor** is one mechanical change — rename a column, retype a shared symbol — whose **blast radius** fans across the whole codebase, so a single edit breaks thousands of call sites at once and no vertical slice can land green. Don't force it into a tracer bullet; sequence it as **expand–contract**. First expand: add the new form beside the old so nothing breaks. Then migrate the call sites over in batches sized by blast radius (per package, per directory), each batch its own ticket blocked by the expand, keeping the build green batch to batch because the old form still exists. Finally contract: delete the old form once no caller remains, in a ticket blocked by every migrate batch. When even the batches can't stay green alone, keep the sequence but let them share an integration branch that all block a final integrate-and-verify ticket — green is promised only there.

### 4. Quiz the user

Present the proposed breakdown as a numbered list. For each ticket, show:

- **Title**: short descriptive name
- **Blocked by**: which other tickets (if any) must complete first
- **What it delivers**: the end-to-end behaviour this ticket makes work

Ask the user:

- Does the granularity feel right? (too coarse / too fine)
- Are the blocking edges correct — does each ticket only depend on tickets that genuinely gate it?
- Should any tickets be merged or split further?

Iterate until the user approves the breakdown.

### 5. Save the tickets

Write **one file per ticket**, under `.scratch/<slug>/issues/`, named `<NN>-<slug>.md` (numbered from 01 in dependency order, blockers first). `<slug>` is a short kebab-case name for the work — if the tickets came from a spec at `.scratch/<slug>/spec.md`, use the same directory. Create the directories if needed; `.scratch/` is committed to version control. Tell the user the paths.

Each file carries a **short frontmatter of facts a reader cannot see in the body** (`type` is the only one this skill writes), then the ticket's own body — where **status and blocking edges are written as plain lines near the top**:

```markdown
---
type: task
---

# <NN>: <title>

**What to build:** <the end-to-end behaviour this ticket makes work>

**Blocked by:** <ticket ids that gate this one, or "None — can start immediately">

**Status:** open

**Source spec:** <path to the spec this was cut from, if any>

## Acceptance

- [ ] <criterion>
- [ ] <criterion>
```

**The three status values**: `open` (built, nobody on it) → `claimed` (a session is working it) → `resolved` (done). One vocabulary for every ticket type. Write the current value whenever you touch the ticket.

**Why the body, not a frontmatter field.** Status and blocking edges are what a reader looks for first, and a `Status:` line near the top is where the original contract puts them. Keep frontmatter for facts the body does not carry — for a ticket that is just `type`.

**Blocking edges take bare ticket ids** — `Blocked by: 03, 04`, or `None — can start immediately`. **Never quote them** (`"03"`): the tool-side parser does not tolerate quotes, and one quoted id aborts the whole graph parse. `None` is the only way to say "no blockers" — never `[无]`, `none`, or a blank line.

**`out_of_scope` is not a fourth status value.** A ticket is out of scope when its body carries a `## Ruled out` section with prose under it — a *derived* state, never written into `Status:`. It means the ticket sits past the destination. Closure is read first, so the `Status:` line is inert on such a ticket; leave it as it was. See `wayfinder` for when a ticket is ruled out, and for what that does to tickets blocked by it.

**Why one file per ticket, not one combined file.** A combined `issues.md` looks tidier in a directory listing, but anything that reads tickets file-by-file counts it as **a single ticket** and silently loses every ticket inside it. That is not hypothetical — it is how a plan view shows "1 ticket" for a file holding nine. One file per ticket is the shape the wayfinder contract uses, so both readers agree.

**Do not create `map.md`.** The map is the wayfinder's artifact: an effort directory is loaded by the plan view when it contains a `map.md` **or a `spec.md`**（有 spec 无 map = spec-only 实施图，同被加载——本 skill 的 spec + issues/ 直出形态即属此类）. Only a bare `issues/` directory with neither file is invisible to the view and reported by plan-lint check [2]. If this ticket set needs a map (e.g. it outgrew a spec-only flow), let the user or a wayfinder session create it — do not synthesize one here.

Keep the ordering in mind when numbering: the frontier is any ticket whose blockers are all resolved. For a purely linear chain that means 01 runs first.

Avoid specific file paths or code snippets — they go stale fast. Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it and note briefly that it came from a prototype. Trim to the decision-rich parts — not a working demo, just the important bits.

**Prototype mount lines travel into tickets.** When the source spec carries prototype mount lines（`原型：prototype/<name>.html#variant=<k>`，to-spec 的挂载节产出）, each ticket whose scope answers a mounted decision carries that mount line in its own body — right under **What to build**, phrased as a reference, not a copy:

```markdown
**对照原型:** `prototype/<name>.html#variant=<k>`（<哪条决策>；形态对照物——实施与验收前先打开读胜出变体）
```

- The mounted prototype is the **shape-of-record** for that slice: the implementer opens it before writing code, and acceptance asks "does it match the winning variant" — not just "does it work". **挂载即相关：带挂载行的票，Acceptance 必须落一条形态对照验收项**——对照范围＝该票挂载的原型与其所答决策，偏差留痕.
- A decision with no mount line has no prototype obligation — do not invent one, and do not mount a prototype to a ticket that only touches non-visual layers（schema/API/后台逻辑）.
- One mount line per decision it answers; partial adoption（spec 挂了多个文件各取一部分）mounts each file the ticket's slice touches.
- **variant 锚一律必写**：票面挂载行照抄 spec 挂载行的锚——多形态件 `#variant=<k>`，单形态件 `#variant=1`（唯一形态即定稿）；括号内必须写明「<什么场景>定稿」，场景→原型映射显式，与 spec 挂载行同口径。

Work the frontier one ticket at a time, each in a fresh session: implement the slice, run the project's static checks and tests, review the work (with the `review-code` skill if it's available in your environment), tick off the acceptance criteria in that ticket's own file, set its `Status:` line, and commit — then clear context before taking the next ticket.
