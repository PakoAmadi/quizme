-- LLM generation: providers, the job queue, and links from generated content
-- back to the job that produced it.

CREATE TABLE llm_providers (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         text NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 1 AND 100),
  adapter      text NOT NULL CHECK (adapter IN ('openai-compatible', 'anthropic', 'gemini')),
  base_url     text,
  model        text NOT NULL,
  api_key_enc  bytea,  -- AES-256-GCM, master key from env; never sent to the client
  params       jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(params) = 'object'),
  is_default   boolean NOT NULL DEFAULT false,
  enabled      boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT (is_default AND NOT enabled))
);
-- At most one default provider
CREATE UNIQUE INDEX llm_providers_one_default_uq ON llm_providers ((true)) WHERE is_default;
CREATE TRIGGER llm_providers_updated_at BEFORE UPDATE ON llm_providers FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE generation_jobs (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_by     bigint REFERENCES users (id) ON DELETE SET NULL,
  provider_id    bigint NOT NULL REFERENCES llm_providers (id) ON DELETE RESTRICT,
  topic_id       bigint NOT NULL REFERENCES topics (id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('quiz', 'vocabulary')),
  request        jsonb NOT NULL CHECK (jsonb_typeof(request) = 'object'),  -- count, difficulty, wishes
  status         text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  tries          smallint NOT NULL DEFAULT 0 CHECK (tries >= 0),
  error          text,
  input_tokens   int CHECK (input_tokens >= 0),
  output_tokens  int CHECK (output_tokens >= 0),
  created_at     timestamptz NOT NULL DEFAULT now(),
  started_at     timestamptz,
  finished_at    timestamptz,
  CHECK ((status IN ('done', 'failed')) = (finished_at IS NOT NULL))
);
-- The worker takes the oldest queued job: ... WHERE status = 'queued' ORDER BY created_at FOR UPDATE SKIP LOCKED
CREATE INDEX generation_jobs_queue_idx ON generation_jobs (created_at) WHERE status = 'queued';
CREATE INDEX generation_jobs_topic_idx ON generation_jobs (topic_id);

-- Generated questions and words remember their job (drafts reviewed by an admin)
ALTER TABLE questions
  ADD COLUMN generation_job_id bigint REFERENCES generation_jobs (id) ON DELETE SET NULL;
CREATE INDEX questions_job_idx ON questions (generation_job_id) WHERE generation_job_id IS NOT NULL;

ALTER TABLE words
  ADD COLUMN generation_job_id bigint REFERENCES generation_jobs (id) ON DELETE SET NULL;
CREATE INDEX words_job_idx ON words (generation_job_id) WHERE generation_job_id IS NOT NULL;
