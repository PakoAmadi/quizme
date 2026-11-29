# quizme — context for Claude

How to run the project, commands, env, API and code conventions are in [README.md](README.md). Read it first. This file records **decisions and their reasons**, the product requirements, and what comes next.

## Working with the user

- The user writes in Russian; answer in Russian. Code, comments, commit messages and docs are in English.
- **Never commit or push without an explicit request.** Leave changes in the working tree and suggest a commit message instead.
- Discuss design before writing large pieces of code; the user wants to understand and agree on the approach.
- The user prefers fixing IDE (WebStorm) warnings properly over suppressing them.

## Product requirements (agreed)

- **Users:** multi-user with registration. Roles: `admin`, `user` (more may come).
- **Topics:** nested tree (`parent_id`, recursive CTE).
- **Tests (quizzes):** each question has exactly 4 options, exactly 1 correct. An **explanation is required** for every question.
- **Test configuration** (stored as `settings jsonb`, described by a Zod schema in `@app/shared`):
  - question selection: fixed set, random sample from the topic pool, or both;
  - when to show the correct answer: after each question or at the end;
  - optional timer; shuffling of questions and/or options.
- **Vocabulary** is a special kind of test that runs on the same quiz engine. A word becomes a 4-option question on the fly: the correct translation plus 3 distractors from the same vocabulary. Required:
  - both directions (word → translation, translation → word);
  - **spaced repetition** (Leitner / SM-2): table `word_progress(user_id, word_id, box/ease, next_review_at)`;
  - transcription, examples, pronunciation (Web Speech API in the browser).
- **Adding content**, three ways: admin UI; import from JSON / CSV / Excel (with a preview step before saving); **LLM generation**.
- **Statistics with charts (ECharts):** score over time, progress per topic, hardest questions/words, activity heatmap and streak, average answer time.

## Technical decisions and why

- **Monorepo, npm workspaces:** `apps/api`, `apps/web`, `packages/shared`. One commit can change DB, API and UI together; Zod schemas are shared.
- **Backend: Node 24 + TypeScript without a build step** (native type stripping). `tsc` only type-checks. TypeScript is 7.x.
- **Own HTTP layer, no framework.** It started as the user's vanilla-JS project (`PakoAmadi/node-vanilla-ecommerce-api`, branch `clean`), ported to TS with the e-commerce domain removed. Keep its clean architecture: domain / application (ports) / infrastructure / interfaces, wired in `container.ts`.
- **No ORM:** `pg` + plain parameterized SQL; migrations are numbered `.sql` files. Statistics is mostly aggregate SQL, where an ORM would get in the way. Option for later: generate row types from the DB schema (e.g. `kanel`).
- **Validation: Zod 4** in `@app/shared`. The same schema validates on the backend (`validateBody`) and frontend (Angular signal forms support Standard Schema), and is exported via `z.toJSONSchema()` for LLM structured output.
- **Auth: server-side sessions now, bearer tokens later.** One backend, so JWT's stateless benefit doesn't matter, while sessions give instant logout/ban. `authStage` takes a list of strategies; `bearerTokenStrategy` and `HmacTokenService` exist but aren't wired in. CSRF uses the double-submit cookie with Angular's default names.
- **Registration does not log the user in** (user's decision): `POST /auth/register` returns 201 without a session; the client calls `login` next.
- **`pipe` builds a new ctx per stage** (`ctx = { ...ctx, ...added }`) and stays that way (user's decision). It does not mutate ctx. A benchmark showed spread ≈ `Object.assign` (~0.4 µs per request), no relevant deopts; the larger cost is `await` on sync stages, which is negligible next to DB I/O.
- **Frontend:** Angular 22 (standalone, signals, zoneless) + Tailwind 4 + ECharts (`ngx-echarts`). In dev, Angular proxies `/api` to `localhost:3000`; in prod, nginx serves both from one origin, so no CORS and cookies just work.

## LLM integration (designed, not built)

- **Provider-agnostic:** the provider is chosen in settings. Three adapters cover almost everything, using native `fetch` and no SDKs:
  - `openai-compatible`: OpenAI, OpenRouter, Mistral, Groq, DeepSeek, Ollama, LM Studio;
  - `anthropic`;
  - `gemini`.
- **Layers:** `generation-service` owns the domain (prompts, schemas, dedup). It calls `llm-client.complete({ system, messages, jsonSchema })`, and the client dispatches to an adapter that returns `{ text, usage }`.
- **Reliability:**
  - validate every result with the shared Zod schema;
  - on failure, retry 1–2 times, sending the validation errors back to the model;
  - pass existing questions in the prompt to avoid duplicates.
- **Review:** generated items are saved with `status = 'draft'` and an admin reviews them before publishing.
- **Async:**
  - `POST /admin/generation-jobs` returns a job id;
  - a worker processes jobs from a Postgres-table queue (`FOR UPDATE SKIP LOCKED`, no Redis);
  - the frontend follows progress via SSE or polling.
- **Tables:**
  - `llm_providers(adapter, base_url, model, api_key_enc, params, is_default, enabled)`. API keys are encrypted with AES-256-GCM using a master key from env, and are never sent to the frontend.
  - `generation_jobs(provider_id, kind, topic_id, request, status, error, input_tokens, output_tokens, ...)`.
- Questions and words get `source` (`manual | import | llm`), `status` (`draft | published | archived`) and `generation_job_id`.

## Data model (migrations `002`–`008`)

The schema is in `db/migrations/`, one file per area (see README → Database for the file list and the rules the DB enforces). Decisions made when writing it (proposed by Claude; the user asked for the migration without settling them, so revisit if they object):

- **`test_questions(test_id, question_id, position)`** holds the fixed part of a test. Random selection takes published questions from the test's topic, plus subtopics when `includeSubtopics` is set.
- **Words live directly in a `vocabulary` topic.** The language pair is on the topic (`source_lang`, `target_lang`, BCP 47 codes for the Web Speech API), with no separate `vocabularies` table.
- **Spaced repetition is Leitner**, boxes 1..5 with intervals of 1/2/4/8/16 days. Progress is tracked **per direction**: `word_progress` key is `(user_id, word_id, direction)`.
- **"4 options, 1 correct"** is a deferred constraint trigger, not the partial unique index from the draft. A non-deferrable unique index would break swapping the correct option in one `UPDATE`.
- **`attempt_answers` uses two real FKs** (`question_id`, `word_id`, exactly one set) instead of the draft's polymorphic `item_type, item_id`, so statistics can join and FKs protect integrity. Rows are created unanswered when the attempt starts; `selected` is a position in `snapshot`.
- **`attempts.settings`** copies the test settings at start; `deadline_at` is set when there is a time limit.
- **One migration file per area** (user's request): topics, questions, words, tests, attempts, word progress, LLM. Content does not depend on LLM tables: `008_llm_generation.sql` adds `generation_job_id` to `questions` and `words` with `ALTER TABLE`. `set_updated_at()` lives in `002_topics.sql`, the first migration that needs it.

Other points:
- `is_correct` and the correct position are **never sent to the client** before the answer is submitted; only the server checks answers.
- `snapshot` keeps attempt history correct after a question is edited.
- Seed data is in `apps/api/scripts/seed-data.ts` (`npm run seed`, `--reset`). It also holds the provisional `TestSettings` shape until the Zod schema exists.

## Status

**Done** (`apps/api`):
- auth: register, login, logout, me, csrf;
- typed `pipe`;
- router with PATCH, query params and `Allow` on 405;
- migrations runner, `set-role` and `seed` scripts;
- full DB schema (migrations `002`–`008`) with seed data;
- 160 tests passing.

The backend **has been run against Postgres 17 in Docker** (2026-11-28): migration `001_auth` applied, and the auth flow (CSRF, validation, register, duplicate email, login, logout, `set-role`) was checked end to end with curl.

On the user's machine, port 3000 may be taken by another project's container (`realworld-docker-api-1`); then run the API with `PORT=3001 npm run dev:api`.

Migrations `002`–`008` and the seed were applied to the local Docker Postgres on 2026-11-29 (first as a single `002_learning.sql`, never committed, then split; the resulting schema is identical apart from column order). The DB constraints were checked by hand (each rule rejects bad data; swapping the correct option and reordering test questions in one `UPDATE` work), and both seed accounts log in through the API.

**Next, in order:**
1. API endpoint list with permissions.
2. Zod schemas: topic, test, test settings, question, import formats.
3. Scaffold `apps/web` (Angular + Tailwind + proxy).
4. LLM client and generation jobs.

**Known limitations:** see the end of README.md.
