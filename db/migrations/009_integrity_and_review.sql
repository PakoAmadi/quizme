-- Tighter integrity and spaced-repetition review sessions:
--   1. questions / words / generation jobs must sit in a topic of the right type;
--   2. attempts can be review sessions that are not tied to a test;
--   3. one unfinished attempt per user and test (or review topic);
--   4. generation jobs hold a lease, so a crashed worker's job is picked up again.

-- ---------- 1. Content lives in a topic of the right type ----------
-- A composite FK (topic_id, topic_type) -> topics (id, type), where topic_type
-- is a constant column. It replaces the single-column topic FK. A topic that has
-- content cannot change its type: the FK blocks the UPDATE.

ALTER TABLE topics ADD CONSTRAINT topics_id_type_uq UNIQUE (id, type);

ALTER TABLE questions
  ADD COLUMN topic_type text NOT NULL DEFAULT 'quiz' CHECK (topic_type = 'quiz'),
  DROP CONSTRAINT questions_topic_id_fkey,
  ADD CONSTRAINT questions_topic_fk FOREIGN KEY (topic_id, topic_type)
    REFERENCES topics (id, type) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE words
  ADD COLUMN topic_type text NOT NULL DEFAULT 'vocabulary' CHECK (topic_type = 'vocabulary'),
  DROP CONSTRAINT words_topic_id_fkey,
  ADD CONSTRAINT words_topic_fk FOREIGN KEY (topic_id, topic_type)
    REFERENCES topics (id, type) ON UPDATE RESTRICT ON DELETE RESTRICT;

-- generation_jobs.kind already says what the job produces: it must match the topic.
ALTER TABLE generation_jobs
  DROP CONSTRAINT generation_jobs_topic_id_fkey,
  ADD CONSTRAINT generation_jobs_topic_fk FOREIGN KEY (topic_id, kind)
    REFERENCES topics (id, type) ON UPDATE RESTRICT ON DELETE CASCADE;

-- ---------- 2. Review sessions ----------
-- kind = 'test':   an attempt at a test (test_id set, topic_id NULL).
-- kind = 'review': words due for review (test_id NULL); topic_id narrows it to
--                  one vocabulary topic, NULL means every vocabulary.
-- Items and answers are stored in attempt_answers exactly as for tests.

ALTER TABLE attempts
  ADD COLUMN kind text NOT NULL DEFAULT 'test' CHECK (kind IN ('test', 'review')),
  ALTER COLUMN test_id DROP NOT NULL,
  ADD COLUMN topic_id bigint,
  ADD COLUMN topic_type text NOT NULL DEFAULT 'vocabulary' CHECK (topic_type = 'vocabulary'),
  ADD CONSTRAINT attempts_topic_fk FOREIGN KEY (topic_id, topic_type)
    REFERENCES topics (id, type) ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT attempts_kind_target CHECK (
    CASE kind
      WHEN 'test' THEN test_id IS NOT NULL AND topic_id IS NULL
      ELSE test_id IS NULL
    END
  );
CREATE INDEX attempts_topic_idx ON attempts (topic_id) WHERE topic_id IS NOT NULL;

-- ---------- 3. One unfinished attempt at a time ----------
-- Starting a test that already has an open attempt resumes it (or first closes
-- it if its deadline has passed): the application decides, the index guarantees.

CREATE UNIQUE INDEX attempts_one_open_test_uq ON attempts (user_id, test_id)
  WHERE kind = 'test' AND finished_at IS NULL;

-- NULLS NOT DISTINCT: only one open "review everything" session too (Postgres 15+)
CREATE UNIQUE INDEX attempts_one_open_review_uq ON attempts (user_id, topic_id) NULLS NOT DISTINCT
  WHERE kind = 'review' AND finished_at IS NULL;

-- ---------- 4. Lease for generation jobs ----------
-- A worker takes a job:
--   SELECT id FROM generation_jobs
--    WHERE status = 'queued' OR (status = 'running' AND locked_until < now())
--    ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED;
--   UPDATE generation_jobs
--      SET status = 'running', tries = tries + 1, locked_until = now() + interval '5 minutes',
--          started_at = coalesce(started_at, now())
--    WHERE id = $1;
-- and pushes locked_until forward while it works. A job whose worker died is
-- taken again once the lease expires; after too many tries the application
-- marks it 'failed'.

ALTER TABLE generation_jobs
  ADD COLUMN locked_until timestamptz,
  ADD CONSTRAINT generation_jobs_lease CHECK ((status = 'running') = (locked_until IS NOT NULL));
CREATE INDEX generation_jobs_lease_idx ON generation_jobs (locked_until) WHERE status = 'running';
