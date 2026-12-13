-- Roles, private topic trees, sharing, moderation and exams:
--   1. roles become a set per user (user_roles);
--   2. topics get an owner: NULL = public catalog, otherwise the author's own tree;
--      the two kinds of trees never mix, and an owner never changes;
--   3. admins can hide private topics (moderation);
--   4. authors share private topics with other users, view only;
--   5. visible_topics(user_id): the single visibility rule for every query;
--   6. exams: an organizer runs one of their tests for invited participants
--      within a time window, one attempt each.

-- ---------- 1. Roles ----------
-- Having an account is not a role. admin implies every other role (application).
-- granted_by NULL: given by the system (registration defaults, this migration).
-- users.role stays until the API reads roles from this table; a later migration
-- drops it.

CREATE TABLE user_roles (
  user_id     bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('admin', 'quiz_creator', 'exam_organizer')),
  granted_by  bigint REFERENCES users (id) ON DELETE SET NULL,
  granted_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);
-- "Who has role X" (admin user list filter)
CREATE INDEX user_roles_role_idx ON user_roles (role);

INSERT INTO user_roles (user_id, role) SELECT id, 'admin' FROM users WHERE role = 'admin';
-- quiz_creator is the default role for every user
INSERT INTO user_roles (user_id, role) SELECT id, 'quiz_creator' FROM users;

-- ---------- 2. Topic owners: separate trees ----------
-- owner_key = coalesce(owner_id, 0) lets one composite FK say "a child has the
-- same owner as its parent" for the catalog (NULL) and private trees alike.
-- It replaces the single-column parent FK. A root has parent_id NULL, so the
-- FK does not apply to it.

ALTER TABLE topics
  ADD COLUMN owner_id bigint REFERENCES users (id) ON DELETE RESTRICT,
  ADD COLUMN owner_key bigint GENERATED ALWAYS AS (coalesce(owner_id, 0)) STORED,
  ADD CONSTRAINT topics_id_owner_key_uq UNIQUE (id, owner_key),
  -- referenced by topic_shares, which only accepts private topics
  ADD CONSTRAINT topics_id_owner_uq UNIQUE (id, owner_id),
  DROP CONSTRAINT topics_parent_id_fkey,
  ADD CONSTRAINT topics_parent_fk FOREIGN KEY (parent_id, owner_key)
    REFERENCES topics (id, owner_key) ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE INDEX topics_owner_idx ON topics (owner_id) WHERE owner_id IS NOT NULL;

-- Sibling titles are unique within one owner's tree: two authors may both
-- have a root topic "English".
DROP INDEX topics_sibling_title_uq;
CREATE UNIQUE INDEX topics_sibling_title_uq ON topics (owner_key, coalesce(parent_id, 0), lower(title));

-- Private stays private: a topic never changes its owner. The parent FK already
-- blocks this for topics with a parent or children; this covers a lone root.
CREATE FUNCTION topics_owner_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'topic % cannot change its owner', OLD.id
    USING ERRCODE = 'check_violation', CONSTRAINT = 'topics_owner_immutable';
END;
$$;
CREATE TRIGGER topics_owner_immutable BEFORE UPDATE OF owner_id ON topics
  FOR EACH ROW WHEN (OLD.owner_id IS DISTINCT FROM NEW.owner_id)
  EXECUTE FUNCTION topics_owner_immutable();

-- ---------- 3. Moderation ----------
-- An admin cannot edit someone's private topic, only hide it. Hiding covers the
-- subtree (see visible_topics); the author still sees it, with the reason.

ALTER TABLE topics
  ADD COLUMN hidden_at      timestamptz,
  ADD COLUMN hidden_by      bigint REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN hidden_reason  text CHECK (char_length(btrim(hidden_reason)) BETWEEN 1 AND 500),
  -- only private topics can be hidden
  ADD CONSTRAINT topics_hidden_private CHECK (hidden_at IS NULL OR owner_id IS NOT NULL),
  ADD CONSTRAINT topics_hidden_fields CHECK (hidden_at IS NOT NULL OR (hidden_by IS NULL AND hidden_reason IS NULL));

-- ---------- 4. Sharing ----------
-- View only: recipients take tests and study words; only the author edits.
-- owner_id copies the topic's owner: the composite FK accepts private topics
-- only (owner_id NOT NULL), and the CHECK keeps the owner out of the list.
-- Access covers the topic's whole subtree.

CREATE TABLE topic_shares (
  topic_id    bigint NOT NULL,
  owner_id    bigint NOT NULL,
  user_id     bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  granted_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (topic_id, user_id),
  CONSTRAINT topic_shares_topic_fk FOREIGN KEY (topic_id, owner_id)
    REFERENCES topics (id, owner_id) ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT topic_shares_not_owner CHECK (user_id <> owner_id)
);
-- "Shared with me"
CREATE INDEX topic_shares_user_idx ON topic_shares (user_id);

-- ---------- 5. Visibility ----------
-- The topics a user can see in the learning area, with how they see them:
--   catalog: the public catalog;
--   own:     the user's own tree, hidden topics included (hidden = true);
--   shared:  subtrees of topics shared with the user, unless the topic or an
--            ancestor is hidden.
-- Walks the catalog, the user's tree and the trees of the authors who shared
-- something with them, carrying "hidden" and "shared" down from ancestors.
-- Every catalog, vocabulary, item selection and statistics query uses it.

CREATE FUNCTION visible_topics(uid bigint)
RETURNS TABLE (topic_id bigint, access text, hidden boolean)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE tree AS (
    SELECT t.id, t.owner_id,
           t.hidden_at IS NOT NULL AS hidden,
           EXISTS (SELECT 1 FROM topic_shares s WHERE s.topic_id = t.id AND s.user_id = uid) AS shared
      FROM topics t
     WHERE t.parent_id IS NULL
       AND (t.owner_id IS NULL
            OR t.owner_id = uid
            OR t.owner_id IN (SELECT s.owner_id FROM topic_shares s WHERE s.user_id = uid))
    UNION ALL
    SELECT c.id, c.owner_id,
           p.hidden OR c.hidden_at IS NOT NULL,
           p.shared OR EXISTS (SELECT 1 FROM topic_shares s WHERE s.topic_id = c.id AND s.user_id = uid)
      FROM topics c
      JOIN tree p ON c.parent_id = p.id
  )
  SELECT id,
         CASE WHEN owner_id IS NULL THEN 'catalog' WHEN owner_id = uid THEN 'own' ELSE 'shared' END,
         hidden
    FROM tree
   WHERE owner_id IS NULL
      OR owner_id = uid
      OR (shared AND NOT hidden);
$$;

-- ---------- 6. Exams ----------
-- An exam_organizer schedules one of their own published tests (checked in the
-- application) for invited participants. Open / closed is derived from
-- opens_at / closes_at; only cancellation is stored. Correct answers are shown
-- to participants after closes_at.

CREATE TABLE exams (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  test_id         bigint NOT NULL REFERENCES tests (id) ON DELETE RESTRICT,
  organizer_id    bigint NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  title           text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  description     text,
  opens_at        timestamptz NOT NULL,
  closes_at       timestamptz NOT NULL,
  -- NULL: only the window limits the attempt (same bounds as TestSettings.timeLimitSec)
  time_limit_sec  int CHECK (time_limit_sec BETWEEN 10 AND 86400),
  cancelled_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (closes_at > opens_at),
  -- referenced by attempts: an exam attempt is an attempt at the exam's test
  CONSTRAINT exams_id_test_uq UNIQUE (id, test_id)
);
CREATE INDEX exams_organizer_idx ON exams (organizer_id, opens_at DESC);
CREATE INDEX exams_test_idx ON exams (test_id);
CREATE TRIGGER exams_updated_at BEFORE UPDATE ON exams FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The personal link /exams/:id works only for a signed-in participant.
CREATE TABLE exam_participants (
  exam_id     bigint NOT NULL REFERENCES exams (id) ON DELETE CASCADE,
  user_id     bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  invited_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (exam_id, user_id)
);
-- "My exams"
CREATE INDEX exam_participants_user_idx ON exam_participants (user_id);

-- ---------- 7. Exam attempts ----------
-- kind = 'exam': test_id and exam_id set. The composite FKs make sure the
-- attempt is at the exam's own test and belongs to a participant; a participant
-- who has started cannot be removed, and an exam with attempts cannot be
-- deleted (cancel it instead). One attempt per participant, finished or not.
-- Deadline (application): the earlier of start + time_limit_sec and closes_at.

ALTER TABLE attempts
  DROP CONSTRAINT attempts_kind_check,
  ADD CONSTRAINT attempts_kind_check CHECK (kind IN ('test', 'review', 'exam')),
  ADD COLUMN exam_id bigint,
  ADD CONSTRAINT attempts_exam_fk FOREIGN KEY (exam_id, test_id)
    REFERENCES exams (id, test_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  -- NO ACTION, not RESTRICT: checked at the end of the statement, so deleting a
  -- user (which cascades to both attempts and exam_participants) still works
  ADD CONSTRAINT attempts_exam_participant_fk FOREIGN KEY (exam_id, user_id)
    REFERENCES exam_participants (exam_id, user_id) ON DELETE NO ACTION,
  DROP CONSTRAINT attempts_kind_target,
  ADD CONSTRAINT attempts_kind_target CHECK (
    CASE kind
      WHEN 'test' THEN test_id IS NOT NULL AND topic_id IS NULL AND exam_id IS NULL
      WHEN 'exam' THEN test_id IS NOT NULL AND topic_id IS NULL AND exam_id IS NOT NULL
      ELSE test_id IS NULL AND exam_id IS NULL
    END
  );
CREATE UNIQUE INDEX attempts_one_per_exam_uq ON attempts (exam_id, user_id) WHERE kind = 'exam';
