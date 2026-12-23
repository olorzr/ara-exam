-- =============================================
-- 145 되돌리기 — exam.auto_ingest_jobs 와 그 함수를 지운다 (2026-12-23)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/145_auto_ingest_jobs.ROLLBACK.sql
-- =============================================
-- ⚠️ 파괴적이다 — 표를 DROP 한다(확인 전 초안이 전부 사라진다). 돌리기 전에 원장님께 한 줄 알릴 것.
--   이미 문제은행에 넣은 시험(problem_sources·passages·problems)은 지우지 않는다.
-- 차례: 살아 있는 작업·커밋 뒤 올리기가 남은 작업이 묶어 둔 사진 묶음을 먼저 푼다(올리기가 남은 작업은 사진 정리 미루기도 되돌린다 —
--   관리자센터 하루 정리가 다시 지울 수 있게) → 함수 → 표.
--   ⚠️ 커밋 뒤 올리기가 남은 작업(assets_pending)은 은행에 넣었지만 쪽 사진·그림이 비었을 수 있다. 돌리기 전에 목록을 떠 둘 것:
--   SELECT id, source_id, assets_attempts FROM exam.auto_ingest_jobs WHERE assets_pending;
-- 관리자센터 쪽은 함수가 없으면(PGRST202·42883) '자동 적재 꺼짐' 으로 보고 분석 저장을 막지 않는다.

BEGIN;

DO $release$
DECLARE r record;
BEGIN
  IF to_regclass('exam.auto_ingest_jobs') IS NULL THEN RETURN; END IF;
  FOR r IN EXECUTE $q$SELECT id, upload_id, assets_pending FROM exam.auto_ingest_jobs
                      WHERE (status IN ('대기', '진행중', '확인대기') OR assets_pending) AND upload_id IS NOT NULL
                      ORDER BY id$q$ LOOP
    -- 커밋이 걸어 둔 사진 정리 미루기(7일)를 되돌린다
    IF r.assets_pending THEN
      UPDATE public.exam_paper_uploads SET purge_retry_after = NULL WHERE id = r.upload_id AND ingest_job_id = r.id;
    END IF;
    PERFORM public.release_exam_paper_upload(r.upload_id, r.id);
  END LOOP;
END
$release$;

DO $trg$
BEGIN
  IF to_regclass('exam.auto_ingest_jobs') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS auto_ingest_jobs_orphan_close ON exam.auto_ingest_jobs;
  END IF;
END
$trg$;
-- 관리자센터 표(public.exam_analyses)의 트리거 — 표는 그대로 두고 이 파일이 단 트리거만 뗀다
DROP TRIGGER IF EXISTS auto_ingest_photo_close ON public.exam_analyses;
DROP FUNCTION IF EXISTS exam.auto_ingest_photo_close();
DROP FUNCTION IF EXISTS exam.auto_ingest_orphan_close();
DROP FUNCTION IF EXISTS exam.auto_ingest_enqueue(uuid, uuid, uuid, text, int, text, int, text, text, timestamptz);
DROP FUNCTION IF EXISTS exam.auto_ingest_status(uuid[]);
DROP FUNCTION IF EXISTS exam.auto_ingest_ready_card(uuid);
DROP FUNCTION IF EXISTS exam.auto_ingest_claim(int);
DROP FUNCTION IF EXISTS exam.auto_ingest_save_progress(uuid, uuid, text, jsonb);
DROP FUNCTION IF EXISTS exam.auto_ingest_yield(uuid, uuid);
DROP FUNCTION IF EXISTS exam.auto_ingest_finish_draft(uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS exam.auto_ingest_fail(uuid, uuid, text);
DROP FUNCTION IF EXISTS exam.auto_ingest_mark_notified(uuid);
DROP FUNCTION IF EXISTS exam.auto_ingest_sweep(int);
DROP FUNCTION IF EXISTS exam.auto_ingest_update_draft(uuid, uuid, boolean, int, jsonb);
DROP FUNCTION IF EXISTS exam.auto_ingest_discard(uuid, uuid, boolean);
DROP FUNCTION IF EXISTS exam.auto_ingest_commit(uuid, uuid, boolean, int);
DROP FUNCTION IF EXISTS exam.auto_ingest_commit(uuid, uuid, boolean, int, uuid);
DROP FUNCTION IF EXISTS exam.auto_ingest_begin_confirm(uuid, uuid, boolean, int);
DROP FUNCTION IF EXISTS exam.auto_ingest_end_confirm(uuid, uuid);
DROP FUNCTION IF EXISTS exam.auto_ingest_claim_assets(int);
DROP FUNCTION IF EXISTS exam.auto_ingest_assets_done(uuid);
DROP FUNCTION IF EXISTS exam.auto_ingest_assets_done(uuid, uuid);
DROP FUNCTION IF EXISTS exam.auto_ingest_assets_abandon(uuid);
DROP FUNCTION IF EXISTS exam.auto_ingest_assets_clear(exam.auto_ingest_jobs);
DROP FUNCTION IF EXISTS exam.auto_ingest_canon_works(jsonb);
DROP FUNCTION IF EXISTS exam.auto_ingest_claim_notify(int);
DROP FUNCTION IF EXISTS exam.auto_ingest_register_titles(jsonb);
DROP FUNCTION IF EXISTS exam.auto_ingest_refusal(text, exam.auto_ingest_jobs);
DROP FUNCTION IF EXISTS exam.auto_ingest_confirm_error(exam.auto_ingest_jobs, uuid, boolean, int);
DROP FUNCTION IF EXISTS exam.auto_ingest_exam_busy(exam.auto_ingest_jobs);
DROP FUNCTION IF EXISTS exam.auto_ingest_exam_key(exam.auto_ingest_jobs);
DROP FUNCTION IF EXISTS exam.auto_ingest_analysis_ok(exam.auto_ingest_jobs);
DROP FUNCTION IF EXISTS exam.auto_ingest_photo_changed(exam.auto_ingest_jobs);
DROP FUNCTION IF EXISTS exam.auto_ingest_photo_cancel(uuid);
DROP FUNCTION IF EXISTS exam.auto_ingest_identity_of(text, jsonb, text, text);
DROP FUNCTION IF EXISTS exam.auto_ingest_lock_job(uuid, boolean, boolean);
DROP FUNCTION IF EXISTS exam.auto_ingest_title_suspects(jsonb);
DROP FUNCTION IF EXISTS exam.auto_ingest_write_bank(exam.auto_ingest_jobs, jsonb, uuid);
DROP FUNCTION IF EXISTS exam.auto_ingest_bind_reason(text);
DROP FUNCTION IF EXISTS exam.auto_ingest_is_reason(text);
DROP FUNCTION IF EXISTS exam.auto_ingest_close(uuid, text, text);
DROP FUNCTION IF EXISTS exam.auto_ingest_result(exam.auto_ingest_jobs);
DROP FUNCTION IF EXISTS exam.auto_ingest_same_exam(exam.auto_ingest_jobs, text, int, text, int, text);
DROP FUNCTION IF EXISTS exam.auto_ingest_in_bank(uuid, text, int, text, int, text);
DROP FUNCTION IF EXISTS exam.auto_ingest_draft_error(jsonb, exam.auto_ingest_jobs);
DROP FUNCTION IF EXISTS exam.auto_ingest_source_ok(jsonb, exam.auto_ingest_jobs);
DROP FUNCTION IF EXISTS exam.auto_ingest_warning_ok(jsonb, int);
DROP FUNCTION IF EXISTS exam.auto_ingest_problem_ok(jsonb, int);
DROP FUNCTION IF EXISTS exam.auto_ingest_slot_key(jsonb);
DROP FUNCTION IF EXISTS exam.auto_ingest_passage_ok(jsonb, int);
DROP FUNCTION IF EXISTS exam.auto_ingest_uuid_re();
DROP FUNCTION IF EXISTS exam.auto_ingest_figures_ok(jsonb, int);
DROP FUNCTION IF EXISTS exam.auto_ingest_strs(jsonb, int, int, int);
DROP FUNCTION IF EXISTS exam.auto_ingest_str(jsonb, int, int, text);
DROP FUNCTION IF EXISTS exam.auto_ingest_num(jsonb, numeric, numeric, boolean);
DROP FUNCTION IF EXISTS exam.auto_ingest_keys_ok(jsonb, text[], text[]);

DROP TABLE IF EXISTS exam.auto_ingest_jobs;

DO $verify$
BEGIN
  IF to_regclass('exam.auto_ingest_jobs') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'exam'::regnamespace AND proname LIKE 'auto\_ingest\_%')
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'auto_ingest_photo_close') THEN
    RAISE EXCEPTION 'sql/145 ROLLBACK: 표나 함수가 남았다';
  END IF;
  RAISE NOTICE 'sql/145 ROLLBACK OK';
END
$verify$;

COMMIT;
