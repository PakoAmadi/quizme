# Database schema

Generated from `db/migrations/001`–`008`. Split into logical parts; tables from
other parts are repeated with their key columns only.

## 1. Users and sessions (`001`)

```mermaid
erDiagram
    users {
        bigint id PK
        text name
        text email "unique lower(email)"
        text password_hash
        text role "admin | user"
        timestamptz created_at
    }
    sessions {
        bytea id_hash PK "sha256 of cookie token"
        bigint user_id FK
        timestamptz expires_at
        text user_agent
        inet ip
        timestamptz created_at
    }
    users ||--o{ sessions : "has (cascade)"
```

## 2. Content: topics, questions, words (`002`–`004`)

```mermaid
erDiagram
    topics {
        bigint id PK
        bigint parent_id FK "tree, restrict"
        text title "unique among siblings"
        text description
        text type "quiz | vocabulary"
        text source_lang "vocabulary only"
        text target_lang "vocabulary only"
        int position
        timestamptz created_at
        timestamptz updated_at
    }
    questions {
        bigint id PK
        bigint topic_id FK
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
        bigint topic_id FK
        text term "unique per topic"
        text translation
        text transcription
        text example
        text source
        text status
        bigint created_by FK
        bigint generation_job_id FK
    }
    users {
        bigint id PK
    }
    topics ||--o{ topics : "parent of"
    topics ||--o{ questions : "quiz topic"
    topics ||--o{ words : "vocabulary topic"
    questions ||--|{ answer_options : "exactly 4 (deferred trigger)"
    users |o--o{ questions : "created_by (set null)"
    users |o--o{ words : "created_by (set null)"
```

## 3. Tests, attempts, spaced repetition (`005`–`007`)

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
    }
    test_questions {
        bigint test_id PK, FK
        bigint question_id PK, FK
        int position "unique per test, deferrable"
    }
    attempts {
        bigint id PK
        bigint user_id FK
        bigint test_id FK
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

    topics ||--o{ tests : "has"
    tests ||--o{ test_questions : "fixed set (cascade)"
    questions ||--o{ test_questions : "used in (restrict)"
    users ||--o{ attempts : "takes (cascade)"
    tests ||--o{ attempts : "attempted (restrict)"
    attempts ||--|{ attempt_answers : "items (cascade)"
    questions |o--o{ attempt_answers : "asked"
    words |o--o{ attempt_answers : "asked"
    users ||--o{ word_progress : "learns (cascade)"
    words ||--o{ word_progress : "tracked (cascade)"
```

## 4. LLM generation (`008`)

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
    }
    generation_jobs {
        bigint id PK
        bigint created_by FK
        bigint provider_id FK
        bigint topic_id FK
        text kind "quiz | vocabulary"
        jsonb request
        text status "queued | running | done | failed"
        smallint tries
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
