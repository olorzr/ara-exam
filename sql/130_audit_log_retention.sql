-- =============================================
-- 130. 수정 기록(exam.audit_log) — 도구·SQL 이 남긴 기록은 2주만 둔다
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/130_audit_log_retention.sql
-- =============================================
-- 배경(2026-12-07): 감사 트리거가 고칠 때마다 행 전체를 전·후 두 벌로 남겨 표가 276 MB 가 됐다(DB 에서 가장 큰 표).
--   키운 것은 거의 전부 **계정 없는 쓰기**(적재기·일괄 수정 SQL·해설 3만 건 적용 — actor_id 가 NULL)였고,
--   선생님이 화면에서 고친 기록은 4월부터 다 합쳐 5 MB 였다. 원장님: "고친 걸 굳이 저기에 둘 필요는 없잖아?"
--
-- 규칙: **선생님(계정 있는) 기록은 그대로 두고, 계정 없는 기록은 14일 지나면 지운다.**
--   14일은 남긴다 — 일괄 수정이 잘못됐을 때 이 기록으로 되돌렸다(12-05 맞춤법 되돌림, sql/125). 정리 파일 미러
--   (exam-specs/report-fix-2026-12-05)도 이 표로 '지문을 옮긴 적 있는 문항' 을 가린다(그 도구는 12-07 에 막아 두었다).
--   ⚠️ **2026-11-23 00:00 UTC(보관 경계) 이전 기록은 자동으로 지우지 않는다** — 그 범위는 12-07 에 맥에 떠 두고
--   (~/Backups/ara-system/exam-audit-log/2026-12-07/, 도구 ~/.claude/tools/exam-specs/audit-log-archive/) 보관본과 내용 해시가
--   같은 행만 그 도구가 지웠다. 보관본과 다른 행이 남았으면 손으로 보고 정한다(cron 이 보관 없이 지우지 않게, 코덱스 1R).
--   경계 뒤의 기록은 떠 두지 않는다(경계 ~ 적용 날 −14일 몇 시간 치도 — 같은 내용이 SQL 파일·정리 파일에 있다).
--
-- 바꾸는 것:
--   ① exam.audit_log_prune(보관 기간, 한 번에 지울 수) — 계정 없는 기록 중 보관 경계 뒤·기간이 지난 것을 오래된 것부터 지운다.
--      7일보다 짧게는 못 부른다(실수 방지). 브라우저 롤은 못 부른다. 다른 표가 이 표를 참조하면 지우지 않고 멈춘다.
--   ② pg_cron `exam-audit-log-prune` — 매일 19:00~20:50 UTC(한국 새벽 4시~5시 50분) 10분마다, 한 번에 5천 행까지
--      (하루 6만 행). 짧은 트랜잭션으로 나눠 WAL·잠금을 잘게 하고, 잠금 대기 5초·문장 2분 제한. 못 다 지운 것은 다음 회차에.
--   ③ 부분 인덱스 audit_log_tool_created_idx (created_at, id) WHERE actor_id IS NULL — cron 이 지울 것이 없을 때도
--      선생님 기록·보관 경계 밖을 훑지 않고 인덱스 앞부분만 보고 끝나게(코덱스 4R). CONCURRENTLY 가 아니다 — 보관·VACUUM FULL 뒤
--      작아진 표(계정 없는 기록 2주 치 + 선생님 기록)에 만드는 몇 초 동안 이 표에 쓰는 저장(감사 트리거)이 기다린다. 수업 없는 때 돌린다.
-- ⚠️ 이 파일을 2026-12-07 보관(위 도구)보다 먼저 돌려도 경계 이전 행은 안 지워진다 — 그래도 차례는 보관 → 이 파일.
-- ⚠️ 멈추려면 `SELECT cron.unschedule('exam-audit-log-prune');`
-- ⚠️ 검증까지 통과해야 커밋된다(한 트랜잭션). 멱등하다(다시 돌리면 작업을 덮어쓰고 켠다).
-- =============================================

-- 격리 수준을 못 박는다 — audit_log_prune 은 READ COMMITTED 가 아니면 거절하고, 아래 검증이 그것을 부른다(코덱스 42R)
BEGIN ISOLATION LEVEL READ COMMITTED;

/**
 * 계정 없는(도구·SQL) 수정 기록 가운데 보관 경계(2026-11-23 00:00 UTC) 뒤이고 p_keep 보다 오래된 것을
 * 오래된 것부터 p_limit 행까지 지우고, 지운 수를 돌려준다. 계정 있는(선생님) 기록·경계 이전 기록은 건드리지 않는다.
 */
CREATE OR REPLACE FUNCTION exam.audit_log_prune(p_keep INTERVAL DEFAULT interval '14 days', p_limit INT DEFAULT 5000)
RETURNS INT
  -- 시간대를 UTC 로 못 박는다 — timestamptz − interval 의 '일' 은 세션 시간대로 계산돼, 일광절약 시간대 세션이면 경계가 한 시간 밀린다(코덱스 95R)
  LANGUAGE plpgsql SET search_path = exam, pg_temp SET TimeZone = 'UTC'
AS $$
DECLARE
  v_n   INT;
  v_cut TIMESTAMPTZ;
BEGIN
  -- 실제로 지울 경계를 한 번 계산해 그것으로 검사한다 — interval 끼리 비교하면 '1 month' 를 30일로 쳐서 달 길이에 따라
  -- 7일보다 짧은 경계가 통과한다(코덱스 5R). 같은 경계를 고르기·지우기 둘 다에 쓴다
  v_cut := now() - p_keep;
  IF p_keep IS NULL OR v_cut IS NULL OR v_cut > now() - interval '7 days' THEN
    RAISE EXCEPTION 'audit_log_prune: 보관 기간은 7일 이상이어야 한다 (받은 값 %)', p_keep;
  END IF;
  IF p_limit IS NULL OR p_limit < 1 THEN
    RAISE EXCEPTION 'audit_log_prune: 한 번에 지울 수는 1 이상이어야 한다 (받은 값 %)', p_limit;
  END IF;
  -- 다른 표가 이 표를 참조하면(나중에 ON DELETE CASCADE 외래 키가 생기면) 지우지 않는다 — 보존 규칙 밖의 행까지 연쇄로 지운다.
  -- ROW EXCLUSIVE 를 먼저 잡는다: 외래 키 추가가 참조되는 표에 거는 SHARE ROW EXCLUSIVE 와 충돌하므로 확인과 지우기 사이에
  -- 새로 생길 수 없다. 선생님 저장의 감사 기록 쓰기(같은 ROW EXCLUSIVE)와는 충돌하지 않는다(코덱스 17R, 보관 도구 deleteBatch 와 같다)
  -- 잠금 뒤의 외래 키 확인이 최신 커밋을 봐야 한다 — REPEATABLE READ·SERIALIZABLE 은 스냅샷을 먼저 잡아, 그 뒤 더해진
  -- 외래 키(ON DELETE CASCADE)를 못 본 채 지울 수 있다(코덱스 20R). READ COMMITTED 는 문장마다 새 스냅샷이다
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'audit_log_prune: READ COMMITTED 에서만 지운다(지금 %)', current_setting('transaction_isolation');
  END IF;
  LOCK TABLE exam.audit_log IN ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE confrelid = 'exam.audit_log'::regclass) THEN
    RAISE EXCEPTION 'audit_log_prune: 다른 표가 exam.audit_log 를 참조한다 — 지우지 않는다';
  END IF;
  WITH d AS (
    SELECT a.id FROM exam.audit_log a
     WHERE a.actor_id IS NULL
       AND a.created_at >= timestamptz '2026-11-23 00:00:00+00'  -- 보관 경계 — 이전은 보관 도구만 지운다
       AND a.created_at < v_cut
     ORDER BY a.created_at, a.id
     LIMIT p_limit
  )
  -- 고른 뒤 잠금을 기다리는 사이 행이 바뀌었을 수 있다 — 지울 때 조건을 다시 건다(READ COMMITTED 는 바뀐 행의 최신 값으로 다시 본다, 코덱스 3R)
  DELETE FROM exam.audit_log a USING d
   WHERE a.id = d.id
     AND a.actor_id IS NULL
     AND a.created_at >= timestamptz '2026-11-23 00:00:00+00'
     AND a.created_at < v_cut;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
COMMENT ON FUNCTION exam.audit_log_prune(INTERVAL, INT) IS
  '계정 없는(도구·SQL) 수정 기록 중 보관 경계(2026-11-23 UTC) 뒤이고 보관 기간(기본 14일, 최소 7일)이 지난 것을 지운다. 선생님 기록은 그대로. pg_cron exam-audit-log-prune 이 부른다. sql/130';
-- service_role 도 뺀다 — 운영은 postgres 가 만든 함수에 service_role EXECUTE 를 기본으로 준다(Ara-system mig523:116).
-- 부르는 것은 cron(postgres, 함수 주인)뿐이다 — 서비스 API 키로 실행 시간·배치 상한을 건너뛰어 부르지 못하게(코덱스 28R)
REVOKE ALL ON FUNCTION exam.audit_log_prune(INTERVAL, INT) FROM PUBLIC, anon, authenticated, service_role;

-- 비동시 인덱스 생성은 감사 기록 쓰기(문제 은행 저장마다 트리거가 쓴다)를 이 트랜잭션 끝까지 막는다. 잠금을 얻는 시간은 db-gate 의
-- lock_timeout(5초)이 막지만 만드는 시간은 아니다 — 여기부터 끝(검증)까지 문장마다 실행 상한을 둔다. 보관·VACUUM FULL 뒤라 표는 작다.
-- 넘기면 통째로 되돌리고 저장이 오래 막히지 않는다(코덱스 55R)
SET LOCAL statement_timeout = '60s';
CREATE INDEX IF NOT EXISTS audit_log_tool_created_idx ON exam.audit_log (created_at, id) WHERE actor_id IS NULL;

DO $cron$
DECLARE
  v_job BIGINT;
BEGIN
  -- 명령 안의 SET statement_timeout 이 먹는 모드인지 본다(sql/121 머리말 2번과 같다)
  IF coalesce(current_setting('cron.use_background_workers', true), 'off') <> 'off' THEN
    RAISE EXCEPTION 'sql/130: cron.use_background_workers 가 켜져 있다 — 명령 안의 시간 제한이 안 먹는다';
  END IF;
  -- 일정은 UTC 기준이다(19~20시 UTC = 한국 새벽 4~5시) — 스케줄러 시간대가 다르면 학원 운영 시간에 지울 수 있어 등록하지 않는다(코덱스 68R).
  -- 설정이 없으면 pg_cron 기본값 GMT 다
  IF upper(coalesce(current_setting('cron.timezone', true), 'GMT')) NOT IN ('GMT', 'UTC', 'ETC/UTC', 'ETC/GMT', 'Z') THEN
    RAISE EXCEPTION 'sql/130: cron.timezone 이 % 다 — 일정(*/10 19-20 UTC)을 그대로 걸 수 없다', current_setting('cron.timezone', true);
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job
              WHERE jobname = 'exam-audit-log-prune'
                AND (username <> current_user OR database <> current_database())) THEN
    RAISE EXCEPTION 'sql/130: 같은 이름의 cron 작업이 다른 롤·DB 에 있다 — 손으로 확인할 것';
  END IF;
  v_job := cron.schedule('exam-audit-log-prune', '*/10 19-20 * * *',
    -- cron 롤의 기본 격리 수준이 바뀌어도 돌게 트랜잭션을 직접 열고, 시간 상한은 그 안에서 SET LOCAL 로(코덱스 42R)
    $cmd$BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '2min'; SELECT exam.audit_log_prune(); COMMIT;$cmd$);
  PERFORM cron.alter_job(v_job, active := true);
END
$cron$;

-- ---------------------------------------------
-- 검증 — 가짜 기록을 넣고 지우는 것을 본 뒤 그 부분만 되돌린다. 하나라도 틀리면 위의 정의·cron 까지 통째로 되돌린다.
-- ---------------------------------------------
-- 검증 창(경계 + 1µs)도 UTC 로 계산한다 — 위 함수와 같은 시간대여야 now() − 경계 를 다시 빼도 경계로 돌아온다(코덱스 95R)
SET LOCAL TimeZone = 'UTC';
DO $verify$
DECLARE
  v_floor  TIMESTAMPTZ := timestamptz '2026-11-23 00:00:00+00';
  v_actor  UUID := gen_random_uuid();  -- 가짜 선생님 계정 — actor_id 에는 외래 키가 없다(sql/03), 기존 기록이 없어도 검증되게(코덱스 8R)
  -- 경계에 딱 붙인 두 행: 정렬(created_at, id)에서 선생님 행이 앞서게 id 를 잡는다 — 계정 조건이 틀리면 그것이 먼저 지워진다
  v_person UUID := ('00000000' || substr(gen_random_uuid()::text, 9))::uuid;  -- 계정 있음 · 경계 → 남아야 한다
  v_old    UUID := ('ffffffff' || substr(gen_random_uuid()::text, 9))::uuid;  -- 계정 없음 · 경계 → 지워져야 한다
  v_before UUID := gen_random_uuid();  -- 계정 없음 · 경계 이전(2000년) → 남아야 한다(경계 조건이 틀리면 이것이 먼저 지워진다)
  v_recent UUID := gen_random_uuid();  -- 계정 없음 · 지금 → 남아야 한다
  v_n      INT;
  -- 양성 검사는 경계 시각 '딱 그 순간' 만 지우는 창(경계 ≤ t < 경계+1µs)으로 돌린다 — 실제 기록과 겨루지 않게(코덱스 9R)
  v_keep   INTERVAL := now() - (timestamptz '2026-11-23 00:00:00+00' + interval '1 microsecond');
BEGIN
  IF now() - interval '7 days' <= v_floor THEN
    RAISE EXCEPTION 'sql/130 검증: 지금이 보관 경계 + 7일보다 이르다 — 검증할 수 없다';
  END IF;
  IF EXISTS (SELECT 1 FROM exam.audit_log WHERE actor_id IS NULL AND created_at = v_floor) THEN
    RAISE EXCEPTION 'sql/130 검증: 보관 경계 시각에 딱 맞는 실제 도구 기록이 있다 — 검증 창과 겹쳐 손으로 볼 것';
  END IF;
  BEGIN
    INSERT INTO exam.audit_log (id, table_name, record_id, action, actor_id, old_data, new_data, created_at) VALUES
      (v_person, 'sql130_verify', gen_random_uuid(), 'UPDATE', v_actor, '{}', '{}', v_floor),
      (v_old,    'sql130_verify', gen_random_uuid(), 'UPDATE', NULL,    '{}', '{}', v_floor),
      (v_before, 'sql130_verify', gen_random_uuid(), 'UPDATE', NULL,    '{}', '{}', '2000-01-01'),
      (v_recent, 'sql130_verify', gen_random_uuid(), 'UPDATE', NULL,    '{}', '{}', now());
    -- 보관 기간이 아주 길면 경계 뒤에 지울 것이 없다
    v_n := exam.audit_log_prune(interval '100 years', 1000);
    IF v_n <> 0 THEN
      RAISE EXCEPTION 'sql/130 검증: 100년 보관인데 % 행을 지웠다', v_n;
    END IF;
    v_n := exam.audit_log_prune(v_keep, 10);
    IF v_n <> 1 OR EXISTS (SELECT 1 FROM exam.audit_log WHERE id = v_old) THEN
      RAISE EXCEPTION 'sql/130 검증: 경계의 도구 기록이 먼저 지워지지 않았다 (지운 수 %)', v_n;
    END IF;
    IF (SELECT count(*) FROM exam.audit_log WHERE id IN (v_person, v_before, v_recent)) <> 3 THEN
      RAISE EXCEPTION 'sql/130 검증: 선생님 기록·경계 이전 기록·최근 기록 중 하나가 지워졌다';
    END IF;
    BEGIN
      PERFORM exam.audit_log_prune(interval '1 day', 1);
      RAISE EXCEPTION 'sql/130 검증: 7일보다 짧은 보관 기간을 받아들였다';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'audit_log_prune: 보관 기간%' THEN RAISE; END IF;
    END;
    -- 참조 외래 키가 있으면 지우지 않는다 — 참조 표를 만들어 보고 아래 되돌림으로 함께 없앤다(임시 표는 영구 표를 참조할 수 없다.
    -- 그 사이 감사 기록 쓰기는 이 트랜잭션 끝까지 기다린다 — 위 CREATE INDEX 가 이미 그렇다)
    CREATE TABLE exam.sql130_fk_probe (a UUID REFERENCES exam.audit_log (id) ON DELETE CASCADE);
    BEGIN
      PERFORM exam.audit_log_prune(v_keep, 10);
      RAISE EXCEPTION 'sql/130 검증: 참조 외래 키가 있는데 지우기를 멈추지 않았다';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'audit_log_prune: 다른 표가%' THEN RAISE; END IF;
    END;
    RAISE EXCEPTION 'sql130-verify-rollback';  -- 가짜 기록·지운 것·임시 표만 되돌린다(정의·cron 은 남는다)
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'sql130-verify-rollback' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM exam.audit_log WHERE id IN (v_person, v_old, v_before, v_recent)) THEN
    RAISE EXCEPTION 'sql/130 검증: 가짜 기록이 남았다';
  END IF;
  IF to_regclass('exam.sql130_fk_probe') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE confrelid = 'exam.audit_log'::regclass) THEN
    RAISE EXCEPTION 'sql/130 검증: 검증용 참조 표가 남았다';
  END IF;
  IF has_function_privilege('authenticated', 'exam.audit_log_prune(interval, integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'exam.audit_log_prune(interval, integer)', 'EXECUTE')
     OR (EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role')
         AND has_function_privilege('service_role', 'exam.audit_log_prune(interval, integer)', 'EXECUTE')) THEN
    RAISE EXCEPTION 'sql/130 검증: 브라우저·서비스 API 롤이 audit_log_prune 을 부를 수 있다';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_index i
                  WHERE i.indexrelid = to_regclass('exam.audit_log_tool_created_idx')
                    AND i.indrelid = 'exam.audit_log'::regclass AND i.indisvalid
                    AND pg_get_expr(i.indpred, i.indrelid) = '(actor_id IS NULL)') THEN
    RAISE EXCEPTION 'sql/130 검증: 부분 인덱스 audit_log_tool_created_idx 가 없거나 모양이 다르다';
  END IF;
  IF (SELECT count(*) FROM cron.job WHERE jobname = 'exam-audit-log-prune' AND schedule = '*/10 19-20 * * *' AND active
         AND username = current_user AND database = current_database()) <> 1 THEN
    RAISE EXCEPTION 'sql/130 검증: cron 작업 exam-audit-log-prune 이 없거나 꺼져 있다';
  END IF;
  RAISE NOTICE 'sql/130 검증 통과 — 경계 뒤·오래된 도구 기록만 지우고 선생님·경계 이전·최근 기록은 남긴다, cron 19~20시 UTC 10분마다 5천 행';
END
$verify$;

COMMIT;
