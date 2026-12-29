-- =============================================
-- 147. 비공개 보관함 — 평가문제집 · 자습서 · 출판사 문제는 원장만 본다 (2026-12-29)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/147_private_vault.sql
-- =============================================
-- 배경 (원장님, 2026-12-29)
--   내신 기출마다 비슷한 유형의 문제를 이어 두려고, 맥에만 있던 자습서 · 출판사 문제 · 평가문제집을 문제 은행에 올린다.
--   "남들은 안보이게" — 보는 사람은 원장님뿐이다.
--
-- 왜 기출 표(problem_sources · passages · problems)에 넣고 가리지 않는가
--   기출 표의 RLS 를 조여도 RLS 를 건너뛰는 DEFINER 함수(archive_facets · problems_for_archive · create/update_problem_paper ·
--   report_problem …)와 모두가 받는 패싯 캐시가 새는 길이 된다. 표가 다르면 그 함수들 · 기출 공유 동기화 · 앞으로 만들 함수가
--   이 자료를 아예 모른다. 기출 표의 source_type CHECK(sql/143)는 그대로 세 유형을 거절하고, 여기 CHECK 는 세 유형만 받는다.
--
-- 만드는 것
--   ① exam.vault_sources · vault_passages · vault_problems — 기출 표와 칸이 같다(LIKE). 앱은 **읽기만**(원장 한 사람),
--      쓰기는 맥의 적재기(~/.claude/tools/ingest-vault.js, postgres 직결)뿐이다 — 정본은 맥의 정리 파일(specs)이다.
--   ② 값을 채우는 트리거 둘 — 작품 제목을 대장 표기로 맞추고(기출과 제목이 같아야 이어진다) 지문의 작품 · 영역 · 검색 글을 채운다.
--      ⚠️ 대장(work_title_canon)에 새 제목을 **등록하지 않는다**(읽기만) — 비공개 자료에만 있는 작품명이 선생님 화면의 대장에 새지 않게.
--      ⚠️ 패싯 dirty · 감사 · 미니모의 트리거는 붙이지 않는다 — 5만 문항을 넣어도 매분 도는 패싯 재계산이 깨지 않는다.
--   ③ 저장소 버킷 exam-vault(비공개) — 원장만 읽는다(여는 정책 하나 + **제한 정책** 하나 — 누가 저장소에 넓은 허용 정책을
--      더해도 이 버킷은 안 열린다). 열쇠는 passages|problems/{id}/figure-{n}-{내용값}.jpg — 내용이 바뀌면 새 열쇠라, 적재가 도중에
--      멈춰도 옛 문항이 가리키는 그림이 바뀌지 않는다.
--
-- ⚠️ 원장 이메일 리터럴 자리가 는다(표 셋 + 버킷 하나) — src/lib/constants.ts ADMIN_EMAIL 과 같아야 한다(vault-policy.test.ts 가 대조).
--    exam.is_owner_email() 은 브라우저 롤에 EXECUTE 가 없어 정책에서 못 부른다(sql/103).
-- ⚠️ 대장 표기가 나중에 바뀌면(alias_work_title) 보관함 제목은 저절로 안 따라온다 — ingest-vault.js --retitle 로 다시 맞춘다.
-- 멱등: IF NOT EXISTS · CREATE OR REPLACE · DROP … IF EXISTS. run-sql.js 는 파일 전체를 한 트랜잭션으로 보낸다 — 검증이 실패하면
--   통째로 되돌아간다.
-- ⛳️ 되돌릴 때: DROP TABLE exam.vault_problems, exam.vault_passages, exam.vault_sources; 함수 둘; 정책 "exam_vault_select" · "exam_vault_owner_only" 와
--    버킷(파일을 먼저 비운다). 정본이 맥에 있어 잃는 것이 없다.
-- =============================================

DO $guard$
BEGIN
  IF to_regclass('exam.problem_sources') IS NULL OR to_regclass('exam.passages') IS NULL OR to_regclass('exam.problems') IS NULL
     OR to_regclass('storage.objects') IS NULL OR to_regprocedure('exam.is_allowed_domain()') IS NULL
     OR to_regprocedure('exam.canonicalize_works(jsonb)') IS NULL OR to_regprocedure('exam.canonicalize_work_titles(text[])') IS NULL THEN
    RAISE EXCEPTION 'exam 문제 은행 표나 작품 제목 함수가 없다 (현재 DB: %) — 공유 프로젝트에서 실행할 것', current_database();
  END IF;
END
$guard$;

-- ---------------------------------------------
-- 1. 표 셋 — 칸 · 기본값 · NOT NULL · CHECK 는 기출 표에서 본뜬다. 색인 · 외래키 · 트리거 · 정책은 따로 단다
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS exam.vault_sources  (LIKE exam.problem_sources INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
CREATE TABLE IF NOT EXISTS exam.vault_passages (LIKE exam.passages        INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
CREATE TABLE IF NOT EXISTS exam.vault_problems (LIKE exam.problems        INCLUDING DEFAULTS INCLUDING CONSTRAINTS);

-- 만든 그 순간부터 잠근다 — 스키마 기본 권한이 authenticated 에 쓰기를 줄 수 있다
ALTER TABLE exam.vault_sources  ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam.vault_passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam.vault_problems ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON exam.vault_sources, exam.vault_passages, exam.vault_problems FROM PUBLIC, anon, authenticated;
GRANT SELECT ON exam.vault_sources, exam.vault_passages, exam.vault_problems TO authenticated;
GRANT ALL    ON exam.vault_sources, exam.vault_passages, exam.vault_problems TO service_role;

-- 유형 CHECK — 비공개 세 유형만. 기출 표(sql/143)와 겹치는 값이 하나도 없다
ALTER TABLE exam.vault_sources DROP CONSTRAINT IF EXISTS problem_sources_source_type_check;
ALTER TABLE exam.vault_sources DROP CONSTRAINT IF EXISTS vault_sources_source_type_check;
ALTER TABLE exam.vault_sources ADD CONSTRAINT vault_sources_source_type_check
  CHECK (source_type IN ('평가문제집', '자습서', '출판사 문제'));

DO $keys$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'exam.vault_sources'::regclass AND contype = 'p') THEN
    ALTER TABLE exam.vault_sources ADD CONSTRAINT vault_sources_pkey PRIMARY KEY (id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'exam.vault_passages'::regclass AND contype = 'p') THEN
    ALTER TABLE exam.vault_passages ADD CONSTRAINT vault_passages_pkey PRIMARY KEY (id);
    ALTER TABLE exam.vault_passages ADD CONSTRAINT vault_passages_source_id_fkey
      FOREIGN KEY (source_id) REFERENCES exam.vault_sources(id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'exam.vault_problems'::regclass AND contype = 'p') THEN
    ALTER TABLE exam.vault_problems ADD CONSTRAINT vault_problems_pkey PRIMARY KEY (id);
    ALTER TABLE exam.vault_problems ADD CONSTRAINT vault_problems_source_id_fkey
      FOREIGN KEY (source_id) REFERENCES exam.vault_sources(id) ON DELETE CASCADE;
    ALTER TABLE exam.vault_problems ADD CONSTRAINT vault_problems_passage_id_fkey
      FOREIGN KEY (passage_id) REFERENCES exam.vault_passages(id) ON DELETE SET NULL;
  END IF;
END
$keys$;

CREATE INDEX IF NOT EXISTS idx_vault_sources_book     ON exam.vault_sources  (textbook, grade, semester, source_type);
CREATE INDEX IF NOT EXISTS idx_vault_passages_source  ON exam.vault_passages (source_id);
CREATE INDEX IF NOT EXISTS idx_vault_problems_source  ON exam.vault_problems (source_id, number);
CREATE INDEX IF NOT EXISTS idx_vault_problems_passage ON exam.vault_problems (passage_id);
CREATE INDEX IF NOT EXISTS idx_vault_problems_works   ON exam.vault_problems USING gin (work_titles);
CREATE INDEX IF NOT EXISTS idx_vault_problems_grammar ON exam.vault_problems USING gin (grammar_paths);

COMMENT ON TABLE exam.vault_sources  IS '비공개 보관함 출처(평가문제집·자습서·출판사 문제) — 원장만 읽는다. 쓰기는 맥의 ingest-vault.js 뿐 (sql/147)';
COMMENT ON TABLE exam.vault_passages IS '비공개 보관함 지문 — 원장만 읽는다 (sql/147)';
COMMENT ON TABLE exam.vault_problems IS '비공개 보관함 문항 — 원장만 읽는다 (sql/147)';

-- ---------------------------------------------
-- 2. 값 채우기 — 기출 쪽 트리거(works 3종 · passage_area · search_text · updated_at)가 하는 일을 한 번에. 대장에는 등록하지 않는다
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION exam.vault_passages_fill()
RETURNS TRIGGER LANGUAGE plpgsql
SET search_path = exam, pg_temp
AS $$
BEGIN
  NEW.works      := exam.canonicalize_works(NEW.works);
  NEW.title      := array_to_string(exam.works_titles(NEW.works), ' · ');
  NEW.author     := exam.works_authors(NEW.works);
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 문항에 작품이 적혀 있으면 그대로(〈보기〉 작품을 묻는 문항), 비었으면 지문의 작품을 물려받는다. 영역은 늘 지문에서 —
-- 적재기가 지문을 먼저, 문항을 나중에 쓴다
CREATE OR REPLACE FUNCTION exam.vault_problems_fill()
RETURNS TRIGGER LANGUAGE plpgsql
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_works JSONB;
  v_area  TEXT;
BEGIN
  IF NEW.passage_id IS NOT NULL THEN
    SELECT p.works, p.area_path[1] INTO v_works, v_area FROM exam.vault_passages p WHERE p.id = NEW.passage_id;
    IF cardinality(NEW.work_titles) = 0 THEN NEW.work_titles := exam.works_titles(v_works); END IF;
  END IF;
  NEW.work_titles  := exam.canonicalize_work_titles(NEW.work_titles);
  NEW.work_title   := array_to_string(NEW.work_titles, ' · ');
  NEW.passage_area := COALESCE(v_area, '');
  NEW.search_text  := lower(btrim(regexp_replace(regexp_replace(
    COALESCE(NEW.stem_html, '') || ' ' ||
    COALESCE((SELECT string_agg(c, ' ') FROM jsonb_array_elements_text(NEW.choices) AS t(c)), '') || ' ' ||
    COALESCE(NEW.work_title, ''),
    '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g')));
  NEW.updated_at   := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION exam.vault_passages_fill(), exam.vault_problems_fill() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS vault_passages_fill ON exam.vault_passages;
CREATE TRIGGER vault_passages_fill BEFORE INSERT OR UPDATE ON exam.vault_passages
  FOR EACH ROW EXECUTE FUNCTION exam.vault_passages_fill();
DROP TRIGGER IF EXISTS vault_problems_fill ON exam.vault_problems;
CREATE TRIGGER vault_problems_fill BEFORE INSERT OR UPDATE ON exam.vault_problems
  FOR EACH ROW EXECUTE FUNCTION exam.vault_problems_fill();

-- ---------------------------------------------
-- 3. 읽기는 원장만 — sql/142 의 reference_texts 와 같은 꼴
-- ---------------------------------------------
DROP POLICY IF EXISTS "Director can read vault_sources" ON exam.vault_sources;
CREATE POLICY "Director can read vault_sources" ON exam.vault_sources
  FOR SELECT TO authenticated
  USING (
    (select auth.role()) = 'authenticated' AND (select exam.is_allowed_domain())
    AND (select auth.jwt() ->> 'email') = 'ara0723@araeducation.co.kr'
  );
DROP POLICY IF EXISTS "Director can read vault_passages" ON exam.vault_passages;
CREATE POLICY "Director can read vault_passages" ON exam.vault_passages
  FOR SELECT TO authenticated
  USING (
    (select auth.role()) = 'authenticated' AND (select exam.is_allowed_domain())
    AND (select auth.jwt() ->> 'email') = 'ara0723@araeducation.co.kr'
  );
DROP POLICY IF EXISTS "Director can read vault_problems" ON exam.vault_problems;
CREATE POLICY "Director can read vault_problems" ON exam.vault_problems
  FOR SELECT TO authenticated
  USING (
    (select auth.role()) = 'authenticated' AND (select exam.is_allowed_domain())
    AND (select auth.jwt() ->> 'email') = 'ara0723@araeducation.co.kr'
  );

-- ---------------------------------------------
-- 4. 저장소 — 비공개 버킷 하나, 원장만 읽는다(올리기 · 지우기 정책은 없다 — 적재기는 service_role)
-- ---------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('exam-vault', 'exam-vault', false, 52428800, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "exam_vault_select" ON storage.objects;
CREATE POLICY "exam_vault_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'exam-vault'
    AND (select exam.is_allowed_domain())
    AND (select auth.jwt() ->> 'email') = 'ara0723@araeducation.co.kr'
  );

-- 허용 정책은 서로 OR 로 묶인다 — 다른 저장소 정책이 넓게 열려도 이 버킷만은 원장이 아니면 막는다(제한 정책은 AND).
-- ⚠️ 모든 버킷의 조회에 걸리므로 exam 스키마 함수를 부르지 않는다(anon 은 exam 에 못 들어가 다른 버킷 조회까지 죽는다).
DROP POLICY IF EXISTS "exam_vault_owner_only" ON storage.objects;
CREATE POLICY "exam_vault_owner_only" ON storage.objects
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (bucket_id <> 'exam-vault' OR (select auth.jwt() ->> 'email') = 'ara0723@araeducation.co.kr')
  WITH CHECK (bucket_id <> 'exam-vault' OR (select auth.jwt() ->> 'email') = 'ara0723@araeducation.co.kr');

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------
-- 검증 ① 모양 — RLS 켜짐 · 정책은 표마다 원장 SELECT 하나 · 쓰기 권한 없음 · 트리거는 채우기 하나뿐
-- ---------------------------------------------
DO $verify_shape$
DECLARE
  t   TEXT;
  v_n INT;
BEGIN
  FOREACH t IN ARRAY ARRAY['vault_sources', 'vault_passages', 'vault_problems'] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('exam.' || t)::regclass) THEN
      RAISE EXCEPTION 'sql/147: exam.% 의 RLS 가 꺼져 있다', t;
    END IF;
    SELECT count(*) INTO v_n FROM pg_policies WHERE schemaname = 'exam' AND tablename = t;
    IF v_n <> 1 OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'exam' AND tablename = t AND cmd = 'SELECT'
                                AND position('ara0723@araeducation.co.kr' IN qual) > 0) THEN
      RAISE EXCEPTION 'sql/147: exam.% 의 정책이 원장 읽기 하나가 아니다 (%개)', t, v_n;
    END IF;
    IF has_table_privilege('authenticated', 'exam.' || t, 'INSERT') OR has_table_privilege('authenticated', 'exam.' || t, 'UPDATE')
       OR has_table_privilege('authenticated', 'exam.' || t, 'DELETE') OR has_table_privilege('authenticated', 'exam.' || t, 'TRUNCATE')
       OR has_table_privilege('anon', 'exam.' || t, 'SELECT') THEN
      RAISE EXCEPTION 'sql/147: exam.% 에 브라우저 롤 쓰기 권한이나 anon 읽기가 남았다', t;
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
   WHERE c.relnamespace = 'exam'::regnamespace AND c.relname LIKE 'vault\_%' AND NOT tg.tgisinternal
     AND c.relname IN ('vault_sources', 'vault_passages', 'vault_problems');
  IF v_n <> 2 THEN RAISE EXCEPTION 'sql/147: 보관함 트리거가 둘이 아니다 (%개)', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'exam_vault_owner_only'
                  AND permissive = 'RESTRICTIVE' AND cmd = 'ALL' AND roles @> ARRAY['anon', 'authenticated']::name[]) THEN
    RAISE EXCEPTION 'sql/147: 버킷 제한 정책이 없다';
  END IF;
  IF (SELECT public FROM storage.buckets WHERE id = 'exam-vault') THEN RAISE EXCEPTION 'sql/147: exam-vault 버킷이 공개다'; END IF;
END
$verify_shape$;

-- ---------------------------------------------
-- 검증 ② 실제로 읽어 본다 — 선생님 0행 · 원장 보임 · anon 거절 · 대장에 안 샘 · 두 표의 유형이 안 섞임 (전부 되돌림)
-- ---------------------------------------------
DO $verify_read$
DECLARE
  v_uid   UUID;
  v_src   UUID;
  v_psg   UUID;
  v_n     INT;
  v_ok    BOOLEAN;
  v_title TEXT := '검증용 없는 작품 sql147';
  v_row   exam.vault_problems%ROWTYPE;
BEGIN
  SELECT s.user_id INTO v_uid FROM exam.problem_sources s LIMIT 1;
  IF v_uid IS NULL THEN RAISE NOTICE 'sql/147: 계정이 없어 읽기 검증은 건너뛴다 (신규 환경)'; RETURN; END IF;

  BEGIN
    INSERT INTO exam.vault_sources (source_type, title, user_id) VALUES ('자습서', '__sql147_probe__', v_uid) RETURNING id INTO v_src;
    INSERT INTO exam.vault_passages (source_id, html, area_path, works, user_id)
      VALUES (v_src, '<p>가</p>', ARRAY['문학'], jsonb_build_array(jsonb_build_object('label', '', 'title', v_title, 'author', '')), v_uid)
      RETURNING id INTO v_psg;
    INSERT INTO exam.vault_problems (source_id, passage_id, number, question_type, stem_html, choices, user_id)
      VALUES (v_src, v_psg, 1, '객관식', '<p>발문 <b>ABC</b></p>', '["하나","둘"]', v_uid) RETURNING * INTO v_row;
    IF v_row.work_titles IS DISTINCT FROM ARRAY[v_title] OR v_row.passage_area <> '문학' OR position('abc 하나 둘' IN v_row.search_text) = 0 THEN
      RAISE EXCEPTION 'sql/147: 채우기 트리거가 어긋났다 — % / % / %', v_row.work_titles, v_row.passage_area, v_row.search_text;
    END IF;
    IF EXISTS (SELECT 1 FROM exam.work_title_canon WHERE title = v_title) THEN
      RAISE EXCEPTION 'sql/147: 비공개 작품명이 대장에 등록됐다';
    END IF;
    -- 문항에 적힌 작품은 지문 것으로 덮지 않는다
    INSERT INTO exam.vault_problems (source_id, passage_id, number, question_type, work_titles, user_id)
      VALUES (v_src, v_psg, 2, '객관식', ARRAY[v_title || ' 둘'], v_uid) RETURNING * INTO v_row;
    IF v_row.work_titles IS DISTINCT FROM ARRAY[v_title || ' 둘'] THEN
      RAISE EXCEPTION 'sql/147: 문항에 적은 작품이 지문 작품으로 덮였다 — %', v_row.work_titles;
    END IF;
    INSERT INTO storage.objects (bucket_id, name) VALUES ('exam-vault', 'problems/__sql147_probe__/figure-1.jpg');

    -- 두 표의 유형은 섞이지 않는다
    v_ok := false;
    BEGIN INSERT INTO exam.problem_sources (source_type, title, user_id) VALUES ('자습서', '__sql147_probe__', v_uid);
    EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'sql/147: 기출 표에 자습서가 들어갔다'; END IF;
    v_ok := false;
    BEGIN INSERT INTO exam.vault_sources (source_type, title, user_id) VALUES ('내신기출', '__sql147_probe__', v_uid);
    EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'sql/147: 보관함에 내신기출이 들어갔다'; END IF;

    -- 선생님 계정 — 아무것도 안 보이고 못 쓴다
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'verify-a@araeducation.co.kr')::text, true);
    SELECT (SELECT count(*) FROM exam.vault_sources) + (SELECT count(*) FROM exam.vault_passages) + (SELECT count(*) FROM exam.vault_problems)
         + (SELECT count(*) FROM storage.objects WHERE bucket_id = 'exam-vault') INTO v_n;
    IF v_n <> 0 THEN RAISE EXCEPTION 'sql/147: 선생님 계정에 보관함이 %행 보인다', v_n; END IF;
    v_ok := false;
    BEGIN INSERT INTO exam.vault_sources (source_type, title, user_id) VALUES ('자습서', '__sql147_probe__', v_uid);
    EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'sql/147: 선생님 계정이 보관함에 썼다'; END IF;

    -- 원장 이메일이라도 바깥 롤이면 안 된다 · 원장 계정이면 보인다
    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', 'ara0723@araeducation.co.kr')::text, true);
    IF (SELECT count(*) FROM exam.vault_sources WHERE id = v_src) <> 1 OR (SELECT count(*) FROM exam.vault_passages WHERE id = v_psg) <> 1
       OR (SELECT count(*) FROM exam.vault_problems WHERE source_id = v_src) <> 2
       OR (SELECT count(*) FROM storage.objects WHERE bucket_id = 'exam-vault' AND name = 'problems/__sql147_probe__/figure-1.jpg') <> 1 THEN
      RAISE EXCEPTION 'sql/147: 원장 계정에 보관함이 안 보인다';
    END IF;

    SET LOCAL ROLE anon;
    v_ok := false;
    BEGIN PERFORM 1 FROM exam.vault_problems LIMIT 1;
    EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'sql/147: anon 이 보관함을 읽는다'; END IF;
    -- 저장소 조회 자체는 anon 에게도 그대로 된다(제한 정책이 오류를 내지 않는다) · 이 버킷은 0개
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'exam-vault') THEN RAISE EXCEPTION 'sql/147: anon 이 보관함 파일을 본다'; END IF;
    PERFORM 1 FROM storage.objects WHERE bucket_id <> 'exam-vault' LIMIT 1;

    RAISE EXCEPTION 'sql147_probe_done';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'sql147_probe_done' THEN RAISE; END IF;
  END;

  IF EXISTS (SELECT 1 FROM exam.vault_sources WHERE title = '__sql147_probe__') THEN RAISE EXCEPTION 'sql/147: 검증 행이 남았다'; END IF;
  RAISE NOTICE 'sql/147: 보관함 — 선생님 0행 · 원장만 읽음 · 유형 안 섞임 · 대장에 안 샘 확인(되돌림)';
END
$verify_read$;
