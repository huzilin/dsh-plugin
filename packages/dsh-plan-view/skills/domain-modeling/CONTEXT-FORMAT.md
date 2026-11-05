# CONTEXT.md Format

## Structure

```md
# {Context Name}

{One or two sentence description of what this context is and why it exists.}

## Language

**Order**:
{A one or two sentence description of the term}
_Avoid_: Purchase, transaction

**Invoice**:
A request for payment sent to a customer after delivery.
_Avoid_: Bill, payment request

**Customer**:
A person or organization that places orders.
_Avoid_: Client, buyer, account
```

## Rules

- **Be opinionated.** When multiple words exist for the same concept, pick the best one and list the others under `_Avoid_`. `_Avoid_` records **current usage to avoid**, never a retirement ledger.
- **Retire = clean, then delete.** To retire a term, first sweep code and docs for the word and its code identifiers (case-insensitive, so camelCase / snake_case / PascalCase / UPPER_CASE variants are all caught), replacing them with the current term or removing ambiguous wording. Then verify zero hits on the live surface (`.archive/` excluded) and keep the commands and output as evidence in the change record. **Only after that, delete the entry outright** — no tombstone line, no old-name arrow, no deprecation date. If a retirement mapping is genuinely worth keeping, put it in a separate history doc (e.g. `docs/glossary-history.md`); the glossary itself keeps zero retirement records.
- **Keep definitions tight.** One or two sentences max, **and ≤80 characters total** — define what it IS, not what it does.
- **No implementation text.** No steps, code paths, field assignments, ticket/round numbers, acceptance records, "口径更新" notes, or dates. A term that *is* a code identifier (state name, enum value, field name) may appear as the term name in backticks; identifiers never go into the definition body. At most **one authoritative pointer** per term (`docs/... §X`, a domain doc, a requirements doc, an ADR) — never a stack of paths, and never a process artifact (`.plan/`, `.scratch/`, tickets, approval docs, `.archive/`).
- **One term per entry.** No `A → B → C` chained terms and no `/`-joined pairs (`order/invoice`); split them. If a group genuinely needs one name, add a **collection entry** whose first sentence says "Collection: X, Y, Z".
- **Only include terms specific to this project's context.** General programming concepts (timeouts, error types, utility patterns) don't belong even if the project uses them extensively. Before adding a term, ask: is this a concept unique to this context, or a general programming concept? Only the former belongs.
- **Group terms under subheadings** when natural clusters emerge. If all terms belong to a single cohesive area, a flat list is fine.
- **Split before it bloats.** Keep one `CONTEXT.md` under **~120 terms and ~300 lines**; past that, split into multiple contexts with a `CONTEXT-MAP.md`, or move the settled detail into `docs/` and leave a pointer.

## Single vs multi-context repos

**Single context (most repos):** One `CONTEXT.md` at the repo root.

**Multiple contexts:** A `CONTEXT-MAP.md` at the repo root lists the contexts, where they live, and how they relate to each other:

```md
# Context Map

## Contexts

- [Ordering](./src/ordering/CONTEXT.md) — receives and tracks customer orders
- [Billing](./src/billing/CONTEXT.md) — generates invoices and processes payments
- [Fulfillment](./src/fulfillment/CONTEXT.md) — manages warehouse picking and shipping

## Relationships

- **Ordering → Fulfillment**: Ordering emits `OrderPlaced` events; Fulfillment consumes them to start picking
- **Fulfillment → Billing**: Fulfillment emits `ShipmentDispatched` events; Billing consumes them to generate invoices
- **Ordering ↔ Billing**: Shared types for `CustomerId` and `Money`
```

The skill infers which structure applies:

- If `CONTEXT-MAP.md` exists, read it to find contexts
- If only a root `CONTEXT.md` exists, single context
- If neither exists, create a root `CONTEXT.md` lazily when the first term is resolved

When multiple contexts exist, infer which one the current topic relates to. If unclear, ask.
