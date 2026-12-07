-- =============================================
-- 133. 스토리지 열쇠를 누가 가리키는지 빠르게 찾는 색인 — 적재기의 '남의 파일 덮기' 확인용
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/133_storage_key_refs_indexes.sql
-- =============================================
-- 배경(2026-12-07): 적재기(~/.claude/tools/ingest-exam.js)와 복구(--put-storage)는 파일을 바꾸기 전마다
--   "이 열쇠를 다른 시험이나 저장된 문제지가 가리키는가" 를 본다(FOREIGN_REFS_SQL). 색인이 없으면 그 한 번이
--   지문 1만여·문항 5만여 행의 경로 배열과 문제지 스냅샷 전부를 훑는다 — 파일마다 두세 번씩이라 공용 서버를 누른다.
--
-- 만드는 것:
--   ① exam.snapshot_storage_keys(스냅샷) — 문제지 항목 스냅샷이 인쇄에 쓰는 스토리지 열쇠(문항·지문의 그림 경로,
--      이미지 출제면 image_path). 문제지는 만든 뒤 원본이 바뀌어도 스냅샷의 경로로 인쇄한다 — 그 경로의 파일이 덮이면
--      인쇄물에서만 그림이 딴 것이 된다(CLAUDE.md 2026-09-21 '새 파일을 올리고 옛 파일은 남긴다').
--   ② 그 함수 위의 GIN 색인 + 지문·문항 figure_paths GIN + image_path 색인 + 출처 원본·답지 경로 색인.
--   적재기의 질의는 && 와 = ANY 로 이 색인들을 탄다. image_path 는 출제 방식과 상관없이 본다 — 글 출제 문항도 상세 창 '원본 보기'·지문 검수가
--   그 파일을 보여 준다(코덱스 102R, 그래서 부분 색인이 아니다).
--
-- ⚠️ 스냅샷 모양(sql/103 exam.paper_item_snapshot)에 경로 칸을 더하면 ① 도 같이 고칠 것 — 함수 몸이 바뀌면 이 파일이 그 색인을 다시 짓는다
--    (몸의 md5 를 앞뒤로 견준다. 다른 파일에서 함수만 바꾸면 색인이 옛 열쇠로 남으니 반드시 이 파일을 고쳐 다시 돌릴 것).
-- ⚠️ 멱등하다. 색인은 **하나마다 따로 된 트랜잭션**으로 만든다 — 한 트랜잭션에 몰면 먼저 끝난 색인의 쓰기 잠금(SHARE)이 뒤 색인이
--    다 지어질 때까지 남아 선생님 저장이 함께 기다린다(코덱스 94R 표마다 → 107R 색인마다). 표가 작아 하나에 몇 초다. 색인 하나의 문장 상한은
--    60초— 그래서 한 표의 쓰기가 막히는 것은 최악에도 잠금 대기 3초 + 60초다(넘기면 그 색인만 물러나고 다시 돌리면 이어 짓는다).
--    잠금은 3초까지만 기다리고 물러난다
--    (55P03 — 잠시 뒤 다시 돌리면 앞에서 만든 것은 IF NOT EXISTS 로 건너뛴다). CONCURRENTLY 는 실행기(run-sql.js)가 파일을 한 번에
--    보내 트랜잭션 밖 문장으로 못 돌린다.
-- ⚠️ ① 은 브라우저 롤에서 실행 권한을 뺀다(exam 스키마 기본권한이 authenticated 에 주므로 — 배열을 펼치는 RPC 로 열어 둘 까닭이 없다).
--    색인 식의 함수는 행을 쓰는 롤의 EXECUTE 로 검사되므로, problem_paper_items 를 쓰는 길은 전부 SECURITY DEFINER(소유자 postgres)여야 한다 —
--    지금 그렇다(create/update_problem_paper·report_problem, 브라우저 롤은 SELECT 만). 끝의 검증이 이것을 지킨다.
-- =============================================


-- ① 함수 + 권한 + 쓰기 길 검사 + 문제지 항목 색인(한 트랜잭션)
BEGIN;
SET LOCAL lock_timeout = '3s';

-- 바꾸기 전 함수 몸을 적어 둔다 — 몸이 바뀌면 아래에서 색인을 다시 짓는다(코덱스 98R: CREATE OR REPLACE 는 이미 지은 GIN 을 고치지 않아,
-- 경로 추출 규칙을 바꿔 다시 돌려도 색인은 옛 규칙의 열쇠로 남고 && 질의가 새 규칙의 열쇠를 못 찾는다)
SELECT set_config('sql133.old_src',
  coalesce((SELECT md5(p.prosrc) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'exam' AND p.proname = 'snapshot_storage_keys' AND p.proargtypes = '3802'::oidvector), ''), true);

CREATE OR REPLACE FUNCTION exam.snapshot_storage_keys(s JSONB)
RETURNS TEXT[]
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT COALESCE(array_agg(DISTINCT k) FILTER (WHERE k IS NOT NULL AND k <> ''), '{}')
    FROM (
      -- 인쇄와 같은 갈래(blocks.ts imagePathsOf — problemPrintsAsImage·passagePrintsAsImage): 이미지 출제이고 image_path 가 비어 있지 않으면
      -- 그것만, 아니면 figure_paths 만. 이미지 출제로 바꾸기 전 삽화가 스냅샷에 남아 있어도 인쇄하지 않으니 막지 않는다(코덱스 97R)
      -- render_mode 가 없거나 JSON null 이면 글 출제다(인쇄와 같다) — coalesce 없이 NOT 을 걸면 SQL NULL 이 되어 삽화 경로를 하나도 안 냈다(코덱스 117R)
      SELECT CASE WHEN coalesce(s->>'render_mode', '') = 'image' AND coalesce(s->>'image_path', '') <> '' THEN s->>'image_path' END
      UNION ALL SELECT jsonb_array_elements_text(CASE WHEN NOT (coalesce(s->>'render_mode', '') = 'image' AND coalesce(s->>'image_path', '') <> '')
                                                       AND jsonb_typeof(s->'figure_paths') = 'array' THEN s->'figure_paths' ELSE '[]'::jsonb END)
      UNION ALL SELECT CASE WHEN coalesce(s->'passage'->>'render_mode', '') = 'image' AND coalesce(s->'passage'->>'image_path', '') <> '' THEN s->'passage'->>'image_path' END
      UNION ALL SELECT jsonb_array_elements_text(CASE WHEN NOT (coalesce(s->'passage'->>'render_mode', '') = 'image' AND coalesce(s->'passage'->>'image_path', '') <> '')
                                                       AND jsonb_typeof(s->'passage'->'figure_paths') = 'array' THEN s->'passage'->'figure_paths' ELSE '[]'::jsonb END)
    ) x(k)
$$;
COMMENT ON FUNCTION exam.snapshot_storage_keys(JSONB) IS
  '문제지 항목 스냅샷이 인쇄에 쓰는 스토리지 열쇠 — 적재기의 남의 파일 덮기 확인용 색인(sql/133)';
REVOKE EXECUTE ON FUNCTION exam.snapshot_storage_keys(JSONB) FROM PUBLIC, anon, authenticated;
-- 권한을 뺀 함수로 문제지 항목 색인을 만들기 **전에**, 그 표를 쓰는 길이 막히지 않는지 같은 트랜잭션에서 본다 — 통과해야만 함수·권한·색인이
-- 함께 커밋된다(따로 커밋한 뒤 검증이 실패하면 저장 길이 막힌 채 남는다, 코덱스 95R)
-- 표 권한은 exam 기본권한(Ara-system mig254)으로 authenticated 에 INSERT·UPDATE 까지 열려 있고, 직접 쓰기를 막는 것은 RLS 에 쓰기 정책이
-- 없다는 것뿐이다(sql/103 머리 가드). 그 권한을 명시적으로 걷는다 — 읽기(SELECT)·지우기와 SECURITY DEFINER 저장 RPC 는 그대로다(코덱스 96R).
-- ⚠️ mig254 의 'ON ALL TABLES IN SCHEMA exam' GRANT 를 다시 돌리면 되살아난다(RLS 가 여전히 막아 저장은 무관 — 이 파일 재실행의 검사만 멈춘다)
REVOKE INSERT, UPDATE ON exam.problem_paper_items FROM PUBLIC, anon, authenticated;
DO $paths$
BEGIN
  -- 문제지 항목을 쓰는 길은 그 색인 식을 평가한다 — 브라우저 롤이 표에 직접 쓸 수 없고, 쓰는 함수는 전부 DEFINER 이고 그 소유자가 부를 수 있어야 한다
  IF has_table_privilege('authenticated', 'exam.problem_paper_items', 'INSERT')
     OR has_table_privilege('authenticated', 'exam.problem_paper_items', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated 가 problem_paper_items 에 직접 쓸 수 있다 — 색인 함수 권한을 빼면 그 쓰기가 막힌다';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'exam' AND p.prosrc ~* '(insert\s+into|update)\s+exam\.problem_paper_items'
                AND (NOT p.prosecdef OR NOT has_function_privilege(p.proowner, 'exam.snapshot_storage_keys(jsonb)', 'EXECUTE'))) THEN
    RAISE EXCEPTION '문제지 항목을 쓰는 함수 중 DEFINER 가 아니거나 소유자가 snapshot_storage_keys 를 못 부르는 것이 있다';
  END IF;
END $paths$;
SET LOCAL statement_timeout = '60s'; -- 색인 하나의 상한(머리말)
-- 함수 몸이 바뀌었으면 새 색인을 임시 이름으로 **먼저** 짓고, 그다음 옛 색인을 지우고 이름을 바꾼다(같은 트랜잭션 — 원자적 교체).
-- 옛 색인을 먼저 지우면 DROP 의 ACCESS EXCLUSIVE 가 새 GIN 을 짓는 내내 남아 문제지 조회·인쇄까지 막힌다(코덱스 108R). 새로 짓는 동안은
-- 쓰기만 막히고(SHARE), 조회를 막는 것은 끝의 DROP·RENAME 순간뿐이다. 처음 적용이면 옛 색인이 없다
DO $rebuild$
BEGIN
  IF current_setting('sql133.old_src') IS DISTINCT FROM
     (SELECT md5(p.prosrc) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'exam' AND p.proname = 'snapshot_storage_keys' AND p.proargtypes = '3802'::oidvector)
     AND to_regclass('exam.problem_paper_items_storage_keys_idx') IS NOT NULL THEN
    RAISE NOTICE 'sql/133: snapshot_storage_keys 몸이 바뀌어 문제지 항목 색인을 다시 짓는다';
    DROP INDEX IF EXISTS exam.problem_paper_items_storage_keys_new;
    CREATE INDEX problem_paper_items_storage_keys_new ON exam.problem_paper_items USING gin (exam.snapshot_storage_keys(snapshot));
    DROP INDEX exam.problem_paper_items_storage_keys_idx;
    ALTER INDEX exam.problem_paper_items_storage_keys_new RENAME TO problem_paper_items_storage_keys_idx;
  END IF;
END $rebuild$;
CREATE INDEX IF NOT EXISTS problem_paper_items_storage_keys_idx ON exam.problem_paper_items USING gin (exam.snapshot_storage_keys(snapshot));
COMMIT;

-- ② 나머지 색인 — 색인마다 한 트랜잭션(끝난 색인의 쓰기 잠금을 바로 놓는다, 문장 상한 60초 — 머리말)

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE INDEX IF NOT EXISTS passages_figure_paths_idx ON exam.passages USING gin (figure_paths);
COMMIT;

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE INDEX IF NOT EXISTS passages_image_path_key_idx ON exam.passages (image_path);
COMMIT;

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE INDEX IF NOT EXISTS problems_figure_paths_idx ON exam.problems USING gin (figure_paths);
COMMIT;

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE INDEX IF NOT EXISTS problems_image_path_key_idx ON exam.problems (image_path);
COMMIT;

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE INDEX IF NOT EXISTS problem_sources_file_path_idx ON exam.problem_sources (file_path);
COMMIT;

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE INDEX IF NOT EXISTS problem_sources_answer_key_paths_idx ON exam.problem_sources USING gin (answer_key_paths);
COMMIT;

-- ③ 자가 검증 — 함수가 네 칸을 다 줍고, 빈 경로·null·배열 아닌 값은 버리는지
DO $$
DECLARE
  got TEXT[];
BEGIN
  got := exam.snapshot_storage_keys(jsonb_build_object(
    'render_mode', 'image', 'image_path', 'a/img.jpg', 'figure_paths', jsonb_build_array('a/f1.jpg', '', NULL),
    'passage', jsonb_build_object('render_mode', 'text', 'image_path', 'p/img.jpg', 'figure_paths', jsonb_build_array('p/f1.jpg'))));
  IF got IS DISTINCT FROM ARRAY['a/img.jpg', 'p/f1.jpg'] THEN
    RAISE EXCEPTION 'snapshot_storage_keys 검증 실패: %', got;
  END IF;
  -- 이미지 출제인데 image_path 가 비면 글로 인쇄한다 — 그때는 figure_paths
  got := exam.snapshot_storage_keys(jsonb_build_object('render_mode', 'image', 'image_path', '', 'figure_paths', jsonb_build_array('b/f.jpg'),
    'passage', jsonb_build_object('render_mode', 'image', 'image_path', 'q/img.jpg', 'figure_paths', jsonb_build_array('q/old.jpg'))));
  IF got IS DISTINCT FROM ARRAY['b/f.jpg', 'q/img.jpg'] THEN
    RAISE EXCEPTION 'snapshot_storage_keys 이미지 출제 갈래 검증 실패: %', got;
  END IF;
  -- render_mode 가 없거나 JSON null 이면 글 출제 — figure_paths 를 낸다(코덱스 117R)
  got := exam.snapshot_storage_keys(jsonb_build_object('image_path', 'c/img.jpg', 'figure_paths', jsonb_build_array('c/f.jpg'),
    'passage', jsonb_build_object('render_mode', NULL, 'image_path', 'r/img.jpg', 'figure_paths', jsonb_build_array('r/f.jpg'))));
  IF got IS DISTINCT FROM ARRAY['c/f.jpg', 'r/f.jpg'] THEN
    RAISE EXCEPTION 'snapshot_storage_keys 출제 방식 없음 갈래 검증 실패: %', got;
  END IF;
  got := exam.snapshot_storage_keys(jsonb_build_object('figure_paths', 'null'::jsonb, 'passage', NULL));
  IF got IS DISTINCT FROM '{}'::TEXT[] THEN
    RAISE EXCEPTION 'snapshot_storage_keys 빈 스냅샷 검증 실패: %', got;
  END IF;
  IF (SELECT count(*) FROM pg_indexes WHERE schemaname = 'exam' AND indexname IN (
        'problem_paper_items_storage_keys_idx', 'passages_figure_paths_idx', 'problems_figure_paths_idx',
        'passages_image_path_key_idx', 'problems_image_path_key_idx', 'problem_sources_file_path_idx', 'problem_sources_answer_key_paths_idx')) <> 7 THEN
    RAISE EXCEPTION '색인이 다 만들어지지 않았다';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_index x JOIN pg_class c ON c.oid = x.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'exam' AND c.relname IN (
                'problem_paper_items_storage_keys_idx', 'passages_figure_paths_idx', 'problems_figure_paths_idx',
                'passages_image_path_key_idx', 'problems_image_path_key_idx', 'problem_sources_file_path_idx', 'problem_sources_answer_key_paths_idx')
                AND NOT (x.indisvalid AND x.indisready)) THEN
    RAISE EXCEPTION '쓸 수 없는 색인이 있다(indisvalid)';
  END IF;
  -- 브라우저 롤은 못 부른다
  IF has_function_privilege('anon', 'exam.snapshot_storage_keys(jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'exam.snapshot_storage_keys(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'snapshot_storage_keys 를 브라우저 롤이 부를 수 있다';
  END IF;
  RAISE NOTICE 'sql/133 확인: snapshot_storage_keys(브라우저 롤 실행 불가) · 색인 7개 유효';
END $$;
