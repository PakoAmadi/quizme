-- Vocabulary words. A word lives in a vocabulary topic, which holds the language
-- pair; this is checked in the application. In a test, a word becomes a
-- 4-option question: its translation plus 3 distractors from the same topic.

CREATE TABLE words (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  topic_id       bigint NOT NULL REFERENCES topics (id) ON DELETE RESTRICT,
  term           text NOT NULL CHECK (char_length(btrim(term)) BETWEEN 1 AND 200),
  translation    text NOT NULL CHECK (char_length(btrim(translation)) BETWEEN 1 AND 200),
  transcription  text,
  example        text,
  source         text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import', 'llm')),
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by     bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX words_topic_term_uq ON words (topic_id, lower(term));
CREATE INDEX words_topic_status_idx ON words (topic_id, status);
CREATE TRIGGER words_updated_at BEFORE UPDATE ON words FOR EACH ROW EXECUTE FUNCTION set_updated_at();
