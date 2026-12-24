# QuoteGuard

An AI agent that turns messy supplier quotes into structured comparisons and negotiates within hard policy limits.

**Status: M0.** The repo, database and LLM gateway work. Extraction, negotiation and evals come next. All sample data is synthetic.

## Run it

Needs Node 22.12+, pnpm, Docker, and either a free Gemini API key or [Ollama](https://ollama.com).

```sh
pnpm install
cp .env.example .env      # add GEMINI_API_KEY, or leave it empty to use Ollama
ollama pull qwen3:4b      # local fallback
pnpm db:up
pnpm db:migrate
pnpm dev                  # web: http://127.0.0.1:5173, API: http://127.0.0.1:3000/api
```

Checks: `pnpm test`, `pnpm typecheck`, `pnpm build`.

## How LLM calls work

- Code asks the gateway for a job (`negotiate`, `extract`, `simulate`), never a model. A mode profile picks the model.
- Output must match a Zod schema. Invalid output is retried.
- If Gemini is rate limited or down, the gateway falls back to Ollama. Evals can turn this off so a run never mixes models.
- Every attempt is saved to `llm_calls` with tokens, latency, billed cost and list price.
