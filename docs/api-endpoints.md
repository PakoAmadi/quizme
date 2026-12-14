# API endpoints

Status: **agreed** (2026-12-14). Built routes are marked **done**. It merges the list agreed on 2026-12-08 (and already partly built) with the roles, private topics, sharing and exams agreed on 2026-12-14. LLM generation and API tokens are postponed (see [todo.md](todo.md)).

## Conventions

- Everything is under `/api`. JSON in camelCase; ids are numbers; timestamps are ISO 8601 strings.
- **Who may call it:**

  | Mark | Meaning |
  |---|---|
  | 🌐 | anyone, no session |
  | 👤 | signed in |
  | ✏️ | `quiz_creator`, on their own tree; `admin` on the public catalog |
  | 🎓 | `exam_organizer`, on their own exams |
  | 🛡 | `admin` |

  `admin` implies every role.
- **Three areas:**
  - `/api/...`: learning. Only `published` content in topics the user can see (public catalog, own topics, topics shared with them, exams they are invited to). **Never returns which option is correct** before the server has accepted the answer (for exams: before the exam closes).
  - `/api/studio/...`: authoring. Always the **editable tree** of the caller: an author's own topics, or the public catalog for an admin. May return `isCorrect`, drafts and archived items. Exams for organizers live here too.
  - `/api/admin/...`: users, roles and moderation. Admin only.
- Whatever the caller may not see answers **404, not 403** (drafts, other users' private topics, attempts, exams). 403 only when the caller sees the object but lacks the role (e.g. `exam_organizer`).
- Every state-changing request starts with `csrfStage`.
- Lists in studio and admin: `?page&limit`; attempt history: cursor `?before=<id>&limit`.
- Delete only what nothing refers to; otherwise `409 IN_USE` (archive instead). Matches `ON DELETE RESTRICT` in the schema.

## 1. Auth & profile

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/health` | 🌐 | done |
| GET | `/api/auth/csrf` | 🌐 | done |
| POST | `/api/auth/register` | 🌐 | done; 201, no session; the user gets the default roles from config |
| POST | `/api/auth/login` | 🌐 | done |
| POST | `/api/auth/logout` | 👤 | done |
| GET | `/api/auth/me` | 👤 | done; returns `roles: string[]` (also in the `login` response) |

## 2. Catalog (learning)

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/topics` | 👤 | done: returns every visible topic as a flat list with `access: 'catalog' \| 'own' \| 'shared'` (and `hidden: true` on the author's own hidden topics), so the client can draw three trees: catalog, "My topics", "Shared with me" |
| GET | `/api/topics/:id` | 👤 | done, visibility filter; for a shared subtree the path starts at the shared topic |
| GET | `/api/tests/:id` | 👤 | done, visibility filter |
| GET | `/api/vocabularies/:id` | 👤 | done, visibility filter; hidden subvocabularies of a shared tree are not counted |
| GET | `/api/vocabularies/:id/words` | 👤 | in README, not built: published words with my progress per direction (`null` = not studied) |
| DELETE | `/api/shared/:topicId` | 👤 | leave a topic someone shared with me |

## 3. Attempts and reviews (own only)

| Method | Path | Who | Body / response |
|---|---|---|---|
| POST | `/api/attempts` | 👤 | `{ kind: 'test', testId }`, `{ kind: 'review', topicId?, limit?, direction? }` or `{ kind: 'exam', examId }`. An open attempt is **resumed** (200), otherwise a new one is created (201). Exam: only a participant, only inside the window, only once (`409 EXAM_ALREADY_TAKEN`) |
| GET | `/api/attempts/:id` | 👤 | Items with options, deadline, given answers. Correct answers and explanations only for answered items with `after_each`, or after finishing; **for an exam only after it closes** |
| POST | `/api/attempts/:id/answers` | 👤 | `{ position, selected, timeMs }`. `after_each` → `{ isCorrect, correct, explanation }`, otherwise `{ accepted: true }`. Answered twice → `409 ALREADY_ANSWERED`; after the deadline → `409 ATTEMPT_EXPIRED` and the attempt is finished. Review answers move words between Leitner boxes in the same transaction |
| POST | `/api/attempts/:id/finish` | 👤 | Score and the review (for an exam: the score now, the review after it closes). Called automatically after the last answer |
| GET | `/api/attempts` | 👤 | My history: `?testId&kind&before&limit` |
| GET | `/api/reviews/due` | 👤 | How many words are due, per vocabulary |

## 4. Exams (participant)

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/exams` | 👤 | Exams I'm invited to: upcoming, open, closed; my result for each |
| GET | `/api/exams/:id` | 👤 | The personal link lands here. Title, organizer's name, window, time limit, state (`upcoming \| open \| closed \| cancelled`), my attempt. 404 if I'm not a participant |

## 5. Studio: content (✏️)

The caller's editable tree: own topics for a `quiz_creator`, the public catalog for an `admin`. Anything outside it is 404.

| Resource | Routes |
|---|---|
| Topics | `GET /api/studio/topics` (my tree with drafts, counts and share counts) · `POST` · `PATCH /:id` (title, description, `parentId` with a cycle check, position) · `DELETE /:id` (empty topics only) |
| Questions | `GET /api/studio/questions?topicId&status&source&q&page` · `GET /:id` (with `isCorrect`) · `POST` · `PUT /:id` (the whole question: `{ topicId, text, explanation, options: [4], correctIndex, status }`) · `DELETE /:id` |
| Words | the same: `GET`, `GET /:id`, `POST`, `PUT /:id`, `DELETE /:id` |
| Bulk status | `POST /api/studio/questions/status`, `POST /api/studio/words/status`: `{ ids, status }` |
| Tests | `GET /api/studio/tests?topicId` · `GET /:id` · `POST` · `PUT /:id` (title, description, settings, status) · `PUT /:id/questions` `{ questionIds }` (order = position) · `DELETE /:id` |
| Sharing | `GET /api/studio/topics/:id/shares` · `POST /api/studio/topics/:id/shares` `{ email }` (404 `USER_NOT_FOUND` if no such account; own topics only, not the catalog) · `DELETE /api/studio/topics/:id/shares/:userId` |
| Import | `POST /api/studio/imports/validate` `{ topicId, kind, items }` → per-row errors and duplicates, saves nothing · `POST /api/studio/imports` → one transaction, `source = 'import'` |

## 6. Studio: exams (🎓)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/studio/exams` | My exams with state and participant / finished counts |
| POST | `/api/studio/exams` | `{ testId, title, description?, opensAt, closesAt, timeLimitSec? }`. The test must be published and in my tree |
| GET | `/api/studio/exams/:id` | Details and participants |
| PATCH | `/api/studio/exams/:id` | Title and description anytime; test, window and time limit only before it opens |
| POST | `/api/studio/exams/:id/cancel` | Sets `cancelled_at`; started attempts are finished |
| POST | `/api/studio/exams/:id/participants` | `{ emails: [...] }` → added, and emails with no account (`notFound`), so the organizer can fix them. Returns the link `/exams/:id` to send by hand |
| DELETE | `/api/studio/exams/:id/participants/:userId` | Only before the participant has started |
| GET | `/api/studio/exams/:id/results` | Per participant: started, finished, score, time. Per question: % correct |

## 7. Statistics (👤, own only)

| GET | Chart |
|---|---|
| `/api/stats/overview` | Tiles: attempts, average score, streak, average answer time |
| `/api/stats/scores?from&to&testId` | Score over time |
| `/api/stats/topics` | Progress per topic |
| `/api/stats/activity?year` | Activity heatmap |
| `/api/stats/hardest?kind=question\|word&limit` | My hardest questions and words |

## 8. Admin (🛡)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/users?q&role&page` | Users with their roles |
| PUT | `/api/admin/users/:id/roles` | `{ roles: [...] }`: the full set; `granted_by` = me. Removing the last `admin` → `409 LAST_ADMIN` |
| POST | `/api/admin/users/:id/revoke-sessions` | Log the user out everywhere |
| GET | `/api/admin/topics?ownerId&hidden&page` | Private root topics of all authors, for moderation (titles and counts, not content) |
| POST | `/api/admin/topics/:id/hide` | `{ reason? }`: hides a private topic with its subtree; the author sees the reason |
| POST | `/api/admin/topics/:id/unhide` | |

## Error codes (new)

| Code | HTTP | When |
|---|---|---|
| `IN_USE` | 409 | Delete blocked by references; archive instead |
| `TOPIC_CYCLE` | 409 | Moving a topic under its own descendant |
| `USER_NOT_FOUND` | 404 | Sharing with an email that has no account (exists already) |
| `ATTEMPT_NOT_FOUND`, `EXAM_NOT_FOUND` | 404 | Missing or not visible |
| `ALREADY_ANSWERED`, `ATTEMPT_EXPIRED`, `ATTEMPT_FINISHED` | 409 | Answering when it is no longer possible |
| `EXAM_NOT_OPEN` | 409 | Starting before the window or after it |
| `EXAM_ALREADY_TAKEN` | 409 | Second attempt at an exam |
| `EXAM_STARTED` | 409 | Changing the test or window of an exam that has opened |
| `LAST_ADMIN` | 409 | Removing the last admin |

## Decisions (2026-12-14)

1. **Three areas:** `/api` (learning), `/api/studio` (authoring: an author in their own tree, an admin in the public catalog), `/api/admin` (users, roles, moderation).
2. **Losing a role:** without `quiz_creator` the author's topics stay visible to them and to recipients but become read-only; without `exam_organizer` scheduled exams still run, but no new ones can be created.
3. **Import:** CSV/Excel are parsed in the browser (SheetJS); the server gets JSON validated by the shared Zod schema. No multipart or xlsx parser on the server.
4. **`timeMs`** comes from the client, capped by the time since the previous answer (or since the attempt started).
5. **Pipe stage limit:** no combined stage for now; add one (e.g. `studioStage` = csrf + auth + role) when a route needs a seventh stage. Tracked in [todo.md](todo.md).
6. **Hiding:** the admin may give a reason (`hidden_reason`), shown to the author.
