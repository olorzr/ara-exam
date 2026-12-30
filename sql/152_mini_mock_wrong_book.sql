-- 152: 미니 모의고사 오답 모음집 읽기 (2026-12-30, 원장님 결정 — 4회마다 한 권, 틀린 문제 다시 풀기)
--
-- 학생별 틀린 번호는 관리자센터가 public.exam_results.answers 에 적는다(맞은 문항 = 정답, 틀린 문항 = 'X' — Ara-system
-- app/lib/miniMockWrong.ts, 가드 트리거 exam_results_mini_mock_wrong_guard). 회차↔문항은 exam.mini_mock_papers.item_ids(번호 차례).
-- 이 파일은 둘을 이어 **읽기만** 한다 — 표를 만들지 않고 public 에 쓰지 않는다. 틀린 번호를 나중에 고치면 다시 열 때 그대로 따라간다.
--
-- 본문은 확정한 문제지에 굳은 스냅샷이다(sql/138 이 항목을 얼린다) — 학생이 시험에서 본 글자 그대로. 해설은 비워 보낸다
-- (학생 책에 안 싣고, 응답이 커진다. 해설은 회차 문제지의 교사용 판에 있다).
--
-- 두 함수 모두 service_role 만 부른다 — 화면은 /api/mini-mock/wrong-books(requireSession)를 거친다(sql/138 과 같은 규약).

BEGIN;

-- ---------------------------------------------
-- 1. 답안 → 틀린 번호. 답안이 1..N 을 빠짐없이 담은 객체가 아니면 NULL(점수만 있는 옛 성적 — '다 맞음' 으로 읽으면 안 된다)
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION exam.mini_mock_wrong_nos(p_answers JSONB, p_total INT)
RETURNS INT[]
LANGUAGE sql
IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT CASE
    WHEN jsonb_typeof(p_answers) IS DISTINCT FROM 'object' OR p_total IS NULL OR p_total < 1 THEN NULL
    WHEN EXISTS (
      SELECT 1 FROM generate_series(1, p_total) n
       WHERE jsonb_typeof(p_answers -> n::text) IS DISTINCT FROM 'string' OR btrim(p_answers ->> n::text) = ''
    ) THEN NULL
    ELSE COALESCE((
      SELECT array_agg(n ORDER BY n) FROM generate_series(1, p_total) n WHERE p_answers ->> n::text = 'X'
    ), '{}'::int[])
  END;
$$;

-- ---------------------------------------------
-- 2. 묶음 하나(4회)의 학생별 틀린 문항
--    p_year·p_from_round 가 NULL 이면 성적이 있는 가장 최근 묶음(없으면 확정한 가장 이른 묶음)을 고른다 —
--    회차는 시험 3주 전에 미리 확정되므로 '확정한 마지막 묶음' 을 열면 늘 빈 묶음이 나온다
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION exam.mini_mock_wrong_book(p_year INT DEFAULT NULL, p_from_round INT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
DECLARE
  c_size CONSTANT INT := 4;   -- 한 권에 담는 회차 수 — src/lib/mini-mock/wrong-book.ts 의 WRONG_BOOK_ROUNDS 와 같다
  v_blocks JSONB;
  v_year   INT := p_year;
  v_from   INT := p_from_round;
  v_out    JSONB;
BEGIN
  IF (p_year IS NULL) <> (p_from_round IS NULL)
     OR (p_from_round IS NOT NULL AND (p_from_round < 1 OR (p_from_round - 1) % c_size <> 0)) THEN
    RAISE EXCEPTION 'MINI_MOCK_INVALID: 묶음이 잘못되었어요(%-%).', p_year, p_from_round;
  END IF;

  WITH b AS (
    SELECT s.year, ((s.round - 1) / c_size) * c_size + 1 AS from_round,
           count(DISTINCT s.id) AS rounds, count(DISTINCT r.id) AS results
      FROM exam.mini_mock_sets s
      JOIN exam.mini_mock_papers mp ON mp.set_id = s.id
      LEFT JOIN (public.exam_results r JOIN public.students st ON st.id = r.student_id AND NOT COALESCE(st.is_test, false)
                 AND COALESCE(st.status, '') NOT IN ('퇴원', '삭제'))   -- 아래 studs 와 같은 학생만 센다
        ON r.subtype_id = mp.subtype_id
     WHERE s.status = 'confirmed'
     GROUP BY 1, 2
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('year', b.year, 'from', b.from_round, 'rounds', b.rounds, 'results', b.results)
                            ORDER BY b.year DESC, b.from_round DESC), '[]'::jsonb)
    INTO v_blocks FROM b;

  IF v_year IS NULL THEN
    SELECT (x ->> 'year')::int, (x ->> 'from')::int INTO v_year, v_from
      FROM jsonb_array_elements(v_blocks) x
     ORDER BY ((x ->> 'results')::int > 0) DESC,
              CASE WHEN (x ->> 'results')::int > 0 THEN (x ->> 'year')::int * 100 + (x ->> 'from')::int END DESC,
              (x ->> 'year')::int, (x ->> 'from')::int
     LIMIT 1;
  END IF;
  IF v_year IS NULL THEN
    RETURN jsonb_build_object('year', NULL, 'from', NULL, 'blocks', v_blocks,
                              'papers', '[]'::jsonb, 'students', '[]'::jsonb, 'items', '[]'::jsonb);
  END IF;

  WITH papers AS (
    SELECT s.round, mp.grade, mp.paper_id, mp.subtype_id, mp.item_ids, cardinality(mp.item_ids) AS total
      FROM exam.mini_mock_sets s
      JOIN exam.mini_mock_papers mp ON mp.set_id = s.id
     WHERE s.status = 'confirmed' AND s.year = v_year AND s.round BETWEEN v_from AND v_from + c_size - 1
  ), taken AS (
    -- 한 회차를 두 학년판으로 봤으면 **둘 다** 싣는다(판마다 문항이 다르다). 두 판에 겹치는 문제는 화면이 problemId 로 한 번만 싣는다
    SELECT DISTINCT ON (r.student_id, p.round, p.grade)
           r.student_id, p.round, p.grade, exam.mini_mock_wrong_nos(r.answers, p.total) AS wrong,
           COALESCE(r.updated_at, r.created_at) AS at
      FROM papers p
      JOIN public.exam_results r ON r.subtype_id = p.subtype_id
     ORDER BY r.student_id, p.round, p.grade, COALESCE(r.updated_at, r.created_at) DESC, r.id
  ), studs AS (
    SELECT st.id, st.name,
           (SELECT t.grade FROM taken t WHERE t.student_id = st.id ORDER BY t.round DESC, t.at DESC, t.grade DESC LIMIT 1) AS grade,
           COALESCE((
             SELECT jsonb_agg(btrim(c.name) ORDER BY c.name) FROM public.classes c
              WHERE c.id::text = ANY (st.class_ids) AND c.class_type = '정규' AND c.is_active
           ), '[]'::jsonb) AS class_names,
           (SELECT jsonb_agg(jsonb_build_object('round', t.round, 'grade', t.grade, 'wrong', to_jsonb(t.wrong)) ORDER BY t.round, t.grade)
              FROM taken t WHERE t.student_id = st.id) AS rounds
      FROM public.students st
     WHERE NOT COALESCE(st.is_test, false)
       AND COALESCE(st.status, '') NOT IN ('퇴원', '삭제')
       AND EXISTS (SELECT 1 FROM taken t WHERE t.student_id = st.id)
  ), need AS (
    SELECT DISTINCT t.round, t.grade, n.no
      FROM taken t JOIN studs s ON s.id = t.student_id CROSS JOIN LATERAL unnest(t.wrong) AS n(no)
  )
  SELECT jsonb_build_object(
    'year', v_year, 'from', v_from, 'blocks', v_blocks,
    'papers', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'round', p.round, 'grade', p.grade, 'paperId', p.paper_id, 'total', p.total) ORDER BY p.round, p.grade) FROM papers p), '[]'::jsonb),
    'students', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'grade', s.grade, 'classNames', s.class_names, 'rounds', s.rounds)
        ORDER BY s.grade, s.class_names ->> 0, s.name, s.id) FROM studs s), '[]'::jsonb),
    'items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'round', n.round, 'grade', n.grade, 'no', n.no, 'problemId', i.problem_id,
        'snapshot', i.snapshot || '{"explanation_html": ""}'::jsonb) ORDER BY n.round, n.grade, n.no)
        FROM need n
        JOIN papers p ON p.round = n.round AND p.grade = n.grade
        JOIN exam.problem_paper_items i ON i.id = p.item_ids[n.no] AND i.paper_id = p.paper_id), '[]'::jsonb)
  ) INTO v_out;
  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION exam.mini_mock_wrong_nos(JSONB, INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION exam.mini_mock_wrong_book(INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION exam.mini_mock_wrong_nos(JSONB, INT) TO service_role;
GRANT EXECUTE ON FUNCTION exam.mini_mock_wrong_book(INT, INT) TO service_role;

DO $verify$
DECLARE
  v_bad INT;
  v     JSONB;
BEGIN
  IF exam.mini_mock_wrong_nos('{"1":"3","2":"X","3":"X"}', 3) IS DISTINCT FROM ARRAY[2, 3]
     OR exam.mini_mock_wrong_nos('{"1":"3","2":"1,4"}', 2) IS DISTINCT FROM '{}'::int[]
     OR exam.mini_mock_wrong_nos('{"1":"X","2":"X","9":"X"}', 2) IS DISTINCT FROM ARRAY[1, 2]
     OR exam.mini_mock_wrong_nos('{"1":"X"}', 2) IS NOT NULL          -- 번호가 빠졌으면 모른다
     OR exam.mini_mock_wrong_nos('{}', 2) IS NOT NULL
     OR exam.mini_mock_wrong_nos('[]', 2) IS NOT NULL
     OR exam.mini_mock_wrong_nos(NULL, 2) IS NOT NULL THEN
    RAISE EXCEPTION '152 검증: 틀린 번호 읽기가 다르다';
  END IF;

  -- 번호 n = item_ids[n] = 문제지의 n번째 문항. 학원 정답표의 정답과도 같아야 한다
  SELECT count(*) INTO v_bad
    FROM exam.mini_mock_papers mp CROSS JOIN LATERAL unnest(mp.item_ids) WITH ORDINALITY AS u(item_id, no)
    LEFT JOIN exam.problem_paper_items i ON i.id = u.item_id AND i.paper_id = mp.paper_id
   WHERE i.id IS NULL OR i.order_index <> u.no - 1;
  IF v_bad > 0 THEN RAISE EXCEPTION '152 검증: 번호와 문항 자리가 다른 것 %', v_bad; END IF;

  v := exam.mini_mock_wrong_book();
  IF jsonb_typeof(v -> 'blocks') <> 'array' OR jsonb_typeof(v -> 'students') <> 'array' OR jsonb_typeof(v -> 'items') <> 'array' THEN
    RAISE EXCEPTION '152 검증: 응답 모양이 다르다';
  END IF;

  IF has_function_privilege('anon', 'exam.mini_mock_wrong_book(int,int)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'exam.mini_mock_wrong_book(int,int)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'exam.mini_mock_wrong_book(int,int)', 'EXECUTE') THEN
    RAISE EXCEPTION '152 검증: 권한이 다르다';
  END IF;
  RAISE NOTICE '152 검증 통과: 묶음 %, 고른 묶음 %년 %회부터, 학생 %명',
    jsonb_array_length(v -> 'blocks'), v ->> 'year', v ->> 'from', jsonb_array_length(v -> 'students');
END
$verify$;

COMMIT;
