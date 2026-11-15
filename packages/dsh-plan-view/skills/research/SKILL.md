---
name: research
description: Investigate a question against high-trust primary sources and capture the findings as a cited Markdown file. Use when the user wants a topic researched, docs or API facts gathered, or reading legwork delegated.
---

If your environment supports background subagents, spin one up to do the research so you keep working while it reads. Otherwise, do the research yourself in this session.

The job:

1. Investigate the question against **primary sources** — official docs, source code, specs, first-party APIs — not a secondary write-up of them. Follow every claim back to the source that owns it.
2. Write the findings to a single Markdown file, citing each claim's source.
3. Save it where the repo already keeps such notes; match the existing convention. If there is no convention, save effort-tied notes to `<治理根>/.scratch/<slug>/assets/` (linked from the ticket's `assets:` field) and standalone research to `<治理根>/docs/research/<slug>.md` — and say where. Both live in the wiki governance root `<wiki root>/<project>/`, not the project repo (`plan-protocol` §〇).
