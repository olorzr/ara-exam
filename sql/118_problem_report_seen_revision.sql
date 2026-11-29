-- =============================================
-- 118. 오류 신고 — 화면이 본 문항 판을 신고 RPC 가 스냅샷과 같은 SELECT 에서 견준다 (2026-11-29)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/118_problem_report_seen_revision.sql
-- =============================================
-- 배경 (0.9.99 — 문제지 조합 화면·아카이브 카드에서 문항마다 '신고')
--   카드는 목록을 띄운 때의 문항을 보여 주는데, 신고(문제 은행 문항)는 **보내는 순간의 원본**을 굳힌다. 그사이 다른 선생님이 정답·발문·
--   지문·출처를 고치면 선생님이 짚은 오류가 신고 스냅샷에서 사라진다. 창이 열 때·보내기 직전에 판을 견주지만(앱 `useReportFreshness`)
--   마지막 확인과 이 RPC 사이의 틈은 화면이 못 막는다(코덱스 23R). 그래서 창이 '선생님이 확인한 판' 을 `p_seen` 으로 싣고, 이 RPC 가
--   스냅샷을 만드는 **같은 SELECT** 에서 읽은 판과 견줘 다르면 40001 로 거절한다(창은 거절을 받으면 판을 다시 읽어 바뀐 것을 보여 준다).
--   · `p_seen` = { problem, source?, passage? } — 각 표의 `updated_at`(PostgREST 글자 그대로). 실린 칸만 견준다. passage 가 JSON null 이면
--     '지문 없던 문항' 을 본 것이다. 문제지 항목 신고는 그대로 문제지 판(`p_paper_revision`)으로 견준다(스냅샷이 굳어 있다).
--   · 안 실으면(확인하지 못했다고 알린 뒤 · 배포 전 탭) 대조를 건너뛴다.
-- · 요청 번호(`p_request_id`, 같은 날 Stop 게이트) — 창 하나가 한 번호를 쓰고, 같은 사람·같은 번호면 새로 저장하지 않고 처음 신고를
--   돌려준다(저장은 됐는데 응답만 잃은 뒤 다시 누르면 같은 신고가 둘 생겼다). `request_id` 칸 + (user_id, request_id) 유일 색인.
-- · 보낸 계정(`p_expected_user`, 코덱스 45R) — 창이 보낸 계정과 `auth.uid()` 가 다르면 거절한다(다른 탭에서 계정이 바뀐 채 다시 보내면 중복).
-- ⚠️⚠️ 이제 `exam.report_problem` 의 **정식 정의는 이 파일**이다(인자 아홉). 본문은 sql/114 판에서 판 칸 넷과 대조 한 덩이만 다르다.
--   sql/114 는 이 파일이 적용된 DB 에서 멈춘다(머리 가드) — 다시 돌리면 옛 여섯 서명이 오버로드로 되살아나 PostgREST 가 못 고른다.
-- 멱등: 종류 CHECK 를 지우고 다시 걸고(sql/114 와 같은 값), 옛 여섯 서명을 지우고 일곱 서명을 CREATE OR REPLACE. 정의는 한 트랜잭션으로 커밋한 **뒤에** 검증한다(sql/114 와 같은 까닭).
-- =============================================

BEGIN;

-- 종류 CHECK 도 여기서 다시 건다(코덱스 32R) — sql/114 는 이 파일이 적용된 DB 에서 멈추므로, CHECK 를 다시 걸 길이 이 파일이어야 한다.
-- 값은 sql/114 와 같다(앱 REPORT_CATEGORIES 와 1:1 — types.test 가 이 파일의 RPC 목록과 대조한다)
ALTER TABLE exam.problem_reports DROP CONSTRAINT IF EXISTS problem_reports_category_check;
ALTER TABLE exam.problem_reports ADD CONSTRAINT problem_reports_category_check
  CHECK (category IN ('answer', 'text', 'passage', 'figure', 'tag', 'source', 'other'));

-- 신고 창 하나의 요청 번호(코덱스 Stop 게이트) — 저장은 됐는데 응답만 잃으면 창이 다시 보내 같은 신고가 둘 생겼다.
-- 같은 사람·같은 번호면 새로 저장하지 않고 처음 신고를 돌려준다(원장 알림은 `notified_at` 으로 이미 한 번만 간다)
ALTER TABLE exam.problem_reports ADD COLUMN IF NOT EXISTS request_id UUID;
CREATE UNIQUE INDEX IF NOT EXISTS problem_reports_user_request_key
  ON exam.problem_reports (user_id, request_id) WHERE request_id IS NOT NULL;

DROP FUNCTION IF EXISTS exam.report_problem(TEXT, TEXT, UUID, UUID, TIMESTAMPTZ, TEXT);
DROP FUNCTION IF EXISTS exam.report_problem(TEXT, TEXT, UUID, UUID, TIMESTAMPTZ, TEXT, JSONB);
DROP FUNCTION IF EXISTS exam.report_problem(TEXT, TEXT, UUID, UUID, TIMESTAMPTZ, TEXT, JSONB, UUID);
CREATE OR REPLACE FUNCTION exam.report_problem(
  p_category       TEXT,
  p_note           TEXT DEFAULT '',
  p_problem_id     UUID DEFAULT NULL,
  p_paper_item_id  UUID DEFAULT NULL,
  p_paper_revision TIMESTAMPTZ DEFAULT NULL,
  p_state_token    TEXT DEFAULT NULL,
  p_seen           JSONB DEFAULT NULL,
  p_request_id     UUID DEFAULT NULL,
  p_expected_user  UUID DEFAULT NULL
) RETURNS UUID
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = exam, pg_temp
AS $$
DECLARE
  v_note        TEXT := btrim(COALESCE(p_note, ''));
  v_snapshot    JSONB;
  v_problem_id  UUID;
  v_paper_id    UUID;
  v_paper_title TEXT;
  v_printed_no  INT;
  v_revision    TIMESTAMPTZ;
  v_tags        JSONB;
  v_token       TEXT;
  v_id          UUID;
  v_p_rev       TIMESTAMPTZ;
  v_s_rev       TIMESTAMPTZ;
  v_ps_id       UUID;
  v_ps_rev      TIMESTAMPTZ;
BEGIN
  IF auth.uid() IS NULL OR NOT exam.is_allowed_domain() THEN
    RAISE EXCEPTION '허용되지 않은 계정입니다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- 창이 보낸 계정과 이 요청의 계정이 다르면 거절(코덱스 45R) — 다른 탭에서 계정이 바뀌면 같은 요청 번호도 다른 사람 것이 되어 중복이 생긴다.
  -- 창은 이 거절을 '결과 모름' 으로 다뤄 남긴 저장을 지우지 않는다
  IF p_expected_user IS NOT NULL AND p_expected_user IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION '계정이 바뀌었어요. 처음 신고한 계정으로 돌아와 다시 보내 주세요' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_category IS NULL OR p_category NOT IN ('answer', 'text', 'passage', 'figure', 'tag', 'source', 'other') THEN
    RAISE EXCEPTION '신고 종류가 올바르지 않습니다' USING ERRCODE = 'check_violation';
  END IF;
  IF length(v_note) > 1000 THEN
    RAISE EXCEPTION '내용은 1000자까지 적을 수 있습니다' USING ERRCODE = 'check_violation';
  END IF;
  IF p_category = 'other' AND v_note = '' THEN
    RAISE EXCEPTION '기타 신고는 내용을 적어 주세요' USING ERRCODE = 'check_violation';
  END IF;
  IF (p_problem_id IS NULL) = (p_paper_item_id IS NULL) THEN
    RAISE EXCEPTION '문제지 항목이나 문항 중 하나만 골라 주세요' USING ERRCODE = 'check_violation';
  END IF;
  -- 같은 창이 다시 보낸 것(응답을 잃고 다시 누름)이면 처음 신고를 돌려준다 — 판·상태 대조보다 먼저(이미 저장된 신고다)
  IF p_request_id IS NOT NULL THEN
    -- 같은 사람·같은 번호는 줄을 세운다(코덱스 40R) — 첫 요청이 아직 도는 동안 다시 보낸 요청은 그 커밋 전 행을 못 봐, 그사이 고쳐진
    -- 판으로 거절(40001)될 수 있다. 첫 요청이 끝날 때까지 기다린 뒤에 찾는다(트랜잭션 끝까지 잡는다)
    PERFORM pg_advisory_xact_lock(hashtextextended('problem_report:' || auth.uid()::text || ':' || p_request_id::text, 0));
    SELECT r.id INTO v_id FROM exam.problem_reports r WHERE r.user_id = auth.uid() AND r.request_id = p_request_id;
    IF v_id IS NOT NULL THEN
      RETURN v_id;
    END IF;
  END IF;

  IF p_paper_item_id IS NOT NULL THEN
    IF p_paper_revision IS NULL THEN
      RAISE EXCEPTION '문제지 판이 필요합니다' USING ERRCODE = 'check_violation';
    END IF;
    SELECT p.updated_at INTO v_revision
      FROM exam.problem_papers p
      JOIN exam.problem_paper_items i ON i.paper_id = p.id
     WHERE i.id = p_paper_item_id
       FOR SHARE OF p;
    IF v_revision IS NULL THEN
      RAISE EXCEPTION '문제지 문항을 찾지 못했어요 — 문제지가 바뀌었을 수 있어요' USING ERRCODE = 'no_data_found';
    END IF;
    IF v_revision <> p_paper_revision THEN
      RAISE EXCEPTION '문제지가 다른 곳에서 바뀌었어요. 화면을 새로 고친 뒤 다시 신고해 주세요'
        USING ERRCODE = 'serialization_failure';
    END IF;
    -- 문제지에서 — 그 항목의 스냅샷(인쇄된 모습)과 문제지 안 번호를 남긴다. 번호는 자리 차례(인쇄 번호와 같다)
    -- 신고 때의 태그(sql/114) — 원본 문항이 남아 있으면 지금 원본의 태그(선생님이 문제 은행에서 보는 값)
    SELECT i.snapshot, i.problem_id, i.paper_id, p.title,
           (SELECT count(*) + 1 FROM exam.problem_paper_items o
             WHERE o.paper_id = i.paper_id AND o.order_index < i.order_index)::int,
           CASE WHEN pr.id IS NULL THEN NULL ELSE exam.problem_report_tags(pr) END,
           md5(exam.problem_report_state_build(
             CASE WHEN pr.id IS NULL THEN NULL ELSE exam.problem_report_tags(pr) END,
             i.snapshot -> 'source', i.snapshot -> 'number')::text)
      INTO v_snapshot, v_problem_id, v_paper_id, v_paper_title, v_printed_no, v_tags, v_token
      FROM exam.problem_paper_items i
      JOIN exam.problem_papers p ON p.id = i.paper_id
      LEFT JOIN exam.problems pr ON pr.id = i.problem_id
     WHERE i.id = p_paper_item_id;
    IF v_snapshot IS NULL THEN
      RAISE EXCEPTION '문제지 문항을 찾지 못했어요 — 문제지가 바뀌었을 수 있어요' USING ERRCODE = 'no_data_found';
    END IF;
  ELSE
    -- 문제 은행에서 — 지금 원본을 문제지와 같은 모양으로 굳힌다
    SELECT exam.paper_item_snapshot(p, ps, s), p.id, exam.problem_report_tags(p),
           md5(exam.problem_report_state_build(exam.problem_report_tags(p), exam.paper_source_snapshot(s), to_jsonb(p.number))::text),
           p.updated_at, s.updated_at, ps.id, ps.updated_at
      INTO v_snapshot, v_problem_id, v_tags, v_token, v_p_rev, v_s_rev, v_ps_id, v_ps_rev
      FROM exam.problems p
      LEFT JOIN exam.passages ps ON ps.id = p.passage_id
      LEFT JOIN exam.problem_sources s ON s.id = p.source_id
     WHERE p.id = p_problem_id;
    IF v_snapshot IS NULL THEN
      RAISE EXCEPTION '문항을 찾지 못했어요 — 지워졌거나 다시 올라왔을 수 있어요' USING ERRCODE = 'no_data_found';
    END IF;
    -- 화면이 본 판(sql/118) — 스냅샷과 **같은 SELECT** 에서 읽은 판과 견준다. 실린 칸만(카드는 지문을 안 보여 줘 `passage` 가 없다).
    -- 지문 칸이 JSON null 이면 '지문 없던 문항' 을 본 것이다
    IF p_seen IS NOT NULL AND (
         (p_seen ? 'problem' AND (p_seen ->> 'problem')::timestamptz IS DISTINCT FROM v_p_rev)
      OR (p_seen ? 'source' AND (p_seen ->> 'source')::timestamptz IS DISTINCT FROM v_s_rev)
      OR (p_seen ? 'passage' AND CASE WHEN jsonb_typeof(p_seen -> 'passage') = 'null' THEN v_ps_id IS NOT NULL
                                      ELSE (p_seen ->> 'passage')::timestamptz IS DISTINCT FROM v_ps_rev END)) THEN
      RAISE EXCEPTION '이 문항이 방금 다른 곳에서 바뀌었어요. 신고 창에 바뀐 내용을 띄웠으니 확인하고 다시 신고해 주세요'
        USING ERRCODE = 'serialization_failure';
    END IF;
  END IF;

  -- 신고 창이 보여 준 태그·출처와 굳힐 값이 다르면 거절(sql/114, 코덱스 3·4R) — 지문은 위의 같은 SELECT 에서 굳힐 값으로 만들었다.
  -- 창은 이 거절을 받으면 지금 상태를 다시 읽어 보여 주므로 쓰던 글을 지우지 않고 다시 누르면 된다
  IF p_state_token IS NOT NULL AND v_token IS DISTINCT FROM p_state_token THEN
    RAISE EXCEPTION '이 문항의 태그나 출처가 방금 다른 곳에서 바뀌었어요. 신고 창에 바뀐 내용을 다시 띄웠으니 확인하고 다시 신고해 주세요'
      USING ERRCODE = 'serialization_failure';
  END IF;

  INSERT INTO exam.problem_reports
    (problem_id, paper_id, paper_item_id, snapshot, paper_title, printed_no, source_label, category, note, user_id, tags, request_id)
  VALUES
    (v_problem_id, v_paper_id, p_paper_item_id, v_snapshot, v_paper_title, v_printed_no,
     exam.paper_source_label(v_snapshot -> 'source'), p_category, v_note, auth.uid(), v_tags, p_request_id)
  ON CONFLICT (user_id, request_id) WHERE request_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  -- 겹친 두 요청이 같은 번호로 동시에 왔다 — 먼저 들어간 신고를 돌려준다
  IF v_id IS NULL THEN
    SELECT r.id INTO v_id FROM exam.problem_reports r WHERE r.user_id = auth.uid() AND r.request_id = p_request_id;
  END IF;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION exam.report_problem(TEXT, TEXT, UUID, UUID, TIMESTAMPTZ, TEXT, JSONB, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.report_problem(TEXT, TEXT, UUID, UUID, TIMESTAMPTZ, TEXT, JSONB, UUID, UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- ---------------------------------------------
-- 모양 검증
-- ---------------------------------------------
DO $shape$
BEGIN
  IF (SELECT count(*) FROM pg_proc WHERE proname = 'report_problem' AND pronamespace = 'exam'::regnamespace) <> 1 THEN
    RAISE EXCEPTION 'sql/118: exam.report_problem 이 하나가 아니다(오버로드)';
  END IF;
  IF NOT has_function_privilege('authenticated', 'exam.report_problem(text,text,uuid,uuid,timestamptz,text,jsonb,uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'exam.report_problem(text,text,uuid,uuid,timestamptz,text,jsonb,uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'sql/118: report_problem 실행 권한이 authenticated 만이 아니다';
  END IF;
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint
       WHERE conrelid = 'exam.problem_reports'::regclass AND conname = 'problem_reports_category_check') NOT LIKE '%''source''%' THEN
    RAISE EXCEPTION 'sql/118: 종류 CHECK 가 이상하다';
  END IF;
  IF to_regclass('exam.problem_reports_user_request_key') IS NULL THEN
    RAISE EXCEPTION 'sql/118: 요청 번호 유일 색인이 없다';
  END IF;
  RAISE NOTICE 'sql/118 모양 통과 — 신고 RPC 하나(인자 아홉) · 권한 그대로 · 종류 CHECK · 요청 번호 유일 색인';
END
$shape$;

-- ---------------------------------------------
-- 실제 검증 — 검증용 출처·지문·문항을 만들어 부르고 되돌린다(운영 행은 읽지도 잠그지도 않는다, sql/114 와 같은 틀)
-- ---------------------------------------------
DO $verify$
DECLARE
  v_uid     UUID;
  v_src     UUID;
  v_psg     UUID;
  v_problem UUID;
  v_bare    UUID;
  v_seen    JSONB;
  v_id      UUID;
  v_req     UUID;
BEGIN
  SELECT s.user_id INTO v_uid FROM exam.problem_sources s LIMIT 1;
  IF v_uid IS NULL THEN
    RAISE NOTICE 'sql/118: 계정이 없어 실제 검증은 건너뛴다 (신규 환경)';
    RETURN;
  END IF;

  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object(
      'sub', v_uid::text, 'role', 'authenticated', 'email', 'verify-a@araeducation.co.kr')::text, true);
    INSERT INTO exam.problem_sources (source_type, title, user_id, school_name, year, grade, semester, exam_type)
    VALUES ('내신기출', 'sql118 검증용', v_uid, '검증중', '2026', '중2', '1학기', '중간')
    RETURNING id INTO v_src;
    INSERT INTO exam.passages (source_id, user_id, html) VALUES (v_src, v_uid, '<p>sql118 검증 지문</p>') RETURNING id INTO v_psg;
    INSERT INTO exam.problems (source_id, passage_id, user_id, number, question_type, stem_html)
    VALUES (v_src, v_psg, v_uid, 3, '객관식', '<p>sql118 검증 문항</p>') RETURNING id INTO v_problem;
    INSERT INTO exam.problems (source_id, user_id, number, question_type, stem_html)
    VALUES (v_src, v_uid, 4, '객관식', '<p>sql118 지문 없는 문항</p>') RETURNING id INTO v_bare;
    SELECT jsonb_build_object('problem', p.updated_at, 'source', s.updated_at, 'passage', ps.updated_at) INTO v_seen
      FROM exam.problems p JOIN exam.problem_sources s ON s.id = p.source_id JOIN exam.passages ps ON ps.id = p.passage_id
     WHERE p.id = v_problem;

    EXECUTE 'SET LOCAL ROLE authenticated';

    -- 본 판 그대로면 된다 · 안 실으면 대조를 건너뛴다 · 지문 없던 문항을 본 것(null)도 된다
    v_id := exam.report_problem('answer', '', v_problem, NULL, NULL, NULL, v_seen);
    IF v_id IS NULL THEN RAISE EXCEPTION 'sql/118: 본 판 그대로인데 신고가 안 됐다'; END IF;
    PERFORM exam.report_problem('answer', '', v_problem, NULL, NULL, NULL, NULL);
    PERFORM exam.report_problem('answer', '', v_bare, NULL, NULL, NULL,
      (SELECT jsonb_build_object('problem', updated_at, 'passage', NULL) FROM exam.problems WHERE id = v_bare));

    -- 문항·출처·지문 어느 판이든 다르면 거절
    BEGIN
      PERFORM exam.report_problem('answer', '', v_problem, NULL, NULL, NULL, v_seen || jsonb_build_object('problem', '2000-01-01T00:00:00Z'));
      RAISE EXCEPTION 'sql118_problem_passed';
    EXCEPTION WHEN serialization_failure THEN NULL;
    END;
    BEGIN
      PERFORM exam.report_problem('text', '', v_problem, NULL, NULL, NULL, v_seen || jsonb_build_object('source', '2000-01-01T00:00:00Z'));
      RAISE EXCEPTION 'sql118_source_passed';
    EXCEPTION WHEN serialization_failure THEN NULL;
    END;
    BEGIN
      PERFORM exam.report_problem('passage', '', v_problem, NULL, NULL, NULL, v_seen || jsonb_build_object('passage', '2000-01-01T00:00:00Z'));
      RAISE EXCEPTION 'sql118_passage_passed';
    EXCEPTION WHEN serialization_failure THEN NULL;
    END;
    -- 지문 없던 문항을 봤는데 지금은 지문이 있다
    BEGIN
      PERFORM exam.report_problem('answer', '', v_problem, NULL, NULL, NULL, v_seen || '{"passage": null}'::jsonb);
      RAISE EXCEPTION 'sql118_passage_null_passed';
    EXCEPTION WHEN serialization_failure THEN NULL;
    END;
    -- 실린 칸만 견준다 — 카드(문항·출처만)는 지문 판이 달라도 된다
    PERFORM exam.report_problem('answer', '', v_problem, NULL, NULL, NULL, v_seen - 'passage');

    -- 같은 요청 번호로 다시 보내면(응답을 잃고 다시 누름) 새로 저장하지 않고 처음 신고를 돌려준다 — 판이 그사이 달라졌어도
    v_req := gen_random_uuid();
    v_id := exam.report_problem('text', '오타', v_problem, NULL, NULL, NULL, v_seen, v_req);
    IF exam.report_problem('text', '오타', v_problem, NULL, NULL, NULL, v_seen || jsonb_build_object('problem', '2000-01-01T00:00:00Z'), v_req) IS DISTINCT FROM v_id
       OR (SELECT count(*) FROM exam.problem_reports WHERE request_id = v_req) <> 1 THEN
      RAISE EXCEPTION 'sql/118: 같은 요청 번호가 신고를 하나 더 만들었다';
    END IF;
    -- 창이 보낸 계정과 다르면 거절, 같으면 된다
    BEGIN
      PERFORM exam.report_problem('text', '', v_problem, NULL, NULL, NULL, NULL, gen_random_uuid(), gen_random_uuid());
      RAISE EXCEPTION 'sql118_other_user_passed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    PERFORM exam.report_problem('text', '', v_problem, NULL, NULL, NULL, NULL, gen_random_uuid(), v_uid);

    RAISE EXCEPTION 'sql118_rollback';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'sql118_rollback' THEN RAISE; END IF;
  END;

  IF current_user <> session_user THEN
    RAISE EXCEPTION 'sql/118: 검증 뒤 역할이 돌아오지 않았다 (%)', current_user;
  END IF;
  IF EXISTS (SELECT 1 FROM exam.problem_sources WHERE id = v_src) THEN
    RAISE EXCEPTION 'sql/118: 검증용 행이 되돌아가지 않았다';
  END IF;
  RAISE NOTICE 'sql/118 실제 검증 통과(검증용 행) — 본 판 그대로 · 안 실음 · 지문 없음(null) 신고됨, 문항·출처·지문 판이 다르면 거절, 실린 칸만 견줌, 같은 요청 번호는 한 건, 보낸 계정이 다르면 거절 (전부 되돌림)';
END
$verify$;
