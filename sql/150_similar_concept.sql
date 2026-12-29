-- =============================================
-- sql/150 — 화법·작문 문항은 같은 개념 안에서 잇는다 (2026-12-30)
-- =============================================
-- 원장님 승인: 작품도 문법도 없는 화법·작문 문항을 문법처럼 "같은 개념 안에서 꼴이 같은 것끼리" 잇는다.
-- sql/149 는 작품 없는 문항을 같은 교과서 + 같은 소단원 안에서만 이었다 — 토론 · 발표 문제는 교과서가 달라도 같은 꼴이 많다.
--
-- 바뀌는 것: exam.similar_problems 에 갈래 하나(시그니처 · 돌려주는 칸 · 권한은 그대로)
--   · 작품이 없고 꼴 이름이 '화법·작문 ' 으로 시작하는 문항은 교과서 · 소단원을 보지 않고 **같은 꼴**이면 잇는다(상대도 작품 없는 문항).
--   · 그 밖(문법 · 작품 · 다른 소단원 문항)은 sql/149 그대로다.
-- ⚠️ SECURITY DEFINER — 보관함은 함수 안에서 exam.is_owner_email() 일 때만 질의에 넣는다(sql/148 · 149 와 같다).
-- 멱등: CREATE OR REPLACE. ⛳️ 되돌릴 때: sql/149 의 함수 정의를 다시 실행.
-- =============================================

DO $guard$
BEGIN
  IF to_regprocedure('exam.similar_problems(uuid, boolean, int)') IS NULL OR to_regclass('exam.vault_problem_kind_tags') IS NULL THEN
    RAISE EXCEPTION 'sql/149 를 먼저 적용하세요 (exam.similar_problems 가 없다)';
  END IF;
END
$guard$;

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
    SELECT q.work_titles, q.unit_path, q.passage_id, q.question_type, s.textbook, s.grade, t.kind_id, COALESCE(t.focus, '{}'), k.domain
      INTO v_works, v_unit, v_passage, v_type, v_book, v_grade, v_kind, v_focus, v_domain
      FROM exam.vault_problems q JOIN exam.vault_sources s ON s.id = q.source_id
      LEFT JOIN exam.vault_problem_kind_tags t ON t.problem_id = q.id LEFT JOIN exam.problem_kinds k ON k.id = t.kind_id
     WHERE q.id = p_problem_id;
  ELSE
    SELECT q.work_titles, q.unit_path, q.passage_id, q.question_type, s.textbook, s.grade, t.kind_id, COALESCE(t.focus, '{}'), k.domain
      INTO v_works, v_unit, v_passage, v_type, v_book, v_grade, v_kind, v_focus, v_domain
      FROM exam.problems q JOIN exam.problem_sources s ON s.id = q.source_id
      LEFT JOIN exam.problem_kind_tags t ON t.problem_id = q.id LEFT JOIN exam.problem_kinds k ON k.id = t.kind_id
     WHERE q.id = p_problem_id;
  END IF;
  -- 유형이 아직 안 붙은 문항은 이을 것이 없다
  IF NOT FOUND OR v_kind IS NULL THEN RETURN; END IF;

  IF v_domain = 'grammar' THEN
    v_axis := 'grammar';
    v_where := 't.kind_id = $4 AND ' || CASE WHEN cardinality(v_focus) > 0 THEN 't.focus && $5' ELSE 'cardinality(t.focus) = 0' END;
  ELSIF cardinality(v_focus) = 0 THEN
    RETURN;   -- 작품 · 단원 문항은 꼴이 있어야 잇는다(짝이 없는 문항은 비워 둔다)
  ELSIF cardinality(v_works) > 0 THEN
    v_axis := 'work';
    v_where := 't.focus && $5 AND k.domain <> ''grammar'' AND q.work_titles && $1';
  ELSIF EXISTS (SELECT 1 FROM unnest(v_focus) f WHERE f LIKE '화법·작문 %') THEN
    -- 화법·작문 개념 꼴('화법·작문 토론 > 논제의 요건'): 꼴 이름에 개념이 들어 있어 교과서 · 단원이 달라도 잇는다. 작품 없는 문항끼리만.
    -- 돌려주는 axis 는 옛 화면이 아는 이름(unit)으로 둔다
    -- 다른 이름(단원 꼴)이 함께 붙어 있으면 그것으로는 울타리를 넘지 않게 개념 이름만 남겨 견준다
    v_focus := ARRAY(SELECT f FROM unnest(v_focus) f WHERE f LIKE '화법·작문 %');
    v_axis := 'unit';
    v_where := 't.focus && $5 AND k.domain <> ''grammar'' AND COALESCE(cardinality(q.work_titles), 0) = 0';
  ELSIF cardinality(v_unit) > 0 AND v_book <> '' THEN
    v_axis := 'unit';
    v_where := 't.focus && $5 AND k.domain <> ''grammar'' AND q.unit_path = $3 AND s.textbook = $6 AND s.grade = $7';
  ELSE
    RETURN;
  END IF;

  -- 표 이름 셋만 갈아 끼운다(사용자 글자는 전부 $n 인자다). 태그 표에서 출발한다 — 꼴(focus GIN) · 유형(kind_id) 색인이 첫 조건이다
  v_arm := 'SELECT q.id, %1$L::boolean AS vault, q.number, q.question_type, q.page_no, q.stem_html,
                   s.source_type, s.year, jsonb_build_object(''source_type'', s.source_type, ''title'', s.title, ''school_name'', s.school_name,
                     ''year'', s.year, ''grade'', s.grade, ''semester'', s.semester, ''exam_type'', s.exam_type, ''publisher'', s.publisher, ''textbook'', s.textbook) AS source,
                   k.name AS kind, t.focus, (t.focus = $5) AS exact
              FROM exam.%4$I t JOIN exam.problem_kinds k ON k.id = t.kind_id
              JOIN exam.%2$I q ON q.id = t.problem_id JOIN exam.%3$I s ON s.id = q.source_id
             WHERE q.id <> $8 AND q.passage_id IS DISTINCT FROM $9 AND ' || v_where;
  -- 지문 없는 문항끼리는 passage_id 가 둘 다 NULL 이라 IS DISTINCT FROM 이 거짓이 된다 — 그때는 형제 조건을 걸지 않는다
  IF v_passage IS NULL THEN v_arm := replace(v_arm, 'q.passage_id IS DISTINCT FROM $9', '($9::uuid IS NULL)'); END IF;
  v_sql := format(v_arm, false, 'problems', 'problem_sources', 'problem_kind_tags');
  IF v_owner THEN
    v_sql := v_sql || ' UNION ALL ' || format(v_arm, true, 'vault_problems', 'vault_sources', 'vault_problem_kind_tags');
  END IF;

  RETURN QUERY EXECUTE '
    WITH c AS (' || v_sql || '), n AS (
      SELECT c.*, count(*) OVER w AS total,
             row_number() OVER (PARTITION BY c.source_type ORDER BY c.exact DESC, (c.question_type = $10) DESC, c.year DESC, c.id) AS rn
        FROM c WINDOW w AS (PARTITION BY c.source_type)
    )
    SELECT n.id, n.vault, $11::text, 1, n.total, n.kind, n.focus,
           n.number, n.question_type, n.page_no, n.stem_html, n.source
      FROM n WHERE n.rn <= $12 ORDER BY n.vault, n.source_type, n.rn'
    -- $2 는 비워 둔다 — sql/148 과 인자 번호를 맞춰 두 정의를 나란히 읽을 수 있게
    USING v_works, NULL::text[], v_unit, v_kind, v_focus, v_book, v_grade, p_problem_id, v_passage, v_type, v_axis, LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50);
END;
$$;
REVOKE ALL ON FUNCTION exam.similar_problems(UUID, BOOLEAN, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.similar_problems(UUID, BOOLEAN, INT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------
-- 검증 — 개념 꼴은 교과서가 달라도 · 다른 꼴/작품 문항/단원 꼴은 그대로 · 보관함은 원장에게만 (전부 되돌림)
-- ---------------------------------------------
DO $verify$
DECLARE
  v_uid UUID; v_s1 UUID; v_s2 UUID; v_vs UUID; v_k UUID;
  v_a UUID; v_b UUID; v_c UUID; v_w UUID; v_u1 UUID; v_u2 UUID; v_va UUID; v_p UUID; v_m UUID; v_h UUID;
  v_got TEXT; v_teacher TEXT; v_owner TEXT;
BEGIN
  SELECT s.user_id INTO v_uid FROM exam.problem_sources s LIMIT 1;
  IF v_uid IS NULL THEN RAISE NOTICE 'sql/150: 계정이 없어 검증은 건너뛴다 (신규 환경)'; RETURN; END IF;
  v_teacher := json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'verify-a@araeducation.co.kr')::text;
  v_owner   := json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'ara0723@araeducation.co.kr')::text;
  BEGIN
    INSERT INTO exam.problem_sources (source_type, title, textbook, grade, user_id) VALUES ('내신기출', '__sql150_probe1__', '__검증 가__', '중2', v_uid) RETURNING id INTO v_s1;
    INSERT INTO exam.problem_sources (source_type, title, textbook, grade, user_id) VALUES ('내신기출', '__sql150_probe2__', '__검증 나__', '고1', v_uid) RETURNING id INTO v_s2;
    INSERT INTO exam.vault_sources (source_type, title, user_id) VALUES ('자습서', '__sql150_probe__', v_uid) RETURNING id INTO v_vs;
    -- 1 기준(단원 없음) · 2 다른 교과서 같은 꼴 · 3 다른 꼴 · 4 같은 꼴이지만 작품 문항 · 5·6 단원 꼴(교과서가 다르다) · 7 보관함 · 8 꼴이 둘(단원 꼴이 앞) · 9·10 같은 지문 형제
    INSERT INTO exam.problems (source_id, number, user_id) VALUES (v_s1, 1, v_uid) RETURNING id INTO v_a;
    INSERT INTO exam.problems (source_id, number, unit_path, user_id) VALUES (v_s2, 2, ARRAY['3', '(1)'], v_uid) RETURNING id INTO v_b;
    INSERT INTO exam.problems (source_id, number, user_id) VALUES (v_s2, 3, v_uid) RETURNING id INTO v_c;
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s2, 4, ARRAY['검증용 없는 작품 sql150'], v_uid) RETURNING id INTO v_w;
    INSERT INTO exam.problems (source_id, number, unit_path, user_id) VALUES (v_s1, 5, ARRAY['1', '(1)'], v_uid) RETURNING id INTO v_u1;
    INSERT INTO exam.problems (source_id, number, unit_path, user_id) VALUES (v_s2, 6, ARRAY['1', '(1)'], v_uid) RETURNING id INTO v_u2;
    INSERT INTO exam.vault_problems (source_id, number, user_id) VALUES (v_vs, 7, v_uid) RETURNING id INTO v_va;
    INSERT INTO exam.problems (source_id, number, unit_path, user_id) VALUES (v_s2, 8, ARRAY['2', '(1)'], v_uid) RETURNING id INTO v_m;
    INSERT INTO exam.passages (source_id, html, user_id) VALUES (v_s1, '<p>검증</p>', v_uid) RETURNING id INTO v_p;
    INSERT INTO exam.problems (source_id, number, passage_id, user_id) VALUES (v_s1, 9, v_p, v_uid) RETURNING id INTO v_h;
    INSERT INTO exam.problems (source_id, number, passage_id, user_id) VALUES (v_s1, 10, v_p, v_uid);
    INSERT INTO exam.problem_kinds (domain, name) VALUES ('media', '__sql150_probe__') RETURNING id INTO v_k;
    INSERT INTO exam.problem_kind_tags (problem_id, kind_id, focus) VALUES
      (v_a, v_k, ARRAY['화법·작문 검증 > 가']), (v_b, v_k, ARRAY['화법·작문 검증 > 가']), (v_c, v_k, ARRAY['화법·작문 검증 > 나']),
      (v_w, v_k, ARRAY['화법·작문 검증 > 가']), (v_u1, v_k, ARRAY['검증 > 가']), (v_u2, v_k, ARRAY['검증 > 가']),
      (v_m, v_k, ARRAY['검증 > 가', '화법·작문 검증 > 다']);
    INSERT INTO exam.problem_kind_tags (problem_id, kind_id, focus) SELECT q.id, v_k, ARRAY['화법·작문 검증 > 다'] FROM exam.problems q WHERE q.passage_id = v_p;
    INSERT INTO exam.vault_problem_kind_tags (problem_id, kind_id, focus) VALUES (v_va, v_k, ARRAY['화법·작문 검증 > 가']);

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', v_teacher, true);
    SELECT string_agg(r.number || r.axis, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_a) r;
    IF v_got IS DISTINCT FROM '2unit' THEN RAISE EXCEPTION 'sql/150: 선생님 개념 결과가 다르다 — %', v_got; END IF;
    IF EXISTS (SELECT 1 FROM exam.similar_problems(v_u1)) THEN RAISE EXCEPTION 'sql/150: 단원 꼴이 교과서를 넘어 이어졌다'; END IF;
    -- 꼴이 둘인 문항: 개념 꼴이 같은 9·10 만 잇고, 단원 꼴만 같은 5·6(다른 단원)은 빠진다
    SELECT string_agg(r.number::text, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_m) r;
    IF v_got IS DISTINCT FROM '9 10' THEN RAISE EXCEPTION 'sql/150: 꼴이 둘인 문항의 결과가 다르다 — %', v_got; END IF;
    SELECT string_agg(r.number::text, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_h) r;
    IF v_got IS DISTINCT FROM '8' THEN RAISE EXCEPTION 'sql/150: 같은 지문 형제가 섞였다 — %', v_got; END IF;
    IF EXISTS (SELECT 1 FROM exam.similar_problems(v_va, true)) THEN RAISE EXCEPTION 'sql/150: 선생님 계정에 보관함이 보인다'; END IF;
    PERFORM set_config('request.jwt.claims', v_owner, true);
    SELECT string_agg(r.number::text, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_a) r;
    IF v_got IS DISTINCT FROM '2 7' THEN RAISE EXCEPTION 'sql/150: 원장 개념 결과가 다르다 — %', v_got; END IF;
    SELECT string_agg(r.number::text, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_va, true) r;
    IF v_got IS DISTINCT FROM '1 2' THEN RAISE EXCEPTION 'sql/150: 보관함에서 출발한 결과가 다르다 — %', v_got; END IF;
    RAISE EXCEPTION 'sql150_probe_done';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'sql150_probe_done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'sql/150: 개념 꼴 잇기 · 단원 꼴 그대로 · 보관함은 원장에게만 확인(되돌림)';
END
$verify$;
