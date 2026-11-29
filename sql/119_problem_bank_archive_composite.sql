-- =============================================
-- 119. '복합 지문 빼기' — 작품·문법 함수가 '작품이 N편 이상인 지문의 문항은 빼고' 를 받는다
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/119_problem_bank_archive_composite.sql
-- =============================================
-- 배경 (2026-11-29 원장님: "문학 같은 경우에는 딱 1개의 문학만 있는? 요즘은 복합지문이라고 (가) 지문 (나) 지문 함께
--   있는 애들 있잖아. 그런 거 없는 것만 고를 수 있는 기능도 필요해!")
-- 사용자 결정: 복합 지문 = **지문에 등록된 작품이 둘 이상**(`passages.works` 길이 ≥ 2). (가) 시 + (나) 평론처럼 작품이
-- 하나만 등록된 묶음 지문은 남긴다. 체크박스는 늘 보이고 기본은 꺼짐이다.
--
-- 거는 법은 '다른 문제지에 담긴 문항 빼기'(sql/97)와 같다 — **표에도 지문에도 칸을 더하지 않는다**:
--   · 표에서 출발할 때: 앱이 지문을 반조인으로 임베드해 뺀다(`composite_passage:passages!left(id)` +
--     `composite_passage.works->1=not.is.null` + `composite_passage=is.null` — 두 번째 작품이 있는 지문에 딸린 문항을 뺀다).
--   · 작품·문법 함수 결과에는 임베드 필터를 못 건다(운영 PostgREST 14.5) — 그래서 함수 인자 `p_composite_min_works` 다.
-- ⚠️⚠️ **문항·지문 표에 칸을 더하지 말 것.** 기출 공유 사이트 동기화가 출처의 판을 **행 전체 글자**의 md5 로 잰다
--    (exam-share scripts/sync/bank-reader.ts `versionSql` — `md5(p::text)`·`md5(a::text)`). 칸 하나만 더해도 모든 출처가 '바뀜' 이
--    되어 통째로 다시 가져간다. 그리고 그 전에 시도한 두 길은 버렸다(같은 날, 운영에만 잠시 있었다 — 아래 1 이 걷는다):
--    ① 문항 행 복제 칸 + 전파 트리거 — 지문에 작품을 더할 때마다 딸린 문항 **전부**를 고쳐 잠가, 문항·지문을 함께 잡는 쓰기
--       (지문 합치기·문제지 저장·교과서 바꾸기·마이그레이션 자체)와 잠금 차례가 엇갈렸다(코덱스 1~5R 내내 교착 지적),
--       파생값 때문에 문항 판(updated_at)까지 올라 열어 둔 검수 탭이 튕겼다.
--    ② PostgREST 계산 칸(`passage_work_count(exam.problems)`) — 함수 몸에 하위 질의가 있으면 인라인이 안 되어 행마다 행 전체
--       (본문 HTML 까지)를 만들어 넘겼다. 개수 조회가 따뜻해도 13초였다.
-- 비용(2026-11-29, authenticated 롤로 PostgREST 모양을 흉내 낸 개수 조회, 따뜻할 때): 출처만 19 ms · + 복합 빼기 반조인 51 ms ·
--   + 문제지 빼기 반조인 115 ms. 지문 쪽은 복합 지문 부분 인덱스(1-1)의 인덱스 전용 스캔 한 번이다 — 없으면 차가울 때 지문 표를
--   문항 수만큼 읽어 10초를 넘었다.
-- ⚠️ '몇 편부터 복합인가' 는 앱 `passage-type-filter.ts` 의 `COMPOSITE_MIN_WORKS` 가 정하고 이 함수에는 인자로 온다
--    (표 경로의 `works->1` 도 같은 상수에서 나온다 — 분류를 SQL 에 거울로 두지 않는다).
-- ⚠️ **이 파일이 exam.problems_for_archive 의 정식 정의다**(sql/97 을 대신한다 — sql/97 은 이 판이 있는 DB 에서 멈춘다).
--    옛 판(인자 넷·다섯)을 지우고 새로 만든다 — CREATE OR REPLACE 는 인자가 다르면 오버로드를 만들어 PostgREST 가 후보를
--    못 고른다(300). 배포 전 탭의 다섯 인자 호출은 DEFAULT 로 그대로 된다. **앱보다 먼저** 적용한다.
-- 멱등: 정리 단계는 IF EXISTS·글자가 다를 때만, 함수는 지우고 다시 만든다.
-- =============================================

DO $guard$
BEGIN
  IF to_regclass('exam.problems') IS NULL OR to_regclass('exam.passages') IS NULL OR to_regclass('exam.problem_paper_items') IS NULL THEN
    RAISE EXCEPTION 'exam 문제 은행 표가 없습니다 (현재 DB: %). ara-system 과 공유하는 프로젝트에서 실행하세요.',
      current_database();
  END IF;
  -- works 가 늘 배열이어야 jsonb_array_length 가 안 터진다(sql/33·59 의 CHECK)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'exam.passages'::regclass AND conname = 'passages_works_shape') THEN
    RAISE EXCEPTION 'passages_works_shape CHECK 가 없습니다 — sql/33 이 먼저 적용돼야 합니다';
  END IF;
  RAISE NOTICE '대상 DB = % / 롤 = %', current_database(), current_user;
END
$guard$;

-- 잠금 대기를 짧게 — 끊기면 통째로 되돌아가니 조금 뒤 다시 돌리면 된다
SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------
-- 1. 정리 — 같은 날 먼저 적용했던 두 판(위 ①·②)을 걷는다. 이미 걷혔으면 아무것도 안 한다
-- ---------------------------------------------
DO $cleanup$
DECLARE
  v_def TEXT;
  v_new TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'exam' AND table_name = 'problems' AND column_name = 'passage_work_count') THEN
    -- 지문 → 문항 차례 — 선생님 지문 저장과 같은 차례
    LOCK TABLE exam.passages IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE exam.problems IN ACCESS EXCLUSIVE MODE;
    DROP TRIGGER IF EXISTS aa_passage_works_problems ON exam.problems;
    DROP TRIGGER IF EXISTS passages_sync_work_count ON exam.passages;
    DROP TRIGGER IF EXISTS problems_updated_at ON exam.problems;
    CREATE TRIGGER problems_updated_at BEFORE UPDATE ON exam.problems
      FOR EACH ROW EXECUTE FUNCTION exam.update_updated_at();
    ALTER TABLE exam.problems DROP COLUMN passage_work_count;
    RAISE NOTICE '① 복제 칸 판을 걷었다';
  END IF;
  DROP FUNCTION IF EXISTS exam.problems_passage_work_count();
  DROP FUNCTION IF EXISTS exam.sync_passage_work_count_to_problems();
  DROP FUNCTION IF EXISTS exam.passage_work_count(exam.problems);

  -- ① 판이 바꿨던 지문 합치기·문제지 만들기의 잠금 줄을 원래 글자로
  SELECT pg_get_functiondef('exam.merge_passages(uuid,uuid)'::regprocedure) INTO v_def;
  v_new := replace(v_def,
    '  -- 지문 둘을 잡은 바로 뒤 두 지문의 문항을 id 차례로 — 문제지 고치기와 같은 차례(sql/119 3-1)' || E'\n'
    || '  PERFORM 1 FROM exam.problems WHERE passage_id IN (p_target, p_source) ORDER BY id FOR NO KEY UPDATE;' || E'\n' || E'\n', '');
  v_new := replace(v_new,
    '  -- 두 지문의 문항을 먼저, id 차례로 잠근다 — 문제지 고치기와 같은 차례(sql/119 3-2)' || E'\n'
    || '  PERFORM 1 FROM exam.problems WHERE passage_id IN (p_target, p_source) ORDER BY id FOR NO KEY UPDATE;' || E'\n', '');
  v_new := replace(v_new, 'WHERE id = p_target FOR NO KEY UPDATE;', 'WHERE id = p_target FOR UPDATE;');
  v_new := replace(v_new, 'WHERE id = p_source FOR NO KEY UPDATE;', 'WHERE id = p_source FOR UPDATE;');
  IF position('passage_id IN (p_target, p_source) ORDER BY id' IN v_new) > 0 THEN
    RAISE EXCEPTION 'merge_passages 를 원래 글자로 되돌리지 못했다 — 손으로 볼 것';
  END IF;
  IF v_new <> v_def THEN EXECUTE v_new; RAISE NOTICE 'merge_passages 잠금 줄을 원래 글자로 되돌렸다'; END IF;

  SELECT pg_get_functiondef(p.oid) INTO STRICT v_def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'exam' AND p.proname = 'create_problem_paper';
  v_new := replace(v_def,
    'PERFORM 1 FROM exam.problems WHERE id = ANY (p_problem_ids) ORDER BY id FOR UPDATE;',
    'PERFORM 1 FROM exam.problems WHERE id = ANY (p_problem_ids) FOR UPDATE;');
  IF v_new <> v_def THEN EXECUTE v_new; RAISE NOTICE 'create_problem_paper 잠금 줄을 원래 글자로 되돌렸다'; END IF;
END
$cleanup$;

-- ---------------------------------------------
-- 1-1. 복합 지문만 담은 부분 인덱스 — 표 경로 반조인이 지문 표를 읽지 않게 (정지 게이트)
-- ---------------------------------------------
-- 표 경로의 반조인(`composite_passage.works->1=not.is.null`)은 문항마다 지문을 찾는다 — 그냥 두면 차가울 때 지문 표 본문을
-- 문항 수만큼 읽어 첫 조회가 수 초를 넘었다(선생님 역할 실측 10초 — 요청 상한 8초). 복합 지문(2천여 행)만 담은 인덱스면
-- 그 인덱스 전용 스캔 한 번으로 해시 조인이 된다(선생님 역할에서도 쓰인다 — RLS 아래 `->` 가 leakproof 가 아니어도 술어
-- 포함으로 고른다, 2026-11-29 EXPLAIN). ⚠️ 술어는 앱의 `works->1` 과 글자 그대로 짝이다(COMPOSITE_MIN_WORKS = 2) — 기준을
-- 바꾸면 이 인덱스도 바꿀 것. 인덱스는 행 글자를 안 바꾼다(기출 공유 사이트 판 무관).
CREATE INDEX IF NOT EXISTS idx_passages_composite ON exam.passages (id) WHERE (works -> 1) IS NOT NULL;

-- ---------------------------------------------
-- 2. problems_for_archive — 인자 여섯째 `p_composite_min_works` (sql/97 본문 + 조건 한 줄)
-- ---------------------------------------------
DROP FUNCTION IF EXISTS exam.problems_for_archive(text, boolean, text[], jsonb);
DROP FUNCTION IF EXISTS exam.problems_for_archive(text, boolean, text[], jsonb, uuid[]);

CREATE OR REPLACE FUNCTION exam.problems_for_archive(
  p_work_title          TEXT    DEFAULT NULL,
  p_only_work           BOOLEAN DEFAULT FALSE,
  p_grammar_paths       TEXT[]  DEFAULT NULL,
  p_source              JSONB   DEFAULT NULL,
  p_exclude_papers      UUID[]  DEFAULT NULL,
  p_composite_min_works INT     DEFAULT NULL
)
RETURNS SETOF exam.problems
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = exam, pg_temp
  ROWS 300
AS $$
DECLARE
  v_title  TEXT    := NULLIF(btrim(p_work_title), '');
  v_paths  TEXT[]  := CASE WHEN cardinality(p_grammar_paths) > 0 THEN p_grammar_paths END;
  v_only   BOOLEAN := COALESCE(p_only_work, FALSE);
  v_src    JSONB   := COALESCE(p_source, '{}'::jsonb);
  v_grades TEXT[];
  v_where  TEXT[]  := ARRAY[]::text[];
BEGIN
  IF NOT exam.archive_caller_allowed() THEN
    RAISE EXCEPTION '허용되지 않은 계정입니다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_title IS NULL AND v_paths IS NULL THEN
    RAISE EXCEPTION '작품 또는 문법 조건이 필요합니다' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  -- 2편보다 작으면 모든 지문이 '복합' 이 되어 지문 있는 문항이 통째로 빠진다 — 앱 실수를 조용히 받지 않는다
  IF p_composite_min_works IS NOT NULL AND p_composite_min_works < 2 THEN
    RAISE EXCEPTION '복합 지문 기준은 2편 이상이어야 합니다: %', p_composite_min_works USING ERRCODE = 'invalid_parameter_value';
  END IF;
  -- 출처 칸: 앱 source-axes.ts 의 SOURCE_EQ_AXES + grades + exclude_source_type 과 1:1. 모르는 키는 거절(조용히 빠지지 않게)
  IF jsonb_typeof(v_src) <> 'object' OR EXISTS (
       SELECT 1 FROM jsonb_object_keys(v_src) AS k
        WHERE k NOT IN ('source_type', 'school_name', 'year', 'grade', 'semester', 'exam_type', 'textbook', 'title', 'grades', 'exclude_source_type')) THEN
    RAISE EXCEPTION '알 수 없는 출처 조건입니다: %', v_src USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_src ? 'grades' THEN
    IF jsonb_typeof(v_src -> 'grades') <> 'array' THEN
      RAISE EXCEPTION '학년 목록은 배열이어야 합니다' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_grades := ARRAY(SELECT jsonb_array_elements_text(v_src -> 'grades'));
  END IF;

  -- 작품: 배열 포함(@>) — (가)(나) 를 함께 묻는 문항도 어느 작품으로 훑어도 나온다(sql/33).
  --       '그 작품만' 은 같음(=) 을 **더** 건다 — GIN 이 @> 로 좁힌 뒤 recheck 에서 가른다.
  -- 문법: 겹침(&&) — 원소 하나가 경로 하나라 상위 검색은 아래 경로를 나열해 "하나라도" 로 찾는다(sql/21, grammarPathsUnder).
  -- ⚠️ 축 조건은 **걸린 것만 글자로 잇는다**(값은 USING 으로 바인드) — 한 문장에 몰면 generic plan 이 순차 스캔으로 굳을 수 있다.
  -- 출처: '키가 있으면 같음' — '' 도 값이다(미지정인 출처만). exclude_source_type 만 '키가 있으면 다름'(sql/85).
  -- 문제지 빼기: 담긴 문항은 지운 문항이면 problem_id 가 NULL 이라 안 걸린다(sql/97).
  -- 복합 지문 빼기: 지문이 없는 문항·작품이 기준보다 적은 지문의 문항이 남는다(sql/119). 작품·문법으로 좁힌 뒤 지문을 기본 키로 본다.
  IF v_title IS NOT NULL THEN
    v_where := array_append(v_where, 'p.work_titles @> ARRAY[$1]');
    IF v_only THEN v_where := array_append(v_where, 'p.work_titles = ARRAY[$1]'); END IF;
  END IF;
  IF v_paths IS NOT NULL THEN
    v_where := array_append(v_where, 'p.grammar_paths && $2');
  END IF;
  IF cardinality(p_exclude_papers) > 0 THEN
    v_where := array_append(v_where,
      'NOT EXISTS (SELECT 1 FROM exam.problem_paper_items i WHERE i.problem_id = p.id AND i.paper_id = ANY ($5))');
  END IF;
  IF p_composite_min_works IS NOT NULL THEN
    v_where := array_append(v_where,
      'NOT EXISTS (SELECT 1 FROM exam.passages ps WHERE ps.id = p.passage_id AND jsonb_array_length(ps.works) >= $6)');
  END IF;

  RETURN QUERY EXECUTE
    'SELECT p.* FROM exam.problems p JOIN exam.problem_sources s ON s.id = p.source_id WHERE '
    || array_to_string(v_where, ' AND ')
    || $q$
       AND (NOT $3 ? 'source_type' OR s.source_type = $3 ->> 'source_type')
       AND (NOT $3 ? 'school_name' OR s.school_name = $3 ->> 'school_name')
       AND (NOT $3 ? 'year'        OR s.year        = $3 ->> 'year')
       AND (NOT $3 ? 'grade'       OR s.grade       = $3 ->> 'grade')
       AND (NOT $3 ? 'semester'    OR s.semester    = $3 ->> 'semester')
       AND (NOT $3 ? 'exam_type'   OR s.exam_type   = $3 ->> 'exam_type')
       AND (NOT $3 ? 'textbook'    OR s.textbook    = $3 ->> 'textbook')
       AND (NOT $3 ? 'title'       OR s.title       = $3 ->> 'title')
       AND (NOT $3 ? 'exclude_source_type' OR s.source_type <> $3 ->> 'exclude_source_type')
       AND ($4::text[] IS NULL OR s.grade = ANY ($4))$q$
    USING v_title, v_paths, v_src, v_grades, p_exclude_papers, p_composite_min_works;
END;
$$;
COMMENT ON FUNCTION exam.problems_for_archive(text, boolean, text[], jsonb, uuid[], int) IS
  '아카이브 작품·문법 축 — RLS 아래선 @>/&& 가 leakproof 가 아니라 GIN 을 못 타므로(sql/66) 소유자로 돌아 인덱스를 탄다. 출처 칸은 p_source, 문제지 빼기는 p_exclude_papers, 복합 지문 빼기는 p_composite_min_works(PostgREST 14.5 가 함수 결과 임베드에 필터를 못 건다). 앱 queries.ts 가 그 축이 있을 때만 POST 로 부르고 나머지 조건은 PostgREST 가 결과에 건다. sql/72 · 82 · 85 · 97 · 정식 정의 sql/119';
REVOKE ALL ON FUNCTION exam.problems_for_archive(text, boolean, text[], jsonb, uuid[], int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.problems_for_archive(text, boolean, text[], jsonb, uuid[], int) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------
-- 3. 검증 — 정리 결과 · 옛 판이 없는가 · 교직원 JWT 로 불러 복합 빼기가 SQL 과 같은가 · 비우면 그대로 · 기준 1 거절
-- ---------------------------------------------
DO $probe$
DECLARE
  v_user   UUID;
  v_email  TEXT;
  v_path   TEXT;
  v_all    BIGINT;
  v_left   BIGINT;
  v_expect BIGINT;
  v_five   BIGINT;
  v_ok     BOOLEAN := false;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'exam' AND table_name IN ('problems', 'passages') AND column_name IN ('passage_work_count', 'work_count')) THEN
    RAISE EXCEPTION 'sql/119: 문항·지문 표에 작품 수 칸이 있다 — 기출 공유 사이트가 모든 출처를 다시 가져간다';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname IN ('aa_passage_works_problems', 'passages_sync_work_count'))
     OR (SELECT tgqual FROM pg_trigger WHERE tgrelid = 'exam.problems'::regclass AND tgname = 'problems_updated_at') IS NOT NULL
     OR to_regprocedure('exam.passage_work_count(exam.problems)') IS NOT NULL
     OR position('ORDER BY id' IN pg_get_functiondef('exam.merge_passages(uuid,uuid)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'sql/119: 먼저 시도한 판의 흔적이 남아 있다';
  END IF;
  IF to_regclass('exam.idx_passages_composite') IS NULL THEN
    RAISE EXCEPTION 'sql/119: 복합 지문 부분 인덱스가 없다';
  END IF;
  IF to_regprocedure('exam.problems_for_archive(text, boolean, text[], jsonb)') IS NOT NULL
     OR to_regprocedure('exam.problems_for_archive(text, boolean, text[], jsonb, uuid[])') IS NOT NULL THEN
    RAISE EXCEPTION 'sql/119: 옛 판이 남아 있다 — PostgREST 가 후보를 못 고른다';
  END IF;

  SELECT id, email INTO v_user, v_email
    FROM auth.users WHERE email LIKE '%@araeducation.co.kr' ORDER BY created_at LIMIT 1;
  -- 복합 지문에 딸린 문항이 가장 많은 문법 경로 — 빼기가 가르는 것을 볼 수 있는 조합
  SELECT g.path INTO v_path
    FROM exam.problems p JOIN exam.passages ps ON ps.id = p.passage_id
    CROSS JOIN LATERAL unnest(p.grammar_paths) AS g(path)
   WHERE jsonb_array_length(ps.works) >= 2
   GROUP BY g.path ORDER BY count(*) DESC, g.path LIMIT 1;
  IF v_user IS NULL OR v_path IS NULL THEN RAISE NOTICE 'sql/119 probe 건너뜀: 학원 사용자 또는 복합 지문의 문법 문항이 없다'; RETURN; END IF;
  BEGIN
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM set_config('request.jwt.claims', json_build_object(
      'sub', v_user::text, 'role', 'authenticated', 'email', v_email)::text, true);
    -- ⚠️ 셋을 **한 문장**에서 센다 — 문장마다 스냅샷이 다르면(READ COMMITTED) 그 사이 선생님이 태그를 고쳤을 때 헛실패로
    --    마이그레이션이 통째로 되돌아간다(코덱스 16R). STABLE 함수는 부른 문장의 스냅샷을 본다
    SELECT (SELECT count(*) FROM exam.problems p LEFT JOIN exam.passages ps ON ps.id = p.passage_id
             WHERE p.grammar_paths && ARRAY[v_path] AND COALESCE(jsonb_array_length(ps.works), 0) < 2),
           (SELECT count(*) FROM exam.problems_for_archive(NULL, false, ARRAY[v_path], '{}'::jsonb, NULL, NULL)),
           (SELECT count(*) FROM exam.problems_for_archive(NULL, false, ARRAY[v_path], '{}'::jsonb, NULL, 2)),
           -- 배포 전 탭(다섯 인자, 이름으로)은 기본값으로 그대로
           (SELECT count(*) FROM exam.problems_for_archive(p_grammar_paths => ARRAY[v_path], p_source => '{}'::jsonb, p_exclude_papers => NULL))
      INTO v_expect, v_all, v_left, v_five;
    -- 같은 문장의 SQL 과 같아야 한다. '줄었는가' 는 경로를 고른 문장과 스냅샷이 달라 그사이 데이터가 바뀌면 거짓일 수 있어
    -- 알리기만 한다(코덱스 17R — 헛실패로 마이그레이션이 되돌아가지 않게)
    IF v_left <> v_expect OR v_left > v_all THEN
      RAISE EXCEPTION 'sql/119 probe 실패: 「%」 전체 % · 복합 뺀 뒤 % · SQL 기대 %', v_path, v_all, v_left, v_expect;
    END IF;
    IF v_left = v_all THEN
      RAISE WARNING 'sql/119 probe: 「%」 에서 복합 빼기가 아무것도 안 뺐다(그사이 태그가 바뀌었을 수 있다) — 다시 돌려 볼 것', v_path;
    END IF;
    IF v_five <> v_all THEN
      RAISE EXCEPTION 'sql/119 probe 실패: 다섯 인자 호출이 달라졌다 (% ≠ %)', v_five, v_all;
    END IF;
    BEGIN
      PERFORM count(*) FROM exam.problems_for_archive(NULL, false, ARRAY[v_path], '{}'::jsonb, NULL, 1);
    EXCEPTION WHEN invalid_parameter_value THEN v_ok := true;
    END;
    IF NOT v_ok THEN RAISE EXCEPTION 'sql/119 probe 실패: 기준 1편이 통과했다'; END IF;
    RAISE EXCEPTION '__sql119_probe_rollback__';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> '__sql119_probe_rollback__' THEN RAISE; END IF;
  END;
  IF current_user <> session_user THEN RAISE EXCEPTION 'sql/119: 역할이 되돌아가지 않았다'; END IF;
  RAISE NOTICE '✓ sql/119 함수 — 「%」 전체 % → 복합 지문 뺀 뒤 % (SQL 과 같다) · 다섯 인자 호출 그대로 · 기준 1 거절', v_path, v_all, v_left;
END
$probe$;
