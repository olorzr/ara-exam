-- =============================================
-- 122. 문제지 OMR 카드 — 선생님이 고른 카드를 문제지 설정에 굳힌다 (2026-12-05)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/122_problem_paper_omr_card.sql
-- 적용 뒤: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/verify_problem_paper_edit.sql
--         node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/verify_problem_paper_sync_reconcile.sql
-- =============================================
-- 배경 (원장님, 2026-12-05)
--   "문제은행에서 선생님들이 만든 문제는 다 OMR 이 가능한데, 문제 수에 맞게 OMR 용지를 추천해 주면 좋겠어(지금 있는 것 기준으로)".
--   지금까지 OMR 문제지에는 늘 업체 기성 90A 가 붙었다. 조합 화면이 문항 수에 맞는 학원 카드(관리자센터 public.omr_templates)를
--   추천·선택하고, 고른 카드를 **문제지 설정에 스냅샷으로** 굳힌다 — settings.omrCard = { id, name, perSheet }.
--   · id       — 관리자센터 양식 id. 발신 라우트가 성적 등록에 실어 보내고 그쪽 register_problem_paper_exam(mig639)이 붙인다
--   · name     — 인쇄 안내('객관식은 OMR 답안지(객관식 30)에 표시하세요')와 보기 화면에 찍는 이름
--   · perSheet — 카드 한 장의 문항 칸 수. 여러 장 안내·새 답안지 구분 줄이 이 값으로 정해진다(옛 문제지는 90)
--   키가 없으면 옛 문제지 = 90A(이미 만든 OMR 문제지 20개는 그대로).
--
-- 바뀌는 것
--   ① exam.paper_omr_card_normalized(jsonb) — 카드 모양 검사(헬퍼, 브라우저는 못 부른다). 맞지 않으면 NULL.
--   ② exam.paper_settings_normalized — omr = true 이고 카드 모양이 맞을 때만 omrCard 키를 붙인다. 없으면 출력에 키도 없다
--      → 이미 만든 문제지·sql/103 검증의 출력이 글자 그대로 같다(아래 검증이 모든 문제지로 확인한다).
--   ③ exam.update_problem_paper — omrCard 는 **모양이 맞는 값이 오면 그 값, 아니면 저장값**. 배포 전에 열어 둔 고치기 탭은
--      columns · showSource 만 보내므로 '없음' 을 '지우기' 로 읽으면 카드가 말없이 사라진다. omr 은 여전히 저장값 그대로다.
--      카드를 바꾸면 문제지 판이 오르고 반영 대기 표시가 남는다(OMR 문제지 고치기와 같다 — 채점 전에만 고칠 수 있다).
--   create_problem_paper 는 손대지 않는다 — ② 를 부르므로 카드가 저절로 굳는다.
--   ④ trg_problem_papers_guard_omr_card — 새로 들어오거나 바뀐 카드는 칸 수가 잠긴 양식(생성 카드 · 90A)이고 인식 좌표의
--      문항 수가 perSheet 와 같아야 한다(코덱스 8R — RPC 는 화면의 후보 거르기를 건너뛸 수 있다). 거기에 화면과 같은 자격 —
--      layout_version ≥ 1 · 관리자센터 좌표 판정(mig639 problem_paper_omr_layout_usable) 통과, 90A 가 아니면 추천 후보 조건
--      (객관식 전용 · 출결번호 · 5지선다 · 인쇄 칸 수 mc = perSheet · 좌표 보기 5칸)까지 본다(코덱스 9R). 저장값 그대로인 카드는
--      다시 보지 않는다. 검증은 검증용 양식 행을 이 블록 안에서 만들고 되돌린다(운영 양식 행은 읽기만 — 90A 의 칸 수).
--   ④-2 trg_problem_papers_card_pending — 카드를 고른 새 OMR 문제지는 만들 때부터 반영 대기 표시를 쓴다(코덱스 36R —
--      카드 확인을 못 받은 등록에서도 보기 화면이 인쇄를 막게). 카드 없는 문제지는 예전 그대로.
--   ④-3 trg_problem_paper_sync_pending_keep_card — 카드 문제지의 반영 대기 표시는 시험에 그 카드가 붙고 그 판 이상을 받았을
--      때만 지워진다(코덱스 38R — 배포가 번갈아 도는 사이 옛 발신 라우트가 카드 없이 등록하고 판만 보고 지웠다). 표 트리거라
--      옛 서버의 지우기도 막는다. 동작 검증은 sql/verify_problem_paper_sync_reconcile.sql.
--   ⑤ problem_paper_edit_states — 표시를 먼저 읽고 설정은 그 뒤에, 받은 판·붙은 양식은 한 질의로, 지우기는 본 표시만(36R).
--      카드 문제지는 표시가 없어도 받는 시험이 없거나 다른 양식이 붙었으면 반영 대기로 알린다(60R — 등록 뒤 시험이 지워짐).
--      받은 판이 지금 문제지 판보다 옛것이어도(61R — 늦게 닿은 옛 등록), 못 물으면 card_unverified(카드 PDF 만 거절, 61R).
--      같은 SELECT 의 카드 PDF 주소·문제지 판을 card_file_url·revision 으로 돌려준다(63R — '카드 PDF' 가 이 값으로 연다).
--      문제지 판은 반영 대기와 상관없이 paper_revision 으로도 늘 돌려준다(78R — 판 감시에 알린다).
--
-- ⚠️ [2026-12-16] exam.update_problem_paper · exam.problem_paper_edit_states 의 정식 정의는 이제 **sql/142** 다(책 만들기를
--    걷으며 책 참조만 뺐다). 이 파일은 sql/142 가 적용된 DB 에서 머리 가드로 멈춘다 — paper_omr_card_normalized ·
--    paper_settings_normalized · 카드 트리거 셋의 정식 정의는 여전히 여기지만, 고쳐야 하면 새 번호의 파일로 쓴다.
-- ⚠️ 이 파일이 exam.paper_settings_normalized · exam.update_problem_paper 의 **새 정식 정의**다(sql/103 → 여기).
--    sql/103 은 이 파일이 적용된 DB 에서 머리 가드로 멈춘다 — 다시 돌리면 카드가 사라지기 때문이다. **sql/103 을 다시 돌리지
--    말 것**(가드를 풀어도 끝의 트리거 목록 검증이 이 파일의 트리거 둘에서 멈춰 통째로 되돌아간다, 코덱스 49R). 이 파일이 정의한
--    함수를 되돌리려면 **이 파일을 다시 돌린다**(멱등). sql/103 에만 있는 헬퍼를 고쳐야 하면 새 번호의 파일로 쓴다.
-- ⚠️ 앱 normalizePaperSettings(src/lib/problem-paper/settings.ts)와 omr-card-advice.ts 의 normalizeOmrCard 가 1:1 거울이다.
-- 멱등: CREATE OR REPLACE. 파괴적 문 없음. run-sql.js 는 파일 전체를 한 트랜잭션으로 보낸다 — 검증이 실패하면 통째로 되돌아간다.
-- =============================================

DO $guard$
BEGIN
  IF to_regclass('exam.problem_papers') IS NULL THEN
    RAISE EXCEPTION 'exam.problem_papers 가 없다 (현재 DB: %) — 공유 프로젝트에서 실행할 것', current_database();
  END IF;
  IF current_setting('server_version_num')::int < 140000 THEN
    RAISE EXCEPTION 'PostgreSQL 14 이상이어야 한다(CREATE OR REPLACE TRIGGER) — 지금 %', current_setting('server_version');
  END IF;
  -- sql/103 재실행과 줄을 세운다(코덱스 41R) — 트랜잭션 끝까지 잡혀 103 은 이 파일이 커밋된 뒤 가드에서 멈춘다
  PERFORM pg_advisory_xact_lock(hashtext('exam.problem_paper_edit_definitions'));
  -- sql/142(책 만들기 걷기)가 적용된 DB 면 멈춘다 — 이 파일의 update_problem_paper · problem_paper_edit_states 는 책 표
  -- (exam.books · book_chapters)를 읽고 쓴다. 다시 돌리면 책 참조가 되살아나 sql/143 이 표를 지운 뒤에는 고치기·상태 RPC 가
  -- '표 없음' 으로 죽는다. 두 함수의 정식 정의는 이제 sql/142 다 — 되돌리려면 sql/142 를 다시 돌린다(카탈로그를 질의로 읽는다)
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.oid = to_regprocedure('exam.update_problem_paper(uuid,timestamptz,text,jsonb,jsonb)')
                AND position('exam.books' IN p.prosrc) = 0)
     OR to_regclass('exam.books') IS NULL THEN
    RAISE EXCEPTION 'sql/142 가 적용된 DB 다 — 이 파일을 다시 돌리면 책 참조가 되살아난다(정식 정의는 sql/142)';
  END IF;
  IF to_regprocedure('exam.update_problem_paper(uuid,timestamptz,text,jsonb,jsonb)') IS NULL
     OR to_regprocedure('exam.paper_settings_normalized(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'sql/103 을 먼저 적용하세요 (exam.update_problem_paper / paper_settings_normalized 가 없다)';
  END IF;
  -- ④ 트리거가 관리자센터의 좌표 판정을 부른다(코덱스 9R) — mig639 가 먼저다
  IF to_regprocedure('public.problem_paper_omr_layout_usable(jsonb)') IS NULL THEN
    RAISE EXCEPTION '관리자센터 mig639 를 먼저 적용하세요 (public.problem_paper_omr_layout_usable 이 없다)';
  END IF;
  -- ⑤ edit_states 가 받은 판을 묻는다(코덱스 24R) — 없어도 예외 블록이 막지만, mig639 를 먼저 적용했는지 여기서 본다
  IF to_regprocedure('public.problem_paper_exam_revision(uuid)') IS NULL
     OR to_regprocedure('public.problem_paper_exam_template(uuid)') IS NULL THEN
    RAISE EXCEPTION '관리자센터 mig639 를 먼저 적용하세요 (public.problem_paper_exam_revision / _template 이 없다)';
  END IF;
END
$guard$;

-- ---------------------------------------------
-- 1. 카드 모양 — { id: uuid, name: 1~60자, perSheet: 1~200 정수 } 만 받는다
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION exam.paper_omr_card_normalized(p_card JSONB)
RETURNS JSONB LANGUAGE plpgsql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_id    TEXT;
  v_name  TEXT;
  v_per   NUMERIC;
BEGIN
  IF p_card IS NULL OR jsonb_typeof(p_card) <> 'object' THEN
    RETURN NULL;
  END IF;
  -- ⚠️ 비교는 전부 IS DISTINCT FROM · IS NOT TRUE 로 쓴다 — 키가 없으면 jsonb_typeof 가 NULL 이라 `<>` 는 NULL 이고,
  --   IF NULL 은 '거짓' 으로 지나가 id 가 null 인 카드가 저장값을 덮었다(코덱스 1R)
  IF jsonb_typeof(p_card -> 'id') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_card -> 'name') IS DISTINCT FROM 'string'
     OR jsonb_typeof(p_card -> 'perSheet') IS DISTINCT FROM 'number' THEN
    RETURN NULL;
  END IF;
  v_id := lower(p_card ->> 'id');
  IF (v_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS NOT TRUE THEN
    RETURN NULL;
  END IF;
  v_name := btrim(p_card ->> 'name');
  IF (char_length(v_name) BETWEEN 1 AND 60) IS NOT TRUE THEN
    RETURN NULL;
  END IF;
  v_per := (p_card ->> 'perSheet')::numeric;
  IF (v_per = trunc(v_per) AND v_per BETWEEN 1 AND 200) IS NOT TRUE THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'name', v_name, 'perSheet', v_per::int);
END;
$$;

-- ---------------------------------------------
-- 2. 인쇄 설정 허용 목록 — sql/103 그대로 + omrCard(OMR 문제지이고 모양이 맞을 때만)
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION exam.paper_settings_normalized(p_settings JSONB)
RETURNS JSONB LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT jsonb_build_object(
    'columns',    CASE WHEN p_settings ->> 'columns' = '1' THEN 1 ELSE 2 END,
    'showScore',  CASE WHEN p_settings ->> 'showScore' = 'false' THEN false ELSE true END,
    'showSource', CASE WHEN jsonb_typeof(p_settings -> 'showSource') = 'boolean'
                       THEN (p_settings -> 'showSource')::boolean ELSE true END,
    'omr',        CASE WHEN jsonb_typeof(p_settings -> 'omr') = 'boolean'
                       THEN (p_settings -> 'omr')::boolean ELSE false END
  ) || CASE
         WHEN jsonb_typeof(p_settings -> 'omr') = 'boolean' AND (p_settings -> 'omr')::boolean
              AND exam.paper_omr_card_normalized(p_settings -> 'omrCard') IS NOT NULL
         THEN jsonb_build_object('omrCard', exam.paper_omr_card_normalized(p_settings -> 'omrCard'))
         ELSE '{}'::jsonb
       END;
$$;

DO $revoke_helpers$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'exam.paper_omr_card_normalized(jsonb)',
    'exam.paper_settings_normalized(jsonb)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$revoke_helpers$;

-- ---------------------------------------------
-- 3. 고치기 — sql/103 본문 그대로, 설정 조립에서 omrCard 만 저장값을 지킨다 (⚠️ 정식 정의는 이제 sql/142)
-- ---------------------------------------------
-- p_entries: 고친 뒤 차례대로 [{"item": <기존 항목 id>} | {"problem": <문항 id>}, …]
-- p_title · p_settings 가 null 이면 그대로 둔다. settings 는 columns · showSource · omrCard 를 받는다(omr · showScore 는 저장값 유지).
-- 거절은 SQLSTATE + HINT 토큰으로 가른다(앱 src/lib/problem-paper/paper-edit.ts 가 HINT 로 문구를 고른다):
--   42501 not_owner · in_book / 55000 graded · grade_check_failed / P0001 conflict / P0002 missing / 23514 내용 검사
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

  -- ⚠️ FOR UPDATE(FOR NO KEY UPDATE 아님) — 책에 장으로 담는 INSERT 의 FK 잠금(KEY SHARE)과도 줄을 서서
  --    '책에 담김' 판정과 엇갈리지 않는다
  SELECT * INTO v_paper FROM exam.problem_papers WHERE id = p_paper_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '문제지를 찾지 못했어요 — 지워졌을 수 있어요' USING ERRCODE = 'P0002', HINT = 'missing';
  END IF;

  v_block := exam.paper_edit_access(v_paper.user_id, v_paper.id);
  IF v_block = 'not_owner' THEN
    RAISE EXCEPTION '이 문제지를 만든 선생님과 원장님만 고칠 수 있어요' USING ERRCODE = '42501', HINT = 'not_owner';
  ELSIF v_block = 'in_book' THEN
    RAISE EXCEPTION '책에 담긴 문제지라 원장님만 고칠 수 있어요' USING ERRCODE = '42501', HINT = 'in_book';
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

  -- 이 문제지를 담은 책은 쪽 수를 다시 재야 한다(책 구성 지문은 문항 내용을 모른다)
  UPDATE exam.books b SET page_counts = '{}'::jsonb
   WHERE b.page_counts <> '{}'::jsonb
     AND EXISTS (SELECT 1 FROM exam.book_chapters c WHERE c.book_id = b.id AND c.paper_id = p_paper_id);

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
-- 4. 새로 굳히는 카드는 칸 수가 잠긴 양식이어야 한다(코덱스 8R)
-- ---------------------------------------------
-- 조합 화면은 후보를 걸러 내지만 저장 RPC 는 모양이 맞는 스냅샷이면 다 받았다 — 90A 아닌 업체 양식을 고르면, 성적에
-- 붙기 전에는 관리자센터가 그 양식을 다른 칸 수로 다시 보정할 수 있어(mig639 잠금은 90A·문제지 시험에 붙은 양식뿐)
-- 굳힌 perSheet 와 실물이 갈린다. 그래서 **새로 들어오거나 바뀐 카드**는 지금 양식이
--   · 생성 카드(generated_spec — mig601 이 좌표를 통째로 잠근다) 이거나 90A(mig639 가 칸 수를 잠근다) 이고
--   · 인식 좌표의 문항 수가 perSheet 와 같고
--   · 굳힌 이름이 양식 이름(앞뒤 띄어쓰기를 걷은 것 — 정규화와 같다)과 같고(코덱스 28R — 30칸 양식 id 에 이름 '90A' 를
--     붙여 보내면 성적은 30칸 카드로 붙는데 인쇄물은 학생에게 90A 에 마킹하라고 적었다)
--   · 스캔에 쓸 수 있어야 한다 — layout_version ≥ 1 이고 관리자센터 좌표 판정(problem_paper_omr_layout_usable, 등록 RPC 가
--     부르는 바로 그 함수)을 통과(코덱스 9R — 못 쓰는 카드를 굳히면 성적 등록 때야 422 로 알게 된다)
--   · 90A 가 아니면 화면의 추천 후보 조건도 — 객관식 전용(subjective 0) · 출결번호 · 5지선다 · 인쇄 칸 수 mc = perSheet ·
--     좌표의 보기 5칸(신입생 테스트용·객관식+주관식 카드는 화면 목록에 없다).
-- 저장값 그대로인 카드는 다시 보지 않는다 — 양식이 그 뒤 지워졌어도 제목·차례 고치기를 막지 않는다(성적 등록은
-- 그쪽 422 `omr_template_missing` 이 맡는다). 트리거는 SECURITY DEFINER 다 — 브라우저 역할은 이 앱 전용 계정이면
-- 양식 행을 못 읽을 수 있다(읽기 정책은 mig639 가 더했지만 그 판정에 기대지 않는다).
CREATE OR REPLACE FUNCTION exam.problem_papers_guard_omr_card()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v_card JSONB := CASE WHEN jsonb_typeof(NEW.settings -> 'omrCard') = 'object' THEN NEW.settings -> 'omrCard' END;
BEGIN
  IF v_card IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND v_card IS NOT DISTINCT FROM OLD.settings -> 'omrCard' THEN
    RETURN NEW;
  END IF;
  -- 화면의 후보 거르기(omr-card-advice.ts toOmrCardOptions · omrTemplateCapacity)와 같은 자격 — 90A 는 코드가 먼저다
  IF NOT EXISTS (
    SELECT 1 FROM public.omr_templates t
     WHERE t.id::text = v_card ->> 'id'
       AND coalesce(t.layout_version, 0) >= 1
       AND t.layout -> 'answer_grid' -> 'questions' = v_card -> 'perSheet'
       AND btrim(t.name, ' ') = v_card ->> 'name'
       AND public.problem_paper_omr_layout_usable(t.layout) IS TRUE
       AND (t.code = 'MC90A'
            OR (t.generated_spec ->> 'kind' = 'omr-card'
                AND t.generated_spec -> 'subjective' = '0'::jsonb
                AND t.generated_spec -> 'studentNumber' = 'true'::jsonb
                AND t.generated_spec -> 'options' = '5'::jsonb
                AND t.generated_spec -> 'mc' = v_card -> 'perSheet'
                AND t.layout -> 'answer_grid' -> 'options' = '5'::jsonb))
  ) THEN
    RAISE EXCEPTION '고른 OMR 카드(%)를 쓸 수 없어요 — 관리자센터에서 없어졌거나 이름·칸 수가 달라요. 카드를 다시 골라 주세요.',
      COALESCE(v_card ->> 'name', '이름 없음')
      USING ERRCODE = 'check_violation', HINT = 'omr_card';  -- 앱이 이 HINT 로 카드 목록을 다시 읽는다(omr-card-refresh.ts)
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION exam.problem_papers_guard_omr_card() FROM PUBLIC, anon, authenticated;

-- 트리거는 CREATE OR REPLACE(PG14+) — DROP TRIGGER 는 표를 ACCESS EXCLUSIVE 로 잡아, 다시 돌릴 때 반영 대기 표를 쥔 성적 등록
-- (그 지우기 트리거가 문제지 표를 읽는다)과 교착했다(코덱스 50R). CREATE TRIGGER 의 SHARE ROW EXCLUSIVE 는 읽기를 막지 않는다
CREATE OR REPLACE TRIGGER trg_problem_papers_guard_omr_card
  BEFORE INSERT OR UPDATE OF settings ON exam.problem_papers
  FOR EACH ROW EXECUTE FUNCTION exam.problem_papers_guard_omr_card();

-- 4-2. 카드를 고른 새 OMR 문제지는 만들 때부터 '반영 대기'(코덱스 36R)
-- 고치기만 표시를 쓰면, 만든 직후의 성적 등록이 카드를 확인받지 못한 경우(배포 전 관리자센터 라우트가 카드를 무시하고
-- 90A 를 붙인다 → 발신 라우트 502 intake_template_unconfirmed)에도 보기 화면이 카드·판이 멀쩡하고 표시가 없다며 30칸 카드
-- 안내로 인쇄했다. 같은 트랜잭션에서 표시를 쓰고, 발신 라우트가 카드 확인을 받으면 지운다(상태 RPC 의 거두기도 같다).
-- 카드 없는 OMR 문제지(옛 90A 기본)는 예전 그대로 표시가 없다. create_problem_paper 는 손대지 않는다(정식 정의 sql/103).
CREATE OR REPLACE FUNCTION exam.problem_papers_card_pending()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_norm JSONB := exam.paper_settings_normalized(NEW.settings);
BEGIN
  IF COALESCE((v_norm ->> 'omr')::boolean, false) AND v_norm ? 'omrCard' THEN
    INSERT INTO exam.problem_paper_sync_pending (paper_id, edited_at) VALUES (NEW.id, NEW.updated_at)
    ON CONFLICT (paper_id) DO UPDATE SET edited_at = GREATEST(exam.problem_paper_sync_pending.edited_at, EXCLUDED.edited_at);
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION exam.problem_papers_card_pending() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER trg_problem_papers_card_pending
  AFTER INSERT ON exam.problem_papers
  FOR EACH ROW EXECUTE FUNCTION exam.problem_papers_card_pending();

-- 4-3. 카드 문제지의 반영 대기 표시는 성적 시스템에 그 카드가 붙었을 때만 지워진다(코덱스 38R)
-- 배포가 번갈아 도는 사이 새 앱에서 만든 30칸 카드 문제지의 등록이 **옛 발신 라우트**(0.9.110 전 — 카드를 싣지 않고, 성공하면
-- 판만 보고 표시를 지운다)에 닿으면, 관리자센터는 90A 를 붙이고 옛 라우트는 표시를 지워 새 보기 화면이 30칸 안내로 인쇄했다.
-- 앱 코드로는 옛 서버를 못 고치므로 표에서 막는다: 지울 표시의 문제지가 카드 문제지면 관리자센터 계약 함수(mig639)로
-- 받은 판 ≥ 표시의 판 이고 붙은 양식 = 그 카드일 때만 지운다. 아니면(못 물음 포함) 그 행의 지우기를 건너뛴다(오류 없이 0행).
-- 카드 없는 문제지 · 문제지가 이미 지워진 경우(ON DELETE CASCADE)는 그대로 지운다. 상태 RPC 의 거두기·새 발신 라우트가 보는
-- 조건과 같아 정상 흐름은 그대로다.
CREATE OR REPLACE FUNCTION exam.problem_paper_sync_pending_keep_card()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_norm  JSONB;
  v_card  UUID;
  v_taken TIMESTAMPTZ;
  v_tpl   UUID;
BEGIN
  SELECT exam.paper_settings_normalized(p.settings) INTO v_norm FROM exam.problem_papers p WHERE p.id = OLD.paper_id;
  IF NOT FOUND THEN
    RETURN OLD;   -- 문제지를 지우는 중(연쇄 삭제) — 표시도 함께 간다
  END IF;
  v_card := (v_norm #>> '{omrCard,id}')::uuid;
  IF v_card IS NULL OR NOT COALESCE((v_norm ->> 'omr')::boolean, false) THEN
    RETURN OLD;
  END IF;
  BEGIN
    SELECT public.problem_paper_exam_revision(OLD.paper_id), public.problem_paper_exam_template(OLD.paper_id)
      INTO v_taken, v_tpl;
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
  IF v_taken IS NOT NULL AND v_taken >= OLD.edited_at AND v_tpl IS NOT DISTINCT FROM v_card THEN
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION exam.problem_paper_sync_pending_keep_card() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER trg_problem_paper_sync_pending_keep_card
  BEFORE DELETE ON exam.problem_paper_sync_pending
  FOR EACH ROW EXECUTE FUNCTION exam.problem_paper_sync_pending_keep_card();

-- ---------------------------------------------
-- 5. 고치기 상태에 '얼어붙은 수정'(frozen) — 고친 내용이 성적에 못 닿은 채 채점이 시작됐다(코덱스 23R)
-- ---------------------------------------------
-- sql/103 본문 그대로에 `frozen` 하나를 더한다: OMR 문제지에 반영 대기 표시가 남아 있고 성적 시험이 이미 채점됐다.
-- 그러면 학원 성적은 고치기 전 정답표·OMR 카드로 굳었고(등록 RPC 가 채점 뒤엔 아무것도 안 바꾼다) 다시 보내도 안 닿는다 —
-- 보기 화면은 원장님께 알리라고 한다. 인쇄와 '카드 PDF' 는 반영 대기(pending)만으로 막는다(코덱스 25R — frozen 은 글만 가른다).
-- 고칠 권한(reason)과 상관없이 센다
-- (다른 선생님 화면에서도 막혀야 한다 — reason 은 작성자가 아니면 not_owner 로 채점 여부를 가린다).
-- ⚠️ 정식 정의는 이제 sql/142 다(2026-12-16 책 참조를 뺐다) — 이 파일은 sql/142 가 적용된 DB 에서 머리 가드로 멈춘다.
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
      'in_book', EXISTS (SELECT 1 FROM exam.book_chapters c WHERE c.paper_id = r.id),
      'pending', v_pending,
      'card_unverified', v_unverified,
      'card_file_url', CASE WHEN v_pending THEN NULL ELSE v_file END,
      'revision', CASE WHEN v_pending THEN NULL ELSE v_paper_at END,
      -- 문제지 판은 반영 대기·카드 PDF 와 상관없이 늘 싣는다(코덱스 78R) — 반영 대기인 판 B 를 본 물음도 판 감시에 B 를
      -- 알려야, 판 A 를 연 화면이 직접 판 조회가 멈춘 사이 A 의 답지를 인쇄하지 않는다. 판은 오르기만 해 나중 읽기가 더 새것이다
      'paper_revision', GREATEST(v_rev, v_paper_at, v_last),
      'frozen',  v_frozen,
      'workbook', EXISTS (SELECT 1 FROM exam.problem_paper_items i
                           WHERE i.paper_id = r.id AND i.snapshot -> 'source' ->> 'source_type' = '평가문제집')
    ));
  END LOOP;
  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION exam.problem_paper_edit_states(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.problem_paper_edit_states(UUID[]) TO authenticated, service_role;

-- ---------------------------------------------
-- 검증 — 옛 문제지 출력 그대로 · 카드 모양 경우 표 · 고치기에서 카드 지키기/바꾸기 (전부 되돌림)
-- ---------------------------------------------
DO $verify122$
DECLARE
  v_bad     INT;
  v_case    INT;
  v_os      UUID[];
  v_uid     UUID;
  v_src     UUID;
  v_paper   UUID;
  v_plain   UUID;
  v_exp     TIMESTAMPTZ;
  v_ids     UUID[];
  v_set     JSONB;
  v_t30     UUID;
  v_t45     UUID;
  v_tv      UUID;
  v_90a     JSONB;
  v_card1   JSONB;
  v_card2   JSONB;
  v_bad_card JSONB;
  v_rejected INT := 0;
  v_tn      UUID;
  v_tg      UUID;
  v_tm      UUID;
  -- 검증 양식의 좌표 — mig639 검증 좌표(A4 가로, 출결번호 4자리)에 묶음만 15문항씩(쓸 수 있는 좌표여야 트리거를 지난다)
  v_lay     JSONB := '{"page_size":{"width":297,"height":210},
                       "alignment_markers":[{"id":"tl","x":6.75,"y":8.75,"size":2.5},{"id":"tr","x":287.75,"y":8.75,"size":2.5},
                                            {"id":"br","x":287.6,"y":198.6,"size":2.8},{"id":"bl","x":6.6,"y":198.6,"size":2.8}],
                       "student_number_grid":{"digits":4,"options":10,"bubble_radius":1,"first_bubble":{"x":19.6,"y":114.5},"col_step":7.2,"row_step":8.8},
                       "answer_grid":{"questions":30,"options":5,"bubble_radius":1,
                                      "groups":[{"from":1,"to":15,"first_bubble":{"x":105,"y":27.13},"col_step":6.6,"row_step":8.75},
                                                {"from":16,"to":30,"first_bubble":{"x":160,"y":27.13},"col_step":6.6,"row_step":8.75}]}}';
  v_lay45   JSONB;
BEGIN
  v_lay45 := jsonb_set(jsonb_set(v_lay, '{answer_grid,questions}', '45'), '{answer_grid,groups}',
    (v_lay -> 'answer_grid' -> 'groups')
      || '[{"from":31,"to":45,"first_bubble":{"x":215,"y":27.13},"col_step":6.6,"row_step":8.75}]'::jsonb);
  IF public.problem_paper_omr_layout_usable(v_lay) IS NOT TRUE OR public.problem_paper_omr_layout_usable(v_lay45) IS NOT TRUE THEN
    RAISE EXCEPTION 'sql/122: 검증 좌표가 관리자센터 좌표 판정을 안 지난다';
  END IF;
  -- ① 이미 만든 문제지 전부 — sql/103 의 식과 출력이 글자 그대로 같다(카드 키가 저장된 문제지는 아직 없다)
  SELECT count(*) INTO v_bad FROM exam.problem_papers pp
   WHERE exam.paper_settings_normalized(pp.settings) IS DISTINCT FROM jsonb_build_object(
     'columns',    CASE WHEN pp.settings ->> 'columns' = '1' THEN 1 ELSE 2 END,
     'showScore',  CASE WHEN pp.settings ->> 'showScore' = 'false' THEN false ELSE true END,
     'showSource', CASE WHEN jsonb_typeof(pp.settings -> 'showSource') = 'boolean'
                        THEN (pp.settings -> 'showSource')::boolean ELSE true END,
     'omr',        CASE WHEN jsonb_typeof(pp.settings -> 'omr') = 'boolean'
                        THEN (pp.settings -> 'omr')::boolean ELSE false END)
     AND NOT (pp.settings ? 'omrCard');
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'sql/122: 카드 없는 문제지 %장의 설정 출력이 sql/103 과 다르다', v_bad;
  END IF;

  -- ② 경우 표 — sql/103 의 네 경우 + 카드
  SELECT count(*) INTO v_case FROM (VALUES
    ('{}'::jsonb, '{"columns":2,"showScore":true,"showSource":true,"omr":false}'::jsonb),
    ('{"columns":1,"showScore":false,"showSource":false,"omr":true}', '{"columns":1,"showScore":false,"showSource":false,"omr":true}'),
    ('{"columns":"1","showSource":"false","omr":"true"}', '{"columns":1,"showScore":true,"showSource":true,"omr":false}'),
    ('{"columns":3,"showSource":0,"omr":1}', '{"columns":2,"showScore":true,"showSource":true,"omr":false}'),
    -- 맞는 카드 — 이름은 다듬고 id 는 소문자, 군더더기 키는 버린다
    ('{"omr":true,"omrCard":{"id":"AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA","name":"  객관식 30 ","perSheet":30,"x":1}}',
     '{"columns":2,"showScore":true,"showSource":true,"omr":true,"omrCard":{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"객관식 30","perSheet":30}}'),
    -- OMR 이 아니면 카드를 버린다
    ('{"omr":false,"omrCard":{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"객관식 30","perSheet":30}}',
     '{"columns":2,"showScore":true,"showSource":true,"omr":false}'),
    -- 모양이 틀리면 키가 없다: uuid 아님 · 빈 이름 · 칸 0 · 201 · 소수 · 글자 · 객체 아님
    ('{"omr":true,"omrCard":{"id":"MC90A","name":"객관식 90 (A)","perSheet":90}}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}'),
    ('{"omr":true,"omrCard":{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"  ","perSheet":30}}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}'),
    ('{"omr":true,"omrCard":{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"a","perSheet":0}}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}'),
    ('{"omr":true,"omrCard":{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"a","perSheet":201}}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}'),
    ('{"omr":true,"omrCard":{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"a","perSheet":30.5}}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}'),
    ('{"omr":true,"omrCard":{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"a","perSheet":"30"}}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}'),
    ('{"omr":true,"omrCard":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}'),
    -- 키가 빠지거나 null 이어도 키가 없다(코덱스 1R — NULL 비교가 지나가 id 가 null 인 카드가 나왔다)
    ('{"omr":true,"omrCard":{"name":"객관식 30","perSheet":30}}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}'),
    ('{"omr":true,"omrCard":{"id":null,"name":"객관식 30","perSheet":30}}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}'),
    ('{"omr":true,"omrCard":{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","perSheet":30}}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}'),
    ('{"omr":true,"omrCard":{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"객관식 30"}}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}'),
    ('{"omr":true,"omrCard":{}}', '{"columns":2,"showScore":true,"showSource":true,"omr":true}')
  ) AS t(input, expected)
  WHERE exam.paper_settings_normalized(t.input) IS DISTINCT FROM t.expected;
  -- 헬퍼 자체도 null 을 돌려준다(고치기 RPC 는 헬퍼 결과로 저장값을 덮을지 정한다)
  IF exam.paper_omr_card_normalized('{"name":"객관식 30","perSheet":30}') IS NOT NULL
     OR exam.paper_omr_card_normalized('{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":null,"perSheet":30}') IS NOT NULL
     OR exam.paper_omr_card_normalized('{"id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","name":"a","perSheet":null}') IS NOT NULL THEN
    RAISE EXCEPTION 'sql/122: 키가 빠진 카드를 헬퍼가 받았다';
  END IF;
  IF v_case > 0 THEN
    RAISE EXCEPTION 'sql/122: 설정 허용 목록 경우 표가 어긋났다 (%건)', v_case;
  END IF;

  -- ③ 고치기 — 실제로 불러 본다(선생님 흉내, 하위 트랜잭션째 되돌림)
  --   ⚠️ 운영 문항을 쓰지 않는다 — 만들기 RPC 가 문항 행을 FOR UPDATE 로 잡아 선생님의 문항 저장을 붙잡고, 문항이 없으면
  --   빈 목록으로 부른다(코덱스 1R). 검증용 출처·문항을 이 블록 안에서 만든다(sql/114 와 같다). 빌리는 것은 실제 계정 id
  --   하나뿐이다(user_id 가 auth.users 를 참조한다)
  SELECT s.user_id INTO v_uid FROM exam.problem_sources s LIMIT 1;
  IF v_uid IS NULL THEN
    RAISE NOTICE 'sql/122: 계정이 없어 고치기 검증은 건너뛴다 (신규 환경)';
    RETURN;
  END IF;

  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object(
      'sub', v_uid::text, 'role', 'authenticated', 'email', 'verify-a@araeducation.co.kr')::text, true);
    INSERT INTO exam.problem_sources (source_type, title, user_id, school_name, year, grade, semester, exam_type)
    VALUES ('내신기출', 'sql122 검증용', v_uid, '검증중', '2026', '중2', '1학기', '중간')
    RETURNING id INTO v_src;
    WITH ins AS (
      INSERT INTO exam.problems (source_id, user_id, number, question_type, stem_html, answer)
      VALUES (v_src, v_uid, 1, '객관식', '<p>sql122 검증 문항 1</p>', '1'),
             (v_src, v_uid, 2, '객관식', '<p>sql122 검증 문항 2</p>', '3')
      RETURNING id, number
    )
    SELECT array_agg(id ORDER BY number) INTO v_os FROM ins;

    -- 검증용 양식(이 하위 트랜잭션째 되돌린다) — 전부 스캔에 쓸 수 있는 좌표다. 생성 카드 30·45칸, 칸 수가 안 잠긴 업체
    --   양식 45칸, 그리고 추천 후보가 아닌 생성 카드 둘(신입생 테스트용 — 생성 정보 출결번호 없음, 객관식+주관식). 신입생 카드는
    --   좌표가 멀쩡하다 — 생성 정보 조건만으로 거절되는지 보게(코덱스 31R — 출결번호 칸까지 떼면 그 조건을 지워도 좌표 판정이
    --   대신 거절해 검증이 초록이었다). 출결번호 칸이 없는 좌표는 따로 한 장(생성 정보는 멀쩡). 생성 카드 고유 색인이
    --   (version, mc, subjective, options, nameGrid) 라 version 을 갈랐다
    INSERT INTO public.omr_templates (name, file_url, file_path, sort_order, layout, layout_version, generated_spec)
    VALUES ('sql122 검증 30', 'sql122', 'sql122/a.pdf', 9999, v_lay, 1,
            '{"kind":"omr-card","version":"sql122-verify","mc":30,"subjective":0,"options":5,"studentNumber":true}')
    RETURNING id INTO v_t30;
    INSERT INTO public.omr_templates (name, file_url, file_path, sort_order, layout, layout_version, generated_spec)
    VALUES ('sql122 검증 45', 'sql122', 'sql122/b.pdf', 9999, v_lay45, 1,
            '{"kind":"omr-card","version":"sql122-verify","mc":45,"subjective":0,"options":5,"studentNumber":true}')
    RETURNING id INTO v_t45;
    INSERT INTO public.omr_templates (name, file_url, file_path, sort_order, layout, layout_version)
    VALUES ('sql122 검증 업체', 'sql122', 'sql122/c.pdf', 9999, v_lay45, 1)
    RETURNING id INTO v_tv;
    INSERT INTO public.omr_templates (name, file_url, file_path, sort_order, layout, layout_version, generated_spec)
    VALUES ('sql122 검증 신입생', 'sql122', 'sql122/d.pdf', 9999, v_lay, 1,
            '{"kind":"omr-card","version":"sql122-verify-newcomer","mc":30,"subjective":0,"options":5,"studentNumber":false}')
    RETURNING id INTO v_tn;
    INSERT INTO public.omr_templates (name, file_url, file_path, sort_order, layout, layout_version, generated_spec)
    VALUES ('sql122 검증 출결번호 없음', 'sql122', 'sql122/f.pdf', 9999, v_lay - 'student_number_grid', 1,
            '{"kind":"omr-card","version":"sql122-verify-nogrid","mc":30,"subjective":0,"options":5,"studentNumber":true}')
    RETURNING id INTO v_tg;
    INSERT INTO public.omr_templates (name, file_url, file_path, sort_order, layout, layout_version, generated_spec)
    VALUES ('sql122 검증 주관식', 'sql122', 'sql122/e.pdf', 9999, v_lay, 1,
            '{"kind":"omr-card","version":"sql122-verify","mc":30,"subjective":5,"options":5,"studentNumber":true}')
    RETURNING id INTO v_tm;
    -- 이름은 양식 이름 그대로여야 한다(트리거가 견준다, 코덱스 28R)
    v_card1 := jsonb_build_object('id', v_t30::text, 'name', 'sql122 검증 30', 'perSheet', 30);
    v_card2 := jsonb_build_object('id', v_t45::text, 'name', 'sql122 검증 45', 'perSheet', 45);
    -- 90A 스냅샷은 카드 정규화를 거쳐 만든다 — 문항 수가 `90.0` 으로 저장돼 있어도 트리거(jsonb 비교)는 받는데,
    --   글자로 꺼내 ::int 로 바꾸면 '90.0' 에서 검증이 통째로 죽는다(코덱스 16R). 정수가 아니면 NULL → 90A 검증을 건너뛴다
    SELECT exam.paper_omr_card_normalized(jsonb_build_object(
             'id', t.id::text, 'name', btrim(t.name, ' '), 'perSheet', t.layout -> 'answer_grid' -> 'questions'))
      INTO v_90a FROM public.omr_templates t
     WHERE t.code = 'MC90A'
       -- 트리거가 받을 90A 만 — 판 0 이거나 스캔에 못 쓰는 90A 로 만들면 트리거가 거절해 검증이 통째로 죽는다(코덱스 17R)
       AND coalesce(t.layout_version, 0) >= 1
       AND public.problem_paper_omr_layout_usable(t.layout) IS TRUE;
    IF exam.paper_omr_card_normalized('{"id":"11111111-1111-4111-8111-111111111111","name":"x","perSheet":90.0}') ->> 'perSheet'
       IS DISTINCT FROM '90' THEN
      RAISE EXCEPTION 'sql122: 칸 수 90.0 이 90 으로 정규화되지 않는다';
    END IF;

    EXECUTE 'SET LOCAL ROLE authenticated';

    -- 쓸 수 없는 카드는 만들 때 거절한다: 90A 아닌 업체 양식 · 칸 수가 다른 스냅샷 · 없는 양식 · 신입생 카드(생성 정보
    --   출결번호 없음 — 좌표는 쓸 수 있다) · 출결번호 칸 없는 좌표(좌표 판정에서 진다) · 객관식+주관식 카드(추천 후보 조건)
    -- 이름은 양식 이름 그대로 — 이름 검사가 아닌 제 까닭(칸 수 안 잠김·칸 수·신입생·주관식)으로 거절되는지 보게(코덱스 29R).
    --   이름만 다른 경우는 따로 하나('90A')
    FOREACH v_bad_card IN ARRAY ARRAY[
      jsonb_build_object('id', v_tv::text, 'name', 'sql122 검증 업체', 'perSheet', 45),
      jsonb_build_object('id', v_t30::text, 'name', 'sql122 검증 30', 'perSheet', 31),
      jsonb_build_object('id', v_t30::text, 'name', '90A', 'perSheet', 30),
      '{"id":"11111111-1111-4111-8111-111111111111","name":"없는 카드","perSheet":30}'::jsonb,
      jsonb_build_object('id', v_tn::text, 'name', 'sql122 검증 신입생', 'perSheet', 30),
      jsonb_build_object('id', v_tg::text, 'name', 'sql122 검증 출결번호 없음', 'perSheet', 30),
      jsonb_build_object('id', v_tm::text, 'name', 'sql122 검증 주관식', 'perSheet', 30)
    ] LOOP
      BEGIN
        PERFORM exam.create_problem_paper('검증용 임시 문제지 나쁜 카드', v_os, jsonb_build_object('omr', true, 'omrCard', v_bad_card));
        RAISE EXCEPTION '③ 칸 수가 안 잠긴 카드로 만들어졌다: %', v_bad_card;
      EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE '고른 OMR 카드(%' THEN RAISE; END IF;
        v_rejected := v_rejected + 1;
      END;
    END LOOP;
    -- 90A 는 된다(운영에 있으면)
    IF v_90a IS NOT NULL THEN
      PERFORM exam.create_problem_paper('검증용 임시 문제지 90A', v_os, jsonb_build_object('omr', true, 'omrCard', v_90a));
    END IF;

    -- 만들기 — 카드가 굳는다 / OMR 아닌 문제지는 카드를 버린다
    v_paper := exam.create_problem_paper('검증용 임시 문제지 카드', v_os, jsonb_build_object('omr', true, 'omrCard', v_card1));
    v_plain := exam.create_problem_paper('검증용 임시 문제지 카드 없음', v_os, jsonb_build_object('omr', false, 'omrCard', v_card1));
    SELECT settings INTO v_set FROM exam.problem_papers WHERE id = v_paper;
    IF v_set -> 'omrCard' IS DISTINCT FROM v_card1 THEN RAISE EXCEPTION '③ 만들 때 카드가 안 굳었다: %', v_set; END IF;
    IF (SELECT settings ? 'omrCard' FROM exam.problem_papers WHERE id = v_plain) THEN
      RAISE EXCEPTION '③ OMR 아닌 문제지에 카드가 남았다';
    END IF;
    -- 카드를 고른 새 문제지는 만들 때부터 반영 대기다(코덱스 36R) — 카드 없는 문제지는 표시가 없다
    EXECUTE 'RESET ROLE';
    IF (SELECT s.edited_at FROM exam.problem_paper_sync_pending s WHERE s.paper_id = v_paper)
       IS DISTINCT FROM (SELECT p.updated_at FROM exam.problem_papers p WHERE p.id = v_paper) THEN
      RAISE EXCEPTION '③ 카드를 고른 새 문제지에 반영 대기 표시가 없거나 시각이 다르다';
    END IF;
    IF EXISTS (SELECT 1 FROM exam.problem_paper_sync_pending WHERE paper_id = v_plain) THEN
      RAISE EXCEPTION '③ OMR 아닌 새 문제지에 반영 대기 표시가 생겼다';
    END IF;
    EXECUTE 'SET LOCAL ROLE authenticated';

    -- 옛 탭 모양(columns · showSource 만) — 카드는 그대로
    SELECT updated_at INTO v_exp FROM exam.problem_papers WHERE id = v_paper;
    SELECT array_agg(id ORDER BY order_index) INTO v_ids FROM exam.problem_paper_items WHERE paper_id = v_paper;
    PERFORM exam.update_problem_paper(v_paper, v_exp, NULL,
      jsonb_build_array(jsonb_build_object('item', v_ids[2]), jsonb_build_object('item', v_ids[1])),
      '{"columns":1,"showSource":true}');
    SELECT settings, updated_at INTO v_set, v_exp FROM exam.problem_papers WHERE id = v_paper;
    IF v_set -> 'omrCard' IS DISTINCT FROM v_card1 OR v_set ->> 'columns' <> '1' THEN
      RAISE EXCEPTION '③ 옛 탭 모양 저장이 카드를 지웠다: %', v_set;
    END IF;
    -- 반영 대기 표는 브라우저 역할이 못 읽는다(sql/103) — 역할을 잠시 되돌려 본다(코덱스 1R)
    EXECUTE 'RESET ROLE';
    IF NOT EXISTS (SELECT 1 FROM exam.problem_paper_sync_pending WHERE paper_id = v_paper) THEN
      RAISE EXCEPTION '③ OMR 문제지를 고쳤는데 반영 대기 표시가 없다';
    END IF;
    EXECUTE 'SET LOCAL ROLE authenticated';

    -- 모양 틀린 카드 — 저장값 그대로
    PERFORM exam.update_problem_paper(v_paper, v_exp, NULL,
      jsonb_build_array(jsonb_build_object('item', v_ids[1]), jsonb_build_object('item', v_ids[2])),
      jsonb_build_object('columns', 2, 'showSource', true, 'omrCard', '{"id":"x","name":"","perSheet":0}'::jsonb));
    SELECT settings, updated_at INTO v_set, v_exp FROM exam.problem_papers WHERE id = v_paper;
    IF v_set -> 'omrCard' IS DISTINCT FROM v_card1 THEN RAISE EXCEPTION '③ 모양 틀린 카드가 저장값을 바꿨다: %', v_set; END IF;

    -- 고치기에서도 칸 수가 안 잠긴 새 카드는 거절한다(저장값은 그대로)
    FOREACH v_bad_card IN ARRAY ARRAY[
      jsonb_build_object('id', v_tv::text, 'name', 'sql122 검증 업체', 'perSheet', 45),
      jsonb_build_object('id', v_t45::text, 'name', 'sql122 검증 45', 'perSheet', 44),
      '{"id":"11111111-1111-4111-8111-111111111111","name":"없는 카드","perSheet":30}'::jsonb
    ] LOOP
      BEGIN
        PERFORM exam.update_problem_paper(v_paper, v_exp, NULL,
          jsonb_build_array(jsonb_build_object('item', v_ids[1]), jsonb_build_object('item', v_ids[2])),
          jsonb_build_object('columns', 2, 'showSource', true, 'omrCard', v_bad_card));
        RAISE EXCEPTION '③ 고치기가 칸 수가 안 잠긴 카드를 받았다: %', v_bad_card;
      EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE '고른 OMR 카드(%' THEN RAISE; END IF;
        v_rejected := v_rejected + 1;
      END;
    END LOOP;
    IF (SELECT settings -> 'omrCard' FROM exam.problem_papers WHERE id = v_paper) IS DISTINCT FROM v_card1 THEN
      RAISE EXCEPTION '③ 거절된 고치기가 카드를 바꿨다';
    END IF;

    -- 저장값 그대로인 카드는 양식이 없어져도 다시 보지 않는다(제목·차례 고치기를 막지 않는다)
    EXECUTE 'RESET ROLE';
    DELETE FROM public.omr_templates WHERE id = v_t30;   -- 검증용 행(이 하위 트랜잭션째 되돌린다)
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM exam.update_problem_paper(v_paper, v_exp, '검증용 임시 문제지 카드 제목만',
      jsonb_build_array(jsonb_build_object('item', v_ids[1]), jsonb_build_object('item', v_ids[2])),
      '{"columns":2,"showSource":true}');
    SELECT settings, updated_at INTO v_set, v_exp FROM exam.problem_papers WHERE id = v_paper;
    IF v_set -> 'omrCard' IS DISTINCT FROM v_card1 THEN
      RAISE EXCEPTION '③ 양식이 없어진 저장 카드가 제목 고치기에서 사라졌다: %', v_set;
    END IF;

    -- 새 카드 — 바뀐다
    PERFORM exam.update_problem_paper(v_paper, v_exp, NULL,
      jsonb_build_array(jsonb_build_object('item', v_ids[1]), jsonb_build_object('item', v_ids[2])),
      jsonb_build_object('columns', 2, 'showSource', true, 'omrCard', v_card2));
    SELECT settings INTO v_set FROM exam.problem_papers WHERE id = v_paper;
    IF v_set -> 'omrCard' IS DISTINCT FROM v_card2 OR v_set ->> 'omr' <> 'true' THEN
      RAISE EXCEPTION '③ 새 카드로 안 바뀌었다: %', v_set;
    END IF;
    -- (판이 오르는지는 한 트랜잭션 안이라 now() 가 같아 여기서 못 본다 — 행 UPDATE 는 sql/103 이 늘 한 번 한다)

    -- OMR 아닌 문제지에 카드를 보내도 남지 않는다(omr 은 저장값)
    SELECT updated_at INTO v_exp FROM exam.problem_papers WHERE id = v_plain;
    SELECT array_agg(id ORDER BY order_index) INTO v_ids FROM exam.problem_paper_items WHERE paper_id = v_plain;
    PERFORM exam.update_problem_paper(v_plain, v_exp, NULL,
      jsonb_build_array(jsonb_build_object('item', v_ids[1]), jsonb_build_object('item', v_ids[2])),
      jsonb_build_object('columns', 2, 'showSource', true, 'omr', true, 'omrCard', v_card2));
    SELECT settings INTO v_set FROM exam.problem_papers WHERE id = v_plain;
    IF v_set ? 'omrCard' OR v_set ->> 'omr' <> 'false' THEN
      RAISE EXCEPTION '③ OMR 아닌 문제지가 카드를 받았다: %', v_set;
    END IF;

    IF v_rejected <> 10 THEN
      RAISE EXCEPTION '③ 쓸 수 없는 카드 거절이 %건이다(10건이어야 한다)', v_rejected;
    END IF;
    EXECUTE 'RESET ROLE';
    RAISE EXCEPTION 'ROLLBACK_VERIFY';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_VERIFY' THEN RAISE; END IF;
  END;

  IF current_user <> session_user THEN
    RAISE EXCEPTION 'sql/122: 역할이 되돌아오지 않았다 (%)', current_user;
  END IF;
  -- 남은 행은 만든 id 로 본다 — 제목으로 찾으면 우연히 같은 제목의 진짜 문제지를 남은 검증 행으로 읽는다(코덱스 2R).
  --   PL/pgSQL 변수는 하위 트랜잭션을 되돌려도 값이 남는다
  IF EXISTS (SELECT 1 FROM exam.problem_papers WHERE id IN (v_paper, v_plain))
     OR EXISTS (SELECT 1 FROM exam.problem_sources WHERE id = v_src)
     OR EXISTS (SELECT 1 FROM exam.problems WHERE id = ANY (coalesce(v_os, '{}')))
     OR EXISTS (SELECT 1 FROM public.omr_templates WHERE id IN (v_t30, v_t45, v_tv, v_tn, v_tg, v_tm)) THEN   -- 만든 id 로(코덱스 54R)
    RAISE EXCEPTION 'sql/122: 검증 문제지·출처·문항·양식이 남았다';
  END IF;
  IF has_function_privilege('authenticated', 'exam.problem_papers_guard_omr_card()', 'EXECUTE') THEN
    RAISE EXCEPTION 'sql/122: 카드 자격 트리거 함수가 브라우저에 열려 있다';
  END IF;
  IF has_function_privilege('authenticated', 'exam.problem_papers_card_pending()', 'EXECUTE') THEN
    RAISE EXCEPTION 'sql/122: 새 카드 문제지 반영 대기 트리거 함수가 브라우저에 열려 있다';
  END IF;
  IF has_function_privilege('authenticated', 'exam.problem_paper_sync_pending_keep_card()', 'EXECUTE')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_problem_paper_sync_pending_keep_card'
                     AND tgrelid = 'exam.problem_paper_sync_pending'::regclass AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'sql/122: 카드 문제지 반영 대기 지우기 가드가 없거나 브라우저에 열려 있다';
  END IF;
  IF COALESCE(current_setting('request.jwt.claims', true), '') <> '' THEN
    RAISE EXCEPTION 'sql/122: 검증 claims 가 남았다';
  END IF;
  IF position('''frozen''' IN pg_get_functiondef('exam.problem_paper_edit_states(uuid[])'::regprocedure)) = 0
     OR position('problem_paper_exam_revision' IN pg_get_functiondef('exam.problem_paper_edit_states(uuid[])'::regprocedure)) = 0
     OR NOT has_function_privilege('authenticated', 'exam.problem_paper_edit_states(uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'sql/122: 고치기 상태에 frozen·받은 판 대조가 없거나 브라우저가 못 부른다';
  END IF;
  IF has_function_privilege('authenticated', 'exam.paper_omr_card_normalized(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'sql/122: 카드 헬퍼가 브라우저에 열려 있다';
  END IF;

  RAISE NOTICE 'sql/122 OK — 옛 문제지 설정 출력 그대로, 경우 표 18건 · 빠진 키 헬퍼 3건, 만들기·고치기에서 카드 굳히기·지키기·바꾸기, 쓸 수 없는 카드 거절 10건(업체·칸 수·없음·신입생·출결번호 칸 없음·주관식·다른 이름) · 없어진 양식의 저장 카드는 그대로 · 고치기 상태에 frozen · 받은 판으로 남은 표시 거두기(동작은 verify_problem_paper_sync_reconcile.sql)(검증용 출처·문항·양식, 전부 되돌림)';
END
$verify122$;
