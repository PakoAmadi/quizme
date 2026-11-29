-- Quiz questions: exactly 4 options, exactly 1 correct, explanation required.
-- That questions belong to a quiz topic is checked in the application.

CREATE TABLE questions (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  topic_id     bigint NOT NULL REFERENCES topics (id) ON DELETE RESTRICT,
  text         text NOT NULL CHECK (char_length(btrim(text)) BETWEEN 1 AND 2000),
  explanation  text NOT NULL CHECK (char_length(btrim(explanation)) BETWEEN 1 AND 4000),
  source       text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import', 'llm')),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_by   bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX questions_topic_status_idx ON questions (topic_id, status);
CREATE TRIGGER questions_updated_at BEFORE UPDATE ON questions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE answer_options (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  question_id  bigint NOT NULL REFERENCES questions (id) ON DELETE CASCADE,
  position     smallint NOT NULL CHECK (position BETWEEN 1 AND 4),
  text         text NOT NULL CHECK (char_length(btrim(text)) BETWEEN 1 AND 500),
  is_correct   boolean NOT NULL DEFAULT false,
  UNIQUE (question_id, position)
);

-- "4 options, 1 correct" spans several rows, so it is checked at COMMIT by a
-- deferred constraint trigger. Inside a transaction the options can be
-- inserted, swapped or rewritten in any order.
CREATE FUNCTION assert_question_options(qid bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  total   int;
  correct int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM questions WHERE id = qid) THEN
    RETURN;  -- the question itself was deleted
  END IF;
  SELECT count(*), count(*) FILTER (WHERE is_correct)
    INTO total, correct
    FROM answer_options
   WHERE question_id = qid;
  IF total <> 4 OR correct <> 1 THEN
    RAISE EXCEPTION 'Question % must have exactly 4 options with exactly 1 correct (has %, % correct)',
      qid, total, correct
      USING ERRCODE = 'check_violation', CONSTRAINT = 'question_options_shape';
  END IF;
END;
$$;

CREATE FUNCTION check_question_options() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'questions' THEN
    PERFORM assert_question_options(NEW.id);
  ELSE
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
      PERFORM assert_question_options(NEW.question_id);
    END IF;
    IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.question_id <> NEW.question_id) THEN
      PERFORM assert_question_options(OLD.question_id);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER questions_options_shape
  AFTER INSERT ON questions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_question_options();

CREATE CONSTRAINT TRIGGER answer_options_shape
  AFTER INSERT OR UPDATE OR DELETE ON answer_options
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_question_options();
