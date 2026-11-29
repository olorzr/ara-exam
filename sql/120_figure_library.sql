-- =============================================
-- 120. 교과서별 그림 보관소 — 대표 그림·쓰임 장부, 보관소 버킷 (2026-11-29)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/120_figure_library.sql
-- =============================================
-- 배경 (원장님 2026-11-29 "각 교과서 별로 중요한 이미지는 따로 너가 보관을 했으면 좋겠어 … 문제은행 할 때 가장 깨끗한 사진으로
--   혹은 그걸 새로 그린걸 사용해줬으면 해")
--   · 같은 그림의 가장 맑은 원본(대표 그림)을 교과서·단원별로 보관하고, 문제 은행 그림 칸을 그것으로 바꾼다.
--     도구는 ~/.claude/tools/exam-specs/figure-library/ 이다(서비스 역할·DB 직접 연결). 앱 코드는 그대로다.
--   · 평가문제집 원본 스캔은 400~600dpi 인데 은행 그림은 170dpi 로 줄인 PDF 에서 잘렸다 — 첫 일은 그 칸들을 원본에서 같은 범위·
--     같은 화소 크기로 다시 자른 그림으로 바꾸는 것이다.
--
-- 표 둘(도구 전용 — 앱·계정은 읽지도 쓰지도 못한다: RLS 켬 · 정책 없음 · 권한 회수, sql/116 과 같은 방식)
--   exam.figure_library  대표 그림. 바이트는 보관소 버킷(아래)의 masters/…, 교과서·학년·학기·단원·작품을 함께 적는다.
--   exam.figure_uses     쓰임 = 은행 그림 칸 하나 ↔ 대표 그림. 판정 기록이자 교체 장부(교체와 같은 트랜잭션에 적는다).
--     · 칸의 정체는 source_id + own_md5(시험지 자기 그림 — 적재기·앱이 처음 올린 JPG 의 md5). 재적재로 행 id 가 바뀌어도
--       같은 그림이면 이어진다. row_id 에는 참조 키를 걸지 않는다(행이 지워져도 기록은 남는다).
--     · **검수와 결과물 묶기를 표가 강제한다**: 래스터 결과를 applied/reverted 로 두려면 검수 기록(evidence.verify)이 통과이고,
--       그 기록이 본 자기 그림 md5·결과 sha256·md5·대표 그림 sha256 이 이 행의 값과 같고, 결과 열쇠가 자기 그림 열쇠에서
--       만든 그 이름(`<자기 그림 이름>-c{결과 sha 10}-o{결과 md5 10}.jpg`)이고, 대표 그림 행과 sha 가 맞아야 한다(합성 참조 키).
--       사람 승인 없이 바꾸므로(원장님 결정: 검수 통과면 바로 교체) 이것이 마지막 가드다.
--     · 상태는 noted·ask·applied·reverted·stale. 'pending' 은 없다 — 도구가 source 잠금 아래 한 트랜잭션에서 파일을 올리고
--       장부(applied)와 칸을 함께 바꾼다. 커밋 뒤 자기 그림 파일을 다시 보고 같으면 confirmed_at 을 적는다.
--       되돌린 칸의 restore_path 는 자기 그림 바이트의 보호 사본 이름뿐이다(래스터 `…-c{자기 sha 10}-o{자기 md5 10}.jpg`,
--       SVG 거울 기록은 다시 그리기 도구의 `…-o{자기 md5 10}.jpg`).
--
-- 보관소 버킷 exam-figure-library — 비공개, 정책을 하나도 만들지 않는다 = 서비스 역할만 읽고 쓴다. 은행 버킷(exam-problem-bank)의
--   정책(sql/76·115)·허용 형식·그림 교체 점검(figure-redraw/apply.cjs --audit)과 섞이지 않게 따로 둔다.
--   문항에 거는 결과물은 지금처럼 은행 버킷의 보호된 열쇠(`…-c{sha256 10자}-o{md5 10자}.jpg`, sql/115 가 계정의 만들기·지우기를 막는 모양)에 둔다.
--
-- 되돌리기: 이 파일은 은행 데이터를 바꾸지 않는다. 표·버킷을 없애려면 DROP TABLE exam.figure_uses, exam.figure_library 와
--   보관소 버킷 비우기·지우기(저장소 API). 칸 교체 되돌리기는 도구의 --revert.
-- 멱등.

-- 0) 옛 초안 스키마가 있으면 멈춘다(이 파일은 CREATE … IF NOT EXISTS 라 옛 모양을 고치지 못한다 — 운영엔 적용된 적 없다)
DO $guard$
BEGIN
  IF to_regclass('exam.figure_uses') IS NOT NULL AND (
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'exam' AND table_name = 'figure_uses'
         AND column_name IN ('own_sha256', 'master_sha256', 'confirmed_at')) <> 3
    OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'figure_uses_entry_fk' AND conrelid = to_regclass('exam.figure_uses'))
    OR (SELECT pg_get_indexdef(indexrelid) FROM pg_index WHERE indexrelid = to_regclass('exam.figure_uses_live_uq')) NOT LIKE '%WHERE (state = ''applied''::text)') THEN
    RAISE EXCEPTION 'exam.figure_uses 가 옛 초안 모양이다 — 데이터를 보고 손으로 옮길 것';
  END IF;
  IF to_regclass('exam.figure_library') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'figure_library_id_sha_uq' AND conrelid = to_regclass('exam.figure_library')) THEN
    RAISE EXCEPTION 'exam.figure_library 가 옛 초안 모양이다 — 데이터를 보고 손으로 옮길 것';
  END IF;
END
$guard$;

-- 1) 보관소 버킷 -------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('exam-figure-library', 'exam-figure-library', false, 52428800, ARRAY['image/jpeg', 'image/png', 'image/svg+xml'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2) 대표 그림 ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exam.figure_library (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_key    text NOT NULL,                -- 보관소 버킷 경로 masters/{sha 앞 2자}/{sha256}.{jpg|png|svg}
  master_sha256 text NOT NULL CHECK (master_sha256 ~ '^[0-9a-f]{64}$'),
  master_md5    text NOT NULL CHECK (master_md5 ~ '^[0-9a-f]{32}$'),
  master_mime   text NOT NULL CHECK (master_mime IN ('image/jpeg', 'image/png', 'image/svg+xml')),
  master_px     int[] NOT NULL CHECK (cardinality(master_px) = 2 AND master_px[1] > 0 AND master_px[2] > 0),
  master_ppi    int CHECK (master_ppi IS NULL OR master_ppi BETWEEN 50 AND 2400),
  kind          text NOT NULL DEFAULT '기타' CHECK (kind IN ('사진', '삽화', '만화', '도표', '그래프', '매체 화면', '기타')),
  origin        jsonb NOT NULL CHECK (jsonb_typeof(origin) = 'object' AND origin ? 'type'),
                -- {type:'workbook', folder, book, slug, page, box, ppi} | {type:'bank', source_id, own_md5, job}
  textbooks     text[] NOT NULL DEFAULT '{}', -- exam.publishers.name 스냅샷. 2015 개정 기출에서 온 것은 비운다(채우지 않는다)
  grade         text NOT NULL DEFAULT '',
  semester      text NOT NULL DEFAULT '',
  unit_paths    jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(unit_paths) = 'array'),
  works         jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(works) = 'array'),
  inner_text    text NOT NULL DEFAULT '',
  quality       jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(quality) = 'object'),
  svg_ref       jsonb CHECK (svg_ref IS NULL OR jsonb_typeof(svg_ref) = 'object'), -- {job, bank_path, out_sha} 가리키기만 한다
  superseded_by uuid REFERENCES exam.figure_library(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT figure_library_key_sha CHECK (master_key = 'masters/' || left(master_sha256, 2) || '/' || master_sha256 || '.'
    || CASE master_mime WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/png' THEN 'png' ELSE 'svg' END),
  CONSTRAINT figure_library_id_sha_uq UNIQUE (id, master_sha256)  -- 쓰임 장부의 합성 참조 키용
);
CREATE UNIQUE INDEX IF NOT EXISTS figure_library_master_uq ON exam.figure_library (master_sha256);
CREATE INDEX IF NOT EXISTS figure_library_textbooks_idx ON exam.figure_library USING gin (textbooks);

-- 3) 쓰임 --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exam.figure_uses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id     uuid NOT NULL,                -- 참조 키 없음: 재적재·삭제 뒤에도 남는다
  kind          text NOT NULL CHECK (kind IN ('problems', 'passages')),
  row_id        uuid NOT NULL,
  slot          int  NOT NULL CHECK (slot BETWEEN 1 AND 9),
  own_path      text NOT NULL,
  own_md5       text NOT NULL CHECK (own_md5 ~ '^[0-9a-f]{32}$'),
  own_sha256    text CHECK (own_sha256 IS NULL OR own_sha256 ~ '^[0-9a-f]{64}$'),
  own_px        int[] NOT NULL CHECK (cardinality(own_px) = 2 AND own_px[1] > 0 AND own_px[2] > 0),
  entry_id      uuid,
  master_sha256 text CHECK (master_sha256 IS NULL OR master_sha256 ~ '^[0-9a-f]{64}$'),
  relation      text NOT NULL CHECK (relation IN ('source', 'same', 'marks', 'variant', 'worse', 'none')),
                -- source 이 칸이 대표 그림의 출처(같은 책·같은 범위) · same 같은 그림 · marks 시험지 표시만 다름
                -- variant 내용이 다름(바꾸지 않음) · worse 대표 그림이 못함 · none 짝 없음
  result_kind   text CHECK (result_kind IN ('raster', 'svg')),
  result_path   text,
  result_sha256 text CHECK (result_sha256 IS NULL OR result_sha256 ~ '^[0-9a-f]{64}$'),
  result_md5    text CHECK (result_md5 IS NULL OR result_md5 ~ '^[0-9a-f]{32}$'),
  restore_path  text,                         -- 되돌리며 다시 건 자기 그림(그 열쇠 그대로 또는 그 바이트의 보호 사본)
  evidence      jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(evidence) = 'object'),
                -- {verify:{pass, own_md5, result_sha256, result_md5, master_sha256, by, …}, review:{…}, book_gate:{…}, judge:{…}, swap_id}
  state         text NOT NULL DEFAULT 'noted' CHECK (state IN ('noted', 'ask', 'applied', 'reverted', 'stale')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  applied_at    timestamptz,
  confirmed_at  timestamptz,                  -- 커밋 뒤 자기 그림 파일이 그대로인 것을 확인한 때(없으면 점검이 오류로 본다)
  reverted_at   timestamptz,
  CONSTRAINT figure_uses_entry_fk FOREIGN KEY (entry_id, master_sha256) REFERENCES exam.figure_library (id, master_sha256)
);

ALTER TABLE exam.figure_uses DROP CONSTRAINT IF EXISTS figure_uses_result_check;
ALTER TABLE exam.figure_uses ADD CONSTRAINT figure_uses_result_check CHECK (
  (state IN ('applied', 'reverted'))
  = (result_kind IS NOT NULL AND result_path IS NOT NULL AND result_sha256 IS NOT NULL AND result_md5 IS NOT NULL));
-- 래스터 결과(applied·reverted): 검수 통과 · 검수가 본 해시 = 이 행의 해시 · 결과 열쇠 = 자기 그림 열쇠에서 만든 그 이름 ·
-- 대표 그림이 있고 sha 가 맞음. 빠진 값은 NULL 이 되어 CHECK 를 통과해 버리므로 전체를 COALESCE(…, false) 로 감싼다
ALTER TABLE exam.figure_uses DROP CONSTRAINT IF EXISTS figure_uses_verified_check;
ALTER TABLE exam.figure_uses ADD CONSTRAINT figure_uses_verified_check CHECK (
  result_kind IS DISTINCT FROM 'raster' OR state NOT IN ('applied', 'reverted') OR COALESCE(
        jsonb_typeof(evidence -> 'verify') = 'object'
    AND (evidence -> 'verify' -> 'pass') = 'true'::jsonb
    AND evidence #>> '{verify,own_md5}' = own_md5
    AND evidence #>> '{verify,result_sha256}' = result_sha256
    AND evidence #>> '{verify,result_md5}' = result_md5
    AND evidence #>> '{verify,master_sha256}' = master_sha256
    AND entry_id IS NOT NULL AND master_sha256 IS NOT NULL AND own_sha256 IS NOT NULL
    AND own_path ~ '\.jpg$'
    AND result_path = regexp_replace(own_path, '\.jpg$', '') || '-c' || left(result_sha256, 10) || '-o' || left(result_md5, 10) || '.jpg',
  false));
-- SVG 결과는 다시 그리기 도구(figure_swaps)가 건 것을 거울로 적는 것뿐 — 그 기록을 가리켜야 한다
ALTER TABLE exam.figure_uses DROP CONSTRAINT IF EXISTS figure_uses_svg_check;
ALTER TABLE exam.figure_uses ADD CONSTRAINT figure_uses_svg_check CHECK (
  result_kind IS DISTINCT FROM 'svg' OR COALESCE(evidence ? 'swap_id' AND result_path ~ '-r[0-9a-f]{10}\.svg$', false));
-- 시각 · 되돌린 칸의 restore_path 는 자기 그림 바이트의 보호 사본 이름뿐(전체 이름을 만들어 비교)
ALTER TABLE exam.figure_uses DROP CONSTRAINT IF EXISTS figure_uses_state_time_check;
ALTER TABLE exam.figure_uses DROP CONSTRAINT IF EXISTS figure_uses_restore_check;
ALTER TABLE exam.figure_uses ADD CONSTRAINT figure_uses_restore_check CHECK (
  (state <> 'applied' OR applied_at IS NOT NULL)
  AND (state = 'reverted') = (restore_path IS NOT NULL)
  AND (confirmed_at IS NULL OR state IN ('applied', 'reverted'))
  AND (state <> 'reverted' OR COALESCE(reverted_at IS NOT NULL AND own_path ~ '\.jpg$' AND (
        (result_kind = 'raster' AND restore_path = regexp_replace(own_path, '\.jpg$', '') || '-c' || left(own_sha256, 10) || '-o' || left(own_md5, 10) || '.jpg')
     OR (result_kind = 'svg' AND restore_path = regexp_replace(own_path, '\.jpg$', '') || '-o' || left(own_md5, 10) || '.jpg')), false)));

-- 커밋 뒤 자기 그림이 바뀐 것을 한 번이라도 본 기록(own_changed)이 있으면 사람 판정(human_ok = true, 불리언만) 없이 확인 완료로 두지 못한다
ALTER TABLE exam.figure_uses DROP CONSTRAINT IF EXISTS figure_uses_confirm_check;
ALTER TABLE exam.figure_uses ADD CONSTRAINT figure_uses_confirm_check CHECK (
  confirmed_at IS NULL OR NOT (evidence ? 'own_changed') OR (evidence -> 'human_ok') IS NOT DISTINCT FROM 'true'::jsonb);

CREATE UNIQUE INDEX IF NOT EXISTS figure_uses_live_uq ON exam.figure_uses (kind, row_id, slot) WHERE state = 'applied';
CREATE INDEX IF NOT EXISTS figure_uses_own_idx ON exam.figure_uses (source_id, own_md5);
CREATE INDEX IF NOT EXISTS figure_uses_entry_idx ON exam.figure_uses (entry_id, master_sha256);
CREATE INDEX IF NOT EXISTS figure_uses_row_idx ON exam.figure_uses (row_id);

ALTER TABLE exam.figure_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam.figure_uses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON exam.figure_library, exam.figure_uses FROM PUBLIC, anon, authenticated;

-- 4) 검증 --------------------------------------------------------------------
-- 정책 식의 맨 위 AND 조건 가운데 `bucket_id = '<x>'::text` 의 x(맨 위 OR 가 있거나 없으면 NULL). 따옴표 안은 괄호를 세지 않는다.
-- 도구(apply-lib.cjs policyBucket)와 같은 규칙. 이 세션에만 있는 임시 함수다.
CREATE OR REPLACE FUNCTION pg_temp.figlib_policy_bucket(p_expr text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $f$
DECLARE
  e text := btrim(p_expr); parts text[] := '{}'; part text; depth int; q boolean; st int; i int; ch text; m text[];
  v_wraps boolean;
BEGIN
  IF e IS NULL THEN RETURN NULL; END IF;
  -- 바깥 괄호 한 쌍이 전체를 감싸면 벗긴다(되풀이)
  LOOP
    EXIT WHEN NOT (left(e, 1) = '(' AND right(e, 1) = ')');
    depth := 0; q := false; v_wraps := true;
    FOR i IN 1..length(e) LOOP
      ch := substr(e, i, 1);
      IF q THEN IF ch = '''' THEN q := false; END IF; CONTINUE; END IF;
      IF ch = '''' THEN q := true; ELSIF ch = '(' THEN depth := depth + 1;
      ELSIF ch = ')' THEN depth := depth - 1; IF depth = 0 AND i < length(e) THEN v_wraps := false; EXIT; END IF; END IF;
    END LOOP;
    EXIT WHEN NOT v_wraps;
    e := btrim(substr(e, 2, length(e) - 2));
  END LOOP;
  depth := 0; q := false; st := 1; i := 1;
  WHILE i <= length(e) LOOP
    ch := substr(e, i, 1);
    IF q THEN IF ch = '''' THEN q := false; END IF;
    ELSIF ch = '''' THEN q := true;
    ELSIF ch = '(' THEN depth := depth + 1;
    ELSIF ch = ')' THEN depth := depth - 1;
    ELSIF depth = 0 AND substr(e, i, 4) = ' OR ' THEN RETURN NULL;
    ELSIF depth = 0 AND substr(e, i, 5) = ' AND ' THEN parts := parts || btrim(substr(e, st, i - st)); st := i + 5; i := i + 4;
    END IF;
    i := i + 1;
  END LOOP;
  parts := parts || btrim(substr(e, st));
  FOREACH part IN ARRAY parts LOOP
    WHILE left(part, 1) = '(' AND right(part, 1) = ')' AND part !~ '\) AND \(' LOOP part := btrim(substr(part, 2, length(part) - 2)); END LOOP;
    m := regexp_match(part, '^bucket_id = ''([^'']+)''::text$');
    IF m IS NOT NULL THEN RETURN m[1]; END IF;
  END LOOP;
  RETURN NULL;
END
$f$;

DO $verify$
DECLARE
  v_types   text[];
  v_public  boolean;
  v_entry   uuid;
  v_use     uuid;
  v_ok      boolean;
  v_con     text;
  v_claims  text := current_setting('request.jwt.claims', true);
  v_guard   text := '((bucket_id <> ''exam-problem-bank''::text) OR (name !~* ''-(r[0-9a-f]{10}\.svg|o[0-9a-f]{10}\.jpg)$''::text))';
  v_priv    text;
  v_case    record;
  c_own     text := 'passages/x/figure-1.jpg';
  c_res     text := 'passages/x/figure-1-c' || repeat('d', 10) || '-o' || repeat('e', 10) || '.jpg';
BEGIN
  -- 표: RLS 켬 · 정책 0 · 계정 권한 하나도 없음
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'exam.figure_library'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'exam.figure_uses'::regclass) THEN
    RAISE EXCEPTION '보관소 표에 RLS 가 꺼져 있다';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'exam' AND tablename IN ('figure_library', 'figure_uses')) THEN
    RAISE EXCEPTION '보관소 표에 정책이 있으면 안 된다';
  END IF;
  FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
    IF has_table_privilege('authenticated', 'exam.figure_library', v_priv) OR has_table_privilege('anon', 'exam.figure_library', v_priv)
       OR has_table_privilege('authenticated', 'exam.figure_uses', v_priv) OR has_table_privilege('anon', 'exam.figure_uses', v_priv) THEN
      RAISE EXCEPTION '보관소 표에 계정 권한(%)이 남아 있다', v_priv;
    END IF;
  END LOOP;

  -- 보관소 버킷: 비공개 · 허용 형식 셋 · 이 버킷을 가리키거나 버킷을 가리지 않는 허용 정책 없음
  SELECT allowed_mime_types, public INTO v_types, v_public FROM storage.buckets WHERE id = 'exam-figure-library';
  IF NOT FOUND OR v_public IS DISTINCT FROM false THEN RAISE EXCEPTION '보관소 버킷이 없거나 공개다'; END IF;
  IF NOT COALESCE(v_types @> ARRAY['image/jpeg', 'image/png', 'image/svg+xml'] AND cardinality(v_types) = 3, false) THEN
    RAISE EXCEPTION '보관소 버킷 허용 형식이 예상과 다르다: %', v_types;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
              AND coalesce(qual, '') || coalesce(with_check, '') LIKE '%exam-figure-library%') THEN
    RAISE EXCEPTION '보관소 버킷을 가리키는 저장소 정책이 있다 — 서비스 역할만 써야 한다';
  END IF;
  -- 허용 정책은 명령별 실효 조건(SELECT·DELETE=USING, INSERT=WITH CHECK, UPDATE·ALL=둘 다, WITH CHECK 없으면 USING)마다
  -- 맨 위 AND 에 버킷 조건이 있어야 하고 그 버킷이 보관소가 아니어야 한다(빈 조건 = 모두 허용 → 거절)
  IF pg_temp.figlib_policy_bucket('((bucket_id = ''a''::text) OR true)') IS NOT NULL
     OR pg_temp.figlib_policy_bucket('((name = '') OR (x''::text) AND (bucket_id = ''b''::text))') IS DISTINCT FROM 'b'
     OR pg_temp.figlib_policy_bucket('((bucket_id = ''avatars''::text) AND is_active_staff())') IS DISTINCT FROM 'avatars'
     OR pg_temp.figlib_policy_bucket('true') IS NOT NULL THEN
    RAISE EXCEPTION '정책 판정 함수가 시험 식을 잘못 읽는다';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies p
              CROSS JOIN LATERAL unnest(CASE p.cmd WHEN 'SELECT' THEN ARRAY[p.qual] WHEN 'DELETE' THEN ARRAY[p.qual]
                                                   WHEN 'INSERT' THEN ARRAY[p.with_check] ELSE ARRAY[p.qual, coalesce(p.with_check, p.qual)] END) AS x(expr)
              WHERE p.schemaname = 'storage' AND p.tablename = 'objects' AND p.permissive = 'PERMISSIVE'
                AND coalesce(pg_temp.figlib_policy_bucket(x.expr), 'exam-figure-library') = 'exam-figure-library') THEN
    RAISE EXCEPTION '버킷을 가리지 않거나 보관소 버킷을 여는 허용 정책이 있다';
  END IF;

  -- 은행 버킷은 그대로(sql/115): 있음 · 비공개 · 허용 형식 셋 · 명령별 보호 정책 글자 그대로
  SELECT allowed_mime_types, public INTO v_types, v_public FROM storage.buckets WHERE id = 'exam-problem-bank';
  IF NOT FOUND OR v_public IS DISTINCT FROM false THEN RAISE EXCEPTION '은행 버킷이 없거나 공개다'; END IF;
  IF NOT COALESCE(v_types @> ARRAY['application/pdf', 'image/jpeg', 'image/svg+xml'] AND cardinality(v_types) = 3, false) THEN
    RAISE EXCEPTION '은행 버킷 허용 형식이 바뀌었다: %', v_types;
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND permissive = 'RESTRICTIVE'
        AND roles::text = '{anon,authenticated}' AND (
              (policyname = 'exam_figure_svg_reserved_insert' AND cmd = 'INSERT' AND qual IS NULL AND with_check = v_guard)
           OR (policyname = 'exam_figure_svg_reserved_update' AND cmd = 'UPDATE' AND qual = v_guard AND with_check = v_guard)
           OR (policyname = 'exam_figure_svg_reserved_delete' AND cmd = 'DELETE' AND qual = v_guard AND with_check IS NULL))) <> 3 THEN
    RAISE EXCEPTION '은행 버킷 보호 정책 셋(sql/115)이 없거나 달라졌다';
  END IF;

  -- 검수 묶기 CHECK 가 실제로 막는지, 정상 전이는 되는지 (전부 되돌림)
  BEGIN
    INSERT INTO exam.figure_library (master_key, master_sha256, master_md5, master_mime, master_px, origin)
    VALUES ('masters/aa/' || repeat('a', 64) || '.jpg', repeat('a', 64), repeat('b', 32), 'image/jpeg', ARRAY[10, 10], '{"type":"verify"}')
    RETURNING id INTO v_entry;
    -- 통과해야 하는 행
    INSERT INTO exam.figure_uses (source_id, kind, row_id, slot, own_path, own_md5, own_sha256, own_px, entry_id, master_sha256, relation,
                                  result_kind, result_path, result_sha256, result_md5, evidence, state, applied_at)
    VALUES (gen_random_uuid(), 'passages', gen_random_uuid(), 1, c_own, repeat('c', 32), repeat('7', 64), ARRAY[10, 10], v_entry, repeat('a', 64), 'source',
            'raster', c_res, repeat('d', 64), repeat('e', 32),
            jsonb_build_object('verify', jsonb_build_object('pass', true, 'own_md5', repeat('c', 32), 'result_sha256', repeat('d', 64),
                                                            'result_md5', repeat('e', 32), 'master_sha256', repeat('a', 64))),
            'applied', now())
    RETURNING id INTO v_use;
    -- 막혀야 하는 행들 — 막은 제약 이름까지 본다
    FOR v_case IN SELECT * FROM (VALUES
        (1, 'figure_uses_verified_check', c_res, '{}'::jsonb, repeat('a', 64), c_own),
        (2, 'figure_uses_verified_check', c_res, jsonb_build_object('verify', jsonb_build_object('pass', true, 'own_md5', repeat('c', 32), 'result_sha256', repeat('9', 64), 'result_md5', repeat('e', 32), 'master_sha256', repeat('a', 64))), repeat('a', 64), c_own),
        (3, 'figure_uses_verified_check', 'passages/x/figure-1-c' || repeat('f', 10) || '-o' || repeat('e', 10) || '.jpg', NULL, repeat('a', 64), c_own),
        (4, 'figure_uses_verified_check', 'passages/y/figure-1-c' || repeat('d', 10) || '-o' || repeat('e', 10) || '.jpg', NULL, repeat('a', 64), c_own),
        (5, 'figure_uses_verified_check', 'passages/x/figure-2-c' || repeat('d', 10) || '-o' || repeat('e', 10) || '.jpg', NULL, repeat('a', 64), c_own),
        (6, 'figure_uses_verified_check', c_res, jsonb_build_object('verify', jsonb_build_object('pass', 'true', 'own_md5', repeat('c', 32), 'result_sha256', repeat('d', 64), 'result_md5', repeat('e', 32), 'master_sha256', repeat('a', 64))), repeat('a', 64), c_own),
        (7, 'figure_uses_entry_fk', c_res, jsonb_build_object('verify', jsonb_build_object('pass', true, 'own_md5', repeat('c', 32), 'result_sha256', repeat('d', 64), 'result_md5', repeat('e', 32), 'master_sha256', repeat('8', 64))), repeat('8', 64), c_own),
        (8, 'figure_uses_live_uq', c_res, NULL, repeat('a', 64), c_own)
      ) AS t(n, want, rpath, ev, msha, opath)
    LOOP
      v_ok := false; v_con := NULL;
      BEGIN
        INSERT INTO exam.figure_uses (source_id, kind, row_id, slot, own_path, own_md5, own_sha256, own_px, entry_id, master_sha256, relation,
                                      result_kind, result_path, result_sha256, result_md5, evidence, state, applied_at)
        SELECT u.source_id, 'passages', CASE WHEN v_case.n = 8 THEN u.row_id ELSE gen_random_uuid() END, 1, v_case.opath, repeat('c', 32), repeat('7', 64),
               ARRAY[10, 10], v_entry, v_case.msha, 'source', 'raster', v_case.rpath, repeat('d', 64), repeat('e', 32),
               COALESCE(v_case.ev, u.evidence), 'applied', now()
          FROM exam.figure_uses u WHERE u.id = v_use;
      EXCEPTION WHEN check_violation OR foreign_key_violation OR unique_violation THEN
        GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME;
        v_ok := v_con = v_case.want;
      END;
      IF NOT v_ok THEN RAISE EXCEPTION '% 번째 나쁜 행: % 가 막아야 하는데 %', v_case.n, v_case.want, COALESCE(v_con, '막지 않음'); END IF;
    END LOOP;
    -- 되돌림: 엉뚱한 복구 경로는 거절, 보호 사본 이름은 허용, 자기 그림 열쇠 그대로도 허용
    v_ok := false; v_con := NULL;
    BEGIN
      UPDATE exam.figure_uses SET state = 'reverted', reverted_at = now(), restore_path = 'passages/x/figure-9.jpg' WHERE id = v_use;
    EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME; v_ok := v_con = 'figure_uses_restore_check';
    END;
    IF NOT v_ok THEN RAISE EXCEPTION '엉뚱한 복구 경로를 막지 못했다 (%)', COALESCE(v_con, '막지 않음'); END IF;
    v_ok := false; v_con := NULL;
    BEGIN
      UPDATE exam.figure_uses SET state = 'reverted', reverted_at = now(), restore_path = own_path WHERE id = v_use;
    EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME; v_ok := v_con = 'figure_uses_restore_check';
    END;
    IF NOT v_ok THEN RAISE EXCEPTION '래스터를 자기 그림 열쇠 그대로 되돌리는 것을 막지 못했다 (%)', COALESCE(v_con, '막지 않음'); END IF;
    v_ok := false; v_con := NULL;
    BEGIN
      UPDATE exam.figure_uses SET confirmed_at = now(), evidence = evidence || '{"own_changed":{"path":"x"},"human_ok":"true"}' WHERE id = v_use;
    EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME; v_ok := v_con = 'figure_uses_confirm_check';
    END;
    IF NOT v_ok THEN RAISE EXCEPTION '바뀐 것을 본 칸의 자동 확인을 막지 못했다 (%)', COALESCE(v_con, '막지 않음'); END IF;
    -- human_ok 키가 아예 없을 때도 막아야 한다(NULL 비교가 CHECK 를 통과해 버리지 않게)
    v_ok := false; v_con := NULL;
    BEGIN
      UPDATE exam.figure_uses SET confirmed_at = now(), evidence = evidence || '{"own_changed":{"path":"x"}}' WHERE id = v_use;
    EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME; v_ok := v_con = 'figure_uses_confirm_check';
    END;
    IF NOT v_ok THEN RAISE EXCEPTION 'human_ok 없이 바뀐 것을 본 칸의 확인을 막지 못했다 (%)', COALESCE(v_con, '막지 않음'); END IF;
    -- 불리언 true 면 허용
    UPDATE exam.figure_uses SET confirmed_at = now(), evidence = evidence || '{"own_changed":{"path":"x"},"human_ok":true}' WHERE id = v_use;
    UPDATE exam.figure_uses SET evidence = evidence - 'own_changed' - 'human_ok' WHERE id = v_use;
    UPDATE exam.figure_uses SET state = 'reverted', reverted_at = now(),
           restore_path = 'passages/x/figure-1-c' || repeat('7', 10) || '-o' || repeat('c', 10) || '.jpg' WHERE id = v_use;
    IF (SELECT state FROM exam.figure_uses WHERE id = v_use) <> 'reverted' THEN RAISE EXCEPTION '정상 되돌림 전이가 안 됐다'; END IF;
    -- SVG 거울 기록: 다시 그리기 도구의 되돌림 이름만(다른 폴더 거절)
    INSERT INTO exam.figure_uses (source_id, kind, row_id, slot, own_path, own_md5, own_px, relation, result_kind, result_path, result_sha256, result_md5,
                                  evidence, state, applied_at)
    VALUES (gen_random_uuid(), 'passages', gen_random_uuid(), 1, c_own, repeat('c', 32), ARRAY[10, 10], 'same', 'svg',
            'passages/x/figure-1-r' || repeat('1', 10) || '.svg', repeat('1', 64), repeat('2', 32), '{"swap_id":"x"}', 'applied', now())
    RETURNING id INTO v_entry;
    v_ok := false; v_con := NULL;
    BEGIN
      UPDATE exam.figure_uses SET state = 'reverted', reverted_at = now(), restore_path = 'passages/y/figure-1-o' || repeat('c', 10) || '.jpg' WHERE id = v_entry;
    EXCEPTION WHEN check_violation THEN GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME; v_ok := v_con = 'figure_uses_restore_check';
    END;
    IF NOT v_ok THEN RAISE EXCEPTION 'SVG 다른 폴더 복구 경로를 막지 못했다 (%)', COALESCE(v_con, '막지 않음'); END IF;
    UPDATE exam.figure_uses SET state = 'reverted', reverted_at = now(), restore_path = 'passages/x/figure-1-o' || repeat('c', 10) || '.jpg' WHERE id = v_entry;
    RAISE EXCEPTION 'ROLLBACK_VERIFY';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_VERIFY' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM exam.figure_library WHERE origin->>'type' = 'verify') OR EXISTS (SELECT 1 FROM exam.figure_uses WHERE own_path = c_own) THEN
    RAISE EXCEPTION '검증용 행이 남았다';
  END IF;

  -- 선생님·익명 계정이 보관소 버킷을 못 보고 못 올리는지 (sql/76 검증 방식, 되돌림). 준비가 안 되면 실패다
  BEGIN
    INSERT INTO storage.objects (bucket_id, name) VALUES ('exam-figure-library', 'verify/figure-library-verify.jpg');
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM set_config('request.jwt.claims', json_build_object(
      'sub', gen_random_uuid()::text, 'role', 'authenticated', 'email', 'verify@araeducation.co.kr')::text, true);
    IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'exam-figure-library') <> 0 THEN
      RAISE EXCEPTION '선생님 계정이 보관소 버킷을 본다';
    END IF;
    v_ok := false;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name) VALUES ('exam-figure-library', 'verify/teacher.jpg');
    EXCEPTION WHEN insufficient_privilege THEN v_ok := true;
    END;
    IF NOT v_ok THEN RAISE EXCEPTION '선생님 계정이 보관소 버킷에 올린다'; END IF;
    EXECUTE 'SET LOCAL ROLE anon';
    PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'exam-figure-library') <> 0 THEN
      RAISE EXCEPTION '익명 계정이 보관소 버킷을 본다';
    END IF;
    v_ok := false;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name) VALUES ('exam-figure-library', 'verify/anon.jpg');
    EXCEPTION WHEN insufficient_privilege THEN v_ok := true;
    END;
    IF NOT v_ok THEN RAISE EXCEPTION '익명 계정이 보관소 버킷에 올린다'; END IF;
    RAISE NOTICE '보관소 버킷 검증: 선생님·익명 읽기 0행 · 올리기 거절 (되돌림)';
    RAISE EXCEPTION 'ROLLBACK_VERIFY';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_VERIFY' THEN RAISE; END IF;
  END;
  IF current_user <> session_user THEN RAISE EXCEPTION '저장소 검증 뒤 역할이 되돌아가지 않았다 (%)', current_user; END IF;
  IF COALESCE(current_setting('request.jwt.claims', true), '') <> COALESCE(v_claims, '') THEN RAISE EXCEPTION '저장소 검증 뒤 JWT 설정이 되돌아가지 않았다'; END IF;
  IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'exam-figure-library' AND name LIKE 'verify/%') THEN
    RAISE EXCEPTION '저장소 검증용 행이 되돌아가지 않았다';
  END IF;

  RAISE NOTICE '✓ 그림 보관소: exam.figure_library · exam.figure_uses (도구 전용) · 버킷 exam-figure-library (서비스 역할만)';
END
$verify$;

DROP FUNCTION pg_temp.figlib_policy_bucket(text);
