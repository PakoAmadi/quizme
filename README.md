# quizme

A learning platform built on quizzes: nested topics, tests with 4 answer options, foreign-language vocabularies, and statistics with charts.

An npm-workspaces monorepo:

```
quizme/
├── apps/
│   ├── api/              @app/api     — backend: Node 24 + TypeScript, no framework, no ORM
│   └── web/              @app/web     — frontend: Angular + Tailwind (not created yet)
├── packages/
│   └── shared/           @app/shared  — Zod schemas, types and constants shared by front and back
├── db/migrations/        SQL migrations
├── docker-compose.yml    Postgres for development
└── tsconfig.base.json    shared TypeScript settings
```

## Requirements

- **Node.js 24+** (runs `.ts` natively and supports `--env-file-if-exists`)
- **Docker** for Postgres, or your own Postgres 15+

## Quick start

Run every command from the `quizme/` root.

1. Install dependencies:

   ```bash
   npm install
   ```

2. Start Postgres:

   ```bash
   docker compose up -d
   ```

3. Create the backend env file:

   ```bash
   cp apps/api/.env.example apps/api/.env
   ```

4. Apply migrations:

   ```bash
   npm run migrate -w @app/api
   ```

5. Optionally, fill the database with development data (topics, questions, words, tests, attempts and two accounts):

   ```bash
   npm run seed -w @app/api
   ```

6. Start the API in dev mode (restarts on changes):

   ```bash
   npm run dev:api
   ```

   Check: `curl http://localhost:3000/api/health` → `{"status":"ok"}`

### First admin

With seed data, log in as `admin@quizme.test`. The seed also creates `student@quizme.test` (`quiz_creator`) and `organizer@quizme.test` (`quiz_creator`, `exam_organizer`); the passwords are in `apps/api/scripts/seed-data.ts`. The student has a private tree (Мои заметки > Алгоритмы, Черновик hidden by the admin) shared with the organizer, so each account sees the catalog differently.

Otherwise, register through the API, then grant the user `admin`:

```bash
npm run grant-role -w @app/api -- you@example.com admin
```

## Commands

| Command (from the root) | What it does |
|---|---|
| `npm run dev:api` | API with auto-restart |
| `npm run typecheck` | Type-check every package |
| `npm test` | Run tests in every package |
| `npm run migrate -w @app/api` | Apply new migrations |
| `npm run seed -w @app/api` | Fill an empty database with development data; refuses in production |
| `npm run seed -w @app/api -- --reset` | Delete all learning data and seed accounts, then seed again |
| `npm run grant-role -w @app/api -- <email> <role>` | Give a user a role: `admin`, `quiz_creator` or `exam_organizer` |
| `npm run revoke-role -w @app/api -- <email> <role>` | Take a role away; refuses to remove the last admin |

Add a dependency to a specific package from the root too: `npm i <package> -w @app/api`.

## Environment variables (`apps/api/.env`)

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | API port |
| `NODE_ENV` | `development` | In `production`, cookies get the `Secure` flag and `PG_PASSWORD` is required |
| `PG_HOST`, `PG_PORT` | `localhost`, `5432` | Postgres address |
| `PG_USER`, `PG_PASSWORD`, `PG_DB_NAME` | `app`, `app`, `quizme` | Match `docker-compose.yml` |
| `SESSION_TTL_SECONDS` | `2592000` (30 days) | Session lifetime |
| `DEFAULT_ROLES` | `quiz_creator` | Roles a new user gets on registration, comma-separated; empty = none; `admin` is not allowed |

A variable that is not set (or empty) takes its default. A value that is set but invalid (for example `PORT=30o1`) stops the server at startup with the variable's name, instead of silently falling back to the default.

Only `apps/api/src/infrastructure/config/config.ts` reads `process.env`; a test enforces this.

## API

| Method | Path | Protection |
|---|---|---|
| GET | `/api/health` | — |
| GET | `/api/auth/csrf` | Issues the CSRF cookie |
| POST | `/api/auth/register` | CSRF, 5 requests/min per IP |
| POST | `/api/auth/login` | CSRF, 10 requests/min per IP |
| POST | `/api/auth/logout` | CSRF |
| GET | `/api/auth/me` | Session |

### Catalog (in progress)

Users see published content only. Anything else answers 404, so the API does not reveal that it exists.

| Method | Path | Protection | Returns |
|---|---|---|---|
| GET | `/api/topics` | Session | Every visible topic as a flat list, with `access` (`catalog`, `own`, `shared`) and `hidden` (the author's own hidden topics) |
| GET | `/api/topics/:id` | Session | The topic, its path from the first visible ancestor (for a shared subtree, from the shared topic), its visible children and published tests |
| GET | `/api/vocabularies/:id` | Session | A vocabulary topic with its language pair, the published word count and the user's Leitner progress per direction (new, due, boxes 1..5), vocabulary subtopics included |
| GET | `/api/vocabularies/:id/words` | Session | Published words with the user's progress in both directions (`null` = not studied yet) |
| GET | `/api/tests/:id` | Session | A published test with the user's best and last score and open attempt |

The catalog shows only what `visible_topics(user_id)` returns: the public catalog, the user's own tree and subtrees shared with them. Anything else (someone's private topic, a hidden topic in a shared tree, a test or vocabulary inside one) is 404, as if it did not exist.

A vocabulary is a topic with `type = 'vocabulary'` (same id). `/api/vocabularies/:id` looks it up with `WHERE id = $1 AND type = 'vocabulary'`, so a quiz topic is simply not a vocabulary: 404 `VOCABULARY_NOT_FOUND`, the same as a missing id. An empty vocabulary returns `200` with an empty list.

| Code | Status | When |
|---|---|---|
| `TOPIC_NOT_FOUND` | 404 | No such topic |
| `VOCABULARY_NOT_FOUND` | 404 | No such topic, or the topic is not a vocabulary |
| `TEST_NOT_FOUND` | 404 | No such test, or it is not published |

Errors always have the same shape:

```json
{ "error": "Validation failed", "code": "VALIDATION_ERROR", "details": { "email": "Invalid email format" } }
```

Clients should branch on `code`, not on the `error` text.

## Things to know

### TypeScript without a build step

Node 24 strips types from `.ts` files at startup, so `tsc` is used only for checking (`npm run typecheck`). This brings a few rules (enforced by `erasableSyntaxOnly`):

- no `enum`, `namespace` or constructor parameter properties (`constructor(private x)`); use `as const` objects and union types instead of `enum`;
- relative imports include the extension: `import { x } from './file.ts'`;
- type-only imports use `import type`.

### Backend architecture

```
domain  <-  application  <-  interfaces/http
                 ^
           infrastructure
```

- `domain`: domain errors and rules; depends on nothing.
- `application`: use cases and **ports** (interfaces for repositories and services).
- `infrastructure`: port implementations: Postgres, scrypt, config.
- `interfaces/http`: router, stages, controllers, presenters.
- `container.ts`: the only place where everything is wired together.

`test/architecture.test.ts` enforces the dependency direction.

### Request handling: `pipe` and stages

A route is a chain of stages. Each stage can add data to the context (`ctx`) or send the response itself:

```ts
router.post('/api/auth/login', pipe(csrfStage, loginLimit, loginBody, c.auth.login));
// a protected admin route:
router.post('/api/admin/x', pipe(csrfStage, authStage, requireRole('admin'), handler));
```

`pipe` is typed: a stage won't compile unless an earlier stage provides the data it needs (for example, `requireRole` without `authStage`).

Create generic stages such as `validateBody(schema)` in a separate constant **before** `pipe(...)`; otherwise TypeScript can't infer the types.

### Authentication

- **Sessions** stored in Postgres. The `sid` cookie (httpOnly, SameSite=Lax) holds a random token; the database stores only its SHA-256 hash.
- **Roles** are a set (`AuthUser.roles`), read from `user_roles` on every request, so granting or revoking a role and logging out take effect immediately. `admin` implies every other role: `requireRole(...roles)` passes when the user has any of the roles or `admin`, and use cases check the same with `hasRole(user, role)` (`application/auth/roles.ts`). A new user gets `DEFAULT_ROLES`.
- **CSRF** uses the double-submit pattern: the `XSRF-TOKEN` cookie plus the `X-XSRF-TOKEN` header. These are Angular `HttpClient`'s default names, so the frontend needs no configuration; it only has to call `GET /api/auth/csrf` on startup.
- Every state-changing route starts with `csrfStage`.
- JWT support (`HmacTokenService`, `bearerTokenStrategy`) is already written but not wired in. To enable it, add the strategy to `makeAuthStage([...])` in `container.ts`.

### Database

- No ORM: the `pg` driver with plain SQL, **parameters only** (`$1, $2`), never string concatenation.
- `bigint` comes back as `number` (configured in `db.ts`); `numeric` comes back as a string.
- Transactions: `db.transaction(async (tx) => { ... })`.
- Migrations are `db/migrations/NNN_name.sql` files, applied once each, in file-name order. **Never edit** an applied migration; create a new one.
- Seed data is not a migration: it lives in `apps/api/scripts/seed-data.ts` and is applied by `npm run seed`. It uses a fixed random seed, so every run gives the same data.

#### Tables

One migration per area:

| Migration | Tables |
|---|---|
| `001_auth.sql` | `users`, `sessions` |
| `002_topics.sql` | `topics` (tree); also the `set_updated_at()` trigger function |
| `003_questions.sql` | `questions`, `answer_options` |
| `004_words.sql` | `words` |
| `005_tests.sql` | `tests`, `test_questions` |
| `006_attempts.sql` | `attempts`, `attempt_answers` |
| `007_word_progress.sql` | `word_progress` (spaced repetition) |
| `008_llm_generation.sql` | `llm_providers`, `generation_jobs`; adds `generation_job_id` to `questions` and `words` |
| `009_integrity_and_review.sql` | No new tables: topic-type FKs, review attempts, one open attempt, job lease |
| `010_roles_sharing_exams.sql` | `user_roles`, `topic_shares`, `exams`, `exam_participants`; topic owners and moderation; exam attempts; the `visible_topics(user_id)` function |
| `011_drop_users_role.sql` | Drops `users.role`: roles live only in `user_roles` |

Rules the database enforces itself:

- **A question has exactly 4 options and exactly 1 correct.** A deferred constraint trigger checks this at `COMMIT`, so inside a transaction options can be inserted, swapped or rewritten in any order.
- A vocabulary topic has `source_lang` and `target_lang`; a quiz topic has neither.
- Sibling topics have different titles (case-insensitive) within one owner's tree. At most one LLM provider is the default.
- An attempt answer refers to exactly one of `question_id` / `word_id`.
- **Content sits in a topic of the right type:** questions in `quiz` topics, words in `vocabulary` topics, and a generation job's `kind` matches its topic. This is a composite FK `(topic_id, topic_type) -> topics (id, type)`, where `topic_type` is a constant column. As a result, a topic that has content cannot change its type.
- A user has at most one unfinished attempt per test, and at most one unfinished review per vocabulary topic (or for "all vocabularies").
- A generation job is `running` exactly when it holds a lease (`locked_until`).
- **Public catalog and private trees never mix.** `topics.owner_id` is `NULL` for the catalog and the author otherwise; a child has the same owner as its parent (composite FK on `owner_key = coalesce(owner_id, 0)`), and a topic never changes its owner (trigger).
- Only private topics can be hidden, and only private topics can be shared, never with their own author.
- An exam attempt is at the exam's own test and belongs to an invited participant; one per participant. A participant who has started cannot be removed, and an exam with attempts cannot be deleted (cancel it instead).

Rules that need other rows (no cycles in the topic tree, a vocabulary test only on a vocabulary topic, an exam only on the organizer's own published test) are checked in the application.

**Attempts.** When an attempt starts, the server chooses its items and stores them as unanswered `attempt_answers` rows. Each row's `snapshot` keeps the item exactly as shown, including option order, so history stays correct after a question is edited. `selected` is the position (1–4) of the chosen option in that snapshot. The correct position is never sent to the client before the answer.

An attempt has a `kind`: `test` (an attempt at a test, `test_id` set) or `review` (spaced-repetition review of due words, no test; `topic_id` limits it to one vocabulary topic, `NULL` means all of them). Starting a test that already has an open attempt should resume that attempt, or close it first if its deadline has passed.

**Roles and visibility.** Roles are a set per user in `user_roles` (`admin`, `quiz_creator`, `exam_organizer`); `admin` implies the others. `010` copied the old single role (`users.role`) into `user_roles`, and `011` dropped the column. Which topics a user can see in the learning area is decided in one place, `visible_topics(user_id)`: the public catalog, their own tree (hidden topics included, flagged), and subtrees of topics shared with them unless the topic or an ancestor is hidden.

An exam attempt has `kind = 'exam'` and both `test_id` and `exam_id`.

**Generation jobs.** A worker takes a `queued` job, or a `running` one whose lease has expired (its worker died), with `FOR UPDATE SKIP LOCKED`; sets `status = 'running'`, `locked_until = now() + 5 min` and increments `tries`; and extends the lease while it works. The exact queries are in the comment in `009_integrity_and_review.sql`.

### Validation

Schemas live in `packages/shared` (Zod 4) and are used by both the backend (`validateBody`) and the frontend. Types are inferred from the schemas: `type LoginInput = z.output<typeof LoginInput>`.

## Current limitations

- The rate limiter keeps its state in memory, so it only works with a single server instance.
- Sessions have a fixed lifetime with no sliding renewal, and expired sessions are not yet deleted from the database.
- Behind a reverse proxy (nginx), the rate limiter sees the proxy's IP; `X-Forwarded-For` support is still needed.
- The frontend (`apps/web`) doesn't exist yet.
- The database schema covers all features, but the API so far only has auth endpoints.
- The shape of `tests.settings` is provisional (`TestSettings` in `apps/api/scripts/seed-data.ts`) until its Zod schema exists in `@app/shared`.
