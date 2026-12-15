-- =============================================
-- 142. 책 만들기를 걷는다 ① — 문제지 고치기에서 책 참조 걷기 · 작품 전문·개념 읽기는 원장만 (2026-12-16)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/142_books_out_of_paper_edit_reference_owner_read.sql
-- 적용 뒤: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/verify_problem_paper_edit.sql
-- 순서: **이 파일 → 앱 배포**(책 만들기를 걷은 판). 이 파일은 파괴적 문이 없다(표·행을 지우지 않는다). 표 지우기는 sql/143(나중).
-- =============================================
-- 배경 (원장님, 2026-12-16)
--   "문제 은행에서 책 만들기 아예 없애도 됨. 평가문제집 DB 도 이 컴퓨터 안에만 있어도 될 듯." — 책은 이제 맥의 자체교재
--   빌더로 만든다. 운영 exam.books · exam.book_chapters 는 0행이다. 작품 전문 · 개념(exam.reference_texts)은 "남기되, 나만
--   볼 수 있게 해줘" — 데이터는 그대로 두고 읽기를 원장으로 좁힌다.
--
-- 바뀌는 것
--   ① exam.paper_edit_access — 'in_book'(책에 담긴 문제지는 원장만) 가지를 걷는다. 이제 null · 'not_owner' 둘뿐이다.
--   ② exam.update_problem_paper — 'in_book' 거절 가지와 '그 문제지를 담은 책의 쪽 수 비우기'(UPDATE exam.books) 블록을 걷는다.
--      나머지는 sql/122 본문 글자 그대로다(카드 지키기 · 낙관적 잠금 · 지문 판 물려받기 · 감사 · 반영 대기).
--   ③ exam.problem_paper_edit_states — 응답의 'in_book' · 'workbook' 칸은 **키를 남기고 늘 false** 다. 배포 전에 열어 둔 탭
--      (책 만들기를 걷기 전 판)의 응답 검사(paper-edit-states.ts REQUIRED_FIELDS)가 두 칸을 불리언으로 **요구**해, 키를 빼면 옛 탭이
--      상태를 '조회 실패' 로 읽어 수정 단추를 잃고 OMR 문제지 인쇄를 막는다. 새 앱은 두 칸을 읽지 않는다(있으면 모양만 본다).
--      'workbook'(평가문제집 문항이 든 문제지 → 책 쪽 고치기 화면으로 열기)도 책 화면이 없어져 뜻이 없다 — 옛 탭이 true 를
--      받으면 없어진 /books 주소로 보내므로 false 로 굳힌다(운영에 평가문제집 문항이 든 문제지는 0장, 12-16 실측).
--      나머지는 sql/122 본문 글자 그대로다.
--   ④ exam.reference_texts 읽기 정책 — "Authenticated users can read reference_texts"(도메인 전원, sql/84) →
--      "Director can read reference_texts"(원장 JWT 이메일 리터럴, sql/84 쓰기 정책과 같은 꼴). 쓰기 셋은 sql/84 그대로다.
--      앱도 메뉴·화면·O,X·단답형의 작품 전문 고르기를 원장에게만 그린다 — 권위는 이 정책이다. 적재 스크립트는 postgres 직결이라
--      RLS 와 무관하다. 선생님이 쓰던 O,X·단답형은 결과를 저장하지 않아 reference_texts id 를 든 저장물이 없다(0행으로 조용히 빈다).
--
-- ⚠️ 이 파일이 세 함수의 **새 정식 정의**다 — paper_edit_access(sql/103 → 여기), update_problem_paper · problem_paper_edit_states
--    (sql/103 → sql/122 → 여기). sql/122 는 이 파일이 적용된 DB 에서 머리 가드로 멈춘다(다시 돌리면 책 참조가 되살아나, sql/143 이
--    표를 지운 뒤에는 고치기·상태 RPC 가 '표 없음' 으로 죽는다). 되돌리려면 **이 파일을 다시 돌린다**(멱등).
--    sql/103 은 이미 sql/122 가 적용된 DB 에서 멈춘다. reference_texts 읽기 정책의 정식 정의도 이제 여기다 — sql/84 는 이 파일이
--    적용된 DB 에서 머리 가드로 멈춘다(다시 돌리면 선생님 읽기가 다시 열린다).
-- ⚠️ 원장 이메일 리터럴 자리가 하나 는다 — src/lib/constants.ts ADMIN_EMAIL · sql/03 · 57 · 65 · 84 · 103 · 104 · 142.
--    owner-policy.test.ts · paper-edit-policy.test.ts 가 대조한다.
-- ⚠️ 운영 본문 드리프트 가드: 세 함수의 지금 운영 본문(prosrc, 공백 정규화 md5)이 **기준 본문**(sql/103·122 의 글자) 또는
--    **이 파일의 본문**(다시 돌리기)과 같아야 진행한다. 다르면 누군가 운영을 따로 고친 것이다 — 이 파일이 그 고침을 말없이
--    덮지 않게 통째로 멈춘다(그때는 pg_get_functiondef 와 파일을 견줘 보고 이 파일을 고친다).
-- 멱등: CREATE OR REPLACE · DROP POLICY IF EXISTS + CREATE. run-sql.js 는 파일 전체를 한 트랜잭션으로 보낸다 — 가드·검증이
--   실패하면 통째로 되돌아간다(정책 없는 창도, 반쯤 바뀐 함수도 남지 않는다).
-- ⛳️ 되돌릴 때(책 표가 아직 있을 때만 — sql/143 전): sql/122 머리 가드를 잠시 풀고 sql/122 · sql/103 의 paper_edit_access 를
--    다시 만들고, 읽기 정책은 sql/84 의 "Authenticated users can read reference_texts" 로 바꾼다(이 파일의 정책은 DROP).
--    책 쓰기 권한도 되살린다(0-a 가 거뒀다, 코덱스 4R): `GRANT INSERT, UPDATE ON exam.books, exam.book_chapters TO authenticated;`
--    (sql/76 의 GRANT 줄과 같다).
-- =============================================

DO $guard$
BEGIN
  IF to_regclass('exam.problem_papers') IS NULL OR to_regclass('exam.reference_texts') IS NULL
     OR to_regprocedure('exam.is_allowed_domain()') IS NULL OR to_regprocedure('exam.is_owner_email()') IS NULL THEN
    RAISE EXCEPTION 'exam.problem_papers · reference_texts · is_allowed_domain() · is_owner_email() 이 없다 (현재 DB: %) — 공유 프로젝트에서 실행할 것',
      current_database();
  END IF;
  -- sql/103 · 122 재실행과 줄을 세운다(같은 트랜잭션 잠금 — 트랜잭션 끝까지 잡힌다). 그 뒤 카탈로그를 **질의로** 읽는다
  PERFORM pg_advisory_xact_lock(hashtext('exam.problem_paper_edit_definitions'));
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'paper_omr_card_normalized' AND pronamespace = 'exam'::regnamespace) THEN
    RAISE EXCEPTION 'sql/122 를 먼저 적용하세요 (exam.paper_omr_card_normalized 가 없다)';
  END IF;
  IF to_regprocedure('exam.paper_edit_access(uuid,uuid)') IS NULL
     OR to_regprocedure('exam.update_problem_paper(uuid,timestamptz,text,jsonb,jsonb)') IS NULL
     OR to_regprocedure('exam.problem_paper_edit_states(uuid[])') IS NULL THEN
    RAISE EXCEPTION '문제지 고치기 함수 셋 중 없는 것이 있다 — sql/103 · 122 가 적용된 DB 인지 볼 것';
  END IF;
END
$guard$;

-- ---------------------------------------------
-- 0-a. 책 쓰기를 얼린다 — 고치기의 '책이면 원장만' 막힘을 걷는 이 트랜잭션에서 책 표가 비었는지 보고, 선생님·원장 계정의
--      책·장 쓰기 권한을 거둔다. 배포 전 열어 둔 책 화면이 그 사이 장을 더하면 선생님 문제지가 책에 묶인 채 풀리고
--      sql/143 의 '빈 표' 전제도 깨진다(코덱스 2R). 표를 잡아 센 뒤 권한을 거두므로 센 뒤 끼어들 수 없다. 표는 sql/143 이 지운다.
-- ---------------------------------------------
DO $freeze_books$
DECLARE
  v_n BIGINT;
BEGIN
  IF to_regclass('exam.books') IS NULL AND to_regclass('exam.book_chapters') IS NULL THEN
    RETURN; -- sql/143 뒤(다시 돌리기)
  END IF;
  SET LOCAL lock_timeout = '5s';
  EXECUTE 'LOCK TABLE exam.book_chapters, exam.books IN SHARE ROW EXCLUSIVE MODE';
  EXECUTE 'SELECT (SELECT count(*) FROM exam.books) + (SELECT count(*) FROM exam.book_chapters)' INTO v_n;
  IF v_n <> 0 THEN
    RAISE EXCEPTION '책·장이 %행 있다 — 책 만들기를 걷기 전에 원장님께 여쭐 것(12-16 실측 0행)', v_n;
  END IF;
  EXECUTE 'REVOKE INSERT, UPDATE ON exam.books, exam.book_chapters FROM authenticated';
  RAISE NOTICE 'sql/142: 책·장 0행 확인, 쓰기 권한 거둠';
END
$freeze_books$;

-- ---------------------------------------------
-- 0. 운영 본문 드리프트 가드 — 기준 본문(sql/103 · 122) 또는 이 파일의 본문(다시 돌리기)이 아니면 멈춘다
-- ---------------------------------------------
-- md5 는 prosrc($$ 사이 글자)의 공백 덩어리를 한 칸으로 줄이고 앞뒤를 걷은 것이다 — 줄바꿈·들여쓰기 차이만 너그럽게 본다.
-- 주석 한 글자라도 다르면 다르다고 본다(주석도 본문이라 운영에 무엇이 깔렸는지 정확히 알 수 있다). 기준 값은 sql/103 ·
-- sql/122 파일의 본문으로 셌다. 새 값은 아래 CREATE 의 본문이다 — 본문을 고치면 이 표의 새 값도 함께 고친다.
DO $drift$
DECLARE
  r      RECORD;
  v_md5  TEXT;
  v_bad  TEXT := '';
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('exam.paper_edit_access(uuid,uuid)',                          'e0f7a9d6d72ca2df43299b6b0ff5ae7a', '6b281f62fd10d38b6ce26eb4a64a447e'),
    ('exam.update_problem_paper(uuid,timestamptz,text,jsonb,jsonb)', '694d5dadccf6649da17e4b25668ab9a1', '1b6d9e4402746e7cab1c7232ab95a93b'),
    ('exam.problem_paper_edit_states(uuid[])',                     '9379a9ad2beb2c7d3830d923347338ec', '13f9049e1da3737c7bcad0cef80e3081')
  ) AS t(sig, base_md5, new_md5) LOOP
    SELECT md5(btrim(regexp_replace(p.prosrc, '[[:space:]]+', ' ', 'g'), ' ')) INTO v_md5
      FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig);
    IF v_md5 IS DISTINCT FROM r.base_md5 AND v_md5 IS DISTINCT FROM r.new_md5 THEN
      v_bad := v_bad || format(E'\n  %s — 운영 %s (기준 %s · 이 파일 %s)', r.sig, v_md5, r.base_md5, r.new_md5);
    END IF;
  END LOOP;
  IF v_bad <> '' THEN
    RAISE EXCEPTION '운영 함수 본문이 기준(sql/103 · 122)과도 이 파일과도 다르다 — 누군가 따로 고쳤다. pg_get_functiondef 와 파일을 견준 뒤 이 파일을 고칠 것:%', v_bad;
  END IF;
END
$drift$;

-- ---------------------------------------------
-- 1. 고칠 수 있는가(채점 여부 빼고) — 책 가지를 걷었다
-- ---------------------------------------------
-- 지금 사람이 이 문제지를 고칠 수 있는가(채점 여부 빼고) — null 이면 된다, 아니면 'not_owner'
-- 만든 선생님 + 원장(sql/103 원장님 결정 그대로). '책에 담긴 문제지는 원장만'(in_book) 가지는 책 만들기와 함께 걷었다(sql/142).
-- p_paper_id 는 이제 쓰지 않지만 시그니처를 지킨다(부르는 두 DEFINER 함수·권한이 그대로다).
-- ⚠️ DEFINER 함수 안에서만 부른다(브라우저 롤은 EXECUTE 가 없다 — sql/103 의 헬퍼 권한 그대로)
CREATE OR REPLACE FUNCTION exam.paper_edit_access(p_user_id UUID, p_paper_id UUID)
RETURNS TEXT LANGUAGE sql STABLE
SET search_path = exam, pg_temp
AS $$
  SELECT CASE
    WHEN exam.is_owner_email() THEN NULL
    WHEN auth.uid() IS NULL OR p_user_id IS DISTINCT FROM auth.uid() THEN 'not_owner'
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION exam.paper_edit_access(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION exam.paper_edit_access(uuid, uuid) TO service_role;

-- ---------------------------------------------
-- 2. 고치기 — sql/122 본문 그대로, 책 가지 둘(in_book 거절 · 책 쪽 수 비우기)만 걷었다
-- ---------------------------------------------
-- p_entries: 고친 뒤 차례대로 [{"item": <기존 항목 id>} | {"problem": <문항 id>}, …]
-- p_title · p_settings 가 null 이면 그대로 둔다. settings 는 columns · showSource · omrCard 를 받는다(omr · showScore 는 저장값 유지).
-- 거절은 SQLSTATE + HINT 토큰으로 가른다(앱 src/lib/problem-paper/paper-edit.ts 가 HINT 로 문구를 고른다):
--   42501 not_owner / 55000 graded · grade_check_failed / P0001 conflict / P0002 missing / 23514 내용 검사
CREATE OR REPLACE FUNCTION exam.update_problem_paper(
  p_paper_id          UUID,
  p_expect_updated_at TIMESTAMPTZ,
  p_title             TEXT,
  p_entries           JSONB,
  p_settings          JSONB DEFAULT NULL
) RETURNS JSONB
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = exam, pg_temp
AS $$
DECLARE
  v_uid          UUID := auth.uid();
  v_paper        exam.problem_papers%ROWTYPE;
  v_block        TEXT;
  v_title        TEXT;
  v_count        INT;
  v_item_ids     UUID[];
  v_new_ids      UUID[];
  v_keep         UUID[];
  v_fresh        UUID[];
  v_found        INT;
  v_broken       INT;
  v_old_settings JSONB;
  v_settings     JSONB;
  v_card         JSONB;
  v_objective    INT;
  v_bad          TEXT;
  v_before       JSONB;
  v_removed      JSONB;
  v_changed      JSONB;
  v_updated      TIMESTAMPTZ;
  v_check        RECORD;
BEGIN
  IF NOT exam.is_allowed_domain() OR v_uid IS NULL THEN
    RAISE EXCEPTION '허용되지 않은 계정입니다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_paper_id IS NULL THEN
    RAISE EXCEPTION '문제지를 찾지 못했어요' USING ERRCODE = 'P0002', HINT = 'missing';
  END IF;

  -- 문제지 행을 잠근 채 판정·쓰기를 한다(sql/103 그대로 FOR UPDATE — 책 장 INSERT 와 줄 세우던 까닭은 책과 함께 없어졌지만
  -- 잠금 세기는 바꾸지 않는다)
  SELECT * INTO v_paper FROM exam.problem_papers WHERE id = p_paper_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '문제지를 찾지 못했어요 — 지워졌을 수 있어요' USING ERRCODE = 'P0002', HINT = 'missing';
  END IF;

  v_block := exam.paper_edit_access(v_paper.user_id, v_paper.id);
  IF v_block = 'not_owner' THEN
    RAISE EXCEPTION '이 문제지를 만든 선생님과 원장님만 고칠 수 있어요' USING ERRCODE = '42501', HINT = 'not_owner';
  ELSIF v_block IS NOT NULL THEN
    RAISE EXCEPTION '고칠 수 없는 문제지예요' USING ERRCODE = '42501', HINT = v_block;
  END IF;

  -- 낙관적 잠금 — 앱은 문제지 행을 **항목보다 먼저** 읽어 그 updated_at 을 보낸다
  IF p_expect_updated_at IS NULL OR v_paper.updated_at IS DISTINCT FROM p_expect_updated_at THEN
    RAISE EXCEPTION '다른 곳에서 이 문제지가 바뀌었어요 — 저장된 것을 다시 불러와 주세요'
      USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;

  IF p_title IS NOT NULL AND btrim(p_title) = '' THEN
    RAISE EXCEPTION '문제지 제목이 필요합니다' USING ERRCODE = 'check_violation';
  END IF;
  v_title := COALESCE(btrim(p_title), v_paper.title);

  -- 항목 모양 — 캐스트보다 먼저 본다(22P02 대신 check_violation). CASE 는 차례대로 평가된다
  IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' THEN
    RAISE EXCEPTION '문항 목록이 올바르지 않습니다' USING ERRCODE = 'check_violation';
  END IF;
  v_count := jsonb_array_length(p_entries);
  IF v_count < 1 OR v_count > 200 THEN
    RAISE EXCEPTION '문항은 1~200개여야 합니다 (요청: %)', v_count USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_entries) AS e(v)
     WHERE CASE
             WHEN jsonb_typeof(e.v) <> 'object' THEN true
             WHEN (SELECT count(*) FROM jsonb_object_keys(e.v)) <> 1 THEN true
             WHEN NOT (e.v ? 'item' OR e.v ? 'problem') THEN true
             WHEN jsonb_typeof(COALESCE(e.v -> 'item', e.v -> 'problem')) <> 'string' THEN true
             WHEN COALESCE(e.v ->> 'item', e.v ->> 'problem')
                  !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN true
             ELSE false
           END
  ) THEN
    RAISE EXCEPTION '문항 목록 모양이 올바르지 않습니다' USING ERRCODE = 'check_violation';
  END IF;

  SELECT array_agg(CASE WHEN e.v ? 'item'    THEN (e.v ->> 'item')::uuid    END ORDER BY e.ord),
         array_agg(CASE WHEN e.v ? 'problem' THEN (e.v ->> 'problem')::uuid END ORDER BY e.ord)
    INTO v_item_ids, v_new_ids
    FROM jsonb_array_elements(p_entries) WITH ORDINALITY AS e(v, ord);
  v_keep  := array_remove(v_item_ids, NULL);
  v_fresh := array_remove(v_new_ids, NULL);

  IF cardinality(v_keep) <> (SELECT count(DISTINCT x) FROM unnest(v_keep) AS x) THEN
    RAISE EXCEPTION '같은 항목이 두 번 들어 있습니다' USING ERRCODE = 'check_violation';
  END IF;
  IF cardinality(v_fresh) <> (SELECT count(DISTINCT x) FROM unnest(v_fresh) AS x) THEN
    RAISE EXCEPTION '같은 문항이 두 번 들어 있습니다' USING ERRCODE = 'check_violation';
  END IF;

  -- 남기는 항목은 이 문제지 것이어야 한다(문제지 행 잠금 아래라 항목은 이 함수만 바꾼다)
  SELECT count(*) INTO v_found FROM exam.problem_paper_items
   WHERE paper_id = p_paper_id AND id = ANY (v_keep);
  IF v_found <> cardinality(v_keep) THEN
    RAISE EXCEPTION '이 문제지에 없는 항목이 있습니다' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM exam.problem_paper_items WHERE paper_id = p_paper_id AND order_index >= 10000) THEN
    RAISE EXCEPTION '문제지 항목 자리 번호가 올바르지 않습니다' USING ERRCODE = 'check_violation';
  END IF;

  -- 새 문항 — 검사 전에 잠근다(create 와 같은 까닭). id 차례로 잠가 교착을 피한다
  IF cardinality(v_fresh) > 0 THEN
    PERFORM 1 FROM exam.problems WHERE id = ANY (v_fresh) ORDER BY id FOR UPDATE;
    SELECT count(*) INTO v_found FROM exam.problems WHERE id = ANY (v_fresh);
    IF v_found <> cardinality(v_fresh) THEN
      RAISE EXCEPTION '존재하지 않는 문항이 있습니다 (%/%)', v_found, cardinality(v_fresh)
        USING ERRCODE = 'foreign_key_violation';
    END IF;
    -- 남긴 항목과 같은 문항을 또 담을 수 없다(빠지는 항목과 같은 문항을 새로 담는 것은 된다 — 그 문항만 새로 굳힌다)
    IF EXISTS (SELECT 1 FROM exam.problem_paper_items
                WHERE paper_id = p_paper_id AND id = ANY (v_keep) AND problem_id = ANY (v_fresh)) THEN
      RAISE EXCEPTION '같은 문항이 두 번 들어 있습니다' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- 지문 연속성 — 남긴 것은 **스냅샷의 지문 id**(인쇄가 묶는 기준), 새 것은 지금 원본 passage_id
  SELECT count(*) INTO v_broken FROM (
    SELECT passage_key FROM (
      SELECT r.passage_key, r.ord - ROW_NUMBER() OVER (PARTITION BY r.passage_key ORDER BY r.ord) AS island
        FROM exam.paper_entry_rows(p_paper_id, v_item_ids, v_new_ids) r
       WHERE r.passage_key IS NOT NULL
    ) t GROUP BY passage_key HAVING count(DISTINCT island) > 1
  ) x;
  IF v_broken > 0 THEN
    RAISE EXCEPTION '같은 지문의 문항이 떨어져 있습니다 (지문 %개)', v_broken USING ERRCODE = 'check_violation';
  END IF;

  -- 설정 — omr · showScore 는 저장값 그대로
  v_old_settings := exam.paper_settings_normalized(v_paper.settings);
  v_settings := CASE WHEN p_settings IS NULL THEN v_old_settings ELSE exam.paper_settings_normalized(p_settings) END
                || jsonb_build_object('omr', v_old_settings -> 'omr', 'showScore', v_old_settings -> 'showScore');
  -- sql/122: OMR 카드 — **모양이 맞는 카드가 오면 그 값, 아니면 저장값**. 배포 전에 열어 둔 탭은 columns · showSource 만
  --   보내므로 '없음' 을 '지우기' 로 읽으면 카드가 말없이 사라진다. 카드는 OMR 문제지에만 남는다(omr 은 저장값 그대로).
  v_card := CASE WHEN p_settings IS NULL THEN NULL ELSE exam.paper_omr_card_normalized(p_settings -> 'omrCard') END;
  v_settings := v_settings - 'omrCard';
  IF (v_settings ->> 'omr')::boolean THEN
    v_card := COALESCE(v_card, v_old_settings -> 'omrCard');
    IF v_card IS NOT NULL THEN
      v_settings := v_settings || jsonb_build_object('omrCard', v_card);
    END IF;
  END IF;

  IF (v_settings ->> 'omr')::boolean THEN
    SELECT count(*) FILTER (WHERE r.question_type = '객관식'),
           string_agg(r.ord::text || '번', ', ' ORDER BY r.ord) FILTER (
             WHERE r.question_type = '객관식'
               AND NOT exam.omr_choice_answer_ok(
                 r.answer,
                 CASE WHEN jsonb_typeof(r.choices) = 'array' THEN jsonb_array_length(r.choices) ELSE 0 END))
      INTO v_objective, v_bad
      FROM exam.paper_entry_rows(p_paper_id, v_item_ids, v_new_ids) r;
    IF v_bad IS NOT NULL THEN
      RAISE EXCEPTION 'OMR 로 채점할 수 없는 정답이 있어요 (%) — 객관식 정답은 ①~⑤ 번호여야 해요', v_bad
        USING ERRCODE = 'check_violation';
    END IF;
    IF v_objective = 0 THEN
      RAISE EXCEPTION '객관식 문항이 없어 OMR 로 채점할 수 없어요' USING ERRCODE = 'check_violation';
    END IF;

    -- 채점 여부 — OMR 저장과 같은 잠금을 잡은 채 판정한다(이 트랜잭션이 끝날 때까지 채점이 끼어들지 못한다)
    v_block := exam.paper_grade_block(p_paper_id, true);
    IF v_block = 'graded' THEN
      RAISE EXCEPTION '이미 OMR 로 채점한 시험이라 고칠 수 없어요' USING ERRCODE = '55000', HINT = 'graded';
    ELSIF v_block IS NOT NULL THEN
      RAISE EXCEPTION '채점했는지 확인하지 못해 지금은 고칠 수 없어요 — 잠시 뒤 다시 해 주세요'
        USING ERRCODE = '55000', HINT = 'grade_check_failed';
    END IF;
  END IF;

  -- ── 여기부터 쓰기 ──
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', i.id, 'problem_id', i.problem_id, 'order_index', i.order_index)
                            ORDER BY i.order_index), '[]'::jsonb),
         COALESCE(jsonb_agg(to_jsonb(i) ORDER BY i.order_index) FILTER (WHERE NOT (i.id = ANY (v_keep))), '[]'::jsonb)
    INTO v_before, v_removed
    FROM exam.problem_paper_items i WHERE i.paper_id = p_paper_id;

  DELETE FROM exam.problem_paper_items WHERE paper_id = p_paper_id AND NOT (id = ANY (v_keep));

  -- 두 단계 재배치 — (paper_id, order_index) 유니크가 지연 불가라 행마다 검사된다. 음수는 CHECK 가 막아 위쪽 대역을 쓴다
  UPDATE exam.problem_paper_items SET order_index = order_index + 10000 WHERE paper_id = p_paper_id;
  UPDATE exam.problem_paper_items i SET order_index = (u.ord - 1)::int
    FROM unnest(v_item_ids) WITH ORDINALITY AS u(item_id, ord)
   WHERE u.item_id IS NOT NULL AND i.id = u.item_id AND i.paper_id = p_paper_id;

  -- 같은 지문의 남긴 항목이 있으면 그 지문 판을 물려받는다 — 지금 원본과 다른 자리는 번호로 알린다
  SELECT COALESCE(jsonb_agg(u.ord ORDER BY u.ord), '[]'::jsonb) INTO v_changed
    FROM unnest(v_new_ids) WITH ORDINALITY AS u(problem_id, ord)
    JOIN exam.problems p        ON p.id = u.problem_id
    JOIN exam.problem_sources s ON s.id = p.source_id
    JOIN exam.passages ps       ON ps.id = p.passage_id
    JOIN LATERAL (
      SELECT k.snapshot -> 'passage' AS passage
        FROM exam.problem_paper_items k
       WHERE k.paper_id = p_paper_id AND k.snapshot -> 'passage' ->> 'id' = p.passage_id::text
       ORDER BY k.order_index LIMIT 1
    ) g ON true
   WHERE g.passage IS DISTINCT FROM exam.paper_item_snapshot(p, ps, s) -> 'passage';

  INSERT INTO exam.problem_paper_items (paper_id, order_index, problem_id, passage_id, snapshot)
  SELECT p_paper_id, (u.ord - 1)::int, p.id, p.passage_id,
         CASE WHEN g.passage IS NOT NULL
              THEN jsonb_set(exam.paper_item_snapshot(p, ps, s), '{passage}', g.passage)
              ELSE exam.paper_item_snapshot(p, ps, s) END
    FROM unnest(v_new_ids) WITH ORDINALITY AS u(problem_id, ord)
    JOIN exam.problems p        ON p.id = u.problem_id
    JOIN exam.problem_sources s ON s.id = p.source_id
    LEFT JOIN exam.passages ps  ON ps.id = p.passage_id
    LEFT JOIN LATERAL (
      SELECT k.snapshot -> 'passage' AS passage
        FROM exam.problem_paper_items k
       WHERE k.paper_id = p_paper_id AND k.snapshot -> 'passage' ->> 'id' = p.passage_id::text
       ORDER BY k.order_index LIMIT 1
    ) g ON p.passage_id IS NOT NULL;

  SELECT count(*) AS n, min(order_index) AS lo, max(order_index) AS hi INTO v_check
    FROM exam.problem_paper_items WHERE paper_id = p_paper_id;
  IF v_check.n <> v_count OR v_check.lo <> 0 OR v_check.hi <> v_count - 1 THEN
    RAISE EXCEPTION '문제지 항목 재배치가 어긋났다 (개수 %/%, 자리 %~%)', v_check.n, v_count, v_check.lo, v_check.hi;
  END IF;

  -- 문제지 행은 **반드시 한 번** 고친다 — 순서만 바꿔도 updated_at(버전)이 올라야 다른 탭이 충돌로 잡힌다
  UPDATE exam.problem_papers SET
    title           = v_title,
    settings        = v_settings,
    total_questions = v_count,
    -- 출처 줄은 **스냅샷**에서 — 원본이 지워진 항목도 남고, 남긴 항목의 출처가 그 뒤 고쳐져도 인쇄되는 값과 같다
    source_labels   = COALESCE(ARRAY(
                        SELECT DISTINCT exam.paper_source_label(i.snapshot -> 'source')
                          FROM exam.problem_paper_items i
                         WHERE i.paper_id = p_paper_id
                         ORDER BY 1), '{}')
  WHERE id = p_paper_id
  RETURNING updated_at INTO v_updated;

  -- 항목 바꾸기 감사 — 뺀 항목의 스냅샷은 여기에만 남는다
  INSERT INTO exam.audit_log (table_name, record_id, action, actor_id, actor_email, old_data, new_data)
  VALUES (
    'problem_paper_items', p_paper_id, 'UPDATE', v_uid,
    (SELECT email FROM auth.users WHERE id = v_uid),
    jsonb_build_object('order', v_before, 'removed', v_removed),
    jsonb_build_object('order', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', i.id, 'problem_id', i.problem_id, 'order_index', i.order_index)
                                ORDER BY i.order_index), '[]'::jsonb)
        FROM exam.problem_paper_items i WHERE i.paper_id = p_paper_id))
  );

  -- OMR — 성적 시스템 정답표가 새것으로 바뀔 때까지 표시를 남긴다(발신 라우트가 지운다)
  IF (v_settings ->> 'omr')::boolean THEN
    INSERT INTO exam.problem_paper_sync_pending (paper_id, edited_at) VALUES (p_paper_id, v_updated)
    ON CONFLICT (paper_id) DO UPDATE SET edited_at = EXCLUDED.edited_at;
  END IF;

  RETURN jsonb_build_object(
    'updated_at',      v_updated,
    'total_questions', v_count,
    'passage_changed', v_changed
  );
END;
$$;

REVOKE ALL ON FUNCTION exam.update_problem_paper(UUID, TIMESTAMPTZ, TEXT, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.update_problem_paper(UUID, TIMESTAMPTZ, TEXT, JSONB, JSONB) TO authenticated, service_role;

-- ---------------------------------------------
-- 3. 고치기 상태 — sql/122 ⑤ 본문 그대로, 'in_book' · 'workbook' 칸은 키를 남기고 늘 false
-- ---------------------------------------------
-- frozen(반영 대기인 채 채점됨) · 받은 판으로 남은 표시 거두기 · 카드 시험 확인 · paper_revision 은 sql/122 머리말 ⑤ 그대로다.
-- 'in_book' · 'workbook' 은 배포 전에 열어 둔 탭의 응답 검사가 불리언으로 요구해 키를 지킨다(이 파일 머리말 ③). 새 앱은 안 읽는다.
CREATE OR REPLACE FUNCTION exam.problem_paper_edit_states(p_paper_ids UUID[])
RETURNS JSONB
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = exam, pg_temp
AS $$
DECLARE
  r         RECORD;
  v_reason  TEXT;
  v_omr     BOOLEAN;
  v_pending BOOLEAN;
  v_frozen  BOOLEAN;
  v_edited  TIMESTAMPTZ;
  v_taken   TIMESTAMPTZ;
  v_card    UUID;
  v_tpl     UUID;
  v_paper_at TIMESTAMPTZ;
  v_rev     TIMESTAMPTZ;
  v_file    TEXT;
  v_unverified BOOLEAN;
  v_owner   UUID;
  v_norm    JSONB;
  v_access  TEXT;
  v_last    TIMESTAMPTZ;
  v_grade   TEXT;
  v_out     JSONB := '{}'::jsonb;
BEGIN
  IF NOT exam.is_allowed_domain() OR auth.uid() IS NULL THEN
    RAISE EXCEPTION '허용되지 않은 계정입니다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF COALESCE(cardinality(p_paper_ids), 0) > 200 THEN
    RAISE EXCEPTION '한 번에 200장까지 물을 수 있어요' USING ERRCODE = 'check_violation';
  END IF;

  -- id 차례로 돈다 — 겹친 두 상태 요청이 표시 행을 서로 다른 차례로 잠가 교착하지 않게(코덱스 85R).
  FOR r IN SELECT p.id FROM exam.problem_papers p WHERE p.id = ANY (p_paper_ids) ORDER BY p.id LOOP
    -- ⚠️ 표시를 **먼저** 읽고 설정은 그 뒤에 다시 읽는다(코덱스 36R). 고리 질의가 잡은 설정은 표시보다 옛것일 수 있다 —
    --    카드 없는 설정을 잡은 뒤 다른 탭이 30칸 카드로 바꿔 새 표시를 쓰면, 옛 설정으로 양식 대조를 건너뛰고 새 표시를
    --    거뒀다. 이 차례면 설정은 늘 그 표시를 쓴 고치기 이상으로 새것이고, 더 새 고치기면 표시도 바뀌어 아래 지우기가
    --    '정확히 이 표시' 조건에서 아무것도 안 지운다.
    SELECT s.edited_at INTO v_edited FROM exam.problem_paper_sync_pending s WHERE s.paper_id = r.id;
    v_pending := v_edited IS NOT NULL;
    v_unverified := false;
    v_paper_at := NULL;
    v_file := NULL;
    SELECT p.user_id, exam.paper_settings_normalized(p.settings), p.updated_at INTO v_owner, v_norm, v_rev
      FROM exam.problem_papers p WHERE p.id = r.id;
    CONTINUE WHEN NOT FOUND;  -- 그사이 지워졌다
    v_omr := COALESCE((v_norm ->> 'omr')::boolean, false);
    v_access := exam.paper_edit_access(v_owner, r.id);
    -- ⚠️ 채점 여부를 받은 판보다 **먼저** 읽는다(코덱스 25R). 판을 먼저 읽으면 '판 N 이 아직 안 닿음' 을 본 뒤 N 이 닿고
    --    채점이 시작된 것을 '반영 대기인 채 채점됨' 으로 읽는다. 이 차례면 채점을 본 뒤에 읽은 판이 그 채점 앞의 등록까지
    --    담는다. 채점 여부는 반영 대기가 남은 OMR 문제지와 고칠 수 있는 OMR 문제지만 묻는다(200장 목록에서 문제지마다
    --    성적 쪽을 부르지 않게).
    v_card := CASE WHEN v_omr THEN (v_norm #>> '{omrCard,id}')::uuid END;
    v_grade := NULL;
    IF v_omr AND (v_pending OR v_access IS NULL OR v_card IS NOT NULL) THEN
      v_grade := exam.paper_grade_block(r.id, false);
    END IF;
    -- ⚠️ 성적 시스템이 이미 그 판(이상)의 정답표·카드를 받았으면 표시는 남은 찌꺼기다 — 지운다(코덱스 24R).
    --    발신 라우트는 등록에 성공한 뒤 따로 표시를 지우는데, 그 지우기만 실패하면 표시가 남아 보기 화면이 인쇄를 막는다.
    --    받은 판은 관리자센터 계약 함수(mig639 problem_paper_exam_revision — 정답표를 바꿀 때만 오른다)에 묻고,
    --    못 물으면(예외·없음) 표시를 그대로 둔다(예전 동작). 지우기는 `edited_at <= 받은 판` 조건이라 그사이 또 고친 표시는 남는다.
    --    ⚠️ 카드를 고른 문제지는 시험에 **붙은 양식이 그 카드일 때만** 거둔다(mig639 problem_paper_exam_template, 코덱스 35R) —
    --    배포 전 인테이크 라우트가 카드를 무시하고 판만 올리면, 판만 보고 거둬 30칸 카드로 인쇄한 시험이 90A 로 채점됐다.
    --    카드 없는 옛 문제지는 판만 본다(예전 그대로).
    --    받은 판과 붙은 양식은 **한 질의**로 읽는다(둘 다 STABLE — 같은 스냅샷, 코덱스 36R). 따로 읽으면 그 사이 닿은 등록이
    --    한쪽에만 섞인다. 지우기는 **방금 본 그 표시만**(edited_at = v_edited) — 그사이 또 고쳐 바뀐 표시는 남는다.
    IF v_pending THEN
      -- 카드 없는 문제지는 **판만** 묻는다(코덱스 37R) — 함께 물으면 양식 계약 함수가 실패할 때 공용 예외 처리가 멀쩡한
      --   받은 판까지 버려, 옛 90A 문제지의 표시가 남아 인쇄를 막았다. 카드 문제지는 둘을 한 질의(같은 스냅샷)로 그대로 묻는다
      BEGIN
        IF v_card IS NULL THEN
          v_taken := public.problem_paper_exam_revision(r.id);
        ELSE
          SELECT public.problem_paper_exam_revision(r.id), public.problem_paper_exam_template(r.id)
            INTO v_taken, v_tpl;
          IF v_tpl IS DISTINCT FROM v_card THEN
            v_taken := NULL;
          END IF;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        v_taken := NULL;
      END;
      IF v_taken IS NOT NULL AND v_taken >= v_edited THEN
        DELETE FROM exam.problem_paper_sync_pending s WHERE s.paper_id = r.id AND s.edited_at = v_edited;
        v_pending := EXISTS (SELECT 1 FROM exam.problem_paper_sync_pending s WHERE s.paper_id = r.id);
      END IF;
    END IF;
    -- ⚠️ 카드를 고른 OMR 문제지는 표시가 없어도 받는 시험을 본다(코덱스 60R) — 등록이 닿아 표시가 지워진 뒤 관리자센터가
    --    채점 전 시험을 지우거나 다른 양식을 붙이면 문제지 판도 카드도 그대로라, 스캔을 받을 시험 없이 인쇄·'카드 PDF' 가 통과했다.
    --    시험이 없거나(받은 판 NULL), 받은 판이 **지금 문제지 판보다 옛것**이거나(코덱스 61R — 늦게 닿은 옛 등록이 지운 시험을
    --    옛 정답표로 다시 만든 경우), 붙은 양식이 그 카드가 아니면 반영 대기로 알린다 — '다시 보내 주세요'.
    --    문제지 판과 받은 판·양식은 한 질의(같은 스냅샷)로 읽는다. 못 물으면(예외) 인쇄는 막지 않되 card_unverified 로
    --    알려 '카드 PDF' 는 거절하게 한다(코덱스 61R). 카드 없는 문제지는 예전 그대로다.
    --    같은 SELECT 에서 그 카드의 PDF 주소(양식이 있고 칸 수가 굳힌 값과 같고 스캔에 쓸 수 있고 **https 주소**일 때만 — 65R,
    --    대문자 호스트·포트·경로 없음은 앱처럼 받는다(66R), 앱은 더 엄격하게 다시 거른다)와 문제지 판도 돌려준다 —
    --    '카드 PDF' 는 열기 직전 이 물음 하나로 받는 시험 · 주소 · 판을 함께 확인하고 이 주소를 연다(코덱스 63R — 브라우저에서
    --    따로 읽으면 어느 차례로 읽어도 마지막 읽기 뒤에 바뀐 쪽이 남았다)
    IF v_omr AND v_card IS NOT NULL AND NOT v_pending THEN
      BEGIN
        SELECT p.updated_at, public.problem_paper_exam_revision(r.id), public.problem_paper_exam_template(r.id),
               (SELECT t.file_url FROM public.omr_templates t
                 WHERE t.id = v_card
                   AND t.layout -> 'answer_grid' -> 'questions' = v_norm -> 'omrCard' -> 'perSheet'
                   AND public.problem_paper_omr_layout_usable(t.layout) IS TRUE
                   AND t.file_url ~ '^https://[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+[.]?(:[0-9]{1,5})?([/?#][^[:space:][:cntrl:]\\]*)?$')
          INTO v_paper_at, v_taken, v_tpl, v_file FROM exam.problem_papers p WHERE p.id = r.id;
        -- 그사이 지워졌으면 답에서 뺀다(코덱스 79R) — 남기면 옛 판의 pending 을 돌려줘 앱이 '지워짐' 을 모른다
        CONTINUE WHEN NOT FOUND;
        v_pending := v_taken IS NULL OR v_taken < v_paper_at OR v_tpl IS DISTINCT FROM v_card;
      EXCEPTION WHEN OTHERS THEN
        v_unverified := true;
        v_paper_at := NULL;
        v_file := NULL;
      END;
    END IF;
    -- 답에 싣기 바로 앞에 문제지 판을 한 번 더 읽는다(코덱스 80·81R) — 반영 대기 표시가 남은 갈래는 위 카드 시험 읽기를
    -- 건너뛰어, 첫 읽기 뒤에 지워지거나 고쳐진 문제지의 옛 판을 돌려줘 앱이 '지워짐'·'바뀜' 을 몰랐다. 이 문장은 새 스냅샷이라
    -- 그사이 지운 것(답에서 뺀다)과 고친 판(paper_revision 으로 알린다)을 본다
    SELECT p.updated_at INTO v_last FROM exam.problem_papers p WHERE p.id = r.id;
    CONTINUE WHEN NOT FOUND;
    v_reason := v_access;
    IF v_reason IS NULL AND v_omr THEN
      v_reason := v_grade;
    END IF;
    -- 반영 대기가 남았으면 보기 화면은 채점 여부와 상관없이 인쇄를 막는다 — frozen 은 안내 글만 가른다(코덱스 25R)
    v_frozen := v_omr AND v_pending AND v_grade IS NOT DISTINCT FROM 'graded';
    v_out := v_out || jsonb_build_object(r.id::text, jsonb_build_object(
      'reason',  v_reason,
      -- 배포 전에 열어 둔 탭 호환 — 책 만들기가 없어져 늘 false(sql/142)
      'in_book', false,
      'pending', v_pending,
      'card_unverified', v_unverified,
      'card_file_url', CASE WHEN v_pending THEN NULL ELSE v_file END,
      'revision', CASE WHEN v_pending THEN NULL ELSE v_paper_at END,
      -- 문제지 판은 반영 대기·카드 PDF 와 상관없이 늘 싣는다(코덱스 78R) — 반영 대기인 판 B 를 본 물음도 판 감시에 B 를
      -- 알려야, 판 A 를 연 화면이 직접 판 조회가 멈춘 사이 A 의 답지를 인쇄하지 않는다. 판은 오르기만 해 나중 읽기가 더 새것이다
      'paper_revision', GREATEST(v_rev, v_paper_at, v_last),
      'frozen',  v_frozen,
      -- 옛 탭 호환 — true 면 옛 탭이 없어진 책 쪽 고치기 주소로 보낸다(sql/142)
      'workbook', false
    ));
  END LOOP;
  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION exam.problem_paper_edit_states(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.problem_paper_edit_states(UUID[]) TO authenticated, service_role;

-- ---------------------------------------------
-- 4. 작품 전문 · 개념 읽기는 원장만 — 쓰기 셋(sql/84)과 같은 원장 리터럴, sql/65 의 (select …) 꼴
-- ---------------------------------------------
DROP POLICY IF EXISTS "Authenticated users can read reference_texts" ON exam.reference_texts;
-- sql/30 의 옛 FOR ALL 정책 — 누가 30 을 다시 돌렸으면 선생님 읽기가 되살아나 있다. 여기서 걷는다(코덱스 1R)
DROP POLICY IF EXISTS "Authenticated users can manage reference_texts" ON exam.reference_texts;
DROP POLICY IF EXISTS "Director can read reference_texts" ON exam.reference_texts;
-- ⚠️ 리터럴은 src/lib/constants.ts ADMIN_EMAIL 과 같아야 한다(owner-policy.test.ts 가 대조한다)
CREATE POLICY "Director can read reference_texts" ON exam.reference_texts
  FOR SELECT
  USING (
    (select auth.role()) = 'authenticated' AND (select exam.is_allowed_domain())
    AND (select auth.jwt() ->> 'email') = 'ara0723@araeducation.co.kr'
  );

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------
-- 검증 ① 함수 — 책 참조 없음 · 보안·search_path·권한 그대로 · 응답 키 모양
-- ---------------------------------------------
DO $verify_shape$
DECLARE
  r     RECORD;
  v_n   INT;
BEGIN
  FOR r IN SELECT p.oid, p.proname, p.prosrc, p.prosecdef, p.proconfig, p.provolatile
             FROM pg_proc p
            WHERE p.oid IN (to_regprocedure('exam.paper_edit_access(uuid,uuid)'),
                            to_regprocedure('exam.update_problem_paper(uuid,timestamptz,text,jsonb,jsonb)'),
                            to_regprocedure('exam.problem_paper_edit_states(uuid[])')) LOOP
    IF position('exam.book' IN r.prosrc) > 0 OR r.prosrc ~ '\mbook_chapters\M' THEN
      RAISE EXCEPTION 'sql/142: % 에 책 참조가 남았다', r.proname;
    END IF;
    IF r.proconfig IS DISTINCT FROM ARRAY['search_path=exam, pg_temp'] THEN
      RAISE EXCEPTION 'sql/142: % 의 search_path 가 바뀌었다: %', r.proname, r.proconfig;
    END IF;
    IF r.prosecdef IS DISTINCT FROM (r.proname <> 'paper_edit_access') THEN
      RAISE EXCEPTION 'sql/142: % 의 SECURITY DEFINER 가 바뀌었다 (%)', r.proname, r.prosecdef;
    END IF;
    IF r.provolatile IS DISTINCT FROM (CASE r.proname WHEN 'paper_edit_access' THEN 's' ELSE 'v' END)::"char" THEN
      RAISE EXCEPTION 'sql/142: % 의 변동성이 바뀌었다 (%)', r.proname, r.provolatile;
    END IF;
  END LOOP;

  -- 'in_book' 가지가 HINT 로도 남지 않았다 · 상태 응답은 두 키를 false 로 지킨다
  IF position('in_book' IN pg_get_functiondef('exam.update_problem_paper(uuid,timestamptz,text,jsonb,jsonb)'::regprocedure)) > 0
     OR position('in_book' IN pg_get_functiondef('exam.paper_edit_access(uuid,uuid)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'sql/142: 고치기·권한 판정에 in_book 이 남았다';
  END IF;
  SELECT count(*) INTO v_n FROM regexp_matches(
    pg_get_functiondef('exam.problem_paper_edit_states(uuid[])'::regprocedure), '''(in_book|workbook)'', false', 'g');
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'sql/142: 상태 응답의 in_book · workbook 키가 false 로 남지 않았다 (%건)', v_n;
  END IF;

  -- 권한 — 브라우저는 고치기·상태만 부른다, 판정 헬퍼는 못 부른다
  IF NOT has_function_privilege('authenticated', 'exam.update_problem_paper(uuid,timestamptz,text,jsonb,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'exam.problem_paper_edit_states(uuid[])', 'EXECUTE')
     OR has_function_privilege('anon', 'exam.update_problem_paper(uuid,timestamptz,text,jsonb,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'exam.problem_paper_edit_states(uuid[])', 'EXECUTE')
     OR has_function_privilege('authenticated', 'exam.paper_edit_access(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'exam.paper_edit_access(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'sql/142: 문제지 고치기 함수 권한이 sql/103 · 122 와 다르다';
  END IF;
END
$verify_shape$;

-- ---------------------------------------------
-- 검증 ② 실제로 불러 본다 — 응답 키 모양 · 작성자 고치기 · 다른 선생님 not_owner · 원장 (하위 트랜잭션째 되돌림)
-- ---------------------------------------------
-- 운영 문항을 쓰지 않는다 — 검증용 출처·문항·문제지를 이 블록 안에서 만든다(sql/122 검증과 같은 방법). 빌리는 것은 실제 계정
-- id 하나뿐이다(출처 user_id 가 auth.users 를 참조한다). OMR 이 아닌 문제지라 성적 시스템 계약 함수를 부르지 않는다.
DO $verify_call$
DECLARE
  v_uid    UUID;
  v_src    UUID;
  v_os     UUID[];
  v_paper  UUID;
  v_exp    TIMESTAMPTZ;
  v_ids    UUID[];
  v_json   JSONB;
  v_row    JSONB;
  v_keys   TEXT;
  v_hint   TEXT;
  v_state  TEXT;
  v_teacher TEXT;
BEGIN
  SELECT s.user_id INTO v_uid FROM exam.problem_sources s WHERE s.user_id IS NOT NULL LIMIT 1;
  IF v_uid IS NULL THEN
    RAISE NOTICE 'sql/142: 계정이 없어 호출 검증은 건너뛴다 (신규 환경)';
    RETURN;
  END IF;
  v_teacher := json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'verify-a@araeducation.co.kr')::text;

  BEGIN
    PERFORM set_config('request.jwt.claims', v_teacher, true);
    INSERT INTO exam.problem_sources (source_type, title, user_id, school_name, year, grade, semester, exam_type)
    VALUES ('내신기출', 'sql142 검증용', v_uid, '검증중', '2026', '중2', '1학기', '중간')
    RETURNING id INTO v_src;
    WITH ins AS (
      INSERT INTO exam.problems (source_id, user_id, number, question_type, stem_html, answer)
      VALUES (v_src, v_uid, 1, '객관식', '<p>sql142 검증 문항 1</p>', '1'),
             (v_src, v_uid, 2, '객관식', '<p>sql142 검증 문항 2</p>', '3')
      RETURNING id, number
    )
    SELECT array_agg(id ORDER BY number) INTO v_os FROM ins;

    EXECUTE 'SET LOCAL ROLE authenticated';
    v_paper := exam.create_problem_paper('검증용 임시 문제지 sql142', v_os, '{"omr":false}'::jsonb);

    -- 작성자 — 응답 키 모양(옛 탭이 요구하는 in_book · workbook 포함), 고칠 수 있음
    v_json := exam.problem_paper_edit_states(ARRAY[v_paper]);
    v_row := v_json -> v_paper::text;
    SELECT string_agg(k, ',' ORDER BY k) INTO v_keys FROM jsonb_object_keys(v_row) AS k;
    IF v_keys IS DISTINCT FROM 'card_file_url,card_unverified,frozen,in_book,paper_revision,pending,reason,revision,workbook' THEN
      RAISE EXCEPTION '② 상태 응답 키가 다르다: %', v_keys;
    END IF;
    IF v_row -> 'reason' IS DISTINCT FROM 'null'::jsonb OR v_row -> 'in_book' IS DISTINCT FROM 'false'::jsonb
       OR v_row -> 'workbook' IS DISTINCT FROM 'false'::jsonb OR v_row -> 'pending' IS DISTINCT FROM 'false'::jsonb
       OR v_row -> 'frozen' IS DISTINCT FROM 'false'::jsonb OR jsonb_typeof(v_row -> 'paper_revision') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION '② 작성자 상태가 이상하다: %', v_row;
    END IF;

    -- 평가문제집 스냅샷이 든 문제지여도 workbook 은 false(옛 탭을 없어진 책 주소로 보내지 않는다)
    EXECUTE 'RESET ROLE';
    UPDATE exam.problem_paper_items SET snapshot = jsonb_set(snapshot, '{source,source_type}', '"평가문제집"')
     WHERE paper_id = v_paper;
    EXECUTE 'SET LOCAL ROLE authenticated';
    IF exam.problem_paper_edit_states(ARRAY[v_paper]) -> v_paper::text -> 'workbook' IS DISTINCT FROM 'false'::jsonb THEN
      RAISE EXCEPTION '② 평가문제집 스냅샷 문제지의 workbook 이 false 가 아니다';
    END IF;

    -- 작성자 고치기 — 순서 바꾸기가 된다
    SELECT updated_at INTO v_exp FROM exam.problem_papers WHERE id = v_paper;
    SELECT array_agg(id ORDER BY order_index) INTO v_ids FROM exam.problem_paper_items WHERE paper_id = v_paper;
    PERFORM exam.update_problem_paper(v_paper, v_exp, NULL,
      jsonb_build_array(jsonb_build_object('item', v_ids[2]), jsonb_build_object('item', v_ids[1])), NULL);
    IF (SELECT array_agg(id ORDER BY order_index) FROM exam.problem_paper_items WHERE paper_id = v_paper)
       IS DISTINCT FROM ARRAY[v_ids[2], v_ids[1]] THEN
      RAISE EXCEPTION '② 작성자 순서 바꾸기가 안 됐다';
    END IF;
    SELECT updated_at INTO v_exp FROM exam.problem_papers WHERE id = v_paper;

    -- 다른 선생님 — 상태 not_owner(in_book 은 false), 고치기는 42501 not_owner
    PERFORM set_config('request.jwt.claims', json_build_object(
      'sub', gen_random_uuid()::text, 'role', 'authenticated', 'email', 'verify-b@araeducation.co.kr')::text, true);
    v_row := exam.problem_paper_edit_states(ARRAY[v_paper]) -> v_paper::text;
    IF v_row ->> 'reason' IS DISTINCT FROM 'not_owner' OR v_row -> 'in_book' IS DISTINCT FROM 'false'::jsonb THEN
      RAISE EXCEPTION '② 다른 선생님 상태가 not_owner 가 아니다: %', v_row;
    END IF;
    v_hint := NULL;
    BEGIN
      PERFORM exam.update_problem_paper(v_paper, v_exp, NULL,
        jsonb_build_array(jsonb_build_object('item', v_ids[1]), jsonb_build_object('item', v_ids[2])), NULL);
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_hint = PG_EXCEPTION_HINT, v_state = RETURNED_SQLSTATE;
    END;
    IF v_hint IS DISTINCT FROM 'not_owner' OR v_state IS DISTINCT FROM '42501' THEN
      RAISE EXCEPTION '② 다른 선생님 고치기가 not_owner 로 막히지 않았다 (% / %)', v_state, v_hint;
    END IF;

    -- 원장 — 남의 문제지도 고칠 수 있다. 작성자와 다른 sub 로 부른다(같은 sub 면 작성자 규칙으로 통과해 원장 규칙을 못 잰다, 코덱스 5R)
    PERFORM set_config('request.jwt.claims', json_build_object(
      'sub', gen_random_uuid()::text, 'role', 'authenticated', 'email', 'ara0723@araeducation.co.kr')::text, true);
    v_row := exam.problem_paper_edit_states(ARRAY[v_paper]) -> v_paper::text;
    IF v_row -> 'reason' IS DISTINCT FROM 'null'::jsonb THEN
      RAISE EXCEPTION '② 원장 상태가 막혔다: %', v_row;
    END IF;
    PERFORM exam.update_problem_paper(v_paper, v_exp, NULL,
      jsonb_build_array(jsonb_build_object('item', v_ids[1]), jsonb_build_object('item', v_ids[2])), NULL);
    IF (SELECT array_agg(id ORDER BY order_index) FROM exam.problem_paper_items WHERE paper_id = v_paper)
       IS DISTINCT FROM ARRAY[v_ids[1], v_ids[2]] THEN
      RAISE EXCEPTION '② 원장이 남의 문제지 순서를 못 바꿨다';
    END IF;

    EXECUTE 'RESET ROLE';
    RAISE EXCEPTION 'ROLLBACK_VERIFY';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_VERIFY' THEN RAISE; END IF;
  END;

  IF current_user <> session_user THEN
    RAISE EXCEPTION 'sql/142: 역할이 되돌아오지 않았다 (%)', current_user;
  END IF;
  -- 남은 행은 만든 id 로 본다(PL/pgSQL 변수는 하위 트랜잭션을 되돌려도 값이 남는다)
  IF EXISTS (SELECT 1 FROM exam.problem_papers WHERE id = v_paper)
     OR EXISTS (SELECT 1 FROM exam.problem_sources WHERE id = v_src)
     OR EXISTS (SELECT 1 FROM exam.problems WHERE id = ANY (coalesce(v_os, '{}'))) THEN
    RAISE EXCEPTION 'sql/142: 검증 문제지·출처·문항이 남았다';
  END IF;
  IF COALESCE(current_setting('request.jwt.claims', true), '') <> '' THEN
    RAISE EXCEPTION 'sql/142: 검증 claims 가 남았다';
  END IF;
  RAISE NOTICE 'sql/142 고치기 검증: 상태 키 9개(in_book · workbook 은 false) · 평가문제집 스냅샷도 workbook false · 작성자 순서 바꾸기 · 다른 선생님 not_owner(42501) · 원장 됨 (전부 되돌림)';
END
$verify_call$;

-- ---------------------------------------------
-- 검증 ③ reference_texts 정책 모양 — 넷, FOR ALL 없음, 넷 다 원장 리터럴, 전부 (select …) 꼴
-- ---------------------------------------------
DO $verify_policy$
DECLARE
  v_total INT;
  v_all   INT;
  v_owner INT;
  v_list  TEXT;
  v_bad   TEXT;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE cmd = 'ALL'),
         count(*) FILTER (WHERE coalesce(qual, '') || ' ' || coalesce(with_check, '') LIKE '%ara0723@araeducation.co.kr%'),
         string_agg(policyname || ':' || cmd, ', ' ORDER BY cmd, policyname)
    INTO v_total, v_all, v_owner, v_list
    FROM pg_policies WHERE schemaname = 'exam' AND tablename = 'reference_texts';
  IF v_total <> 4 OR v_all <> 0 OR v_owner <> 4 THEN
    RAISE EXCEPTION 'sql/142: reference_texts 정책이 4개(ALL 0 · 원장 조건 4)여야 하는데 %개(ALL % · 원장 %): %',
      v_total, v_all, v_owner, v_list;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'exam' AND tablename = 'reference_texts'
                  AND policyname = 'Director can read reference_texts' AND cmd = 'SELECT' AND permissive = 'PERMISSIVE'
                  AND qual LIKE '%ara0723@araeducation.co.kr%' AND qual LIKE '%is_allowed_domain%') THEN
    RAISE EXCEPTION 'sql/142: 원장 읽기 정책이 없거나 모양이 다르다: %', v_list;
  END IF;

  -- 감싼 호출을 지우고 남은 글에 함수 호출이 있으면 행마다 평가된다(sql/65 · 84 와 같은 검사)
  SELECT string_agg(policyname, ', ') INTO v_bad
    FROM pg_policies
   WHERE schemaname = 'exam' AND tablename = 'reference_texts'
     AND regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
           'SELECT \(?(auth\.(role|jwt)\(\)|exam\.is_allowed_domain\(\))', '', 'g')
         ~ '(auth\.(role|jwt)\(\)|is_allowed_domain\(\))';
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'sql/142: 감싸지 않은 정책이 있다: %', v_bad;
  END IF;
  RAISE NOTICE 'sql/142 reference_texts 정책: %', v_list;
END
$verify_policy$;

-- ---------------------------------------------
-- 검증 ④ 실제로 막히는가 — JWT 를 흉내 내 잰다 (sql/84 $verify_probe$ 를 뒤집었다, 되돌리는 하위 트랜잭션)
-- ---------------------------------------------
-- postgres 는 표 소유자라 RLS 를 지나친다 → authenticated 로 역할을 바꿔서 잰다(sql/57 · 84 와 같은 방법).
DO $verify_probe$
DECLARE
  v_owner_rows INT;
  v_any        UUID;
  v_director   UUID;
  v_new        UUID;
  v_n          INT;
  v_blocked    BOOLEAN;
BEGIN
  SELECT count(*) INTO v_owner_rows FROM exam.reference_texts;
  SELECT id INTO v_any FROM exam.reference_texts ORDER BY created_at LIMIT 1;
  SELECT id INTO v_director FROM auth.users WHERE email = 'ara0723@araeducation.co.kr' LIMIT 1;
  IF v_director IS NULL THEN
    RAISE NOTICE 'sql/142: 원장 계정이 없어 실제 검증은 건너뛴다 (신규 환경)';
    RETURN;
  END IF;

  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';

    -- ① 선생님: 하나도 안 보이고, 올리기 거절 · 고치기 0행 · 지우기 0행
    PERFORM set_config('request.jwt.claims', json_build_object(
      'sub', v_director::text, 'role', 'authenticated', 'email', 'verify@araeducation.co.kr'
    )::text, true);
    SELECT count(*) INTO v_n FROM exam.reference_texts;
    IF v_n <> 0 THEN RAISE EXCEPTION '선생님이 작품 전문·개념 %행을 읽는다', v_n; END IF;
    v_blocked := false;
    BEGIN
      INSERT INTO exam.reference_texts (title, body) VALUES ('sql/142 검증', '본문');
    EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
    END;
    IF NOT v_blocked THEN RAISE EXCEPTION '선생님이 작품 전문·개념을 올릴 수 있다'; END IF;
    IF v_any IS NOT NULL THEN
      UPDATE exam.reference_texts SET note = note WHERE id = v_any;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n <> 0 THEN RAISE EXCEPTION '선생님이 고칠 수 있다 (%행)', v_n; END IF;
      DELETE FROM exam.reference_texts WHERE id = v_any;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n <> 0 THEN RAISE EXCEPTION '선생님이 지울 수 있다 (%행)', v_n; END IF;
    END IF;

    -- ② 바깥 도메인: 하나도 안 보인다(원장과 같은 이메일 앞부분이어도 도메인이 다르면)
    PERFORM set_config('request.jwt.claims', json_build_object(
      'sub', v_director::text, 'role', 'authenticated', 'email', 'verify@gmail.com'
    )::text, true);
    SELECT count(*) INTO v_n FROM exam.reference_texts;
    IF v_n <> 0 THEN RAISE EXCEPTION '바깥 도메인이 %행을 읽는다', v_n; END IF;

    -- ③ 원장: 소유자가 보는 만큼 그대로 읽고, 올리기 · 고치기 · 지우기 1행씩
    PERFORM set_config('request.jwt.claims', json_build_object(
      'sub', v_director::text, 'role', 'authenticated', 'email', 'ara0723@araeducation.co.kr'
    )::text, true);
    SELECT count(*) INTO v_n FROM exam.reference_texts;
    IF v_n <> v_owner_rows THEN RAISE EXCEPTION '원장이 %행만 읽는다(소유자 %행)', v_n, v_owner_rows; END IF;
    INSERT INTO exam.reference_texts (title, body, kind, format)
      VALUES ('sql/142 검증', '<p>본문</p>', '개념', 'html') RETURNING id INTO v_new;
    UPDATE exam.reference_texts SET note = '검증' WHERE id = v_new;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION '원장이 고치지 못한다 (%행)', v_n; END IF;
    DELETE FROM exam.reference_texts WHERE id = v_new;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION '원장이 지우지 못한다 (%행)', v_n; END IF;

    RAISE EXCEPTION 'ROLLBACK_VERIFY';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_VERIFY' THEN
      RAISE;
    END IF;
  END;

  IF current_user <> session_user THEN
    RAISE EXCEPTION 'sql/142: 검증 뒤 역할이 되돌아가지 않았다 (%)', current_user;
  END IF;
  SELECT count(*) INTO v_n FROM exam.reference_texts;
  IF v_n <> v_owner_rows THEN
    RAISE EXCEPTION 'sql/142: 검증이 되돌아가지 않았다 (% → %행)', v_owner_rows, v_n;
  END IF;
  IF v_owner_rows = 0 THEN
    RAISE NOTICE 'sql/142: 작품 전문·개념이 0행이라 원장 읽기 행 수는 0 = 0 으로만 봤다';
  END IF;

  RAISE NOTICE 'sql/142 읽기 검증: 선생님 0행 · 올리기 거절 · 고치기·지우기 0행, 바깥 도메인 0행, 원장 읽기 %행 ○ · 올리기·고치기·지우기 ○ (전부 되돌림)', v_owner_rows;
END
$verify_probe$;
