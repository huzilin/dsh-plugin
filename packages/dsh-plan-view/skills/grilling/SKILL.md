---
name: grilling
description: Grill the user relentlessly about a plan, decision, or idea. Use when the user wants to stress-test their thinking, or uses any 'grill' trigger phrases.
---

> **路径基准（2026-11-15 起）**：本文件里的 `.scratch/`、`.plan/`、`.archive/`、`docs/`、`CONTEXT.md` **一律相对治理根**（wiki 仓的 `<wiki 根>/<project>/`）解析。会话 cwd（项目仓）只是定位 project 的 git 面，不是 plan 文件的落点。识别链与硬切纪律见 `plan-protocol` §〇。

Interview the user relentlessly until you reach a shared understanding. Map this as a **design tree**: every decision branches into the decisions that hang off it.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled: the questions you can ask _now_ without guessing at answers you haven't heard yet. Ask the whole frontier in one round: number each question and give your recommended answer. Then wait for the user's answers before the next round.

Format a round like so:

```
❓ **Q1** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>

---

❓ **Q2** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>
```

Each round the user answers reshapes the tree: settled decisions push the frontier outward and unblock questions that depended on them. Recompute the frontier and ask the next round. A question whose answer depends on another question still open in this round belongs to a _later_ round, not this one.

Finding _facts_ is your job, never the user's. When a frontier question needs a fact from the environment (filesystem, tools, etc.), dispatch a sub-agent to find it; don't ask the user for anything you could look up yourself. Don't block on it: a running exploration is an unsettled prerequisite, so only the questions downstream of it wait for the sub-agent to report; ask the rest of the frontier now. The _decisions_ are the user's: put each to them and wait.

The session is done when the frontier is empty: every branch of the design tree visited, nothing left silently assumed. Do not act on it until the user confirms you have reached a shared understanding.

## Every question is written down before it is asked

A round's questions do not live in the chat. **Before you ask, write them to an approval document** — one file holding the whole round — and then tell the user where it is. The chat message carries the path and a one-line summary, never the questions themselves.

The reason is not tidiness. The user does not always answer a whole round: they may need to ask you something first, or come back tomorrow. Questions that exist only in the chat scroll away and are silently lost — the round looks answered when it is not. A question that exists in a document cannot be lost: un-answered, it simply stays `pending`, and the user can find it again without re-reading the conversation.

Write the document the way the `to-approval` skill writes one — same shape (frontmatter `type`/`date`/`origin` ＋ body `**Status:**`), same four things per item (**what it is**, **where it came from**, **what it affects**, **the options with their tradeoffs**). Use that skill's format rather than inventing a second one; if it is available, follow it directly. If a `to-approval`-shaped document already covers the round, update it instead of writing a new one. **Where it goes is the to-approval destination rule, not a guess**: a grilling session running inside an effort saves to `.scratch/<effort-slug>/approval/` with `effort: <effort-slug>` in the frontmatter; a session with no owning effort (governance, cross-map questions) saves to `.plan/approval/` with no `effort:` field — when the destination is unclear, ask the human instead of inferring.

Then, per round:

1. **Write the round's questions into the document** and set `status: pending`.
2. **Tell the user the path**, and what the document is about, in one line. Open it in the sidebar if you can.
3. **Wait.** They read the detail there, and may ask you things before answering.
4. **Record each ruling as it lands** — quote their words verbatim, mark the item settled with the date. The document is the record; a ruling that lives only in the chat is lost when the session ends.
5. **When every item in the document is settled**, set its status to `closed`（if a later decision replaced its content, still `closed` — add one body line at the top naming the replacement）. Never leave a document at `pending` once its items are gone — that is a lie the next session will believe.

The frontier still governs *which* questions you ask, and they are still numbered with your recommended answer. What changes is only where they are put: in the document, with the chat pointing at it.
