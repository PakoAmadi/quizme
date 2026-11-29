-- Topic tree, plus the shared updated_at trigger function used by later migrations.
-- Rules that need data from other rows (e.g. no cycles in the tree) are checked
-- in the application.

-- Keeps updated_at current on every UPDATE.
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- A vocabulary topic carries its language pair (BCP 47 codes, also used for
-- pronunciation in the browser).
CREATE TABLE topics (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parent_id    bigint REFERENCES topics (id) ON DELETE RESTRICT,
  title        text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  description  text,
  type         text NOT NULL CHECK (type IN ('quiz', 'vocabulary')),
  source_lang  text,
  target_lang  text,
  position     int NOT NULL DEFAULT 0,  -- display order among siblings
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (parent_id <> id),
  CONSTRAINT topics_langs_match_type CHECK (
    CASE type
      WHEN 'vocabulary' THEN source_lang IS NOT NULL AND target_lang IS NOT NULL AND source_lang <> target_lang
      ELSE source_lang IS NULL AND target_lang IS NULL
    END
  )
);
CREATE INDEX topics_parent_idx ON topics (parent_id);
-- No two siblings with the same title (root topics count as siblings too)
CREATE UNIQUE INDEX topics_sibling_title_uq ON topics (coalesce(parent_id, 0), lower(title));
CREATE TRIGGER topics_updated_at BEFORE UPDATE ON topics FOR EACH ROW EXECUTE FUNCTION set_updated_at();
