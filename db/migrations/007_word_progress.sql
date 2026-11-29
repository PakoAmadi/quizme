-- Spaced repetition: Leitner boxes 1..5, tracked per direction
-- (knowing apple -> яблоко does not mean knowing яблоко -> apple).

CREATE TABLE word_progress (
  user_id           bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  word_id           bigint NOT NULL REFERENCES words (id) ON DELETE CASCADE,
  direction         text NOT NULL CHECK (direction IN ('forward', 'backward')),
  box               smallint NOT NULL DEFAULT 1 CHECK (box BETWEEN 1 AND 5),
  next_review_at    timestamptz NOT NULL DEFAULT now(),
  last_reviewed_at  timestamptz,
  correct_count     int NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  wrong_count       int NOT NULL DEFAULT 0 CHECK (wrong_count >= 0),
  PRIMARY KEY (user_id, word_id, direction)
);
-- "What is due for review": WHERE user_id = $1 AND next_review_at <= now()
CREATE INDEX word_progress_due_idx ON word_progress (user_id, next_review_at);
