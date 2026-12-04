-- =============================================
-- 121. 패싯 캐시는 뒤에서만 다시 짓는다 — 선생님 요청은 (낡았어도) 캐시를 바로 돌려주고, 1분마다 pg_cron 이 갱신
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/121_problem_bank_facets_background_refresh.sql
-- =============================================
-- 배경 (2026-12-04 원장님: "문제은행 검색이나 이런게 안된다는데? 문제지 조합도 안된데" + 같은 날 DB 두 번 멈춤)
--   문항 49,236 · 지문 11,028 · 문항 heap 115 MB. archive_facets_refresh(true) 가 따뜻할 때도 30~38초 걸린다
--   (sql/71 때 5초). 그런데 선생님 요청은 authenticated statement_timeout=8s 라서, 패싯 칸을 고친 쓰기가 하나라도
--   생기면 exam.archive_facets() 안의 다시 짓기가 **매번 8초 만에 잘린다** — 캐시는 영영 안 지어지고,
--   기다리던 요청들은 pg_advisory_xact_lock 에 줄 서서 연결을 8초씩 쥔다 → 풀 고갈·인증 타임아웃(DB 멈춤).
--   15:21 적재 뒤 캐시가 낡은 채 남아 있던 것이 오늘 증상과 맞다(16:41 재시작, 17:36 손으로 강제 갱신 뒤 정상).
--
-- 고침
--   1) exam.archive_facets() — 캐시 행이 있으면 **신선도와 상관없이 그대로** 돌려준다(다시 짓지 않는다).
--      캐시 행이 없어도 짓지 않고 곧바로 실패한다(55000) — 선생님 요청에서는 어떤 경우에도 다시 짓지 않는다.
--   2) pg_cron 이 1분마다 `exam.archive_facets_cron_tick()` → `exam.archive_facets_refresh()`(빠른 길: 신선하면 즉시 끝) 를 postgres 롤로 돌린다.
--      ⚠️ pg_cron 은 같은 작업이 도는 동안 놓친 회차를 **쌓아 두었다가 끝나자마자 잇달아** 돌린다(pendingRunCount).
--         다시 짓기가 1분을 넘거나 5분 제한에 계속 잘리면 쉼 없이 다시 짓게 된다(코덱스 3R). 그래서 틱 함수가
--         **50초 넘게 걸린 회차가 50초 안에 끝났으면** 건너뛰고(그 뒤에 쌓인 회차가 곧바로 비워진다 — 보통의 38초
--         다시 짓기 뒤 회차는 건너뛰지 않는다, 코덱스 4R), 10분 안에 실패했으면 쉰다.
--      ⚠️ 두 쉼은 실행 기록에 기댄다 — cron.log_run 을 끄면 쉬지 않는다(운영은 on, 끄지 말 것).
--      ⚠️ 건너뛴 회차도 cron 기록에는 succeeded 로 남는다 — 실제로 지었는지는 archive_facets_cache 의 지은 시각과
--         archive_facets_dirty 가 비는지로 본다(아래 운영 확인).
--      낡았으면 그때 다시 짓는다(명령 안의 statement_timeout 5분). 겹치면 advisory lock 이 줄 세운다.
--      ⚠️ 그 5분은 **libpq 모드(cron.use_background_workers = off, Supabase 기본)** 에서만 먹는다 — 명령 글자 전체가
--         단순 질의 하나로 가고 PG13+ 는 그 안의 문장마다 시간 제한을 새로 건다. 백그라운드 워커 모드는 명령을 돌리기
--         **전에** 제한을 걸어 앞의 SET 이 다시 짓기에 안 걸린다(pg_cron 1.6.4 pg_cron.c, 코덱스 2R) — 그래서 검증이
--         off 가 아니면 멈춘다. 워커 모드로 바꿔야 하면 이 작업의 시간 제한부터 다시 설계할 것.
--   → 새 문항·고친 칸이 서버 캐시에 들기까지 최대 1~2분 늦다. 문항 목록·검색 자체는 표를 바로 읽어 늦지 않다.
--   3) 앱(facets.ts)은 캐시 준비 중 오류(55000)면 처음 20초 간격 6번, 그 뒤 1분 간격 8번(합쳐 10분쯤, 숨긴 탭은 쉰다) 다시 묻는다 — 말없이 빈 필터로 남지 않게. 탭에 고리 하나.
--      열린 문제 은행·조합 화면은 5분 남짓마다 패싯을 다시 읽는다(useFacetRevalidate) — 새 값이 화면에 들기까지 보통 ~7분, 길어도 10분 남짓.
--   적재 스크립트(ingest-exam.js)의 `SELECT exam.archive_facets_refresh()` 는 그대로 둔다(postgres 직결, 실패해도 cron 이 줍는다).
--
-- 멱등: CREATE EXTENSION IF NOT EXISTS · CREATE OR REPLACE · 같은 이름 cron 작업은 지우고 다시 건다.
-- ⛳️ cron 이 고장 났을 때(되돌리기): ⚠️ **sql/71 의 archive_facets() 를 다시 적용하지 말 것** — 패싯 칸을 바꾼 쓰기 하나로
--    선생님 요청이 다시 30초+ 다시 짓기와 advisory lock 줄에 서고 8초에 잘려 오늘의 DB 멈춤이 되돌아온다.
--    캐시만 읽는 이 RPC 는 그대로 두고, cron 을 고치는 동안은 postgres 롤로 손으로 갱신한다(DB 가 한가할 때 한 번에 하나):
--      SET statement_timeout = '5min'; SELECT exam.archive_facets_refresh();   -- 낡았을 때만 다시 짓는다
--    작업을 멈추려면 `SELECT cron.unschedule('exam-archive-facets-refresh');` — 그동안 필터는 마지막 캐시에 머문다.
--    기록 정리 작업은 갱신 명령 글자로도 지우므로(작업 id 가 바뀌어도 줍는다) 남겨 두어도 된다. 둘 다 걷으면 그 뒤 기록은 손으로:
--      DELETE FROM cron.job_run_details WHERE command = $t$SET statement_timeout = '5min'; SELECT exam.archive_facets_cron_tick();$t$
--        AND username = current_user AND database = current_database();   -- postgres 롤로, 다른 롤·DB 기록은 건드리지 않게
-- =============================================

DO $guard$
BEGIN
  IF to_regprocedure('exam.archive_facets_refresh(boolean)') IS NULL
     OR to_regprocedure('exam.archive_caller_allowed()') IS NULL
     OR to_regclass('exam.archive_facets_cache') IS NULL THEN
    RAISE EXCEPTION 'sql/121: sql/71·85 의 패싯 캐시가 없다 (현재 DB: %)', current_database();
  END IF;
END
$guard$;

CREATE EXTENSION IF NOT EXISTS pg_cron;

-- ---------------------------------------------
-- 1. 선생님 길 — 캐시를 바로 돌려준다
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION exam.archive_facets()
RETURNS jsonb
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = exam, pg_temp
AS $$
DECLARE
  v_payload JSONB;
BEGIN
  -- IS NOT TRUE — 역할 클레임이 비어 NULL 이 나와도 막는다(IF NOT NULL 은 지나간다)
  IF exam.archive_caller_allowed() IS NOT TRUE THEN
    RAISE EXCEPTION '허용되지 않은 계정입니다' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- 낡았어도 그대로 — 다시 짓기(30초+)는 8초 제한 안에서 끝나지 않는다. pg_cron 이 1분마다 갱신한다(sql/121)
  SELECT c.payload INTO v_payload FROM exam.archive_facets_cache c WHERE c.id = 1;
  IF FOUND THEN RETURN v_payload; END IF;
  -- 캐시 행이 없어도 여기서 짓지 않는다 — 8초 안에 못 끝나고 줄 선 요청들이 연결을 쥐어 DB 가 멈춘다(2026-12-04).
  -- 곧바로 실패를 돌려준다: 앱(facets-cache.ts)은 실패를 캐시하지 않아 다음 요청이 다시 묻고, cron 이 1분 안에 짓는다
  RAISE EXCEPTION '필터 목록을 준비하는 중이에요. 잠시 뒤 다시 열어 주세요'
    USING ERRCODE = 'object_not_in_prerequisite_state';
END;
$$;
COMMENT ON FUNCTION exam.archive_facets() IS
  '기출 아카이브 패싯 — 캐시 행을 (낡았어도) 바로 돌려준다, 행이 없으면 곧바로 55000. 다시 짓기는 pg_cron exam-archive-facets-refresh(1분, archive_facets_cron_tick)와 적재 스크립트만 한다. 정식 정의 sql/121 (옛 sql/71)';
REVOKE ALL ON FUNCTION exam.archive_facets() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION exam.archive_facets() TO authenticated, service_role;

-- ---------------------------------------------
-- 2. 뒤에서 갱신 — 1분마다, 신선하면 빠른 길로 즉시 끝난다
-- ---------------------------------------------
-- 틱 — 쌓인 회차·잇단 실패에 쉬어 간다(머리말 2번). 이 작업의 실행 기록(cron.log_run = on)을 본다.
CREATE OR REPLACE FUNCTION exam.archive_facets_cron_tick()
RETURNS void
  LANGUAGE plpgsql VOLATILE
  SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  -- 느린 회차(50초 넘게) 뒤에 쌓였던 회차가 끝나자마자 시작됐다 — 건너뛴다. 건너뛴 회차는 곧바로 끝나고, 그 느린
  -- 회차가 끝난 지 50초가 안 됐으니 남은 회차도 연달아 건너뛰어 비워진다. 보통 회차(38초) 뒤는 건너뛰지 않는다
  IF EXISTS (SELECT 1 FROM cron.job_run_details d JOIN cron.job j ON j.jobid = d.jobid
              WHERE j.jobname = 'exam-archive-facets-refresh' AND j.username = current_user
                AND d.status IN ('succeeded', 'failed')
                AND d.end_time > now() - interval '50 seconds'
                AND d.end_time - d.start_time > interval '50 seconds') THEN
    RETURN;
  END IF;
  -- 방금 실패했다(시간 초과 등) — 10분 쉰다. 그동안 필터는 마지막 캐시에 머문다
  IF EXISTS (SELECT 1 FROM cron.job_run_details d JOIN cron.job j ON j.jobid = d.jobid
              WHERE j.jobname = 'exam-archive-facets-refresh' AND j.username = current_user
                AND d.status = 'failed'
                AND coalesce(d.end_time, d.start_time) > now() - interval '10 minutes') THEN
    RETURN;
  END IF;
  PERFORM exam.archive_facets_refresh();
END;
$$;
COMMENT ON FUNCTION exam.archive_facets_cron_tick() IS
  'pg_cron exam-archive-facets-refresh 전용 — 50초 넘게 걸린 회차가 50초 안에 끝났으면 건너뛰고, 10분 안에 실패했으면 쉬고, 아니면 archive_facets_refresh(). sql/121';
REVOKE ALL ON FUNCTION exam.archive_facets_cron_tick() FROM PUBLIC, anon, authenticated;

--   · 이름 있는 cron.schedule 은 같은 롤의 같은 이름 작업을 **덮어쓴다**(job id 유지 — 지웠다 다시 걸면 도는 갱신이 끊길 수 있다)
--   · 시간 제한은 명령 안에서 정한다 — cron 은 풀러를 거치지 않아 풀러의 2분이 적용된다고 볼 수 없다
--   · 실행 기록(cron.job_run_details)이 1년에 50만 행 쌓이므로 이 작업의 기록만 3일 지나면 지운다(하루 한 번).
--     지금 두 작업의 id 와 **갱신 명령 글자 그대로**로 고르고, 이 롤·이 DB 의 기록만 지운다 — 작업을 걷었다 다시 걸면
--     id 가 바뀌어 옛 갱신 기록을 놓치고(코덱스 3R), 함수 이름을 LIKE 로 찾으면 다른 진단 작업 기록까지 지운다(4R).
--     pg_cron 은 시각을 적기 전에 행을 넣어, 재시작하면 시각 없는 행(connecting·failed)이 남는다 — 그 행은 하루 안에
--     시작한 회차의 runid 보다 작을 때만 지운다(지금 도는 회차를 건드리지 않게, 6R)
--   · 다시 돌리면 두 작업을 **켠다** — 이름 있는 cron.schedule 은 멈춰 둔(active = false) 작업을 그대로 둔다(4R)
DO $cron$
DECLARE
  v_job BIGINT;
BEGIN
  -- 명령 안의 SET statement_timeout 이 다시 짓기에 걸리는 모드인지 먼저 본다(머리말 2번)
  IF coalesce(current_setting('cron.use_background_workers', true), 'off') <> 'off' THEN
    RAISE EXCEPTION 'sql/121: cron.use_background_workers 가 켜져 있다 — 명령 안의 시간 제한이 안 먹는다(머리말 2번)';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job
              WHERE jobname IN ('exam-archive-facets-refresh', 'exam-archive-facets-history')
                AND (username <> current_user OR database <> current_database())) THEN
    RAISE EXCEPTION 'sql/121: 같은 이름의 cron 작업이 다른 롤·DB 에 있다 — 손으로 확인할 것';
  END IF;
  v_job := cron.schedule('exam-archive-facets-refresh', '* * * * *',
    $cmd$SET statement_timeout = '5min'; SELECT exam.archive_facets_cron_tick();$cmd$);
  PERFORM cron.alter_job(v_job, active := true);
  v_job := cron.schedule('exam-archive-facets-history', '17 4 * * *',
    $cmd$DELETE FROM cron.job_run_details
          WHERE (command = $t$SET statement_timeout = '5min'; SELECT exam.archive_facets_cron_tick();$t$
                 OR jobid IN (SELECT jobid FROM cron.job
                               WHERE jobname IN ('exam-archive-facets-refresh', 'exam-archive-facets-history')
                                 AND username = current_user))
            AND username = current_user AND database = current_database()
            AND ((status IN ('succeeded', 'failed') AND coalesce(end_time, start_time) < now() - interval '3 days')
                 -- 재시작으로 시각 없이 남은 행(connecting·시각 없는 failed) — 하루 안에 시작한 어떤 회차보다 먼저 든 것만
                 OR (start_time IS NULL AND end_time IS NULL AND status <> 'running'
                     AND runid < (SELECT min(r.runid) FROM cron.job_run_details r
                                   WHERE r.start_time > now() - interval '1 day')));$cmd$);
  PERFORM cron.alter_job(v_job, active := true);
END
$cron$;

NOTIFY pgrst, 'reload schema';

-- ---------------------------------------------
-- 검증
-- ---------------------------------------------
DO $verify$
DECLARE
  v_fn RECORD;
BEGIN
  SELECT p.provolatile, p.prosecdef, COALESCE(array_to_string(p.proconfig, ','), '') AS cfg, p.prosrc
    INTO v_fn FROM pg_proc p WHERE p.oid = 'exam.archive_facets()'::regprocedure;
  IF v_fn.provolatile <> 'v' OR NOT v_fn.prosecdef OR v_fn.cfg NOT LIKE '%search_path=exam, pg_temp%' THEN
    RAISE EXCEPTION 'sql/121: archive_facets() 속성이 틀렸다 (vol=%, definer=%, cfg=%)', v_fn.provolatile, v_fn.prosecdef, v_fn.cfg;
  END IF;
  -- 선생님 길에서 다시 짓는 호출이 남아 있으면 안 된다(8초 제한 안에서 못 끝난다)
  IF v_fn.prosrc ILIKE '%archive_facets_refresh%' THEN
    RAISE EXCEPTION 'sql/121: archive_facets() 가 아직 다시 짓기를 부른다';
  END IF;
  IF NOT has_function_privilege('authenticated', 'exam.archive_facets()', 'EXECUTE')
     OR has_function_privilege('anon', 'exam.archive_facets()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'exam.archive_facets_refresh(boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'exam.archive_facets_cron_tick()', 'EXECUTE')
     OR has_function_privilege('anon', 'exam.archive_facets_cron_tick()', 'EXECUTE') THEN
    RAISE EXCEPTION 'sql/121: 권한이 틀렸다';
  END IF;
  IF (SELECT count(*) FROM cron.job
       WHERE jobname = 'exam-archive-facets-refresh' AND schedule = '* * * * *' AND active
         AND username = current_user AND database = current_database()
         AND command LIKE '%statement_timeout%exam.archive_facets_cron_tick()%') <> 1
     OR (SELECT count(*) FROM cron.job
          WHERE jobname = 'exam-archive-facets-history' AND active
            AND username = current_user AND database = current_database()) <> 1 THEN
    RAISE EXCEPTION 'sql/121: cron 작업 둘이 이 롤·DB 에 하나씩 켜져 있어야 한다';
  END IF;
  -- 이름 있는 schedule 은 작업의 접속 자리(nodename·nodeport)를 처음 값 그대로 둔다 — 복구로 cron.host 가 바뀌었으면
  -- 다시 돌려도 옛 자리로 붙는다(코덱스 7R). 막지는 않고 알린다: 두 작업을 cron.unschedule 한 뒤 이 파일을 다시 돌릴 것
  IF EXISTS (SELECT 1 FROM cron.job
              WHERE jobname IN ('exam-archive-facets-refresh', 'exam-archive-facets-history')
                AND username = current_user
                AND (nodename IS DISTINCT FROM coalesce(current_setting('cron.host', true), 'localhost')
                     OR nodeport IS DISTINCT FROM current_setting('port')::int)) THEN
    RAISE WARNING 'sql/121: cron 작업의 접속 자리(nodename·nodeport)가 지금 cron.host·port 와 다르다 — 두 작업을 unschedule 하고 다시 돌릴 것';
  END IF;
  -- 캐시 행이 없어도 멈추지 않는다(코덱스 2R) — 멈추면 옛 다시 짓기 RPC 로 되돌아간다. cron 이 1분 안에 짓고,
  -- 그동안 앱은 55000 을 받아 기다린다
  IF NOT EXISTS (SELECT 1 FROM exam.archive_facets_cache WHERE id = 1) THEN
    RAISE WARNING 'sql/121: 캐시 행이 아직 없다 — cron 이 1분 안에 짓는다(그동안 필터 칸은 비어 보이고 앱이 기다렸다 다시 묻는다)';
  END IF;
  RAISE NOTICE 'sql/121 검증 통과 — ⚠️ 적용 뒤 확인: 2분 안에 cron.job_run_details 에 이 작업의 succeeded 가 찍히는지, '
               '그리고 패싯 칸을 바꾼 뒤 archive_facets_dirty 가 1~2분 안에 비는지(배포 확인 단계)';
END
$verify$;
-- ⛳️ 운영 확인(적용 뒤 손으로):
--   SELECT status, return_message, end_time - start_time FROM cron.job_run_details d JOIN cron.job j USING (jobid)
--    WHERE j.jobname = 'exam-archive-facets-refresh' ORDER BY d.runid DESC LIMIT 5;   -- runid 차례(시각 없는 행이 앞을 가리지 않게)
--   SELECT count(*) FROM exam.archive_facets_dirty;   -- 쓰기 뒤 1~2분이면 0 (cron 의 succeeded 는 건너뛴 회차도 포함 — 이것으로 본다)
--   받아들인 한계: 앱은 패싯을 탭마다 5분 캐시하고 열린 화면은 5분 남짓마다 다시 읽는다 — 새 값이 화면에 보이기까지 보통 ~7분, 길어도 10분 남짓(고친 직후 옛 서버 값을 다시 받아 둔 탭).
