# quizme — context for Claude

How to run the project, commands, env, API and code conventions are in [README.md](README.md). Read it first. This file records **decisions and their reasons**, the product requirements, and what comes next. Postponed work is in [docs/todo.md](docs/todo.md). The discussions behind the decisions are exported in [docs/chat-log-design.md](docs/chat-log-design.md) (design session on the Mac, 2026-11-21 → 2026-12-13) and [docs/chat-log.md](docs/chat-log.md) (review session on the other machine, 2026-11-26 → 2026-12-10).

## Working with the user

- The user writes in Russian; answer in Russian. Code, comments, commit messages and docs are in English.
- **Never commit or push without an explicit request.** Leave changes in the working tree and suggest a commit message instead.
- Discuss design before writing large pieces of code; the user wants to understand and agree on the approach. Don't start the next step without the user ("не делай без меня").
- **The user writes the API code; Claude reviews it** (since 2026-12-10). Claude writes code only when asked ("напиши ты", "допиши", "сгенерируй тесты"). On "проверь": all commits since the last review plus the working tree, typecheck and tests on Node 24, every changed file, findings by priority (bugs/security → architecture → missing tests → style) with `file:line`; new SQL is run against a throwaway Postgres with seed data.
- **Everything postponed goes to [docs/todo.md](docs/todo.md)** in the same turn it is agreed.
- The user prefers fixing IDE (WebStorm) warnings properly over suppressing them.

## Product requirements (agreed)

- **Users:** multi-user with registration. Having an account is not a role. **Roles are a set of permissions** (a user may have several or none):
  - `quiz_creator`: creates their own topics, tests, questions and words. Given to every new user (default roles come from config);
  - `exam_organizer`: runs exams on their own tests. Granted by an admin;
  - `admin`: implies every other role; manages the public catalog, users and roles; moderates.
- **Topics:** nested tree (`parent_id`, recursive CTE), in two separate kinds of trees:
  - **public catalog:** maintained by admins only, visible to everyone;
  - **"My topics":** each author has their own tree. Private content always stays private: it never moves into the public catalog, and the two kinds of trees never mix.
- **Sharing:** an author gives registered users (by email) access to one of their topics; access covers the whole subtree. Recipients can take tests and study words, **view only**. **Only the author edits** their content.
- **Moderation:** an admin cannot edit someone's private topics, only **hide** them. A hidden topic is visible to its author only (marked as hidden).
- **Exams:** an `exam_organizer` schedules one of their own tests for a list of registered users (by email) within a time window:
  - each participant gets a personal link (`/exams/:id`) that works only for them, only inside the window, for **one attempt**;
  - correct answers are shown to participants only after the exam closes;
  - the organizer sees the results of all participants;
  - links are delivered by hand for now (email sending is in todo).
- **Tests (quizzes):** each question has exactly 4 options, exactly 1 correct. An **explanation is required** for every question.
- **Test configuration** (stored as `settings jsonb`, described by the `TestSettings` Zod schema in `@app/shared`):
  - question selection: fixed set, random sample from the topic pool, or both;
  - when to show the correct answer: after each question or at the end;
  - optional timer; shuffling of questions and/or options.
- **Vocabulary** is a special kind of test that runs on the same quiz engine. A word becomes a 4-option question on the fly: the correct translation plus 3 distractors from the same vocabulary. Required:
  - both directions (word → translation, translation → word);
  - **spaced repetition** (Leitner): table `word_progress(user_id, word_id, direction, box, next_review_at)`;
  - transcription, examples, pronunciation (Web Speech API in the browser).
- **Adding content:** the authoring UI and import from JSON / CSV / Excel (with a preview step before saving). **LLM generation is postponed** (see todo).
- **Statistics with charts (ECharts):** score over time, progress per topic, hardest questions/words, activity heatmap and streak, average answer time.

## Technical decisions and why

- **Monorepo, npm workspaces:** `apps/api`, `apps/web`, `packages/shared`. One commit can change DB, API and UI together; Zod schemas are shared.
- **Backend: Node 24 + TypeScript without a build step** (native type stripping). `tsc` only type-checks. TypeScript is 7.x.
- **Own HTTP layer, no framework.** It started as the user's vanilla-JS project (`PakoAmadi/node-vanilla-ecommerce-api`, branch `clean`), ported to TS with the e-commerce domain removed. Keep its clean architecture: domain / application (ports) / infrastructure / interfaces, wired in `container.ts`.
- **No ORM:** `pg` + plain parameterized SQL; migrations are numbered `.sql` files. Statistics is mostly aggregate SQL, where an ORM would get in the way. Option for later: generate row types from the DB schema (e.g. `kanel`).
- **Validation: Zod 4** in `@app/shared`. The same schema validates on the backend (`validateBody`, `validateParams`, `validateQuery`) and frontend (Angular signal forms support Standard Schema).
- **Auth: server-side sessions.** One backend, so JWT's stateless benefit doesn't matter, while sessions give instant logout/ban. `authStage` takes a list of strategies; `bearerTokenStrategy` and `HmacTokenService` exist but aren't wired in. Personal API tokens for external agents are postponed with LLM generation; when they come, a token's effective rights are its scopes **limited by the owner's current roles**. CSRF uses the double-submit cookie with Angular's default names.
- **Registration does not log the user in** (user's decision): `POST /auth/register` returns 201 without a session; the client calls `login` next.
- **`pipe` builds a new ctx per stage** (`ctx = { ...ctx, ...added }`) and stays that way (user's decision). It does not mutate ctx. A benchmark showed spread ≈ `Object.assign` (~0.4 µs per request), no relevant deopts; the larger cost is `await` on sync stages, which is negligible next to DB I/O.
- **Hidden content answers 404, not 403**, so the API does not reveal that it exists (drafts, other users' private topics, attempts, exams one is not invited to).
- **Three API areas** (full list in [docs/api-endpoints.md](docs/api-endpoints.md)): `/api` for learning, `/api/studio` for authoring (an author edits their own tree, an admin the public catalog; organizers' exams live here too), `/api/admin` for users, roles and moderation.
- **Losing a role:** without `quiz_creator` an author's topics stay visible (to them and to recipients) but become read-only; without `exam_organizer` scheduled exams still run, but no new ones can be created.
- **Import files are parsed in the browser** (SheetJS); the server receives JSON and validates it with the shared Zod schema, so it needs no multipart or xlsx parser.
- **`timeMs` comes from the client**, capped by the time since the previous answer (or the attempt start). Faking it only fools oneself.
- **Pipe stage limit (6):** no combined auth stage yet; add one when a route needs a seventh stage (todo).
- **Frontend:** Angular 22 (standalone, signals, zoneless) + Tailwind 4 + ECharts (`ngx-echarts`). In dev, Angular proxies `/api` to `localhost:3000`; in prod, nginx serves both from one origin, so no CORS and cookies just work.

## Data model

### Migrations `002`–`009` (applied)

The schema is in `db/migrations/`, one file per area (see README → Database for the file list and the rules the DB enforces). Decisions:

- **`test_questions(test_id, question_id, position)`** holds the fixed part of a test. Random selection takes published questions from the test's topic, plus subtopics when `includeSubtopics` is set.
- **Words live directly in a `vocabulary` topic.** The language pair is on the topic (`source_lang`, `target_lang`, BCP 47 codes for the Web Speech API), with no separate `vocabularies` table. The API still has `/api/vocabularies/:id`: same id, `WHERE type = 'vocabulary'`; counts include vocabulary subtopics.
- **Spaced repetition is Leitner**, boxes 1..5 with intervals of 1/2/4/8/16 days. Progress is tracked **per direction**: `word_progress` key is `(user_id, word_id, direction)`.
- **"4 options, 1 correct"** is a deferred constraint trigger, not a partial unique index. A non-deferrable unique index would break swapping the correct option in one `UPDATE`.
- **`attempt_answers` uses two real FKs** (`question_id`, `word_id`, exactly one set) instead of a polymorphic `item_type, item_id`, so statistics can join and FKs protect integrity. Rows are created unanswered when the attempt starts; `selected` is a position in `snapshot`.
- **`attempts.settings`** copies the test settings at start; `deadline_at` is set when there is a time limit.
- **Topic type is enforced by the DB** (`009`): composite FKs `(topic_id, topic_type) → topics (id, type)` with a constant `topic_type` column keep questions in quiz topics and words (and generation jobs, by `kind`) in vocabulary topics. A topic with content cannot change its type.
- **Review sessions are attempts** (`009`): `attempts.kind` is `test | review`; a review has no test, and `topic_id` narrows it to one vocabulary (`NULL` = all). At most one unfinished attempt per user and test, or per review topic (`NULLS NOT DISTINCT`); starting again resumes it.
- **LLM jobs have a lease** (`009`, `locked_until`), so a crashed worker's job is picked up again.
- **One migration file per area** (user's request). Content does not depend on LLM tables: `008_llm_generation.sql` adds `generation_job_id` to `questions` and `words` with `ALTER TABLE`.

### Migrations `010`–`011` (written 2026-12-14, `010_roles_sharing_exams.sql`, `011_drop_users_role.sql`)

Checked on a throwaway Postgres 17 with seed data (every rule rejects bad data, normal operations pass, `seed --reset` works), and from a database at `009` with users in `users.role`: both apply in one run, admins keep `admin`. Not yet applied to the user's database.

- **`user_roles(user_id, role, granted_by, granted_at)`**, PK `(user_id, role)`; `role IN ('admin', 'quiz_creator', 'exam_organizer')`; `granted_by` NULL = system. Existing admins get `admin`, every user gets `quiz_creator`. **`users.role` is gone** (expand, then contract): `010` copied it into `user_roles`, the code switched to `user_roles`, then `011` dropped the column. Default roles for new users come from config (`DEFAULT_ROLES`). `requireRole(r)` passes when the user has `r` or `admin`.
- **`topics.owner_id`**: NULL = public catalog, otherwise the author's private tree. A child has the same owner as its parent, enforced like `009`: `owner_key = coalesce(owner_id, 0)` and a composite FK `(parent_id, owner_key) → topics (id, owner_key)`. The sibling-title unique index must include `owner_key`, or two authors couldn't both have a root topic "English".
- **Moderation:** `topics.hidden_at`, `hidden_by`, `hidden_reason` (optional, shown to the author).
- **`topic_shares(topic_id, owner_id, user_id, granted_at)`**, PK `(topic_id, user_id)`: `owner_id` copies the topic's owner, so a composite FK accepts private topics only and a CHECK keeps the owner out. No role column: recipients only view.
- **Visibility is one SQL function**, `visible_topics(user_id)`: public catalog, own topics, and subtrees of topics shared with the user; hidden topics only for their owner. Every catalog, vocabulary, item selection and statistics query goes through it.
- **`exams(test_id, organizer_id, title, description, opens_at, closes_at, time_limit_sec, cancelled_at, ...)`** and **`exam_participants(exam_id, user_id, invited_at)`**. The test must be in the organizer's own tree (application). Open/closed is derived from time; only cancellation is stored. Item selection follows the test settings (`fixed` gives everyone the same set).
- **`attempts.kind` gains `exam`** with `exam_id`; one attempt per participant (`UNIQUE (exam_id, user_id) WHERE kind = 'exam'`). Composite FKs: `(exam_id, test_id) → exams` (the attempt is at the exam's test) and `(exam_id, user_id) → exam_participants` (only participants; a participant who started cannot be removed). Deadline = the earlier of start + time limit and `closes_at`.
- **Exam links carry no secret token:** `/exams/:id` works only for a signed-in participant inside the window. A token is needed only for one-click login links by email (todo).

### Other points

- `is_correct` and the correct position are **never sent to the client** before the answer is submitted (for exams: before the exam closes); only the server checks answers.
- `snapshot` keeps attempt history correct after a question is edited.
- Seed data is in `apps/api/scripts/seed-data.ts` (`npm run seed`, `--reset`).

## Status

**Done** (`apps/api`):
- auth: register, login, logout, me, csrf; roles as a set from `user_roles` (`requireRole`/`hasRole` with `admin` implied, `DEFAULT_ROLES` on registration, `grant-role`/`revoke-role` scripts, three seed accounts);
- typed `pipe`; router with PATCH, query params and `Allow` on 405; `validateParams`, `validateQuery`, strict `Id`;
- migrations runner and `seed` script;
- DB schema, migrations `002`–`011`, with seed data;
- catalog: `GET /api/topics`, `/api/topics/:id`, `/api/tests/:id`, `/api/vocabularies/:id` (Leitner progress), all filtered by `visible_topics` (`access`, `hidden` on topics; breadcrumbs start at the first visible ancestor); seed has a private tree shared with the organizer;
- 323 tests passing, 6 `todo` (2026-12-14).

On the user's machine, port 3000 may be taken by another project's container (`realworld-docker-api-1`); then run the API with `PORT=3001 npm run dev:api`.

**Next, in order:**
1. Attempt engine (tests, reviews, exams).
2. Authoring ("studio"): topics, questions, words, tests, sharing; then exams for organizers.
3. Statistics, import, admin (users, roles, moderation).
4. Scaffold `apps/web` (Angular + Tailwind + proxy).

The endpoint list was agreed on 2026-12-14: [docs/api-endpoints.md](docs/api-endpoints.md).

**Known limitations:** see the end of README.md.
