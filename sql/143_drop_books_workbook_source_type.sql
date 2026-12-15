-- =============================================
-- 143. 책 만들기를 걷는다 ② — 책 표 둘을 지우고, 출처 유형에서 '평가문제집' 을 빼고, 저장소 정책의 books/ 좁힘을 푼다 (2026-12-16)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/143_drop_books_workbook_source_type.sql
-- =============================================
-- ⚠️ 순서: sql/142 적용 → 앱 배포(책 화면 없음) → 평가문제집 문항·지문·출처와 저장소 파일 삭제(별도 도구
--    ~/.claude/tools/exam-specs/workbook-removal-2026-12-16/remove.cjs, 보관본 ~/Backups/ara-exam/workbook-removal-2026-12-16/)
--    → `remove.cjs --check` 0행 → **이 파일**. 머리 가드가 앞 단계가 끝났는지 본다 — 하나라도 남았으면 아무것도 안 바꾸고 멈춘다.
-- ⚠️ 조용한 시간에 돌린다 — 출처 표 CHECK 를 바꾸는 동안 exam.problem_sources 를 ACCESS EXCLUSIVE 로 잡고(작은 표라 순간이다),
--    끝에서 storage.objects 를 NOWAIT 로 잠근다(저장소가 바쁘면 바로 실패 → 통째로 되돌아간다 → 잠시 뒤 다시).
--
-- 바뀌는 것
--   ① DROP TABLE exam.book_chapters, exam.books — CASCADE 없이. 기댄 뷰·정책·함수가 있으면 DROP 이 실패해 통째로 되돌아간다.
--      두 표의 트리거·정책·색인·GRANT 는 표와 함께 없어진다. 트리거 함수(enforce_user_id_from_auth · lock_user_id_on_update ·
--      update_updated_at · audit_problem_bank)는 다른 표가 함께 쓰므로 남는다. 감사 로그의 옛 books 행은 그대로(14일 보관).
--   ② exam.problem_sources.source_type CHECK — '평가문제집' 을 뺀다(sql/80 이 더했다). 평가문제집은 이제 맥에만 있다 —
--      적재 스크립트가 다시 운영에 넣지 못하게 DB 가 막는다. 앱의 타입 유니온·표시 라벨은 옛 문제지 스냅샷이 읽어서 남는다.
--   ③ 저장소 버킷 exam-problem-bank 의 허용 정책 셋(select · insert · delete) — sql/76 이 더한 `books/`(책 표지 그림) 원장 좁힘을
--      걷고 sql/17 의 원래 모양으로 되돌린다(도메인 계정 · 버킷 조건만). `books/` 아래 파일은 0개다(가드가 본다).
--      제한 정책(sql/115 의 그림 열쇠 보호 · sql/138 의 지우기·덮어쓰기 보호)은 손대지 않는다.
--
-- ⚠️ 정식 정의가 옮겨 온다: source_type CHECK(sql/80 → 여기), 저장소 허용 정책 셋(sql/17 → sql/76 → 여기 — 모양은 sql/17 과
--    같아 sql/17 을 다시 돌려도 같은 정책이 된다). sql/80 을 다시 돌리면 '평가문제집' 이 되살아난다 — 돌리지 말 것.
--    sql/76 · 77 · 78 은 새 DB 를 번호 차례로 세울 때를 위해 자리에 둔다(103·122 가 책 표를 요구) — 운영에서 다시 돌리면 책 표가 되살아난다.
-- ⚠️ 옛 데이터 고치기 파일(sql/110 · 124 · 125 · 126 · 129 등)은 책 쪽 수를 비우는 문장(UPDATE exam.books …)을 담고 있어 이 파일 뒤에는
--    다시 돌릴 수 없다 — 이미 적용한 한 번짜리 파일이라 손대지 않는다.
-- 멱등: 이미 지운 표는 건너뛰고(IF EXISTS), CHECK 와 저장소 정책은 이미 목표 모양이면 건너뛴다(잠그지 않는다).
-- run-sql.js 는 파일 전체를 한 트랜잭션으로 보낸다 — 가드·검증이 실패하면 통째로 되돌아간다.
-- ⛳️ 되돌릴 때: 표는 보관본(--export 의 NDJSON)과 sql/76 · 77 · 78 로 다시 만들고, CHECK 는 sql/80, 저장소는
--    sql/76_books.sql 의 저장소 블록 + `DROP POLICY "exam_problem_bank_no_books_insert" ON storage.objects`(제한 정책이 AND 로 걸려
--    남기면 표지 올리기가 원장도 막힌다, 코덱스 3R). 평가문제집 행은 remove.cjs 보관본에서 다시 넣는다.
-- =============================================

DO $guard$
DECLARE
  v_n     BIGINT;
  v_list  TEXT;
BEGIN
  IF to_regclass('exam.problem_sources') IS NULL OR to_regclass('exam.problem_papers') IS NULL
     OR to_regclass('storage.objects') IS NULL OR to_regprocedure('exam.is_allowed_domain()') IS NULL THEN
    RAISE EXCEPTION 'exam.problem_sources · problem_papers · storage.objects · is_allowed_domain() 이 없다 (현재 DB: %) — 공유 프로젝트에서 실행할 것',
      current_database();
  END IF;
  -- sql/142 가 먼저다(고치기·상태 RPC 가 책 표를 안 읽어야 표를 지울 수 있다 — 아래 함수 훑기도 이것을 잡지만 까닭을 또렷이 말한다)
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'exam' AND tablename = 'reference_texts'
                  AND policyname = 'Director can read reference_texts') THEN
    RAISE EXCEPTION 'sql/142 를 먼저 적용하세요 (원장 읽기 정책이 없다 — 고치기 RPC 가 아직 책 표를 읽을 수 있다)';
  END IF;

  -- ① 책 표가 비었다(운영 12-16 실측 0행 — 그사이 누가 넣었으면 멈춘다).
  --    세기 전에 두 표를 ACCESS EXCLUSIVE 로 잡아 DROP 까지 쥔다 — 배포 전 열어 둔 탭의 저장이 센 뒤·지우기 전에 끼지 못하게(코덱스 1R)
  SET LOCAL lock_timeout = '5s';
  IF to_regclass('exam.book_chapters') IS NOT NULL THEN
    EXECUTE 'LOCK TABLE exam.book_chapters IN ACCESS EXCLUSIVE MODE';
  END IF;
  IF to_regclass('exam.books') IS NOT NULL THEN
    EXECUTE 'LOCK TABLE exam.books IN ACCESS EXCLUSIVE MODE';
  END IF;
  IF to_regclass('exam.books') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM exam.books' INTO v_n;
    IF v_n <> 0 THEN RAISE EXCEPTION 'exam.books 가 %행이다 — 비어 있어야 지운다(보관 뒤 직접 살펴볼 것)', v_n; END IF;
  END IF;
  IF to_regclass('exam.book_chapters') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM exam.book_chapters' INTO v_n;
    IF v_n <> 0 THEN RAISE EXCEPTION 'exam.book_chapters 가 %행이다 — 비어 있어야 지운다', v_n; END IF;
  END IF;

  -- ② 평가문제집 출처가 없다(문항·지문은 출처에 매달려 있다 — 삭제 도구가 먼저 지운다)
  SELECT count(*) INTO v_n FROM exam.problem_sources WHERE source_type = '평가문제집';
  IF v_n <> 0 THEN
    RAISE EXCEPTION '평가문제집 출처가 %개 남았다 — remove.cjs --delete-db 와 --check 를 먼저 끝낼 것', v_n;
  END IF;

  -- ③ 문제 은행 버킷의 books/ 아래 파일이 없다(책 표지 그림 — 좁힘을 풀면 선생님 모두에게 열린다)
  SELECT count(*) INTO v_n FROM storage.objects WHERE bucket_id = 'exam-problem-bank' AND name LIKE 'books/%';
  IF v_n <> 0 THEN
    RAISE EXCEPTION '저장소 exam-problem-bank 의 books/ 아래 파일이 %개 남았다 — remove.cjs --delete-storage 를 먼저 끝낼 것', v_n;
  END IF;

  -- ④ 책 표를 읽고 쓰는 함수가 없다(plpgsql 은 지운 표를 부를 때에야 죽는다 — 지우기 전에 본문으로 찾는다). 시스템 스키마 밖 전부
  SELECT string_agg(n.nspname || '.' || p.proname, ', ' ORDER BY n.nspname, p.proname) INTO v_list
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\_%'
     AND (p.prosrc ILIKE '%exam.books%' OR p.prosrc ILIKE '%exam.book\_chapters%');
  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION '책 표를 부르는 함수가 남았다 — sql/142 를 적용했는지, 다른 함수가 책 표를 읽는지 볼 것: %', v_list;
  END IF;
END
$guard$;

-- ---------------------------------------------
-- 1. 책 표 둘 — CASCADE 없이(기댄 것이 있으면 실패해 되돌아간다). 장 → 책 차례(장이 책을 참조한다)
-- ---------------------------------------------
DROP TABLE IF EXISTS exam.book_chapters;
DROP TABLE IF EXISTS exam.books;

-- ---------------------------------------------
-- 2. 출처 유형 CHECK — '평가문제집' 을 뺀다 (sql/80 의 정의에서 하나 빼기). 이미 목표 모양이면 건너뛴다(표를 잠그지 않는다)
-- ---------------------------------------------
-- ⚠️ 값 목록은 앱 `ProblemSourceType` 과 다르다 — 앱은 옛 문제지 스냅샷('평가문제집' 출처)을 읽으려고 그 값을 타입에 남긴다.
DO $source_type$
DECLARE
  v_def TEXT;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO v_def FROM pg_constraint c
   WHERE c.conrelid = 'exam.problem_sources'::regclass AND c.conname = 'problem_sources_source_type_check';
  IF v_def IS NOT NULL AND position('평가문제집' IN v_def) = 0
     AND v_def LIKE '%''내신기출''%' AND v_def LIKE '%''모의고사''%' AND v_def LIKE '%''문제집''%' AND v_def LIKE '%''프린트''%' THEN
    RETURN;
  END IF;
  ALTER TABLE exam.problem_sources DROP CONSTRAINT IF EXISTS problem_sources_source_type_check;
  ALTER TABLE exam.problem_sources ADD CONSTRAINT problem_sources_source_type_check
    CHECK (source_type IN ('내신기출', '모의고사', '문제집', '프린트'));
END
$source_type$;

-- ---------------------------------------------
-- 검증 ① 표 · CHECK — 책 표 없음, '평가문제집' 넣기는 check_violation, 다른 유형은 들어간다 (되돌림)
-- ---------------------------------------------
-- 교직원 JWT 로 넣어 본다(sql/80 자가 검증과 같은 방법 — 출처 user_id 를 트리거가 JWT 에서 채운다)
DO $verify_tables$
DECLARE
  v_def     TEXT;
  v_user    UUID;
  v_email   TEXT;
  v_id      UUID;
  v_blocked BOOLEAN := false;
  v_con     TEXT;
BEGIN
  IF to_regclass('exam.books') IS NOT NULL OR to_regclass('exam.book_chapters') IS NOT NULL THEN
    RAISE EXCEPTION 'sql/143: 책 표가 남았다';
  END IF;
  SELECT pg_get_constraintdef(c.oid) INTO v_def FROM pg_constraint c
   WHERE c.conrelid = 'exam.problem_sources'::regclass AND c.conname = 'problem_sources_source_type_check';
  IF v_def IS NULL OR position('평가문제집' IN v_def) > 0 THEN
    RAISE EXCEPTION 'sql/143: 출처 유형 CHECK 가 없거나 평가문제집이 남았다: %', v_def;
  END IF;

  SELECT id, email INTO v_user, v_email
    FROM auth.users WHERE email LIKE '%@araeducation.co.kr' ORDER BY created_at LIMIT 1;
  IF v_user IS NULL THEN
    RAISE NOTICE 'sql/143: 학원 도메인 계정이 없어 넣기 검증은 건너뛴다 (신규 환경)';
  ELSE
    BEGIN
      EXECUTE 'SET LOCAL ROLE authenticated';
      PERFORM set_config('request.jwt.claims', json_build_object(
        'sub', v_user::text, 'role', 'authenticated', 'email', v_email)::text, true);
      BEGIN
        INSERT INTO exam.problem_sources (source_type, title, grade, semester, textbook, publisher)
          VALUES ('평가문제집', '__sql143_probe__', '중2', '1학기', '동아', '동아출판');
      EXCEPTION WHEN check_violation THEN
        GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME;
        v_blocked := v_con = 'problem_sources_source_type_check';
      END;
      -- 다른 CHECK 에 걸려 막힌 것이 아니라 유형 CHECK 에 막혔는지 본다
      IF NOT v_blocked THEN RAISE EXCEPTION '평가문제집 출처가 유형 CHECK 에 막히지 않았다 (걸린 제약: %)', v_con; END IF;
      INSERT INTO exam.problem_sources (source_type, title, school_name, year, grade, semester, exam_type)
        VALUES ('내신기출', '__sql143_probe__', '검증중', '2026', '중2', '1학기', '중간')
        RETURNING id INTO v_id;
      IF v_id IS NULL THEN RAISE EXCEPTION '내신기출 출처가 안 들어갔다'; END IF;
      RAISE EXCEPTION 'ROLLBACK_VERIFY';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'ROLLBACK_VERIFY' THEN RAISE; END IF;
    END;
    IF current_user <> session_user THEN RAISE EXCEPTION 'sql/143: 역할이 되돌아가지 않았다 (%)', current_user; END IF;
    IF EXISTS (SELECT 1 FROM exam.problem_sources WHERE title = '__sql143_probe__') THEN
      RAISE EXCEPTION 'sql/143: 검증 출처가 남았다';
    END IF;
  END IF;
  RAISE NOTICE 'sql/143 표 검증: 책 표 없음 · source_type %', v_def;
END
$verify_tables$;

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------
-- 3. 저장소 허용 정책 셋 — sql/17 의 원래 모양(books/ 좁힘 없음). sql/138 의 관용구:
--    이미 그 모양이면 storage.objects 를 잠그지 않고, 다르면 기다리지 않고(NOWAIT) 잠근 뒤 바꾼다(저장소가 바쁘면 바로 실패).
--    ⚠️ 파일 맨 끝에 둔다 — 잡은 ACCESS EXCLUSIVE 는 커밋까지 가서, 앞에 두면 그동안 저장소 전체(그림 보기·올리기)가 멈춘다.
-- ---------------------------------------------
DO $storage$
DECLARE
  v_expr CONSTANT TEXT := $q$((bucket_id = 'exam-problem-bank'::text) AND exam.is_allowed_domain())$q$;
  v_ok   INT;
BEGIN
  SELECT count(*) INTO v_ok FROM pg_policies
   WHERE schemaname = 'storage' AND tablename = 'objects' AND permissive = 'PERMISSIVE'
     AND roles = '{authenticated}'::name[]
     AND ((policyname = 'exam_problem_bank_select' AND cmd = 'SELECT' AND qual = v_expr AND with_check IS NULL)
       OR (policyname = 'exam_problem_bank_insert' AND cmd = 'INSERT' AND qual IS NULL AND with_check = v_expr)
       OR (policyname = 'exam_problem_bank_delete' AND cmd = 'DELETE' AND qual = v_expr AND with_check IS NULL));
  IF v_ok = 3 AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                            AND policyname = 'exam_problem_bank_no_books_insert' AND permissive = 'RESTRICTIVE') THEN
    RETURN;
  END IF;
  LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE NOWAIT;
  -- 잠근 뒤 books/ 를 다시 센다 — 머리 가드와 잠금 사이에 옛 탭의 표지 올리기가 커밋됐으면 좁힘을 풀지 않는다(코덱스 1R)
  IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'exam-problem-bank' AND name LIKE 'books/%') THEN
    RAISE EXCEPTION '저장소 books/ 아래 파일이 그사이 생겼다 — 좁힘을 풀지 않는다(파일을 보관·삭제한 뒤 다시)';
  END IF;
  DROP POLICY IF EXISTS "exam_problem_bank_select" ON storage.objects;
  CREATE POLICY "exam_problem_bank_select" ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'exam-problem-bank' AND exam.is_allowed_domain());
  DROP POLICY IF EXISTS "exam_problem_bank_insert" ON storage.objects;
  CREATE POLICY "exam_problem_bank_insert" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'exam-problem-bank' AND exam.is_allowed_domain());
  DROP POLICY IF EXISTS "exam_problem_bank_delete" ON storage.objects;
  CREATE POLICY "exam_problem_bank_delete" ON storage.objects
    FOR DELETE TO authenticated
    USING (bucket_id = 'exam-problem-bank' AND exam.is_allowed_domain());
  -- 걷은 books/ 접두에는 새 파일을 못 올리게 한다 — 배포 전 열어 둔 표지 편집이 이 파일 뒤에 그림을 올리면 표 없이 남은 표지가
  -- 좁힘이 풀린 버킷에서 모든 선생님에게 보인다(코덱스 2R). 다른 버킷·다른 접두는 그대로 통과한다
  DROP POLICY IF EXISTS "exam_problem_bank_no_books_insert" ON storage.objects;
  CREATE POLICY "exam_problem_bank_no_books_insert" ON storage.objects
    AS RESTRICTIVE FOR INSERT TO authenticated
    WITH CHECK (bucket_id <> 'exam-problem-bank' OR name NOT LIKE 'books/%');
END
$storage$;

-- ---------------------------------------------
-- 검증 ② 저장소 정책 · 함수 — 셋 다 있고 books/ · 원장 조건이 없다, 책 표를 부르는 함수가 없다 (읽기만)
-- ---------------------------------------------
-- 저장소 행을 넣어 보는 검증은 하지 않는다 — 위에서 잡은 storage.objects 잠금을 커밋까지 오래 끌지 않게(모양으로 본다)
DO $verify_storage$
DECLARE
  v_n    INT;
  v_list TEXT;
BEGIN
  SELECT count(*) INTO v_n FROM pg_policies
   WHERE schemaname = 'storage' AND tablename = 'objects' AND permissive = 'PERMISSIVE'
     AND roles = '{authenticated}'::name[]
     AND ((policyname = 'exam_problem_bank_select' AND cmd = 'SELECT')
       OR (policyname = 'exam_problem_bank_insert' AND cmd = 'INSERT')
       OR (policyname = 'exam_problem_bank_delete' AND cmd = 'DELETE'))
     AND coalesce(qual, with_check) LIKE '%exam-problem-bank%'
     AND coalesce(qual, with_check) LIKE '%is_allowed_domain()%'
     AND coalesce(qual, '') || coalesce(with_check, '') NOT LIKE '%books/%'
     AND coalesce(qual, '') || coalesce(with_check, '') NOT LIKE '%ara0723%';
  IF v_n <> 3 THEN
    RAISE EXCEPTION 'sql/143: 문제 은행 버킷 허용 정책 셋이 sql/17 모양이 아니다 (%/3)', v_n;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
                  AND policyname = 'exam_problem_bank_no_books_insert' AND permissive = 'RESTRICTIVE' AND cmd = 'INSERT'
                  AND with_check LIKE '%books/%') THEN
    RAISE EXCEPTION 'sql/143: books/ 올리기 막음 정책(exam_problem_bank_no_books_insert)이 없다';
  END IF;

  SELECT string_agg(n.nspname || '.' || p.proname, ', ') INTO v_list
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg\_%'
     AND (p.prosrc ILIKE '%exam.books%' OR p.prosrc ILIKE '%exam.book\_chapters%');
  IF v_list IS NOT NULL THEN
    RAISE EXCEPTION 'sql/143: 책 표를 부르는 함수가 있다: %', v_list;
  END IF;

  RAISE NOTICE 'sql/143 OK — 책 표 둘 지움 · 출처 유형에서 평가문제집 뺌(넣기 check_violation) · 저장소 허용 정책 셋 sql/17 모양 · 책 참조 함수 0';
END
$verify_storage$;
