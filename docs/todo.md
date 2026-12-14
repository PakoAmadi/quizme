# Deferred work

Things we decided to postpone. Each entry says what it is, why it waits, and what it depends on.

## Email service

- **What:** sending email from the API. First use: personal exam invitation links. Later: password reset, notifications.
- **Why later:** decided 2026-12-14. Until then the organizer copies each participant's personal link from the UI and sends it however they like.
- **Needs:** a mail provider (SMTP or an HTTP API), sender domain setup (SPF/DKIM), a mail port in `application` with an infrastructure adapter, and a background send queue (same pattern as `generation_jobs`).

## LLM content generation

- **What:** two ways to generate questions and words with an LLM:
  - **external agent:** the author gives their own agent (ChatGPT, Claude, ...) a personal quizme API token; the agent creates content through the quizme API;
  - **built-in:** the server calls the LLM with an API key the author enters in quizme (stored encrypted, AES-256-GCM, never sent back to the client).
- **Why later:** decided 2026-12-14. Content is created manually and by import first.
- **Affects:**
  - `llm_providers` will need an owner (`owner_id`), so each author has their own providers instead of only admin-configured ones;
  - the `generation_jobs` queue and lease from `008`/`009` stay as designed but unused until then;
  - personal API tokens (`api_tokens`, bearer strategy in `authStage`): a token's effective rights are its scopes limited by the owner's roles at request time. A JWT carries a snapshot of the roles from when it was issued (`HmacTokenService`), so the bearer strategy must read the owner's current roles from the database after `verify` and intersect them; otherwise a revoked role keeps working until the token expires.

## Recipient groups

- **What:** named groups of users ("my class") that an author can share a topic with, or invite to an exam, in one step.
- **Why later:** decided 2026-12-14. For now topics are shared with, and exams assigned to, individual users.
- **Needs:** `groups(owner_id, name)` and `group_members(group_id, user_id)`; sharing and exam invitations then accept a group and expand it to users. The per-user tables (`topic_shares`, exam participants) stay as they are.

## Stronger exam anti-cheating

- **What:** measures beyond the basics, for example no going back to earlier questions, detecting tab switches or loss of focus, one item at a time with a per-item server timer.
- **Why later:** decided 2026-12-14. For now an exam is protected by its time window, the time limit, and showing correct answers only after the exam closes.

## Combined auth stage for studio routes

- **What:** one stage (e.g. `studioStage` = csrf + auth + role) instead of three separate ones in studio and admin routes.
- **Why later:** decided 2026-12-14. `pipe` takes at most 6 stages; a studio `PUT` (csrf, auth, role, params, body, handler) fits exactly. Add the combined stage when a route needs a seventh one.
