-- =============================================
-- 131. 닮은 작품명 검사를 빠르게 — 결과는 sql/51 과 같다
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/131_work_title_suspects_fast.sql
-- =============================================
-- 배경(2026-12-07): 적재기(~/.claude/tools/ingest-exam.js)가 작품 하나를 볼 때마다 9초가 걸렸다.
--   exam.work_titles_in_use() 가 지문 작품 1만여 줄·문항 작품 4만여 줄 **한 줄마다** 제목 열쇠 함수
--   (work_title_key — 정규식 셋)를 불러 8.5초였고, 적재기는 그것을 작품마다 다시 불렀다. 서로 다른
--   제목은 2천여 개뿐이다. 전체 점검 work_title_suspects() 는 22초였다(작품 쌍 240만 개에 글자 비교).
--
-- 바꾸는 것:
--   ① work_titles_in_use() — 같은 제목·지은이를 먼저 묶어 센 뒤 **서로 다른 제목·지은이에만** 열쇠 함수를 부른다.
--   ② work_title_suspects_for_many(제목들, 지은이들) 신설 — 견줄 목록을 한 번만 만들어 시험지의 작품을 한꺼번에 본다.
--      work_title_suspects_for(제목, 지은이) 는 이것을 부르는 한 줄이 된다(규칙이 한 곳).
--   ③ 닮음 판정(work_titles_look_alike) 앞에 길이 거르기 — 길이 차가 2 넘고 앞부분도 안 같은 쌍은 그 함수가
--      어차피 NULL 을 낸다(편집 거리 한도가 2 이하라 text_edit_distance 가 길이 차에서 바로 물러난다).
--      그래서 결과는 그대로이고 부르는 횟수만 준다. ⚠️ work_titles_look_alike 의 한도를 2 넘게 올리면 이 거르기도 같이 고칠 것.
--
-- ⚠️⚠️ 이 넷(work_titles_in_use · work_title_suspects · work_title_suspects_for · work_title_suspects_for_many)의
--    **정식 정의는 이제 이 파일**이다. sql/51 을 다시 돌렸으면 이 파일을 뒤이어 돌릴 것(51 은 느린 판으로 되돌린다 —
--    결과는 같아 틀리지는 않는다). work_title_match_keys() 는 sql/51 그대로다.
-- ⚠️ 돌려주는 모양(열 이름·차례·형)은 sql/51 과 같다 — CREATE OR REPLACE 로 바꾼다(지우지 않는다).
-- ⚠️ 끝의 자가 검증이 옛 판(이 파일이 임시로 다시 만든 pg_temp 사본)과 결과를 견준다. 다르면 통째로 되돌린다.
-- ⚠️ 멱등하다.
-- =============================================

-- 검증의 옛 판·새 판이 같은 스냅샷을 보게(그 사이 선생님 저장으로 헛실패하지 않게, 코덱스 2R)
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL statement_timeout = '10min';

-- 옛 판 사본(검증용, 이 세션에서만 산다) — sql/51 의 몸 그대로
CREATE OR REPLACE FUNCTION pg_temp.old_work_titles_in_use()
RETURNS TABLE (key TEXT, title TEXT, author TEXT, authors TEXT[], uses BIGINT)
  LANGUAGE sql STABLE
AS $$
  WITH w AS (
    SELECT exam.work_title_key(e->>'title') AS key, e->>'title' AS title,
           exam.canonical_work_author(COALESCE(e->>'author', '')) AS author
      FROM exam.passages p, jsonb_array_elements(p.works) e
    UNION ALL
    SELECT exam.work_title_key(u), u, ''
      FROM exam.problems q, unnest(q.work_titles) u
  ), titles AS (
    SELECT w.key, min(w.title) AS title, count(*) AS uses FROM w WHERE w.key <> '' GROUP BY w.key
  ), top_author AS (
    SELECT DISTINCT ON (w.key) w.key, w.author
      FROM w WHERE w.author <> ''
     GROUP BY w.key, w.author
     ORDER BY w.key, count(*) DESC, w.author
  ), all_authors AS (
    SELECT w.key, array_agg(DISTINCT w.author ORDER BY w.author) AS authors
      FROM w WHERE w.author <> '' GROUP BY w.key
  )
  SELECT t.key, COALESCE(c.title, t.title), COALESCE(ta.author, ''), COALESCE(aa.authors, '{}'), t.uses
    FROM titles t
    LEFT JOIN exam.work_title_canon c ON c.key = t.key
    LEFT JOIN top_author ta ON ta.key = t.key
    LEFT JOIN all_authors aa ON aa.key = t.key;
$$;

-- 옛 판 결과를 한 번만 떠 둔다(8초) — 옛 suspects_for 사본이 이것을 읽는다(부를 때마다 8초씩 들지 않게)
CREATE TEMP TABLE _old_in_use ON COMMIT DROP AS SELECT * FROM pg_temp.old_work_titles_in_use();

-- 옛 판 사본 — 하나씩 보기(sql/51 의 몸 그대로, 견줄 목록(match_keys)만 위에서 떠 둔 옛 결과로 펼쳤다)
CREATE OR REPLACE FUNCTION pg_temp.old_work_title_suspects_for(p_title TEXT, p_author TEXT DEFAULT '')
RETURNS TABLE (title TEXT, author TEXT, reason TEXT, uses BIGINT)
  LANGUAGE sql STABLE
AS $$
  WITH k AS (
    SELECT exam.work_title_key(p_title) AS key,
           exam.canonical_work_author(exam.normalize_work_title(COALESCE(p_author, ''))) AS author
  ), u AS MATERIALIZED (SELECT * FROM _old_in_use
  ), m AS (
    SELECT u.key AS match_key, u.key AS canon_key, u.title, u.author, u.authors, u.uses FROM u
    UNION ALL
    SELECT a.alias_key, u.key, u.title, u.author, u.authors, u.uses
      FROM exam.work_title_alias a JOIN u ON u.key = a.canon_key
  )
  SELECT DISTINCT ON (x.uses, x.title) x.title, x.author, x.reason, x.uses
    FROM (
      SELECT m.title, m.author, r.reason, m.uses
        FROM k
        JOIN m ON m.match_key <> k.key
         AND (k.author = '' OR m.authors = '{}' OR k.author = ANY (m.authors))
        CROSS JOIN LATERAL (SELECT exam.work_titles_look_alike(k.key, m.match_key) AS reason) r
       WHERE k.key <> ''
         AND r.reason IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM exam.work_title_canon w WHERE w.key = k.key)
         AND NOT EXISTS (SELECT 1 FROM exam.work_title_alias a WHERE a.alias_key = k.key)
         AND NOT EXISTS (SELECT 1 FROM exam.work_title_distinct d
                          WHERE d.key_a = least(k.key, m.canon_key) AND d.key_b = greatest(k.key, m.canon_key))
    ) x
   ORDER BY x.uses DESC, x.title;
$$;

-- 옛 판의 **사유 후보 전부**(위 몸에서 DISTINCT ON 만 뺐다) — sql/51 은 같은 (쓰인 수, 제목) 에 사유가 둘이면 어느 것을
-- 낼지 계획에 달렸다. 새 판은 사유 글자 차례로 하나를 고르므로, 검증은 '고른 사유가 옛 판이 낼 수 있던 것 중 하나' 인지 본다.
CREATE OR REPLACE FUNCTION pg_temp.old_work_title_suspect_reasons(p_title TEXT, p_author TEXT DEFAULT '')
RETURNS TABLE (title TEXT, author TEXT, reason TEXT, uses BIGINT)
  LANGUAGE sql STABLE
AS $$
  WITH k AS (
    SELECT exam.work_title_key(p_title) AS key,
           exam.canonical_work_author(exam.normalize_work_title(COALESCE(p_author, ''))) AS author
  ), u AS MATERIALIZED (SELECT * FROM _old_in_use
  ), m AS (
    SELECT u.key AS match_key, u.key AS canon_key, u.title, u.author, u.authors, u.uses FROM u
    UNION ALL
    SELECT a.alias_key, u.key, u.title, u.author, u.authors, u.uses
      FROM exam.work_title_alias a JOIN u ON u.key = a.canon_key
  )
  SELECT DISTINCT m.title, m.author, r.reason, m.uses
    FROM k
    JOIN m ON m.match_key <> k.key
     AND (k.author = '' OR m.authors = '{}' OR k.author = ANY (m.authors))
    CROSS JOIN LATERAL (SELECT exam.work_titles_look_alike(k.key, m.match_key) AS reason) r
   WHERE k.key <> ''
     AND r.reason IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM exam.work_title_canon w WHERE w.key = k.key)
     AND NOT EXISTS (SELECT 1 FROM exam.work_title_alias a WHERE a.alias_key = k.key)
     AND NOT EXISTS (SELECT 1 FROM exam.work_title_distinct d
                      WHERE d.key_a = least(k.key, m.canon_key) AND d.key_b = greatest(k.key, m.canon_key));
$$;

-- 옛 판 사본 — 닮은 쌍 전부(sql/51 의 몸 그대로, 길이 거르기 없음). 견줄 목록은 work_title_match_keys() 라 새
-- work_titles_in_use() 를 읽지만, 아래 검증 ① 이 그 결과가 옛 판과 같음을 먼저 확인한다.
CREATE OR REPLACE FUNCTION pg_temp.old_work_title_suspects()
RETURNS TABLE (title_a TEXT, title_b TEXT, author TEXT, reason TEXT, uses_a BIGINT, uses_b BIGINT,
               key_a TEXT, key_b TEXT)
  LANGUAGE sql STABLE
AS $$
  WITH m AS (
    SELECT * FROM exam.work_title_match_keys()
  ), pairs AS (
    SELECT DISTINCT ON (a.canon_key, b.canon_key) a.canon_key AS ka, b.canon_key AS kb, r.reason
      FROM m a
      JOIN m b ON a.canon_key < b.canon_key
       AND (a.authors = '{}' OR b.authors = '{}' OR a.authors && b.authors)
      CROSS JOIN LATERAL (SELECT exam.work_titles_look_alike(a.match_key, b.match_key) AS reason) r
     WHERE r.reason IS NOT NULL
     ORDER BY a.canon_key, b.canon_key, r.reason
  ), u AS (
    SELECT * FROM exam.work_titles_in_use()
  )
  SELECT ua.title, ub.title, COALESCE(NULLIF(ua.author, ''), ub.author), p.reason, ua.uses, ub.uses,
         p.ka, p.kb
    FROM pairs p
    JOIN u ua ON ua.key = p.ka
    JOIN u ub ON ub.key = p.kb
   WHERE NOT EXISTS (SELECT 1 FROM exam.work_title_distinct d WHERE d.key_a = p.ka AND d.key_b = p.kb)
   ORDER BY 3, 1, 2;
$$;

-- ---------------------------------------------
-- ① 쓰이는 작품 — 서로 다른 제목·지은이에만 열쇠 함수
-- ---------------------------------------------
/**
 * 지금 쓰이는 작품(sql/51 과 같은 결과) — 열쇠마다 대표 표기·쓰인 수·가장 많이 쓰인 지은이·지은이 표기 전부.
 * 같은 (제목, 지은이) 줄을 먼저 묶어 세고(raw), 열쇠 함수는 서로 다른 제목(tk)·지은이(ak)에만 부른다.
 * 문항에만 있는 제목은 지은이가 없다(raw.author_raw 가 NULL → 빈칸 — sql/51 이 '' 로 둔 것과 같다).
 */
CREATE OR REPLACE FUNCTION exam.work_titles_in_use()
RETURNS TABLE (key TEXT, title TEXT, author TEXT, authors TEXT[], uses BIGINT)
  LANGUAGE sql STABLE SET search_path = exam, pg_temp
AS $$
  WITH raw AS MATERIALIZED (
    SELECT e->>'title' AS title, COALESCE(e->>'author', '') AS author_raw, count(*) AS n
      FROM exam.passages p, jsonb_array_elements(p.works) e
     GROUP BY 1, 2
    UNION ALL
    SELECT u, NULL::text, count(*)
      FROM exam.problems q, unnest(q.work_titles) u
     GROUP BY 1
  ), tk AS MATERIALIZED (
    SELECT d.title, exam.work_title_key(d.title) AS key
      FROM (SELECT DISTINCT raw.title FROM raw WHERE raw.title IS NOT NULL) d
  ), ak AS MATERIALIZED (
    SELECT d.a, exam.canonical_work_author(d.a) AS author
      FROM (SELECT DISTINCT raw.author_raw AS a FROM raw WHERE raw.author_raw IS NOT NULL) d
  ), w AS (
    SELECT tk.key, raw.title,
           CASE WHEN raw.author_raw IS NULL THEN '' ELSE ak.author END AS author,
           raw.n
      FROM raw
      -- 제목이 NULL 인 줄은 열쇠도 NULL 이라 아래 key <> '' 에서 어차피 빠진다 — 미리 빼고 = 로 잇는다(해시 조인)
      JOIN tk ON tk.title = raw.title
      LEFT JOIN ak ON ak.a = raw.author_raw
  ), titles AS (
    SELECT w.key, min(w.title) AS title, sum(w.n)::bigint AS uses FROM w WHERE w.key <> '' GROUP BY w.key
  ), top_author AS (
    SELECT DISTINCT ON (w.key) w.key, w.author
      FROM w WHERE w.author <> ''
     GROUP BY w.key, w.author
     ORDER BY w.key, sum(w.n) DESC, w.author
  ), all_authors AS (
    SELECT w.key, array_agg(DISTINCT w.author ORDER BY w.author) AS authors
      FROM w WHERE w.author <> '' GROUP BY w.key
  )
  SELECT t.key, COALESCE(c.title, t.title), COALESCE(ta.author, ''), COALESCE(aa.authors, '{}'), t.uses
    FROM titles t
    LEFT JOIN exam.work_title_canon c ON c.key = t.key
    LEFT JOIN top_author ta ON ta.key = t.key
    LEFT JOIN all_authors aa ON aa.key = t.key;
$$;

-- ---------------------------------------------
-- ③ 닮은 쌍 전부 — 길이 거르기만 더했다(sql/51 과 같은 결과)
-- ---------------------------------------------
/**
 * 쓰이는 작품 가운데 닮은 쌍 전부(sql/51 머리말 그대로). 견줄 목록은 한 번만 만들고(MATERIALIZED),
 * 길이 차가 2 넘고 앞부분도 안 같은 쌍은 닮음 판정을 부르지 않는다(그 함수가 어차피 NULL 을 낸다).
 */
CREATE OR REPLACE FUNCTION exam.work_title_suspects()
RETURNS TABLE (title_a TEXT, title_b TEXT, author TEXT, reason TEXT, uses_a BIGINT, uses_b BIGINT,
               key_a TEXT, key_b TEXT)
  LANGUAGE sql STABLE SET search_path = exam, pg_temp
AS $$
  WITH u AS MATERIALIZED (
    SELECT * FROM exam.work_titles_in_use()
  ), m AS MATERIALIZED (
    -- 견줄 목록은 sql/51 머리말대로 work_title_match_keys() 한 곳에서(두 조회가 같은 목록을 쓴다)
    SELECT mk.match_key, mk.canon_key, mk.authors, char_length(mk.match_key) AS len FROM exam.work_title_match_keys() mk
  ), pairs AS (
    SELECT DISTINCT ON (a.canon_key, b.canon_key) a.canon_key AS ka, b.canon_key AS kb, r.reason
      FROM m a
      JOIN m b ON a.canon_key < b.canon_key
       AND (a.authors = '{}' OR b.authors = '{}' OR a.authors && b.authors)
       AND (abs(a.len - b.len) <= 2 OR starts_with(a.match_key, b.match_key) OR starts_with(b.match_key, a.match_key))
      CROSS JOIN LATERAL (SELECT exam.work_titles_look_alike(a.match_key, b.match_key) AS reason) r
     WHERE r.reason IS NOT NULL
     ORDER BY a.canon_key, b.canon_key, r.reason
  )
  SELECT ua.title, ub.title, COALESCE(NULLIF(ua.author, ''), ub.author), p.reason, ua.uses, ub.uses,
         p.ka, p.kb
    FROM pairs p
    JOIN u ua ON ua.key = p.ka
    JOIN u ub ON ub.key = p.kb
   WHERE NOT EXISTS (SELECT 1 FROM exam.work_title_distinct d WHERE d.key_a = p.ka AND d.key_b = p.kb)
   ORDER BY 3, 1, 2;
$$;

-- ---------------------------------------------
-- ② 새로 들어올 작품명 여럿을 한꺼번에
-- ---------------------------------------------
/**
 * 새로 들어올 작품명들이 닮은 기존 작품(작품명마다 sql/51 의 work_title_suspects_for 와 같은 결과).
 * input_no 는 넘긴 배열의 자리(1부터), input_title 은 그 자리의 제목 그대로다 — 같은 제목을 다른 지은이로 두 번 넘겨도
 * 자리마다 따로 답한다. 두 배열은 같은 자리끼리 짝이다(짧은 쪽은 NULL — 제목이 NULL 이면 건너뛰고, 지은이가 NULL 이면 빈칸).
 * 같은 (자리, 쓰인 수, 제목) 에 사유가 둘이면 사유 글자 차례로 앞의 것 — sql/51 은 계획에 달렸다(둘 중 무엇을 내도 sql/51 의
 * 결과다). 호환의 유일한 차이이고, 검증 ② 가 고른 사유가 옛 판의 후보 안인지 본다.
 * 한 번에 200개까지(적재기는 시험지 하나 = 수십 개). 브라우저 롤(authenticated·anon)은 **20개까지** — 공유 서버에서 브라우저
 * 요청 하나가 맡는 비교량을 묶는다(입력마다 쓰이는 제목 수천 개와 견준다, 코덱스 11R). 단건 work_title_suspects_for 는 그대로 된다.
 * 브라우저 롤은 문제은행 계정(exam.is_allowed_domain())일 때만 비교한다 — 아니면 42501(코덱스 100R). 단건도 이 함수를 거쳐 같다.
 */
CREATE OR REPLACE FUNCTION exam.work_title_suspects_for_many(p_titles TEXT[], p_authors TEXT[])
RETURNS TABLE (input_no INT, input_title TEXT, title TEXT, author TEXT, reason TEXT, uses BIGINT)
  LANGUAGE plpgsql STABLE SET search_path = exam, pg_temp
AS $fn$
#variable_conflict use_column
BEGIN
  IF coalesce(cardinality(p_titles), 0) > 200 OR coalesce(cardinality(p_authors), 0) > 200 THEN
    RAISE EXCEPTION 'work_title_suspects_for_many: 한 번에 200개까지 (받은 제목 %, 지은이 %)',
      cardinality(p_titles), cardinality(p_authors) USING ERRCODE = '22023';
  END IF;
  IF current_user IN ('authenticated', 'anon')
     AND (coalesce(cardinality(p_titles), 0) > 20 OR coalesce(cardinality(p_authors), 0) > 20) THEN
    RAISE EXCEPTION 'work_title_suspects_for_many: 브라우저에서는 한 번에 20개까지 (받은 제목 %, 지은이 %)',
      cardinality(p_titles), cardinality(p_authors) USING ERRCODE = '22023';
  END IF;
  -- 브라우저 롤은 문제은행 계정(허용 도메인 JWT)만 — 비교 작업 전에 막는다. 표 RLS 가 결과 행을 숨겨도 비교량은 그대로 들기 때문이다
  -- (코덱스 100R, Ara-system 브라우저 RPC 규칙). 도구 직결(postgres)·service_role 은 JWT 가 없어 이 검사를 타지 않는다
  IF current_user IN ('authenticated', 'anon') AND NOT coalesce(exam.is_allowed_domain(), false) THEN
    RAISE EXCEPTION '허용되지 않은 계정입니다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  WITH k AS MATERIALIZED (
    SELECT i.n::int AS input_no, i.t AS input_title, exam.work_title_key(i.t) AS key,
           exam.canonical_work_author(exam.normalize_work_title(COALESCE(i.a, ''))) AS author
      FROM unnest(p_titles, p_authors) WITH ORDINALITY AS i(t, a, n)
     WHERE i.t IS NOT NULL
  ), m AS MATERIALIZED (
    SELECT mk.*, char_length(mk.match_key) AS len FROM exam.work_title_match_keys() mk
  )
  SELECT DISTINCT ON (x.input_no, x.uses, x.title) x.input_no, x.input_title, x.title, x.author, x.reason, x.uses
    FROM (
      SELECT k.input_no, k.input_title, m.title, m.author, r.reason, m.uses
        FROM k
        JOIN m ON m.match_key <> k.key
         AND (k.author = '' OR m.authors = '{}' OR k.author = ANY (m.authors))
         AND (abs(char_length(k.key) - m.len) <= 2 OR starts_with(k.key, m.match_key) OR starts_with(m.match_key, k.key))
        CROSS JOIN LATERAL (SELECT exam.work_titles_look_alike(k.key, m.match_key) AS reason) r
       WHERE k.key <> ''
         AND r.reason IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM exam.work_title_canon w WHERE w.key = k.key)
         AND NOT EXISTS (SELECT 1 FROM exam.work_title_alias a WHERE a.alias_key = k.key)
         AND NOT EXISTS (SELECT 1 FROM exam.work_title_distinct d
                          WHERE d.key_a = least(k.key, m.canon_key) AND d.key_b = greatest(k.key, m.canon_key))
    ) x
   ORDER BY x.input_no, x.uses DESC, x.title, x.reason;
END;
$fn$;

/**
 * 새로 들어올 작품명 하나가 닮은 기존 작품(sql/51 과 같은 결과·같은 모양) — work_title_suspects_for_many 를 부른다.
 */
CREATE OR REPLACE FUNCTION exam.work_title_suspects_for(p_title TEXT, p_author TEXT DEFAULT '')
RETURNS TABLE (title TEXT, author TEXT, reason TEXT, uses BIGINT)
  LANGUAGE sql STABLE SET search_path = exam, pg_temp
AS $$
  SELECT s.title, s.author, s.reason, s.uses
    FROM exam.work_title_suspects_for_many(ARRAY[p_title], ARRAY[p_author]) s
   ORDER BY s.uses DESC, s.title, s.reason;
$$;

REVOKE ALL ON FUNCTION exam.work_titles_in_use() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION exam.work_title_suspects() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION exam.work_title_suspects_for(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION exam.work_title_suspects_for_many(TEXT[], TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.work_titles_in_use() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION exam.work_title_suspects() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION exam.work_title_suspects_for(TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION exam.work_title_suspects_for_many(TEXT[], TEXT[]) TO authenticated, service_role;

-- ---------------------------------------------
-- 자가 검증 — 하나라도 다르면 RAISE 로 위의 정의까지 통째로 되돌린다
-- ---------------------------------------------
DO $$
DECLARE
  v_diff   BIGINT;
  v_sus    BIGINT;
  v_sample TEXT[];
  v_auth   TEXT[];
  v_i      INT;
  v_hits   BIGINT;
  v_start  TIMESTAMPTZ;
BEGIN
  -- ① 쓰이는 작품: 옛 판과 양쪽 차집합이 비어야 한다
  v_start := clock_timestamp();
  CREATE TEMP TABLE _new_in_use ON COMMIT DROP AS SELECT * FROM exam.work_titles_in_use();
  RAISE NOTICE '   새 work_titles_in_use: % ms', round(extract(epoch FROM clock_timestamp() - v_start) * 1000);
  SELECT count(*) INTO v_diff FROM (
    (SELECT * FROM _old_in_use EXCEPT ALL SELECT * FROM _new_in_use)
    UNION ALL
    (SELECT * FROM _new_in_use EXCEPT ALL SELECT * FROM _old_in_use)) d;
  IF v_diff <> 0 THEN
    RAISE EXCEPTION 'work_titles_in_use 결과가 옛 판과 % 줄 다르다', v_diff;
  END IF;
  RAISE NOTICE '① work_titles_in_use: 옛 판과 같다 (% 줄)', (SELECT count(*) FROM _new_in_use);

  -- ② 하나씩 보기: 기존 제목을 한 글자 깎거나(앞부분이 같다) 붙여(1글자 다르다) 만든 표본 + 지은이 있는/없는 것
  SELECT array_agg(t ORDER BY t), array_agg(a ORDER BY t) INTO v_sample, v_auth FROM (
    SELECT DISTINCT ON (t) t, a FROM (
      SELECT left(title, char_length(title) - 1) AS t, author AS a FROM _new_in_use
       WHERE char_length(title) >= 5 AND key IN (SELECT key FROM _new_in_use ORDER BY md5(key) LIMIT 40)
      UNION ALL
      SELECT title || '가', '' FROM _new_in_use
       WHERE key IN (SELECT key FROM _new_in_use ORDER BY md5(key || 'b') LIMIT 20)
      UNION ALL
      SELECT '시험용 없는 작품', ''
    ) s ORDER BY t, a) z;

  -- _o·_n·_m 은 사유를 뺀 줄로 견주고(옛 판은 사유를 계획에 맡긴다), 새 판의 사유는 옛 판 후보(_r) 안이어야 한다
  CREATE TEMP TABLE _o (input_title TEXT, title TEXT, author TEXT, uses BIGINT) ON COMMIT DROP;
  CREATE TEMP TABLE _n (LIKE _o) ON COMMIT DROP;
  CREATE TEMP TABLE _nr (input_title TEXT, title TEXT, author TEXT, reason TEXT, uses BIGINT) ON COMMIT DROP;
  CREATE TEMP TABLE _r (LIKE _nr) ON COMMIT DROP;
  FOR v_i IN 1 .. coalesce(array_length(v_sample, 1), 0) LOOP
    INSERT INTO _o SELECT v_sample[v_i], x.title, x.author, x.uses FROM pg_temp.old_work_title_suspects_for(v_sample[v_i], v_auth[v_i]) x;
    INSERT INTO _nr SELECT v_sample[v_i], x.title, x.author, x.reason, x.uses FROM exam.work_title_suspects_for(v_sample[v_i], v_auth[v_i]) x;
    INSERT INTO _r SELECT v_sample[v_i], x.title, x.author, x.reason, x.uses FROM pg_temp.old_work_title_suspect_reasons(v_sample[v_i], v_auth[v_i]) x;
  END LOOP;
  INSERT INTO _n SELECT input_title, title, author, uses FROM _nr;
  SELECT count(*) INTO v_diff FROM (TABLE _nr EXCEPT TABLE _r) d;
  IF v_diff <> 0 THEN
    RAISE EXCEPTION 'work_title_suspects_for 가 옛 판이 낼 수 없는 사유를 % 줄 냈다', v_diff;
  END IF;
  -- 표본은 200개를 넘지 않는다(검증 ⑤ 가 상한을 따로 본다). 자리 번호가 제목 차례와 맞는지도 본다.
  IF array_length(v_sample, 1) > 200 THEN RAISE EXCEPTION '표본이 % 개 — 200 이하로 줄일 것', array_length(v_sample, 1); END IF;
  CREATE TEMP TABLE _mr ON COMMIT DROP AS
    SELECT x.input_title, x.title, x.author, x.reason, x.uses FROM exam.work_title_suspects_for_many(v_sample, v_auth) x
     WHERE x.input_title = v_sample[x.input_no];
  -- 묶어 본 결과는 하나씩 본 새 결과와 사유까지 같아야 한다(같은 규칙 한 곳)
  SELECT count(*) INTO v_diff FROM ((TABLE _nr EXCEPT ALL TABLE _mr) UNION ALL (TABLE _mr EXCEPT ALL TABLE _nr)) d;
  IF v_diff <> 0 THEN
    RAISE EXCEPTION 'work_title_suspects_for_many 가 하나씩 본 결과와 사유까지 % 줄 다르다', v_diff;
  END IF;
  CREATE TEMP TABLE _m ON COMMIT DROP AS SELECT input_title, title, author, uses FROM _mr;
  IF (SELECT count(*) FROM _mr) <> (SELECT count(*) FROM exam.work_title_suspects_for_many(v_sample, v_auth)) THEN
    RAISE EXCEPTION 'work_title_suspects_for_many 의 input_no 가 넘긴 자리와 안 맞는다';
  END IF;

  SELECT count(*) INTO v_diff FROM ((TABLE _o EXCEPT ALL TABLE _n) UNION ALL (TABLE _n EXCEPT ALL TABLE _o)) d;
  IF v_diff <> 0 THEN
    RAISE EXCEPTION 'work_title_suspects_for 가 표본에서 옛 판과 % 줄 다르다', v_diff;
  END IF;
  SELECT count(*) INTO v_diff FROM ((TABLE _n EXCEPT ALL TABLE _m) UNION ALL (TABLE _m EXCEPT ALL TABLE _n)) d;
  IF v_diff <> 0 THEN
    RAISE EXCEPTION 'work_title_suspects_for_many 가 하나씩 본 결과와 % 줄 다르다', v_diff;
  END IF;
  SELECT count(DISTINCT input_title) INTO v_hits FROM _n;
  -- 옛 판과 새 판의 동등성은 위에서 확인했다. 아래는 그 비교가 헛돌지 않았는지(양성이 하나라도 있었는지)만 본다.
  -- 표본이 하나도 안 걸려도 멈추지 않는다 — 깎은 표기가 이미 대표명·동의어이거나 짧은 제목뿐이면 옛 판도 정상적으로 0 을 낸다(코덱스 8·9·85·86R).
  -- 동등성은 위(표본)와 ③(전체 점검, 같은 스냅샷 양방향 차집합)이 본다. 0 이면 알리기만 한다
  IF v_hits = 0 THEN
    RAISE NOTICE '   닮음이 걸린 표본이 없다 — 양성 확인은 건너뛴다(동등성 검사는 통과, ③ 전체 점검이 옛 판과 견준다)';
  END IF;
  RAISE NOTICE '② suspects_for·for_many: 표본 % 개 옛 판과 같다 (닮음이 걸린 표본 %, 줄 %)',
    array_length(v_sample, 1), v_hits, (SELECT count(*) FROM _n);

  -- ③ 전체 점검: 같은 스냅샷에서 옛 판과 양쪽 차집합이 비고, 불변식 0건
  v_start := clock_timestamp();
  CREATE TEMP TABLE _new_sus ON COMMIT DROP AS SELECT * FROM exam.work_title_suspects();
  RAISE NOTICE '   새 work_title_suspects: % ms', round(extract(epoch FROM clock_timestamp() - v_start) * 1000);
  CREATE TEMP TABLE _old_sus ON COMMIT DROP AS SELECT * FROM pg_temp.old_work_title_suspects();
  SELECT count(*) INTO v_diff FROM ((TABLE _old_sus EXCEPT ALL TABLE _new_sus) UNION ALL (TABLE _new_sus EXCEPT ALL TABLE _old_sus)) d;
  IF v_diff <> 0 THEN
    RAISE EXCEPTION 'work_title_suspects() 가 옛 판과 % 줄 다르다', v_diff;
  END IF;
  SELECT count(*) INTO v_sus FROM _new_sus;
  IF v_sus <> 0 THEN
    RAISE EXCEPTION 'work_title_suspects() 가 % 건 — 불변식(0건)이 깨졌다', v_sus;
  END IF;
  RAISE NOTICE '③ work_title_suspects(): 옛 판과 같고 0건';

  -- ④ 권한: 브라우저 바깥 롤은 못 부른다
  IF has_function_privilege('anon', 'exam.work_title_suspects_for_many(text[], text[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon 이 work_title_suspects_for_many 를 부를 수 있다';
  END IF;
  RAISE NOTICE '④ 권한: anon 막힘';

  -- ⑤ 크기 상한: 201개는 거절
  BEGIN
    PERFORM * FROM exam.work_title_suspects_for_many(array_fill('가'::text, ARRAY[201]), NULL);
    RAISE EXCEPTION 'sql/131 검증: 201개를 받아들였다';
  EXCEPTION WHEN invalid_parameter_value THEN
    NULL;
  END;
  -- 브라우저 롤은 21개부터 거절(상한 검사가 표를 읽기 전이라 권한과 무관하다). 거절되면 하위 트랜잭션과 함께 롤도 되돌아간다
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM * FROM exam.work_title_suspects_for_many(array_fill('가'::text, ARRAY[21]), NULL);
    RAISE EXCEPTION 'sql/131 검증: 브라우저 롤에서 21개를 받아들였다';
  EXCEPTION WHEN invalid_parameter_value THEN
    NULL;
  END;
  IF current_user IN ('authenticated', 'anon') THEN RAISE EXCEPTION 'sql/131 검증: 롤이 되돌아가지 않았다(%)', current_user; END IF;
  RAISE NOTICE '⑤ 크기 상한: 201개 거절 · 브라우저 롤 21개 거절';

  -- ⑥ 브라우저 호출자 자격: 허용 도메인이 아닌 JWT 는 거절, 허용 도메인은 통과(롤·JWT 설정은 하위 트랜잭션과 함께 되돌린다)
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","email":"someone@example.com","role":"authenticated"}', true);
    PERFORM * FROM exam.work_title_suspects_for_many(ARRAY['가'], NULL);
    RAISE EXCEPTION 'sql/131 검증: 허용 도메인 밖 계정을 받아들였다';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","email":"sql131-verify@araeducation.co.kr","role":"authenticated"}', true);
    PERFORM * FROM exam.work_title_suspects_for_many(ARRAY['가'], NULL);
    RAISE EXCEPTION 'sql131-verify-ok';
  EXCEPTION
    WHEN insufficient_privilege THEN
      RAISE EXCEPTION 'sql/131 검증: 허용 도메인 계정을 막았다(%)', SQLERRM;
    WHEN raise_exception THEN
      IF SQLERRM <> 'sql131-verify-ok' THEN RAISE; END IF;
  END;
  IF current_user IN ('authenticated', 'anon') THEN RAISE EXCEPTION 'sql/131 검증: 롤이 되돌아가지 않았다(%)', current_user; END IF;
  RAISE NOTICE '⑥ 브라우저 자격: 도메인 밖 거절 · 허용 도메인 통과';
END;
$$;

COMMIT;
