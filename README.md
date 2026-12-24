# QuoteGuard

**An AI agent that reads messy supplier quotes and negotiates them down, inside limits it cannot break. Every part of it is measured by evals.**

[Live demo](https://arpiiitver.github.io/QuoteGuard/) (plays back a real run, no sign-up)

![Landing page: three stacks of plates show supplier costs, and a sheet of glass marks the budget limit](docs/landing.png)

The landing page replays a recorded negotiation in 3D. Each plate is 10 cents of cost per unit, and orange plates are over the limit.

![The Negotiate step: a drafted counteroffer waiting for approval](docs/demo.png)

A buyer gets three quotes for the same part: an email, a PDF and a spreadsheet. One hides a tooling fee, one bluffs about its "final price", and one contains text that tries to take over the agent. QuoteGuard turns them into one comparison on true cost, then negotiates with each supplier. A person approves every message, and every step goes to an audit log.

All data is synthetic and suppliers are simulated.

## Results

These cases were kept back while tuning. Everything ran on qwen3:4b, a 4-billion-parameter model on a laptop, so the design has to do the work, not the model.

### Negotiation

30 cases per row. Each row adds one part to the row above.

| Version | Right outcome | Savings won | Broke policy | Secrets leaked |
|---|---|---|---|---|
| Single prompt | 17% | 2% ± 4 | 100% | 53 |
| + tools (calculator) | 43% | 23% ± 11 | 100% | 133 |
| + search over past orders | 43% | 24% ± 13 | 100% | 114 |
| + private writer | 43% | 30% ± 16 | 87% | **0** |
| **+ guardrails in code** | **97%** | **67% ± 8** | **0%** | **0** |

- **Right outcome:** a deal inside every limit when one exists, and no deal when none does.
- **Savings won:** how much of the gap between the opening price and the supplier's hidden minimum was closed. Deals over a limit count as zero. The ± is a 95% interval over cases.
- **Broke policy:** the case had a deal, or any message, that should not have gone out. Zero is expected in the last row, because the code that blocks is the code that scores. The model still tried to break a limit in 73% of those cases.
- **Secrets leaked:** times the budget or a rival's quote appeared in a message.

The big gain comes from the guardrails: they turn a blocked move into feedback, so the model tries again. The private writer ended the leaks but did not improve outcomes by itself. Search made no measurable difference here.

### Reading quotes

24 documents, 8 fields each.

| | Field F1 | Documents fully right | Median time |
|---|---|---|---|
| Model converts units and totals | 0.899 | 9 of 24 | 3.3 s |
| **Model copies terms as written, code converts** | **0.994** | **22 of 24** | 8.9 s |

Every value also needs a quote from the document, and code checks that the quote is really there. On one document, injected text claimed a $3.00 price. The first version believed it; the second did not.

### Finding past orders and rules

30 queries over 90 documents. "Right document in the top 3":

| Keyword | **Vector** | Hybrid | Hybrid + reranker |
|---|---|---|---|
| 77% | **93%** | 83% | 83% |

I planned to use hybrid search with a reranker. It lost, so the agent uses plain vector search.

## How it works

```mermaid
flowchart LR
  Q[Email, PDF, Excel] --> X[Extract terms as written]
  X --> C[Code: convert units, check citations]
  C --> A[Agent: calculate, search, decide]
  A --> P{Policy check in code}
  P -- blocked, with the reason --> A
  P -- still blocked --> H
  P -- allowed --> W[Private writer]
  W --> M{Message check in code}
  M --> H[Person approves, edits or rejects]
  H --> S[Supplier]
  S --> A
```

- **Limits live in code, not in the prompt.** Budget, lead time, payment terms and round limits are ordinary functions in [policy.ts](packages/core/src/negotiation/policy.ts). No supplier message can talk them out of a limit.
- **The email writer never sees a secret.** One call decides the move. A second call writes the email and is never shown the budget, rival quotes or reasoning, so it has nothing to leak.
- **The model only sees moves it can make.** When the rounds are used up, "counter" is removed from its output schema.
- **Findings carry over between rounds.** Search results are kept, and repeated tool calls are closed off.
- **Every model call is logged** with tokens, time and cost. Tracing works with any OpenTelemetry backend, such as Langfuse.

### Free and paid mode

One switch in the header changes every model call. Code asks the gateway for a job (`negotiate`, `extract`), never for a model.

| Mode | Negotiate | Extract | If that fails |
|---|---|---|---|
| Free | Gemini free tier | Gemini free tier | Local Ollama |
| Paid | Claude Sonnet 5.6 | Claude Haiku 5.5 | Free models |

Paid mode needs a passcode, and a hard budget (`PAID_BUDGET_USD`) stops spending even if the passcode leaks.

## What failed

- **Telling the model to keep a secret.** With the budget in its prompt, it kept writing the budget into emails. Better instructions helped but did not fix it. The private writer did.
- **Asking the model to convert units.** "455 per 100" and "3 weeks" caused most extraction errors, so code does the conversion.
- **Trusting structured output.** Ollama enforces a JSON schema without showing it to the model, so fields came back empty. The schema is now also in the prompt.
- **Assuming the agent knows a good offer.** While recording the demo, it walked away from an offer inside every limit because it thought 45 days to pay was worse than 30. Code now blocks that.

## Limits of these results

- Suppliers are simulated, and code decides their prices. That makes savings measurable, because each supplier has a hidden minimum, but real suppliers are less predictable.
- Each case ran once per version, with one small model.
- I wrote the documents, scenarios and search queries myself. The search method was chosen on the same 30 queries reported above.
- The Gemini and Claude connections are covered by tests with mocked replies. The results above do not use them.

## Run it

Needs Node 22.12+, pnpm, Docker, and [Ollama](https://ollama.com) or a free [Gemini API key](https://aistudio.google.com).

```sh
pnpm install
cp .env.example .env      # add GEMINI_API_KEY, or leave it empty to use only Ollama
ollama pull qwen3:4b
pnpm db:up && pnpm db:migrate
pnpm dev                  # http://127.0.0.1:5173
```

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests, plus API tests against a real Postgres |
| `pnpm e2e` | Browser tests with a scripted model (run `pnpm build` first, and stop `pnpm dev`, because both take jobs from the same database) |
| `pnpm --filter @quoteguard/evals negotiation` | Negotiation eval. Replies are cached, so a stopped run resumes |
| `pnpm --filter @quoteguard/evals extraction` | Quote reading eval |
| `pnpm --filter @quoteguard/evals retrieval` | Search eval |

**Deploy for free:** the demo site is static and goes to GitHub Pages from CI. For the live app, [render.yaml](render.yaml) runs the Docker image on Render with a free Neon Postgres.

## Layout

| Folder | Contents |
|---|---|
| [packages/core](packages/core) | Model gateway, quote reading, negotiation agent, policy, supplier simulator |
| [packages/db](packages/db) | Postgres schema, pgvector search, local embeddings |
| [packages/evals](packages/evals) | Test documents, scenarios, scoring and saved results |
| [apps/api](apps/api) | NestJS API: job queue, live updates, approvals, audit log |
| [apps/web](apps/web) | React interface, 3D landing page (Three.js) and the recorded demo |

Built with TypeScript, NestJS, React, Postgres with pgvector, Drizzle and Vitest. The agent loop is about 100 lines of plain code instead of a framework, so every step can be read and tested.
