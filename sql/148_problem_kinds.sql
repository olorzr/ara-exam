-- =============================================
-- 148. 문항 유형 + 비슷한 문제 — 같은 지문(작품) · 같은 문법 안에서 비슷한 문항을 잇는다 (2026-12-29)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/148_problem_kinds.sql
-- 순서: sql/147(비공개 보관함) → 이 파일 → 앱 배포
-- =============================================
-- 배경 (원장님, 2026-12-29)
--   내신 문항마다 비슷한 유형의 문제를 이어 둔다. "같은 지문 내에서, 문법 같은 경우에는 같은 문법 내에서".
--   결정: 유형 + **묻는 곳** — 같은 곳을 묻는 문제 → 같은 유형 → 같은 지문 순. 자습서 · 출판사 문제 · 평가문제집도 잇되 원장만 본다.
--
-- ⚠️ 문항 · 지문 · 출처 표에는 칸을 더하지 않는다 — 기출 공유 동기화가 출처의 판을 행 전체 글자의 md5 로 재서(sql/119 머리말)
--   칸 하나만 더해도 모든 출처를 통째로 다시 가져간다. 그래서 유형은 별도 표다. 문항 하나에 태그 한 줄(유형 하나 + 묻는 곳 1~3개).
--
-- 만드는 것
--   ① exam.problem_kinds — 유형 목록. 값은 맥의 kinds.json 을 유형분류 도구(load-tags.cjs)가 넣는다(시범 뒤 늘어난다 — SQL 에 박지 않는다)
--   ② exam.problem_kind_tags(기출 · 모의고사 — 선생님도 읽는다) · exam.vault_problem_kind_tags(보관함 — 원장만)
--   ③ exam.set_problem_kind — 손으로 고치기. origin 이 'manual' 이 되고 AI 재분류가 덮지 않는다
--   ④ exam.similar_problems — 비슷한 문제. 태그가 아직 없는 문항도 '같은 지문 · 같은 문법' 단은 나온다
--   ⑤ exam.vault_source_heads · vault_source_problems · vault_problem_detail — 원장이 보관함을 읽는 유일한 길(표 권한은 거둔다)
--
-- ⚠️ similar_problems 는 SECURITY DEFINER 다(RLS 아래에서는 && 가 GIN 을 못 탄다, sql/72). RLS 를 건너뛰므로 **보관함은 함수 안에서
--    exam.is_owner_email() 일 때만** 질의에 넣는다 — 이 검사가 권위다. 고칠 때 이 줄을 옮기거나 풀지 말 것.
-- 멱등: IF NOT EXISTS · CREATE OR REPLACE · DROP POLICY IF EXISTS. 검증이 실패하면 파일 전체가 되돌아간다.
-- ⛳️ 되돌릴 때: DROP FUNCTION exam.similar_problems(uuid, boolean, int), exam.set_problem_kind(uuid, uuid, text[]);
--    DROP TABLE exam.vault_problem_kind_tags, exam.problem_kind_tags, exam.problem_kinds. 태그 정본은 맥의 장부(유형분류 ledger/)다.
-- =============================================

DO $guard$
BEGIN
  IF to_regclass('exam.vault_problems') IS NULL THEN RAISE EXCEPTION 'sql/147 을 먼저 적용하세요 (exam.vault_problems 가 없다)'; END IF;
  IF to_regprocedure('exam.archive_caller_allowed()') IS NULL OR to_regprocedure('exam.is_owner_email()') IS NULL THEN
    RAISE EXCEPTION 'exam.archive_caller_allowed() · is_owner_email() 이 없다 — 공유 프로젝트에서 실행할 것';
  END IF;
END
$guard$;

-- ---------------------------------------------
-- 1. 표
-- ---------------------------------------------
-- domain: grammar 문법 · literature 문학 · reading 독서 · media 화법 · 작문 · 매체. scope: 문법의 대분류(음운 · 문장 …), 나머지는 ''
CREATE TABLE IF NOT EXISTS exam.problem_kinds (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  domain      TEXT NOT NULL CHECK (domain IN ('grammar', 'literature', 'reading', 'media')),
  scope       TEXT NOT NULL DEFAULT '' CHECK (char_length(scope) <= 40),
  name        TEXT NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 30),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  sort        INT  NOT NULL DEFAULT 0,
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT problem_kinds_scope CHECK (domain = 'grammar' OR scope = ''),
  CONSTRAINT problem_kinds_unique UNIQUE (domain, scope, name)
);

-- focus: 묻는 곳(작품 안의 인물 · 구절 · 장면 …) 또는 문법 현상(구개음화 …). extra: 음운 문항의 선지별 현상 같은 덤
CREATE TABLE IF NOT EXISTS exam.problem_kind_tags (
  problem_id UUID PRIMARY KEY REFERENCES exam.problems(id) ON DELETE CASCADE,
  kind_id    UUID NOT NULL REFERENCES exam.problem_kinds(id) ON DELETE RESTRICT,
  focus      TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(focus) <= 3),
  extra      JSONB  NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(extra) = 'object'),
  origin     TEXT   NOT NULL DEFAULT 'ai' CHECK (origin IN ('ai', 'manual')),
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS exam.vault_problem_kind_tags (
  problem_id UUID PRIMARY KEY REFERENCES exam.vault_problems(id) ON DELETE CASCADE,
  kind_id    UUID NOT NULL REFERENCES exam.problem_kinds(id) ON DELETE RESTRICT,
  focus      TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(focus) <= 3),
  extra      JSONB  NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(extra) = 'object'),
  origin     TEXT   NOT NULL DEFAULT 'ai' CHECK (origin IN ('ai', 'manual')),
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_problem_kind_tags_kind        ON exam.problem_kind_tags (kind_id);
CREATE INDEX IF NOT EXISTS idx_problem_kind_tags_focus       ON exam.problem_kind_tags USING gin (focus);
CREATE INDEX IF NOT EXISTS idx_vault_problem_kind_tags_kind  ON exam.vault_problem_kind_tags (kind_id);
CREATE INDEX IF NOT EXISTS idx_vault_problem_kind_tags_focus ON exam.vault_problem_kind_tags USING gin (focus);
CREATE INDEX IF NOT EXISTS idx_vault_problems_unit           ON exam.vault_problems (unit_path);

ALTER TABLE exam.problem_kinds           ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam.problem_kind_tags       ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam.vault_problem_kind_tags ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON exam.problem_kinds, exam.problem_kind_tags, exam.vault_problem_kind_tags FROM PUBLIC, anon, authenticated;
GRANT SELECT ON exam.problem_kinds, exam.problem_kind_tags TO authenticated;
-- ⚠️ 보관함은 브라우저 롤에게 표 권한을 아예 주지 않는다 — RLS 로 0행이어도 PostgREST 의 `Prefer: count=planned` 가 계획의 추정 행 수를
--    돌려줘, 선생님이 보관함에 무엇이 얼마나 있는지 어림할 수 있다(코덱스 1R). sql/147 이 준 읽기도 여기서 거둔다. 원장도 아래 4 의 함수로만 읽는다.
--    sql/147 을 다시 돌렸으면 이 파일도 다시 돌린다.
REVOKE ALL ON exam.vault_sources, exam.vault_passages, exam.vault_problems FROM PUBLIC, anon, authenticated;
GRANT ALL    ON exam.problem_kinds, exam.problem_kind_tags, exam.vault_problem_kind_tags TO service_role;

DROP POLICY IF EXISTS "Domain users can read problem_kinds" ON exam.problem_kinds;
CREATE POLICY "Domain users can read problem_kinds" ON exam.problem_kinds
  FOR SELECT TO authenticated
  USING ((select auth.role()) = 'authenticated' AND (select exam.is_allowed_domain()));
DROP POLICY IF EXISTS "Domain users can read problem_kind_tags" ON exam.problem_kind_tags;
CREATE POLICY "Domain users can read problem_kind_tags" ON exam.problem_kind_tags
  FOR SELECT TO authenticated
  USING ((select auth.role()) = 'authenticated' AND (select exam.is_allowed_domain()));
-- ⚠️ 리터럴은 src/lib/constants.ts ADMIN_EMAIL 과 같아야 한다(vault-policy.test.ts 가 대조한다)
DROP POLICY IF EXISTS "Director can read vault_problem_kind_tags" ON exam.vault_problem_kind_tags;
CREATE POLICY "Director can read vault_problem_kind_tags" ON exam.vault_problem_kind_tags
  FOR SELECT TO authenticated
  USING (
    (select auth.role()) = 'authenticated' AND (select exam.is_allowed_domain())
    AND (select auth.jwt() ->> 'email') = 'ara0723@araeducation.co.kr'
  );

-- ---------------------------------------------
-- 2. 손으로 고치기 — 기출 · 모의고사 문항 하나의 유형과 묻는 곳. p_kind_id 가 NULL 이면 태그를 뗀다
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION exam.set_problem_kind(p_problem_id UUID, p_kind_id UUID, p_focus TEXT[] DEFAULT '{}')
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_focus TEXT[];
BEGIN
  IF auth.uid() IS NULL OR exam.archive_caller_allowed() IS NOT TRUE THEN
    RAISE EXCEPTION '허용되지 않은 계정입니다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_kind_id IS NULL THEN
    DELETE FROM exam.problem_kind_tags WHERE problem_id = p_problem_id;
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM exam.problem_kinds k WHERE k.id = p_kind_id AND k.active) THEN
    RAISE EXCEPTION '쓸 수 없는 유형입니다' USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT left(btrim(f), 40)), '{}') INTO v_focus
    FROM unnest(COALESCE(p_focus, '{}')) f WHERE btrim(f) <> '';
  INSERT INTO exam.problem_kind_tags AS t (problem_id, kind_id, focus, origin, updated_by)
  VALUES (p_problem_id, p_kind_id, v_focus, 'manual', auth.uid())
  ON CONFLICT (problem_id) DO UPDATE
    SET kind_id = EXCLUDED.kind_id, focus = EXCLUDED.focus, extra = '{}', origin = 'manual', updated_by = EXCLUDED.updated_by, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION exam.set_problem_kind(UUID, UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.set_problem_kind(UUID, UUID, TEXT[]) TO authenticated, service_role;

-- ---------------------------------------------
-- 3. 비슷한 문제
-- ---------------------------------------------
-- 견줄 울타리(axis)는 하나만 고른다:
--   work    작품(지문 제목)이 있으면 — 작품이 겹치는 문항
--   grammar 문법 잎이 있으면 — 잎이 겹치거나, 같은 문법 현상(focus)을 묻는 문항(중등 '표준 발음법' ↔ 고등 '음운 교체' 의 구개음화가 이어진다)
--   unit    둘 다 없으면(화법 · 작문 · 매체) — 같은 교과서의 같은 소단원
-- 단(tier): 1 = 유형도 묻는 곳도 같다 · 2 = 한쪽이 같다(작품 · 단원은 유형, 문법은 현상 — "구개음화 틀리면 구개음화만") · 3 = 울타리만 같다
-- 단 · 자료 종류마다 p_limit 개씩, tier_total 은 그 칸의 전체 수. 같은 지문에 딸린 형제는 뺀다(상세 창이 이미 칩으로 보인다).
CREATE OR REPLACE FUNCTION exam.similar_problems(p_problem_id UUID, p_from_vault BOOLEAN DEFAULT false, p_limit INT DEFAULT 10)
RETURNS TABLE (
  problem_id UUID, vault BOOLEAN, axis TEXT, tier INT, tier_total BIGINT, kind TEXT, focus TEXT[],
  number INT, question_type TEXT, page_no INT, stem_html TEXT, source JSONB
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_owner   BOOLEAN;
  v_works   TEXT[];
  v_grammar TEXT[];
  v_unit    TEXT[];
  v_passage UUID;
  v_type    TEXT;
  v_book    TEXT;
  v_grade   TEXT;
  v_kind    UUID;
  v_focus   TEXT[];
  v_domain  TEXT;
  v_axis    TEXT;
  v_where   TEXT;
  v_arm     TEXT;
  v_sql     TEXT;
BEGIN
  IF exam.archive_caller_allowed() IS NOT TRUE THEN
    RAISE EXCEPTION '허용되지 않은 계정입니다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- 보관함은 원장 계정일 때만 — 이 값이 아래 질의에 보관함 표를 넣을지를 정한다(service_role 도 못 본다)
  v_owner := COALESCE(exam.is_owner_email(), false);
  IF p_from_vault AND NOT v_owner THEN RETURN; END IF;

  IF p_from_vault THEN
    SELECT q.work_titles, q.grammar_paths, q.unit_path, q.passage_id, q.question_type, s.textbook, s.grade, t.kind_id, COALESCE(t.focus, '{}'), k.domain
      INTO v_works, v_grammar, v_unit, v_passage, v_type, v_book, v_grade, v_kind, v_focus, v_domain
      FROM exam.vault_problems q JOIN exam.vault_sources s ON s.id = q.source_id
      LEFT JOIN exam.vault_problem_kind_tags t ON t.problem_id = q.id LEFT JOIN exam.problem_kinds k ON k.id = t.kind_id
     WHERE q.id = p_problem_id;
  ELSE
    SELECT q.work_titles, q.grammar_paths, q.unit_path, q.passage_id, q.question_type, s.textbook, s.grade, t.kind_id, COALESCE(t.focus, '{}'), k.domain
      INTO v_works, v_grammar, v_unit, v_passage, v_type, v_book, v_grade, v_kind, v_focus, v_domain
      FROM exam.problems q JOIN exam.problem_sources s ON s.id = q.source_id
      LEFT JOIN exam.problem_kind_tags t ON t.problem_id = q.id LEFT JOIN exam.problem_kinds k ON k.id = t.kind_id
     WHERE q.id = p_problem_id;
  END IF;
  IF NOT FOUND THEN RETURN; END IF;

  -- 문법 문항은 지문(작품)에 딸려 있어도 문법으로 잇는다 — 작품 지문의 낱말로 피동을 묻는 문항이 그 작품 문제와 묶이지 않게
  IF cardinality(v_grammar) > 0 OR v_domain = 'grammar' THEN
    v_axis := 'grammar';
    v_where := CASE WHEN cardinality(v_focus) > 0 AND v_domain = 'grammar'
      -- OR 로 쓰면 GIN 을 못 탄다 — 잎이 겹치는 id 와 현상이 겹치는 id 를 따로 모은다
      THEN 'q.id = ANY (ARRAY(SELECT x.id FROM exam.%2$I x WHERE x.grammar_paths && $2
                        UNION SELECT y.problem_id FROM exam.%4$I y JOIN exam.problem_kinds z ON z.id = y.kind_id AND z.domain = ''grammar'' WHERE y.focus && $5))'
      ELSE 'q.grammar_paths && $2' END;
  ELSIF cardinality(v_works) > 0 THEN
    v_axis := 'work';
    v_where := 'q.work_titles && $1 AND cardinality(q.grammar_paths) = 0 AND k.domain IS DISTINCT FROM ''grammar''';
  ELSIF cardinality(v_unit) > 0 AND v_book <> '' THEN
    v_axis := 'unit';
    v_where := 'q.unit_path = $3 AND s.textbook = $6 AND s.grade = $7 AND cardinality(q.grammar_paths) = 0 AND k.domain IS DISTINCT FROM ''grammar''';
  ELSE
    RETURN;
  END IF;

  -- 표 이름 셋만 갈아 끼운다(사용자 글자는 전부 $n 인자다)
  v_arm := 'SELECT q.id, %1$L::boolean AS vault, q.passage_id, q.number, q.question_type, q.page_no, q.stem_html, q.work_titles,
                   s.source_type, s.year, jsonb_build_object(''source_type'', s.source_type, ''title'', s.title, ''school_name'', s.school_name,
                     ''year'', s.year, ''grade'', s.grade, ''semester'', s.semester, ''exam_type'', s.exam_type, ''publisher'', s.publisher, ''textbook'', s.textbook) AS source,
                   k.name AS kind, COALESCE(t.focus, ''{}'') AS focus,
                   COALESCE(t.kind_id = $4, false) AS same_kind, COALESCE(t.focus && $5, false) AS same_focus
              FROM exam.%2$I q JOIN exam.%3$I s ON s.id = q.source_id
              LEFT JOIN exam.%4$I t ON t.problem_id = q.id LEFT JOIN exam.problem_kinds k ON k.id = t.kind_id
             WHERE q.id <> $8 AND q.passage_id IS DISTINCT FROM $9 AND ' || v_where;
  -- 지문 없는 문항끼리는 passage_id 가 둘 다 NULL 이라 IS DISTINCT FROM 이 거짓이 된다 — 그때는 형제 조건을 걸지 않는다
  IF v_passage IS NULL THEN v_arm := replace(v_arm, 'q.passage_id IS DISTINCT FROM $9', '($9::uuid IS NULL)'); END IF;
  v_sql := format(v_arm, false, 'problems', 'problem_sources', 'problem_kind_tags');
  IF v_owner THEN
    v_sql := v_sql || ' UNION ALL ' || format(v_arm, true, 'vault_problems', 'vault_sources', 'vault_problem_kind_tags');
  END IF;

  RETURN QUERY EXECUTE '
    WITH c AS (' || v_sql || '), r AS (
      SELECT c.*, CASE WHEN c.same_kind AND c.same_focus THEN 1
                       WHEN ' || CASE v_axis WHEN 'grammar' THEN 'c.same_focus' ELSE 'c.same_kind' END || ' THEN 2 ELSE 3 END AS tier
        FROM c
    ), n AS (
      SELECT r.*, count(*) OVER w AS total,
             row_number() OVER (PARTITION BY r.tier, r.source_type
               ORDER BY r.same_kind DESC, (r.question_type = $10) DESC, (r.work_titles = $1) DESC, r.year DESC, r.id) AS rn
        FROM r WINDOW w AS (PARTITION BY r.tier, r.source_type)
    )
    SELECT n.id, n.vault, $11::text, n.tier, n.total, n.kind, n.focus, n.number, n.question_type, n.page_no, n.stem_html, n.source
      FROM n WHERE n.rn <= $12 ORDER BY n.tier, n.vault, n.source_type, n.rn'
    USING v_works, v_grammar, v_unit, v_kind, v_focus, v_book, v_grade, p_problem_id, v_passage, v_type, v_axis, LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50);
END;
$$;
REVOKE ALL ON FUNCTION exam.similar_problems(UUID, BOOLEAN, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.similar_problems(UUID, BOOLEAN, INT) TO authenticated, service_role;

-- ---------------------------------------------
-- 4. 보관함 읽기 — 원장 계정만. 아니면 빈 값(오류로 알리지 않는다)
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION exam.vault_reader() RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = exam, pg_temp
AS $$ SELECT COALESCE(auth.role() = 'authenticated' AND exam.archive_caller_allowed() AND exam.is_owner_email(), false) $$;
REVOKE ALL ON FUNCTION exam.vault_reader() FROM PUBLIC, anon, authenticated;

-- 문항이 있는 출처의 머리 전부. 한 값(jsonb)으로 준다 — 행으로 주면 PostgREST 상한(1,000)에 잘린다
CREATE OR REPLACE FUNCTION exam.vault_source_heads() RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = exam, pg_temp
AS $$
BEGIN
  IF NOT exam.vault_reader() THEN RETURN '[]'; END IF;
  RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', s.id, 'source_type', s.source_type, 'title', s.title, 'year', s.year, 'grade', s.grade,
            'semester', s.semester, 'publisher', s.publisher, 'textbook', s.textbook, 'problemCount', c.n) ORDER BY s.title, s.id), '[]')
            FROM exam.vault_sources s JOIN (SELECT source_id, count(*) AS n FROM exam.vault_problems GROUP BY source_id) c ON c.source_id = s.id);
END;
$$;

-- 출처 하나의 문항 전부 (원본 쪽 · 번호 순)
CREATE OR REPLACE FUNCTION exam.vault_source_problems(p_source_id UUID) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = exam, pg_temp
AS $$
BEGIN
  IF NOT exam.vault_reader() THEN RETURN '[]'; END IF;
  RETURN (SELECT COALESCE(jsonb_agg(to_jsonb(q) ORDER BY q.page_no, q.number NULLS LAST, q.id), '[]') FROM exam.vault_problems q WHERE q.source_id = p_source_id);
END;
$$;

-- 문항 하나 + 출처 + 지문 + 같은 지문의 문항. 없으면 NULL
CREATE OR REPLACE FUNCTION exam.vault_problem_detail(p_problem_id UUID) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = exam, pg_temp
AS $$
BEGIN
  IF NOT exam.vault_reader() THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('problem', to_jsonb(q), 'source', to_jsonb(s), 'passage', to_jsonb(p), 'siblings',
            (SELECT jsonb_agg(to_jsonb(b) ORDER BY b.number NULLS LAST, b.id) FROM exam.vault_problems b WHERE b.id = q.id OR b.passage_id = q.passage_id))
            FROM exam.vault_problems q JOIN exam.vault_sources s ON s.id = q.source_id LEFT JOIN exam.vault_passages p ON p.id = q.passage_id
           WHERE q.id = p_problem_id);
END;
$$;
REVOKE ALL ON FUNCTION exam.vault_source_heads(), exam.vault_source_problems(UUID), exam.vault_problem_detail(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.vault_source_heads(), exam.vault_source_problems(UUID), exam.vault_problem_detail(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------
-- 검증 — 단 나누기 · 보관함은 원장에게만 · 표 직접 쓰기 거절 (전부 되돌림)
-- ---------------------------------------------
DO $verify$
DECLARE
  v_uid    UUID;
  v_s      UUID;  v_vs UUID;
  v_a UUID; v_b UUID; v_c UUID; v_d UUID; v_e UUID; v_va UUID; v_g1 UUID; v_g2 UUID; v_g3 UUID;
  v_k1 UUID; v_k2 UUID; v_gk UUID; v_gk2 UUID;
  v_w      TEXT[] := ARRAY['검증용 없는 작품 sql148'];
  v_got    TEXT;
  v_ok     BOOLEAN;
  v_teacher TEXT; v_owner TEXT;
BEGIN
  SELECT s.user_id INTO v_uid FROM exam.problem_sources s LIMIT 1;
  IF v_uid IS NULL THEN RAISE NOTICE 'sql/148: 계정이 없어 검증은 건너뛴다 (신규 환경)'; RETURN; END IF;
  v_teacher := json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'verify-a@araeducation.co.kr')::text;
  v_owner   := json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'ara0723@araeducation.co.kr')::text;
  BEGIN
    INSERT INTO exam.problem_sources (source_type, title, user_id) VALUES ('내신기출', '__sql148_probe__', v_uid) RETURNING id INTO v_s;
    INSERT INTO exam.vault_sources (source_type, title, user_id) VALUES ('자습서', '__sql148_probe__', v_uid) RETURNING id INTO v_vs;
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s, 1, v_w, v_uid) RETURNING id INTO v_a;
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s, 2, v_w, v_uid) RETURNING id INTO v_b;
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s, 3, v_w, v_uid) RETURNING id INTO v_c;
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s, 4, v_w, v_uid) RETURNING id INTO v_d;
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s, 9, v_w, v_uid) RETURNING id INTO v_e;
    INSERT INTO exam.vault_problems (source_id, number, work_titles, user_id) VALUES (v_vs, 5, v_w, v_uid) RETURNING id INTO v_va;
    INSERT INTO exam.problems (source_id, number, grammar_paths, user_id) VALUES (v_s, 6, ARRAY['검증 > 가'], v_uid) RETURNING id INTO v_g1;
    INSERT INTO exam.problems (source_id, number, grammar_paths, user_id) VALUES (v_s, 7, ARRAY['검증 > 나'], v_uid) RETURNING id INTO v_g2;
    INSERT INTO exam.problems (source_id, number, grammar_paths, user_id) VALUES (v_s, 8, ARRAY['검증 > 가'], v_uid) RETURNING id INTO v_g3;
    INSERT INTO exam.problem_kinds (domain, name) VALUES ('literature', '__probe1__') RETURNING id INTO v_k1;
    INSERT INTO exam.problem_kinds (domain, name) VALUES ('literature', '__probe2__') RETURNING id INTO v_k2;
    INSERT INTO exam.problem_kinds (domain, scope, name) VALUES ('grammar', '검증', '__probe3__') RETURNING id INTO v_gk;
    INSERT INTO exam.problem_kinds (domain, scope, name) VALUES ('grammar', '검증', '__probe4__') RETURNING id INTO v_gk2;
    INSERT INTO exam.problem_kind_tags (problem_id, kind_id, focus) VALUES
      (v_a, v_k1, ARRAY['가']), (v_b, v_k1, ARRAY['가', '나']), (v_c, v_k1, ARRAY['다']),
      (v_g1, v_gk, ARRAY['__현상__']), (v_g2, v_gk2, ARRAY['__현상__']), (v_g3, v_gk, ARRAY['__딴 현상__']), (v_e, v_gk2, '{}');
    INSERT INTO exam.vault_problem_kind_tags (problem_id, kind_id, focus) VALUES (v_va, v_k1, ARRAY['가']);

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', v_teacher, true);
    SELECT string_agg(r.number || ':' || r.tier, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_a) r;
    IF v_got IS DISTINCT FROM '2:1 3:2 4:3' THEN RAISE EXCEPTION 'sql/148: 선생님 비슷한 문제가 다르다 — %', v_got; END IF;
    IF EXISTS (SELECT 1 FROM exam.similar_problems(v_va, true)) OR exam.vault_source_heads() <> '[]' OR exam.vault_source_problems(v_vs) <> '[]'
       OR exam.vault_problem_detail(v_va) IS NOT NULL THEN
      RAISE EXCEPTION 'sql/148: 선생님 계정에 보관함이 보인다';
    END IF;
    FOREACH v_got IN ARRAY ARRAY['vault_sources', 'vault_passages', 'vault_problems', 'vault_problem_kind_tags'] LOOP
      IF has_table_privilege('authenticated', 'exam.' || v_got, 'SELECT') OR has_table_privilege('anon', 'exam.' || v_got, 'SELECT') THEN
        RAISE EXCEPTION 'sql/148: 브라우저 롤이 % 를 직접 읽을 수 있다', v_got;
      END IF;
    END LOOP;
    -- 문법 — 잎이 달라도 같은 현상이면 2단, 잎만 같고 현상이 다르면 3단
    SELECT string_agg(r.number || ':' || r.tier, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_g1) r;
    IF v_got IS DISTINCT FROM '7:2 8:3' THEN RAISE EXCEPTION 'sql/148: 문법 단이 다르다 — %', v_got; END IF;
    v_ok := false;
    BEGIN INSERT INTO exam.problem_kind_tags (problem_id, kind_id) VALUES (v_d, v_k2);
    EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'sql/148: 태그 표에 직접 썼다'; END IF;
    PERFORM exam.set_problem_kind(v_d, v_k1, ARRAY[' 가 ', '']);
    SELECT string_agg(r.number || ':' || r.tier, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_a) r;
    IF v_got IS DISTINCT FROM '2:1 3:2 4:1' THEN RAISE EXCEPTION 'sql/148: 손으로 고친 유형이 안 먹었다 — %', v_got; END IF;

    PERFORM set_config('request.jwt.claims', v_owner, true);
    SELECT string_agg(r.number || ':' || r.tier || CASE WHEN r.vault THEN 'v' ELSE '' END, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_a) r;
    IF v_got IS DISTINCT FROM '2:1 3:2 4:1 5:1v' THEN RAISE EXCEPTION 'sql/148: 원장 비슷한 문제가 다르다 — %', v_got; END IF;
    SELECT string_agg(r.number || ':' || r.tier, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_va, true) r;
    IF v_got IS DISTINCT FROM '1:1 2:1 3:2 4:1' THEN RAISE EXCEPTION 'sql/148: 보관함에서 출발한 결과가 다르다 — %', v_got; END IF;

    IF NOT exam.vault_source_heads() @> jsonb_build_array(jsonb_build_object('id', v_vs, 'problemCount', 1))
       OR jsonb_array_length(exam.vault_source_problems(v_vs)) <> 1 OR exam.vault_problem_detail(v_va) -> 'siblings' -> 0 ->> 'id' IS DISTINCT FROM v_va::text THEN
      RAISE EXCEPTION 'sql/148: 원장이 보관함을 못 읽는다';
    END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'x@example.com')::text, true);
    v_ok := false;
    BEGIN PERFORM 1 FROM exam.similar_problems(v_a);
    EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'sql/148: 바깥 계정이 비슷한 문제를 불렀다'; END IF;

    RAISE EXCEPTION 'sql148_probe_done';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'sql148_probe_done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'sql/148: 유형 · 비슷한 문제 — 단 나누기 · 보관함은 원장에게만 · 직접 쓰기 거절 확인(되돌림)';
END
$verify$;
