-- Test attempts. Items are chosen when the attempt starts and stored in
-- attempt_answers (unanswered rows), so the server knows what was asked and
-- in which order. snapshot keeps the item exactly as shown, including the
-- correct option, so history survives later edits of the question.

CREATE TABLE attempts (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  test_id      bigint NOT NULL REFERENCES tests (id) ON DELETE RESTRICT,
  settings     jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object'),  -- test settings at start
  started_at   timestamptz NOT NULL DEFAULT now(),
  deadline_at  timestamptz,  -- set when the test has a time limit
  finished_at  timestamptz,
  total        smallint NOT NULL CHECK (total >= 1),
  score        smallint,
  CHECK (finished_at IS NULL OR finished_at >= started_at),
  CHECK (deadline_at IS NULL OR deadline_at > started_at),
  CHECK ((finished_at IS NULL) = (score IS NULL)),
  CHECK (score BETWEEN 0 AND total)
);
CREATE INDEX attempts_user_started_idx ON attempts (user_id, started_at DESC);
CREATE INDEX attempts_test_idx ON attempts (test_id);

CREATE TABLE attempt_answers (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  attempt_id   bigint NOT NULL REFERENCES attempts (id) ON DELETE CASCADE,
  position     smallint NOT NULL CHECK (position >= 1),
  -- exactly one of question_id / word_id: real foreign keys for statistics
  question_id  bigint REFERENCES questions (id) ON DELETE RESTRICT,
  word_id      bigint REFERENCES words (id) ON DELETE RESTRICT,
  direction    text CHECK (direction IN ('forward', 'backward')),  -- words only
  snapshot     jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  selected     smallint CHECK (selected BETWEEN 1 AND 4),  -- position of the chosen option; NULL = time ran out
  is_correct   boolean,
  time_ms      int CHECK (time_ms >= 0),
  answered_at  timestamptz,
  UNIQUE (attempt_id, position),
  CHECK (num_nonnulls(question_id, word_id) = 1),
  CHECK ((word_id IS NOT NULL) = (direction IS NOT NULL)),
  CHECK ((answered_at IS NULL) = (is_correct IS NULL)),
  CHECK (selected IS NULL OR answered_at IS NOT NULL)
);
CREATE INDEX attempt_answers_question_idx ON attempt_answers (question_id) WHERE question_id IS NOT NULL;
CREATE INDEX attempt_answers_word_idx ON attempt_answers (word_id) WHERE word_id IS NOT NULL;
