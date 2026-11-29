-- Tests and their fixed question sets.
-- settings (validated by a Zod schema in @app/shared): question selection
-- (fixed | random | mixed), when to show answers, time limit, shuffling, and
-- the direction for vocabulary tests. That a vocabulary test sits on a
-- vocabulary topic is checked in the application.

CREATE TABLE tests (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  topic_id     bigint NOT NULL REFERENCES topics (id) ON DELETE RESTRICT,
  title        text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  description  text,
  settings     jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(settings) = 'object'),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by   bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tests_topic_idx ON tests (topic_id);
CREATE TRIGGER tests_updated_at BEFORE UPDATE ON tests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The fixed part of a test (selection mode "fixed" or "mixed")
CREATE TABLE test_questions (
  test_id      bigint NOT NULL REFERENCES tests (id) ON DELETE CASCADE,
  question_id  bigint NOT NULL REFERENCES questions (id) ON DELETE RESTRICT,
  position     int NOT NULL CHECK (position >= 1),
  PRIMARY KEY (test_id, question_id),
  -- deferrable, so questions can be reordered with one UPDATE
  CONSTRAINT test_questions_position_uq UNIQUE (test_id, position) DEFERRABLE INITIALLY IMMEDIATE
);
CREATE INDEX test_questions_question_idx ON test_questions (question_id);
