-- =============================================
-- sql/149 — 비슷한 문제는 '진짜 같은 꼴'만 (2026-12-29)
-- =============================================
-- 원장님: "비슷한 게 없으면 그냥 냅둬도 되지만, 진짜 비슷한 것만 두면 좋겠음" — 「동백꽃」 사건 순서 배열 문항을 열었더니
-- 순서 배열이 아닌 문제까지 아래에 떴다. sql/148 의 2단(같은 유형)·3단(같은 작품의 다른 문제)이 그 섞인 것들이다.
--
-- 바뀌는 것: exam.similar_problems 하나(시그니처 · 돌려주는 칸은 그대로 — 표 · 권한 · 다른 함수는 안 건드린다)
--   · **꼴(focus)이 같은 문항만** 돌려준다. tier 는 늘 1 이다(칸은 옛 화면이 읽으니 남긴다).
--     focus 에는 '작품 > 꼴 이름'(예: '동백꽃 > 사건 순서대로 배열')이 들어 있다 — 꼴마다 유형이 하나로 정해져 있어 꼴이 같으면 유형도 같다.
--     작품 · 소단원 문항은 유형 칸을 따로 견주지 않는다: (가)(나)로 두 작품을 함께 묻는 문항은 꼴이 둘(작품마다 하나)인데 유형 칸은 하나라,
--     유형까지 맞추면 한쪽 작품의 짝에서 빠진다.
--   · 유형 태그가 없는 문항 · 꼴이 빈 작품 문항은 빈 결과다 — 화면은 아무것도 그리지 않는다.
--   · 문법은 같은 유형 + 같은 현상. 현상이 원래 없는 유형(음운 개수 · 자음 분류 …)과 여러 현상을 섞어 묻는 문항(핵심 현상 없음)은
--     **둘 다 현상이 비었을 때** 같은 유형끼리 잇는다.
--   · 차례: 꼴 목록이 꼭 같은 것 → 같은 문항 형태(객관식/서술형) → 최근 연도.
-- 울타리(axis)는 유형의 갈래로 정한다: 문법 유형이면 grammar(작품 지문에 딸려 있어도), 아니면 작품(work) → 교과서+소단원(unit).
--   꼴 이름은 작품마다 짓는다('사건 순서대로 배열' 은 여러 작품에 있다) — **작품 · 소단원 울타리를 풀지 말 것**(이름에 작품을 붙여 두었어도 둘 다 건다).
-- ⚠️ SECURITY DEFINER — 보관함은 함수 안에서 exam.is_owner_email() 일 때만 질의에 넣는다(sql/148 과 같다). 이 검사가 권위다.
-- 멱등: CREATE OR REPLACE. 검증이 실패하면 파일 전체가 되돌아간다. ⛳️ 되돌릴 때: sql/148 의 3절(함수 정의)을 다시 실행.
-- =============================================

DO $guard$
BEGIN
  IF to_regprocedure('exam.similar_problems(uuid, boolean, int)') IS NULL OR to_regclass('exam.vault_problem_kind_tags') IS NULL THEN
    RAISE EXCEPTION 'sql/148 을 먼저 적용하세요 (exam.similar_problems 가 없다)';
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
-- 검증 — 같은 꼴만(문법은 같은 유형 + 같은 현상) · 태그 없으면 빈 결과 · 보관함은 원장에게만 (전부 되돌림)
-- ---------------------------------------------
DO $verify$
DECLARE
  v_uid    UUID;
  v_s      UUID;  v_vs UUID;
  v_a UUID; v_b UUID; v_c UUID; v_d UUID; v_e UUID; v_f UUID; v_o UUID; v_va UUID;
  v_g1 UUID; v_g2 UUID; v_g3 UUID; v_g4 UUID; v_g5 UUID; v_g6 UUID; v_u1 UUID; v_u2 UUID; v_u3 UUID;
  v_k1 UUID; v_k2 UUID; v_gk UUID; v_gk2 UUID;
  v_w      TEXT[] := ARRAY['검증용 없는 작품 sql149'];
  v_got    TEXT;
  v_ok     BOOLEAN;
  v_teacher TEXT; v_owner TEXT;
BEGIN
  SELECT s.user_id INTO v_uid FROM exam.problem_sources s LIMIT 1;
  IF v_uid IS NULL THEN RAISE NOTICE 'sql/149: 계정이 없어 검증은 건너뛴다 (신규 환경)'; RETURN; END IF;
  v_teacher := json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'verify-a@araeducation.co.kr')::text;
  v_owner   := json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'ara0723@araeducation.co.kr')::text;
  BEGIN
    INSERT INTO exam.problem_sources (source_type, title, textbook, grade, user_id) VALUES ('내신기출', '__sql149_probe__', '__검증 교과서__', '중2', v_uid) RETURNING id INTO v_s;
    INSERT INTO exam.vault_sources (source_type, title, user_id) VALUES ('자습서', '__sql149_probe__', v_uid) RETURNING id INTO v_vs;
    -- 작품: a 기준 · b 꼴 겹침(꼴이 둘) · c 같은 유형 다른 꼴 · d 태그 없음 · e 유형 칸은 다르지만 같은 꼴(두 작품 문항) · f 꼴이 꼭 같음(서술형) · o 다른 작품의 같은 꼴 이름
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s, 1, v_w, v_uid) RETURNING id INTO v_a;
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s, 2, v_w, v_uid) RETURNING id INTO v_b;
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s, 3, v_w, v_uid) RETURNING id INTO v_c;
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s, 4, v_w, v_uid) RETURNING id INTO v_d;
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s, 5, v_w, v_uid) RETURNING id INTO v_e;
    INSERT INTO exam.problems (source_id, number, work_titles, question_type, user_id) VALUES (v_s, 6, v_w, '서술형', v_uid) RETURNING id INTO v_f;
    INSERT INTO exam.problems (source_id, number, work_titles, user_id) VALUES (v_s, 7, ARRAY['검증용 딴 작품 sql149'], v_uid) RETURNING id INTO v_o;
    INSERT INTO exam.vault_problems (source_id, number, work_titles, user_id) VALUES (v_vs, 8, v_w, v_uid) RETURNING id INTO v_va;
    -- 문법: g1 기준 · g2 다른 유형 같은 현상 · g3 같은 유형 다른 현상 · g4 같은 유형+현상(잎은 다르다) · g5·g6 같은 유형, 현상 없음
    INSERT INTO exam.problems (source_id, number, grammar_paths, user_id) VALUES (v_s, 11, ARRAY['검증 > 가'], v_uid) RETURNING id INTO v_g1;
    INSERT INTO exam.problems (source_id, number, grammar_paths, user_id) VALUES (v_s, 12, ARRAY['검증 > 가'], v_uid) RETURNING id INTO v_g2;
    INSERT INTO exam.problems (source_id, number, grammar_paths, user_id) VALUES (v_s, 13, ARRAY['검증 > 가'], v_uid) RETURNING id INTO v_g3;
    INSERT INTO exam.problems (source_id, number, grammar_paths, user_id) VALUES (v_s, 14, ARRAY['검증 > 나'], v_uid) RETURNING id INTO v_g4;
    INSERT INTO exam.problems (source_id, number, grammar_paths, user_id) VALUES (v_s, 15, ARRAY['검증 > 가'], v_uid) RETURNING id INTO v_g5;
    INSERT INTO exam.problems (source_id, number, grammar_paths, user_id) VALUES (v_s, 16, ARRAY['검증 > 나'], v_uid) RETURNING id INTO v_g6;
    -- 소단원: u1 기준 · u2 같은 소단원 · u3 다른 소단원
    INSERT INTO exam.problems (source_id, number, unit_path, user_id) VALUES (v_s, 21, ARRAY['1', '(1)'], v_uid) RETURNING id INTO v_u1;
    INSERT INTO exam.problems (source_id, number, unit_path, user_id) VALUES (v_s, 22, ARRAY['1', '(1)'], v_uid) RETURNING id INTO v_u2;
    INSERT INTO exam.problems (source_id, number, unit_path, user_id) VALUES (v_s, 23, ARRAY['1', '(2)'], v_uid) RETURNING id INTO v_u3;
    INSERT INTO exam.problem_kinds (domain, name) VALUES ('literature', '__probe1__') RETURNING id INTO v_k1;
    INSERT INTO exam.problem_kinds (domain, name) VALUES ('literature', '__probe2__') RETURNING id INTO v_k2;
    INSERT INTO exam.problem_kinds (domain, scope, name) VALUES ('grammar', '검증', '__probe3__') RETURNING id INTO v_gk;
    INSERT INTO exam.problem_kinds (domain, scope, name) VALUES ('grammar', '검증', '__probe4__') RETURNING id INTO v_gk2;
    INSERT INTO exam.problem_kind_tags (problem_id, kind_id, focus) VALUES
      (v_a, v_k1, ARRAY['가']), (v_b, v_k1, ARRAY['가', '나']), (v_c, v_k1, ARRAY['다']), (v_e, v_k2, ARRAY['가']), (v_f, v_k1, ARRAY['가']), (v_o, v_k1, ARRAY['가']),
      (v_g1, v_gk, ARRAY['__현상__']), (v_g2, v_gk2, ARRAY['__현상__']), (v_g3, v_gk, ARRAY['__딴 현상__']), (v_g4, v_gk, ARRAY['__현상__']),
      (v_g5, v_gk2, '{}'), (v_g6, v_gk2, '{}'),
      (v_u1, v_k1, ARRAY['가']), (v_u2, v_k1, ARRAY['가']), (v_u3, v_k1, ARRAY['가']);
    INSERT INTO exam.vault_problem_kind_tags (problem_id, kind_id, focus) VALUES (v_va, v_k1, ARRAY['가']);

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', v_teacher, true);
    -- 같은 꼴만(c · d · 다른 작품 o 는 빠진다). 꼴이 꼭 같은 e · f 가 겹치기만 하는 b 보다 먼저 — 문항 형태(e 객관식 → f 서술형)보다 앞선다
    SELECT string_agg(r.number::text, ' ' ORDER BY ord) INTO v_got FROM exam.similar_problems(v_a) WITH ORDINALITY AS r(problem_id, vault, axis, tier, tier_total, kind, focus, number, question_type, page_no, stem_html, source, ord);
    IF v_got IS DISTINCT FROM '5 6 2' THEN RAISE EXCEPTION 'sql/149: 선생님 비슷한 문제가 다르다 — %', v_got; END IF;
    IF EXISTS (SELECT 1 FROM exam.similar_problems(v_a) r WHERE r.tier <> 1 OR r.tier_total <> 3 OR r.axis <> 'work'
                  OR r.kind IS DISTINCT FROM CASE WHEN r.number = 5 THEN '__probe2__' ELSE '__probe1__' END) THEN
      RAISE EXCEPTION 'sql/149: 단 · 전체 수 · 유형 이름이 다르다';
    END IF;
    IF EXISTS (SELECT 1 FROM exam.similar_problems(v_d)) THEN RAISE EXCEPTION 'sql/149: 유형이 없는 문항에 비슷한 문제가 떴다'; END IF;
    IF EXISTS (SELECT 1 FROM exam.similar_problems(v_va, true)) THEN RAISE EXCEPTION 'sql/149: 선생님 계정에 보관함이 보인다'; END IF;
    -- 문법 — 같은 유형 + 같은 현상(잎이 달라도). 다른 유형의 같은 현상 · 같은 유형의 다른 현상은 빠진다
    SELECT string_agg(r.number::text, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_g1) r;
    IF v_got IS DISTINCT FROM '14' THEN RAISE EXCEPTION 'sql/149: 문법 결과가 다르다 — %', v_got; END IF;
    -- 현상이 없는 유형은 둘 다 비었을 때 잇는다(현상이 있는 g2 는 빠진다)
    SELECT string_agg(r.number::text, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_g5) r;
    IF v_got IS DISTINCT FROM '16' THEN RAISE EXCEPTION 'sql/149: 현상 없는 문법 결과가 다르다 — %', v_got; END IF;
    SELECT string_agg(r.number::text, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_g2) r;
    IF v_got IS NOT NULL THEN RAISE EXCEPTION 'sql/149: 현상이 있는 문항이 현상 없는 문항과 이어졌다 — %', v_got; END IF;
    -- 소단원 울타리 — 다른 소단원의 같은 꼴 이름은 빠진다
    SELECT string_agg(r.number || r.axis, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_u1) r;
    IF v_got IS DISTINCT FROM '22unit' THEN RAISE EXCEPTION 'sql/149: 소단원 결과가 다르다 — %', v_got; END IF;
    -- 손으로 붙인 유형 · 꼴이 바로 먹는다
    PERFORM exam.set_problem_kind(v_d, v_k1, ARRAY[' 가 ', '']);
    SELECT string_agg(r.number::text, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_a) r;
    IF v_got IS DISTINCT FROM '2 4 5 6' THEN RAISE EXCEPTION 'sql/149: 손으로 고친 유형이 안 먹었다 — %', v_got; END IF;

    PERFORM set_config('request.jwt.claims', v_owner, true);
    SELECT string_agg(r.number || CASE WHEN r.vault THEN 'v' ELSE '' END, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_a) r;
    IF v_got IS DISTINCT FROM '2 4 5 6 8v' THEN RAISE EXCEPTION 'sql/149: 원장 비슷한 문제가 다르다 — %', v_got; END IF;
    SELECT string_agg(r.number::text, ' ' ORDER BY r.number) INTO v_got FROM exam.similar_problems(v_va, true) r;
    IF v_got IS DISTINCT FROM '1 2 4 5 6' THEN RAISE EXCEPTION 'sql/149: 보관함에서 출발한 결과가 다르다 — %', v_got; END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'x@example.com')::text, true);
    v_ok := false;
    BEGIN PERFORM 1 FROM exam.similar_problems(v_a);
    EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'sql/149: 바깥 계정이 비슷한 문제를 불렀다'; END IF;

    RAISE EXCEPTION 'sql149_probe_done';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'sql149_probe_done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'sql/149: 비슷한 문제 — 같은 꼴만 · 태그 없으면 빈 결과 · 보관함은 원장에게만 확인(되돌림)';
END
$verify$;
