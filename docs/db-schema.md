# Database schema

Built from `db/migrations/001`–`010`. Split into logical parts; tables from
other parts are repeated with their key columns only. The migration that added
or changed a part is in its heading; the rules the database enforces are listed
in README → Database.

## 1. Users, roles and sessions (`001`, `010`)

```mermaid
erDiagram
    users {
        bigint id PK
        text name
        text email "unique lower(email)"
        text password_hash
        text role "admin | user; superseded by user_roles, to be dropped"
        timestamptz created_at
    }
    user_roles {
        bigint user_id PK, FK
        text role PK "admin | quiz_creator | exam_organizer"
        bigint granted_by FK "null = system"
        timestamptz granted_at
    }
    sessions {
        bytea id_hash PK "sha256 of cookie token"
        bigint user_id FK
        timestamptz expires_at
        text user_agent
        inet ip
        timestamptz created_at
    }
    users ||--o{ user_roles : "has (cascade)"
    users |o--o{ user_roles : "granted_by (set null)"
    users ||--o{ sessions : "has (cascade)"
```

## 2. Content: topics, sharing, questions, words (`002`–`004`, `009`, `010`)

```mermaid
erDiagram
    topics {
        bigint id PK
        bigint parent_id FK "same owner: (parent_id, owner_key)"
        bigint owner_id FK "null = public catalog, else the author"
        bigint owner_key "generated: coalesce(owner_id, 0)"
        text title "unique among siblings of one owner"
        text description
        text type "quiz | vocabulary"
        text source_lang "vocabulary only"
        text target_lang "vocabulary only"
        int position
        timestamptz hidden_at "private topics only"
        bigint hidden_by FK
        text hidden_reason "shown to the author"
        timestamptz created_at
        timestamptz updated_at
    }
    topic_shares {
        bigint topic_id PK, FK "private topics only"
        bigint owner_id FK "copy of topics.owner_id"
        bigint user_id PK, FK "never the owner"
        timestamptz granted_at
    }
    questions {
        bigint id PK
        bigint topic_id FK "(topic_id, topic_type)"
        text topic_type "always quiz"
        text text
        text explanation "required"
        text source "manual | import | llm"
        text status "draft | published | archived"
        bigint created_by FK
        bigint generation_job_id FK
        timestamptz created_at
        timestamptz updated_at
    }
    answer_options {
        bigint id PK
        bigint question_id FK
        smallint position "1..4"
        text text
        boolean is_correct "exactly 1 per question"
    }
    words {
        bigint id PK
        bigint topic_id FK "(topic_id, topic_type)"
        text topic_type "always vocabulary"
        text term "unique per topic"
        text translation
        text transcription
        text example
        text source
        text status
        bigint created_by FK
        bigint generation_job_id FK
        timestamptz created_at
        timestamptz updated_at
    }
    users {
        bigint id PK
    }
    topics ||--o{ topics : "parent of (restrict)"
    users |o--o{ topics : "owns (restrict)"
    users |o--o{ topics : "hidden_by (set null)"
    topics ||--o{ topic_shares : "shared (cascade)"
    users ||--o{ topic_shares : "recipient (cascade)"
    topics ||--o{ questions : "quiz topic"
    topics ||--o{ words : "vocabulary topic"
    questions ||--|{ answer_options : "exactly 4 (deferred trigger)"
    users |o--o{ questions : "created_by (set null)"
    users |o--o{ words : "created_by (set null)"
```

**Visibility** is not a table but the function `visible_topics(user_id)
→ (topic_id, access, hidden)`: the public catalog (`catalog`), the user's own
tree (`own`, hidden topics included and flagged), and subtrees of topics shared
with the user (`shared`) unless the topic or one of its ancestors is hidden.

## 3. Tests, attempts, spaced repetition (`005`–`007`, `009`, `010`)

```mermaid
erDiagram
    tests {
        bigint id PK
        bigint topic_id FK
        text title
        text description
        jsonb settings "selection, showAnswer, timer, shuffle, direction"
        text status
        bigint created_by FK
        timestamptz created_at
        timestamptz updated_at
    }
    test_questions {
        bigint test_id PK, FK
        bigint question_id PK, FK
        int position "unique per test, deferrable"
    }
    attempts {
        bigint id PK
        bigint user_id FK
        text kind "test | review | exam"
        bigint test_id FK "test and exam"
        bigint topic_id FK "review: one vocabulary, null = all"
        text topic_type "always vocabulary"
        bigint exam_id FK "exam only"
        jsonb settings "copy at start"
        timestamptz started_at
        timestamptz deadline_at "if time limit"
        timestamptz finished_at
        smallint total
        smallint score "set when finished"
    }
    attempt_answers {
        bigint id PK
        bigint attempt_id FK
        smallint position "unique per attempt"
        bigint question_id FK "exactly one of"
        bigint word_id FK "question_id / word_id"
        text direction "forward | backward, words only"
        jsonb snapshot "item as shown"
        smallint selected "1..4, null = timeout"
        boolean is_correct
        int time_ms
        timestamptz answered_at
    }
    word_progress {
        bigint user_id PK, FK
        bigint word_id PK, FK
        text direction PK "forward | backward"
        smallint box "Leitner 1..5"
        timestamptz next_review_at
        timestamptz last_reviewed_at
        int correct_count
        int wrong_count
    }
    topics {
        bigint id PK
    }
    questions {
        bigint id PK
    }
    words {
        bigint id PK
    }
    users {
        bigint id PK
    }
    exams {
        bigint id PK
    }

    topics ||--o{ tests : "has"
    tests ||--o{ test_questions : "fixed set (cascade)"
    questions ||--o{ test_questions : "used in (restrict)"
    users ||--o{ attempts : "takes (cascade)"
    tests |o--o{ attempts : "attempted (restrict)"
    topics |o--o{ attempts : "reviewed (restrict)"
    exams |o--o{ attempts : "one per participant (restrict)"
    attempts ||--|{ attempt_answers : "items (cascade)"
    questions |o--o{ attempt_answers : "asked"
    words |o--o{ attempt_answers : "asked"
    users ||--o{ word_progress : "learns (cascade)"
    words ||--o{ word_progress : "tracked (cascade)"
```

At most one unfinished attempt per user and test, or per user and review topic.

## 4. Exams (`010`)

```mermaid
erDiagram
    exams {
        bigint id PK
        bigint test_id FK "the organizer's own published test"
        bigint organizer_id FK
        text title
        text description
        timestamptz opens_at
        timestamptz closes_at "after opens_at"
        int time_limit_sec "null = window only"
        timestamptz cancelled_at
        timestamptz created_at
        timestamptz updated_at
    }
    exam_participants {
        bigint exam_id PK, FK
        bigint user_id PK, FK
        timestamptz invited_at
    }
    attempts {
        bigint id PK
        bigint exam_id FK "(exam_id, test_id), (exam_id, user_id)"
    }
    tests {
        bigint id PK
    }
    users {
        bigint id PK
    }

    tests ||--o{ exams : "examined on (restrict)"
    users ||--o{ exams : "organizes (restrict)"
    exams ||--o{ exam_participants : "invites (cascade)"
    users ||--o{ exam_participants : "invited (cascade)"
    exam_participants ||--o| attempts : "one attempt (no action)"
```

An exam attempt is at the exam's own test (FK `(exam_id, test_id)`) and belongs
to a participant (FK `(exam_id, user_id)`). Open / closed is derived from
`opens_at` / `closes_at`; only cancellation is stored.

## 5. LLM generation (`008`, `009`)

Not used yet: LLM generation is postponed (see [todo.md](todo.md)).

```mermaid
erDiagram
    llm_providers {
        bigint id PK
        text name UK
        text adapter "openai-compatible | anthropic | gemini"
        text base_url
        text model
        bytea api_key_enc "AES-256-GCM"
        jsonb params
        boolean is_default "at most one"
        boolean enabled
        timestamptz created_at
        timestamptz updated_at
    }
    generation_jobs {
        bigint id PK
        bigint created_by FK
        bigint provider_id FK
        bigint topic_id FK "(topic_id, kind) matches the topic type"
        text kind "quiz | vocabulary"
        jsonb request
        text status "queued | running | done | failed"
        smallint tries
        timestamptz locked_until "lease, set while running"
        text error
        int input_tokens
        int output_tokens
        timestamptz created_at
        timestamptz started_at
        timestamptz finished_at
    }
    users {
        bigint id PK
    }
    topics {
        bigint id PK
    }
    questions {
        bigint id PK
    }
    words {
        bigint id PK
    }

    llm_providers ||--o{ generation_jobs : "runs (restrict)"
    users |o--o{ generation_jobs : "created_by"
    topics ||--o{ generation_jobs : "for (cascade)"
    generation_jobs |o--o{ questions : "generated (set null)"
    generation_jobs |o--o{ words : "generated (set null)"
```
