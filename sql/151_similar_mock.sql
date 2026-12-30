-- =============================================
-- sql/151 — 모의고사 문항은 같은 분야 · 같은 유형의 모의고사 문항도 잇는다 (2026-12-30)
-- =============================================
-- 원장님: 미니모의고사에서 틀린 번호를 모아 두었다가 비슷한 문제 모음집을 주려고 한다.
-- 모의고사는 같은 글이 다시 나오지 않아 sql/149 · 150 의 '같은 작품 · 같은 글 · 같은 꼴'로는 독서와 화법·작문이 한 문항도 안 이어졌다.
-- 원장님 결정(12-30): 독서는 같은 분야 + 같은 유형, 문학은 같은 작품이 없으면 같은 갈래 + 같은 유형 — **모의고사끼리만**.
--
-- 바뀌는 것: 새 함수 exam.similar_mock_problems 하나와 색인 하나. **exam.similar_problems(꼴이 같은 것)는 그대로다** —
--   내신 · 보관함 문항에는 '같은 유형' 줄이 한 줄도 안 생긴다(12-29 원장님 "ㄹㅇ 비슷한 것만" 그대로).
--   · 기준 문항이 모의고사가 아니면 빈 결과. 보관함 문항은 돌려주지 않는다(후보는 exam.problems 뿐).
--   · 문법 문항: 같은 문법 잎(grammar_paths)이 하나라도 겹치는 모의고사 문항 — 유형 태그가 없어도 된다.
--   · 그 밖: 같은 유형(kind_id) + 같은 분야 · 갈래(태그의 extra.mock, 예 '독서 > 과학' · '문학 > 현대시' · '화작 > 발표').
--   · 같은 지문의 형제 문항과, similar_problems 가 이미 주는 모의고사 문항(꼴이 같은 것)은 뺀다.
--   · 차례: (문법) 잎이 꼭 같은 것 · 같은 유형 → 같은 학년 시험 → 같은 주관(교육청 · 평가원) → 최근 연도.
-- ⚠️ SECURITY DEFINER — 도메인 계정 · service_role 만(exam.archive_caller_allowed()).
-- extra.mock 은 맥의 `유형분류-2026-12/tools/load-mock.cjs` 가 채운다(정본은 ledger-mock/).
-- 멱등. ⛳️ 되돌릴 때: DROP FUNCTION exam.similar_mock_problems(uuid, int); DROP INDEX exam.idx_problem_kind_tags_mock;
-- =============================================

DO $guard$
BEGIN
  IF to_regprocedure('exam.similar_problems(uuid, boolean, int)') IS NULL THEN
    RAISE EXCEPTION 'sql/150 을 먼저 적용하세요 (exam.similar_problems 가 없다)';
  END IF;
END
$guard$;

CREATE INDEX IF NOT EXISTS idx_problem_kind_tags_mock ON exam.problem_kind_tags (kind_id, (extra ->> 'mock')) WHERE extra ? 'mock';

CREATE OR REPLACE FUNCTION exam.similar_mock_problems(p_problem_id UUID, p_limit INT DEFAULT 10)
RETURNS TABLE (
  problem_id UUID, vault BOOLEAN, axis TEXT, tier INT, tier_total BIGINT, kind TEXT, focus TEXT[],
  number INT, question_type TEXT, page_no INT, stem_html TEXT, source JSONB
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_type      TEXT;
  v_grade     TEXT;
  v_publisher TEXT;
  v_passage   UUID;
  v_grammar   TEXT[];
  v_kind      UUID;
  v_name      TEXT;
  v_mock      TEXT;
  v_exact     UUID[];
  v_limit     INT := LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50);
BEGIN
  IF exam.archive_caller_allowed() IS NOT TRUE THEN
    RAISE EXCEPTION '허용되지 않은 계정입니다' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT s.source_type, s.grade, s.publisher, q.passage_id, COALESCE(q.grammar_paths, '{}'), t.kind_id, k.name, t.extra ->> 'mock'
    INTO v_type, v_grade, v_publisher, v_passage, v_grammar, v_kind, v_name, v_mock
    FROM exam.problems q JOIN exam.problem_sources s ON s.id = q.source_id
    LEFT JOIN exam.problem_kind_tags t ON t.problem_id = q.id LEFT JOIN exam.problem_kinds k ON k.id = t.kind_id
   WHERE q.id = p_problem_id;
  IF NOT FOUND OR v_type <> '모의고사' THEN RETURN; END IF;
  IF cardinality(v_grammar) = 0 AND (v_kind IS NULL OR v_mock IS NULL) THEN RETURN; END IF;

  -- 꼴이 같은 문항은 similar_problems 가 따로 보여 준다. 화면과 같은 줄 수만 뺀다 — 거기서 잘린 문항이 여기서도 빠지면 어디에도 안 보인다
  SELECT COALESCE(array_agg(r.problem_id), '{}') INTO v_exact
    FROM exam.similar_problems(p_problem_id, false, v_limit) r WHERE NOT r.vault;

  IF cardinality(v_grammar) > 0 THEN
    RETURN QUERY
      SELECT q.id, false, 'mock'::text, 2, count(*) OVER (), array_to_string(v_grammar, ' · '), '{}'::text[],
             q.number, q.question_type, q.page_no, q.stem_html,
             jsonb_build_object('source_type', s.source_type, 'title', s.title, 'school_name', s.school_name, 'year', s.year, 'grade', s.grade,
               'semester', s.semester, 'exam_type', s.exam_type, 'publisher', s.publisher, 'textbook', s.textbook)
        FROM exam.problems q JOIN exam.problem_sources s ON s.id = q.source_id
        LEFT JOIN exam.problem_kind_tags t ON t.problem_id = q.id
       WHERE q.grammar_paths && v_grammar AND s.source_type = '모의고사' AND q.id <> p_problem_id
         AND (v_passage IS NULL OR q.passage_id IS DISTINCT FROM v_passage) AND q.id <> ALL (v_exact)
       ORDER BY (q.grammar_paths @> v_grammar AND q.grammar_paths <@ v_grammar) DESC, COALESCE(t.kind_id = v_kind, false) DESC,
                COALESCE(s.grade = v_grade, false) DESC, COALESCE(s.publisher = v_publisher, false) DESC, s.year DESC NULLS LAST, q.id
       LIMIT v_limit;
  ELSE
    RETURN QUERY
      SELECT q.id, false, 'mock'::text, 2, count(*) OVER (), split_part(v_mock, ' > ', 2) || ' · ' || v_name, '{}'::text[],
             q.number, q.question_type, q.page_no, q.stem_html,
             jsonb_build_object('source_type', s.source_type, 'title', s.title, 'school_name', s.school_name, 'year', s.year, 'grade', s.grade,
               'semester', s.semester, 'exam_type', s.exam_type, 'publisher', s.publisher, 'textbook', s.textbook)
        FROM exam.problem_kind_tags t JOIN exam.problems q ON q.id = t.problem_id JOIN exam.problem_sources s ON s.id = q.source_id
       WHERE t.kind_id = v_kind AND t.extra ? 'mock' AND t.extra ->> 'mock' = v_mock
         AND s.source_type = '모의고사' AND q.id <> p_problem_id AND COALESCE(cardinality(q.grammar_paths), 0) = 0
         AND (v_passage IS NULL OR q.passage_id IS DISTINCT FROM v_passage) AND q.id <> ALL (v_exact)
       ORDER BY COALESCE(s.grade = v_grade, false) DESC, COALESCE(s.publisher = v_publisher, false) DESC, s.year DESC NULLS LAST, q.id
       LIMIT v_limit;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION exam.similar_mock_problems(UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.similar_mock_problems(UUID, INT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------
-- 검증 — 시험 자료를 넣어 보고 되돌린다
-- ---------------------------------------------
DO $verify$
DECLARE
  v_uid UUID; v_h1 UUID; v_h3 UUID; v_n UUID; v_k UUID; v_k2 UUID; v_p UUID;
  v_a UUID; v_x UUID; v_g UUID; v_got TEXT;
BEGIN
  SELECT s.user_id INTO v_uid FROM exam.problem_sources s LIMIT 1;
  IF v_uid IS NULL THEN RAISE NOTICE 'sql/151: 계정이 없어 검증은 건너뛴다 (신규 환경)'; RETURN; END IF;
  BEGIN
    INSERT INTO exam.problem_sources (source_type, title, grade, year, publisher, user_id) VALUES ('모의고사', '__sql151_h1__', '고1', '2020', '교육청', v_uid) RETURNING id INTO v_h1;
    INSERT INTO exam.problem_sources (source_type, title, grade, year, publisher, user_id) VALUES ('모의고사', '__sql151_h3__', '고3', '2026', '평가원', v_uid) RETURNING id INTO v_h3;
    INSERT INTO exam.problem_sources (source_type, title, grade, year, user_id) VALUES ('내신기출', '__sql151_n__', '고1', '2026', v_uid) RETURNING id INTO v_n;
    INSERT INTO exam.problem_kinds (domain, name) VALUES ('reading', '__sql151_가__') RETURNING id INTO v_k;
    INSERT INTO exam.problem_kinds (domain, name) VALUES ('reading', '__sql151_나__') RETURNING id INTO v_k2;
    INSERT INTO exam.passages (source_id, html, user_id) VALUES (v_h1, '<p>검증</p>', v_uid) RETURNING id INTO v_p;
    INSERT INTO exam.problems (source_id, number, passage_id, user_id) VALUES (v_h1, 1, v_p, v_uid) RETURNING id INTO v_a;
    INSERT INTO exam.problems (source_id, number, passage_id, user_id) VALUES (v_h1, 2, v_p, v_uid);                    -- 같은 지문 형제
    INSERT INTO exam.problems (source_id, number, user_id) VALUES (v_h3, 3, v_uid), (v_h1, 4, v_uid), (v_h1, 5, v_uid), (v_h1, 6, v_uid);
    INSERT INTO exam.problems (source_id, number, user_id) VALUES (v_n, 7, v_uid) RETURNING id INTO v_x;                -- 내신
    INSERT INTO exam.problem_kind_tags (problem_id, kind_id, extra)
      SELECT q.id, CASE WHEN q.number = 5 THEN v_k2 ELSE v_k END, jsonb_build_object('mock', CASE WHEN q.number = 6 THEN '독서 > 인문' ELSE '독서 > 과학' END)
        FROM exam.problems q WHERE q.source_id IN (v_h1, v_h3, v_n);
    INSERT INTO exam.problems (source_id, number, grammar_paths, user_id) VALUES (v_h1, 11, ARRAY['__검증 잎__'], v_uid) RETURNING id INTO v_g;
    INSERT INTO exam.problems (source_id, number, grammar_paths, user_id) VALUES (v_h3, 12, ARRAY['__검증 잎__', '__다른 잎__'], v_uid), (v_h3, 13, ARRAY['__검증 잎__'], v_uid), (v_n, 14, ARRAY['__검증 잎__'], v_uid),
      (v_h1, 15, ARRAY['__검증 잎__'], v_uid);
    -- 13번에만 유형이 있다 — 기준 문항에 유형이 없으면 그것이 학년보다 앞서면 안 된다
    INSERT INTO exam.problem_kind_tags (problem_id, kind_id, focus) SELECT q.id, v_k, ARRAY['검증'] FROM exam.problems q WHERE q.source_id = v_h3 AND q.number = 13;

    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'verify-a@araeducation.co.kr')::text, true);
    SELECT string_agg(r.number::text, ' ' ORDER BY r.ord) INTO v_got FROM exam.similar_mock_problems(v_a) WITH ORDINALITY
      AS r(problem_id, vault, axis, tier, tier_total, kind, focus, number, question_type, page_no, stem_html, source, ord);
    IF v_got IS DISTINCT FROM '4 3' THEN RAISE EXCEPTION 'sql/151: 같은 분야 · 같은 유형 결과가 다르다 — %', v_got; END IF;
    SELECT string_agg(r.number::text, ' ' ORDER BY r.ord) INTO v_got FROM exam.similar_mock_problems(v_g) WITH ORDINALITY
      AS r(problem_id, vault, axis, tier, tier_total, kind, focus, number, question_type, page_no, stem_html, source, ord);
    IF v_got IS DISTINCT FROM '15 13 12' THEN RAISE EXCEPTION 'sql/151: 문법 결과가 다르다 — %', v_got; END IF;
    IF has_function_privilege('anon', 'exam.similar_mock_problems(uuid, int)', 'EXECUTE') THEN RAISE EXCEPTION 'sql/151: anon 이 부를 수 있다'; END IF;
    IF EXISTS (SELECT 1 FROM exam.similar_mock_problems(v_x)) THEN RAISE EXCEPTION 'sql/151: 내신 문항에 모의고사 단이 생겼다'; END IF;
    IF EXISTS (SELECT 1 FROM exam.similar_problems(v_a)) THEN RAISE EXCEPTION 'sql/151: 꼴 없는 문항이 꼴이 같은 문항으로 나왔다'; END IF;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'x@example.com')::text, true);
    BEGIN
      PERFORM 1 FROM exam.similar_mock_problems(v_a);
      RAISE EXCEPTION 'sql/151: 밖의 계정이 읽었다';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RAISE EXCEPTION 'sql151_probe_done';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'sql151_probe_done' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'sql/151: 같은 분야 · 같은 유형 · 문법 잎 · 내신은 비움 · 밖의 계정 막힘 확인(되돌림)';
END
$verify$;
