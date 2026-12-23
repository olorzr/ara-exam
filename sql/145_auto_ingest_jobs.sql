-- =============================================
-- 145. 내신 분석 사진 → 문제은행 자동 적재 작업 표 (2026-12-23)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/145_auto_ingest_jobs.sql
-- 되돌리기: sql/145_auto_ingest_jobs.ROLLBACK.sql (표를 지운다 — 돌리기 전에 한 줄 알릴 것)
-- =============================================
-- 배경: 관리자센터(Ara-system mig669, 이미 배포)는 분석을 저장하면 exam.auto_ingest_enqueue 를 부른다. 이 파일이 그 받는 쪽이다.
--   ara-exam 크론이 작업을 집어(claim) 지피티 전사 + 클로드 교정으로 **초안(jsonb)** 을 만들고, 올린 선생님이 확인 화면에서
--   [확인하고 문제은행에 넣기] 를 누를 때만 commit 이 exam.problem_sources/passages/problems 에 넣는다(원장님 결정 — 확인 전엔 은행에 아무것도 안 넣음).
--
-- 표 exam.auto_ingest_jobs — 분석마다 살아 있는(대기·진행중·확인대기) 작업은 하나(부분 유니크 인덱스).
--   상태(한글, 관리자센터 bankIngestStatus.BANK_INGEST_STATES 와 같다): 대기·진행중·확인대기·완료·건너뜀·보류·실패·취소·만료·버림
--   사유(skip_reason)는 코드만 — 화면 글자는 관리자센터 BANK_SKIP_MESSAGES 가 정한다(바깥 글자를 싣지 않는다).
--   초안 모양(draft)의 정본은 이 파일의 auto_ingest_draft_error 와 앱 src/lib/auto-ingest/draft-schema.ts(거울 — 둘을 같이 고칠 것):
--     { version:1, source:{school,year,grade,semester,examType,subject,textbook,sourceId},
--       pages:[{n,width,height}], passages:[{id,key,order,label,html,pageNo,areaPath,works,figures}],
--       problems:[{id,number,passageKey,type,html,choices,answer,answerSource,points,areaPath,pageNo,figures,workTitles,essaySection?}],
--       warnings:[{code,level,message,target?}] }
--     그림 figures 는 [{page,x,y,w,h}](쪽 크기 대비 0~1 — 적재기 spec 과 같은 규약). 그림 파일 열쇠는 commit 이 id 로 정한다:
--     passages/{id}/figure-{n}.jpg · problems/{id}/figure-{n}.jpg, 쪽 사진은 sources/{출처}/pages/{n}.jpg(적재기와 같은 고정 경로 —
--     앱이 commit **뒤에** 그 열쇠로 올린다 — 아래 '먼저 커밋, 그다음 올리기'). 문항 번호는 (서술형 구역인가, 번호) 로 유일하다 — 은행·적재기는 서술형(서답형)을 따로 센다.
--     essaySection(선택, true 만)은 유형과 따로 든 '인쇄된 구역' — 서답형 머리 아래서 1번부터 다시 세는 단답형(주관식)이 객관식 1번과
--     겹치지 않게(코덱스 12R). 은행에는 구역 칸이 없어 적재기·기존 은행처럼 인쇄된 번호 + 유형으로 넣는다(압구정중 2026 중3 1학기
--     기말이 주관식 1~4 와 객관식 1~4 를 함께 둔다) — 구역은 자리 열쇠(auto_ingest_slot_key)·answerSources·넣는 차례에만 남는다.
--     workTitles 는 그 문항이 묻는 작품(자기 지문 works 의 title 중에서, 8개까지) — exam.problems.work_titles 로 들어간다.
--
-- 잠금 차례: 분석 행(public.exam_analyses) → 사진 묶음(public.exam_paper_uploads) → 작업 행.
--   분석을 지우면 FK SET NULL 이 묶음(mig665) → 작업 차례로 잠그므로, 작업을 닫는(묶음을 푸는) 길은 전부 auto_ingest_lock_job 으로
--   같은 차례를 잡는다(discard·finish·fail·sweep·begin_confirm·commit·claim_assets·assets_done). enqueue 는 관리자센터 bind 와 같이 분석 FOR UPDATE 를 먼저 잡아
--   분석 잠금 아래에서만 작업 → 묶음으로 간다(같은 분석의 다른 길은 분석 잠금에서 줄을 선다).
--   claim·save·yield·update_draft·mark_notified·claim_notify·end_confirm 은 작업 행만 잡는다(묶음을 안 건드린다).
--   commit 은 적재기(~/.claude/tools/ingest-exam.js)와 같은 자문 잠금 열쇠('ingest:'||열쇠, 'ingest-src:'||출처 id)와, 중복 판정과
--   같은 정체의 열쇠('ingest-exam:'||학교 NFC·공백 제거|학년도|학년|학기|시험 — 과목 없음)를 기다리지 않고 잡는다(못 잡으면 busy).
--
-- 확인 임대(confirm_token·confirm_until): 확인 라우트는 auto_ingest_begin_confirm 으로 6분 임대를 잡는다(라우트 maxDuration 300초보다
--   길다 — 임대가 끝났으면 그 라우트는 죽었다). commit 은 그 토큰을 요구한다. 임대는 같은 시험(auto_ingest_exam_key — 학교 NFC·
--   공백 제거|학년도|학년|학기|시험, 또는 초안 출처 id)의 **다른 작업끼리도** 한 번에 하나다 — 같은 시험의 두 넣기를 줄 세운다
--   ('auto-ingest-confirm:'||정체 자문 잠금 아래에서 auto_ingest_exam_busy 를 보고 busy).
-- 먼저 커밋, 그다음 올리기(코덱스 3R — 적재기의 커밋 → 스토리지 차례·STORAGE_PENDING 과 같은 생각): 확인 라우트는 커밋 **전에는**
--   은행 버킷에 아무것도 올리지 않는다. commit 이 은행 행을 넣고 작업을 '완료' + assets_pending 으로 둔다 — 사진 묶음은 아직 풀지
--   않는다(다시 올릴 때 사진이 있어야 한다). 라우트가 곧바로 쪽 사진(이름 칸 가림)·그림을 정해진 열쇠에 올리고(덮어쓰기 — 이 작업이
--   커밋한 출처의 열쇠이고 같은 시험은 다시 커밋되지 않는다) auto_ingest_assets_done 이 assets_pending 을 끄고 묶음을 푼다.
--   못 다 올렸으면 크론이 auto_ingest_claim_assets(SKIP LOCKED · 15분 임대 · 시도 수)로 집어 같은 올리기를 다시 한다(멱등).
--   5번 넘게 못 하면 더 집지 않는다 — assets_pending 이 켜진 채 assets_attempts 5 로 남는다(화면이 '그림·쪽 사진을 못 올렸어요' 로
--   원장에게 보인다, 다시 시키려면 assets_attempts 를 0 으로, 그만두려면 auto_ingest_assets_abandon). 그 출처가 그사이 다른 적재로 바뀌었으면(ocr_meta.auto_ingest.job 이
--   이 작업이 아님) 올리지 않고 끝낸다(replaced — 남의 파일을 덮지 않게).
--   올리기 권한(코덱스 4R): assets_done 은 지금 올리기를 쥔 쪽의 토큰(assets_token)으로만 — 라우트는 확인 임대 토큰(commit 이 옮겨
--   둔다), 크론은 claim_assets 가 새로 준 토큰. 크론은 라우트 창(6분)이 지난 뒤에만 집는다.
--   적재기와 겹치지 않기(코덱스 4R): commit 과 assets_pending=true 는 한 트랜잭션이고 commit 은 'ingest-exam:' 정체 잠금을 잡으므로,
--   적재기(~/.claude/tools/ingest-exam.js)가 같은 잠금 아래에서 그 출처·정체의 assets_pending 작업을 보면 INGEST_STOP NO_CLOBBER 로 멈춘다.
--   사진 지키기(코덱스 4R): commit 이 묶음의 purge_retry_after 를 7일 뒤로 미룬다(분석 삭제·다시 묶기로 analysis_id 가 비어도
--   관리자센터 하루 정리가 안 지운다). 크론은 분석 묶임이 아니라 작업의 upload_id 로 사진을 읽는다. assets_clear 가 되돌린다.
--   같은 시험 두 번째 커밋 막기(코덱스 5R): 은행에서 그 출처를 지워도 같은 출처 id·정체의 다른 작업에 assets_pending 이 남아 있으면
--   commit 이 assets_publishing 으로 거절한다(멈춘 작업이어도). 멈춘 올리기를 푸는 길은 auto_ingest_assets_abandon 하나 —
--   올리기 임대(assets_after·confirm_until)가 끝난 뒤에만 되고 assets_abandoned_at 을 남긴다. 화면의 'stuck' 도 시도를 다 쓰고
--   임대가 끝났을 때만(다섯째 시도 중엔 'pending').
-- 작품명 맞추기(코덱스 5R): finish_draft 가 검사 전에 auto_ingest_canon_works 로 전사 작품명을 은행 정본으로 맞춘다(나누기·대표
--   표기·같은 열쇠 합치기·문항 연결 다시 잇기). 선생님 저장(update_draft)·commit 은 맞추지 않고 draft_error 가 거절한다
--   (work_split — 작품명 하나가 은행 규칙으로 둘 이상이거나 이음 기호가 하나라도 있음, work_dupes — 나눈 조각의 대표 표기 열쇠가 같은 둘).
-- 쪽 사진 보이기(코덱스 6R): commit 은 출처 page_count 를 0 으로 넣고 assets_done 이 실제 쪽 수로 올린다 — 올리기 전·포기한 동안엔
--   은행 화면(시험 보기 원본 탭·오류 신고 원본 쪽·검수 화면)이 쪽 사진을 서명하지 않는다(검수 화면은 자동 적재 출처의 page_count 0 을 본다).
--   받아들인 한계: 커밋 뒤 올리기가 끝나기 전 잠깐 은행 화면에서 그 시험의 쪽·그림이 비어 보일 수 있다(출처 status 는 '검수중').
--   이름 칸 가림이 완벽하지 않은 것은 계획 승인 때 받아들였다(확인 화면이 가린 모습을 그대로 보인다).
--
-- 초안 준비 DM: auto_ingest_claim_notify 가 원자적으로 집는다(겹친 틱이 같은 작업을 두 번 안 보낸다). 못 닿으면 10분 × 시도 뒤 다시,
--   5번 넘게 못 닿으면 더 안 집는다(목록 화면·배너로 들어올 수 있다). 닿으면 auto_ingest_mark_notified.
--
-- 같은 시험 판정은 적재기 assertNoClobber 의 SQL 그대로(출처 id 이거나, 내신기출 + 학교 NFC·공백 무시 + year·grade·semester·exam_type — 과목은 안 본다).
-- 출처 id 는 앱이 계산해 초안에 싣는다(uuidv5(URL 이름공간, "학교|학년도|중N|N학기|중간·기말[|과목]") — 적재기와 같은 규칙).
-- commit 이 넣는 칸·모양은 적재기 writeRows 와 같다. status '검수중', file_path '', user_id = 확인한 선생님,
--   ocr_meta.auto_ingest = {job, confirmedBy, answerSources} — 기출 공유는 이 열쇠로 거른다(ocr_meta ? 'auto_ingest').
--   닮은 작품명(exam.work_title_suspects_for_many)은 **넣기 전에** 본다 — 넣으면 트리거가 대장(work_title_canon)에 올려 자기 자신이
--   기준이 되므로 넣은 뒤에는 못 잡는다(적재기 checkWorkTitles 와 같은 자리). 있으면 RAISE 'auto_ingest_similar_title'(DETAIL = JSON 목록).
--   닮은 것이 없으면 넣을 작품명 전체를 exam.register_work_titles 로 **한 번에** 먼저 등록한다(그 함수가 정규 열쇠 차례로 넣는다 —
--   지문·문항 트리거가 초안 차례로 대장 줄을 잡아 적재기와 엇갈리던 교착을 줄인다. 그래도 나면 PG 가 40P01 로 끊고 라우트가 busy 로 돌려준다).
--
-- 권한: 표는 RLS 켬 · 모든 롤 회수 · service_role SELECT 만. 함수는 전부 SECURITY DEFINER SET search_path = exam, public, pg_temp.
--   mig523 때문에 exam 새 함수에 authenticated 기본 EXECUTE 가 붙는다 → 공개 함수는 PUBLIC·anon·authenticated 회수 후 service_role 만,
--   내부 헬퍼는 service_role 까지 회수(공개 함수가 주인 권한으로 부른다). 확인·버리기의 '주인 또는 원장' 판정은 라우트가 하고
--   함수는 p_actor·p_is_admin 을 받아 다시 본다.
--
-- 파괴적 작업 없음. 다시 돌려도 안전하다(IF NOT EXISTS · CREATE OR REPLACE · DROP … IF EXISTS).

BEGIN;

DO $guard$
BEGIN
  IF to_regclass('exam.problem_sources') IS NULL OR to_regclass('exam.passages') IS NULL OR to_regclass('exam.problems') IS NULL THEN
    RAISE EXCEPTION 'sql/145: 문제 은행 표가 없다 (현재 DB: %) — ara-exam 공유 프로젝트에서 돌릴 것', current_database();
  END IF;
  IF to_regclass('public.exam_analyses') IS NULL OR to_regclass('public.exam_paper_uploads') IS NULL OR to_regclass('public.schools') IS NULL THEN
    RAISE EXCEPTION 'sql/145: 관리자센터 표(exam_analyses·exam_paper_uploads·schools)가 없다 (현재 DB: %)', current_database();
  END IF;
  IF to_regprocedure('public.bind_exam_paper_upload(uuid, uuid, uuid, uuid, timestamptz)') IS NULL
     OR to_regprocedure('public.release_exam_paper_upload(uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'sql/145: 관리자센터 mig669(묶기·풀기 함수)가 먼저 적용돼야 한다';
  END IF;
  IF to_regprocedure('exam.work_title_suspects_for_many(text[], text[])') IS NULL
     OR to_regprocedure('exam.update_updated_at()') IS NULL
     OR to_regprocedure('exam.register_work_titles(text[])') IS NULL
     OR to_regprocedure('exam.canonical_work_title(text)') IS NULL
     OR to_regprocedure('exam.work_title_key(text)') IS NULL
     OR to_regprocedure('exam.split_work_titles(text)') IS NULL THEN
    RAISE EXCEPTION 'sql/145: sql/131(닮은 작품명 한꺼번에)·sql/33·46·47·50(작품명 나누기·대장 등록·대표 표기·열쇠)·update_updated_at 중 없는 것이 있다';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'exam.problems'::regclass AND attname = 'work_titles' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.exam_paper_uploads'::regclass AND attname = 'ingest_job_id' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.exam_paper_uploads'::regclass AND attname = 'purge_retry_after' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.exam_analyses'::regclass AND attname = 'school_level' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'sql/145: exam.problems.work_titles(sql/33)·묶음 ingest_job_id(mig669)·purge_retry_after(mig665)·분석 school_level 칸이 없다';
  END IF;
END
$guard$;

-- ---------------------------------------------
-- 1. 표
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS exam.auto_ingest_jobs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id  uuid REFERENCES public.exam_analyses (id) ON DELETE SET NULL,
  upload_id    uuid,
  owner_id     uuid NOT NULL,
  school_name  text CHECK (school_name IS NULL OR char_length(school_name) BETWEEN 1 AND 100),
  year         int  CHECK (year IS NULL OR year BETWEEN 2000 AND 2100),
  grade        text CHECK (grade IS NULL OR grade ~ '^[중고][1-3]$'),
  semester     int  CHECK (semester IS NULL OR semester IN (1, 2)),
  exam_type    text CHECK (exam_type IS NULL OR exam_type IN ('중간', '기말')),
  subject      text CHECK (subject IS NULL OR char_length(subject) BETWEEN 1 AND 40),
  source_id    uuid,
  status       text NOT NULL DEFAULT '대기'
                 CHECK (status IN ('대기', '진행중', '확인대기', '완료', '건너뜀', '보류', '실패', '취소', '만료', '버림')),
  skip_reason  text CHECK (skip_reason IS NULL OR skip_reason IN (
                 'no_school', 'no_year', 'no_exam', 'no_grade', 'already_in_bank', 'no_upload', 'upload_expired',
                 'upload_not_analyzed', 'upload_not_owner', 'upload_bound_elsewhere', 'not_staff', 'not_author',
                 'header_mismatch', 'auto_ingest_paused', 'owner_left', 'read_failed')),
  -- 취소의 까닭(확인 라우트용) — skip_reason 목록은 관리자센터가 읽어 따로 둔다(코덱스 27R). analysis_gone 은 분석을 지워 닫힌 작업(29R)
  cancel_reason text CHECK (cancel_reason IS NULL OR cancel_reason IN ('photo_changed', 'analysis_gone')),
  lease_until  timestamptz,
  lease_token  uuid,
  retry_after  timestamptz,
  attempts     int NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  batches      jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(batches) = 'object'),
  draft        jsonb CHECK (draft IS NULL OR jsonb_typeof(draft) = 'object'),
  draft_rev    int NOT NULL DEFAULT 0 CHECK (draft_rev >= 0),
  warnings     jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(warnings) = 'array'),
  notified_at  timestamptz,
  notify_attempts int NOT NULL DEFAULT 0 CHECK (notify_attempts >= 0),
  notify_after timestamptz,
  confirm_token uuid,
  confirm_until timestamptz,
  assets_pending boolean NOT NULL DEFAULT false,
  assets_attempts int NOT NULL DEFAULT 0 CHECK (assets_attempts >= 0),
  assets_after timestamptz,
  assets_token uuid,
  assets_abandoned_at timestamptz,
  confirmed_by uuid,
  confirmed_at timestamptz,
  expires_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  -- 건너뜀 말고는 시험 정체가 다 있다(취소·만료 등은 한때 살아 있던 작업)
  CONSTRAINT auto_ingest_jobs_identity CHECK (status = '건너뜀' OR (school_name IS NOT NULL AND year IS NOT NULL
    AND grade IS NOT NULL AND semester IS NOT NULL AND exam_type IS NOT NULL)),
  -- 진행중이면 임대가 있다
  CONSTRAINT auto_ingest_jobs_lease CHECK (status <> '진행중' OR (lease_token IS NOT NULL AND lease_until IS NOT NULL)),
  -- 확인 임대는 토큰·기한이 함께 있거나 함께 없다
  CONSTRAINT auto_ingest_jobs_confirm CHECK ((confirm_token IS NULL) = (confirm_until IS NULL)),
  -- 커밋 뒤 올리기는 넣은('완료') 작업에만
  CONSTRAINT auto_ingest_jobs_assets CHECK (NOT assets_pending OR status = '완료'),
  -- 취소의 까닭은 취소된 작업에만
  CONSTRAINT auto_ingest_jobs_cancel_reason CHECK (cancel_reason IS NULL OR status = '취소')
);

COMMENT ON TABLE exam.auto_ingest_jobs IS
  '내신 분석 사진 → 문제은행 자동 적재 작업(sql/145). 확인 전 초안은 draft 에만 — 은행 표에는 commit 때만 넣는다';

CREATE UNIQUE INDEX IF NOT EXISTS uq_auto_ingest_jobs_live_analysis
  ON exam.auto_ingest_jobs (analysis_id) WHERE status IN ('대기', '진행중', '확인대기') AND analysis_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auto_ingest_jobs_analysis ON exam.auto_ingest_jobs (analysis_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auto_ingest_jobs_waiting ON exam.auto_ingest_jobs (retry_after, created_at) WHERE status = '대기';
CREATE INDEX IF NOT EXISTS idx_auto_ingest_jobs_running ON exam.auto_ingest_jobs (lease_until) WHERE status = '진행중';
CREATE INDEX IF NOT EXISTS idx_auto_ingest_jobs_review ON exam.auto_ingest_jobs (expires_at) WHERE status = '확인대기';
CREATE INDEX IF NOT EXISTS idx_auto_ingest_jobs_owner ON exam.auto_ingest_jobs (owner_id, status);
CREATE INDEX IF NOT EXISTS idx_auto_ingest_jobs_notify ON exam.auto_ingest_jobs (notify_after, created_at)
  WHERE status = '확인대기' AND notified_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_auto_ingest_jobs_assets ON exam.auto_ingest_jobs (assets_after) WHERE assets_pending;

DROP TRIGGER IF EXISTS auto_ingest_jobs_updated_at ON exam.auto_ingest_jobs;
CREATE TRIGGER auto_ingest_jobs_updated_at BEFORE UPDATE ON exam.auto_ingest_jobs
  FOR EACH ROW EXECUTE FUNCTION exam.update_updated_at();

-- 분석을 지우면(FK ON DELETE SET NULL — 그 UPDATE 도 이 표의 트리거를 부른다) 확인 전 작업을 **그 삭제 트랜잭션 안에서** '취소'로
-- 닫고 초안·묶음 결과를 비운다(코덱스 11R — 정리(sweep)만 기다리면 스위치가 꺼진 동안 지운 분석의 초안이 열리고 고쳐졌다).
-- auto_ingest_close 와 같은 칸을 비운다. 사진 묶음 풀기(release)는 하지 않는다 — 같은 삭제가 묶음의 analysis_id 도 비워
-- 관리자센터 하루 정리가 그 묶음을 지운다(mig669 '분석을 지우면 묶음이 풀린다 = 버리기'), 남은 ingest_job_id 는 정리·다음 묶기를
-- 막지 않는다. 확인 임대(confirm_*)는 그대로 — 도는 넣기는 상태가 바뀌어 analysis_gone 으로 끝난다. 내부 함수는 analysis_id 를 비우지 않는다.
-- 까닭은 cancel_reason = 'analysis_gone' 으로 남긴다 — 열어 둔 화면의 확인·고치기가 not_ready 409 대신 analysis_gone 410 을 받는다(코덱스 29R)
CREATE OR REPLACE FUNCTION exam.auto_ingest_orphan_close()
RETURNS trigger LANGUAGE plpgsql SET search_path = exam, public, pg_temp
AS $$
BEGIN
  NEW.status := '취소'; NEW.skip_reason := NULL; NEW.cancel_reason := 'analysis_gone';
  NEW.lease_until := NULL; NEW.lease_token := NULL; NEW.retry_after := NULL;
  NEW.draft := NULL; NEW.batches := '{}'::jsonb;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS auto_ingest_jobs_orphan_close ON exam.auto_ingest_jobs;
CREATE TRIGGER auto_ingest_jobs_orphan_close BEFORE UPDATE OF analysis_id ON exam.auto_ingest_jobs
  FOR EACH ROW WHEN (OLD.analysis_id IS NOT NULL AND NEW.analysis_id IS NULL AND OLD.status IN ('대기', '진행중', '확인대기'))
  EXECUTE FUNCTION exam.auto_ingest_orphan_close();

ALTER TABLE exam.auto_ingest_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON exam.auto_ingest_jobs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON exam.auto_ingest_jobs TO service_role;

-- ---------------------------------------------
-- 2. 초안 모양 헬퍼(내부) — 전부 '전함수'다: 어떤 값이 와도 오류 없이 참·거짓만 낸다(OR 의 평가 차례에 기대지 않게)
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION exam.auto_ingest_keys_ok(p_obj jsonb, p_allowed text[], p_required text[])
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
BEGIN
  IF p_obj IS NULL OR jsonb_typeof(p_obj) <> 'object' THEN RETURN false; END IF;
  IF NOT (p_obj ?& p_required) THEN RETURN false; END IF;
  RETURN NOT EXISTS (SELECT 1 FROM jsonb_object_keys(p_obj) k WHERE NOT (k = ANY (p_allowed)));
END;
$$;

CREATE OR REPLACE FUNCTION exam.auto_ingest_num(p jsonb, p_lo numeric, p_hi numeric, p_int boolean)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'number' THEN RETURN false; END IF;
  IF p_int AND (p #>> '{}') !~ '^-?[0-9]+$' THEN RETURN false; END IF;
  RETURN (p #>> '{}')::numeric BETWEEN p_lo AND p_hi;
END;
$$;

CREATE OR REPLACE FUNCTION exam.auto_ingest_str(p jsonb, p_min int, p_max int, p_re text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'string' THEN RETURN false; END IF;
  IF char_length(p #>> '{}') NOT BETWEEN p_min AND p_max THEN RETURN false; END IF;
  RETURN p_re IS NULL OR (p #>> '{}') ~ p_re;
END;
$$;

CREATE OR REPLACE FUNCTION exam.auto_ingest_strs(p jsonb, p_items int, p_min int, p_max int)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
DECLARE e jsonb;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'array' OR jsonb_array_length(p) > p_items THEN RETURN false; END IF;
  FOR e IN SELECT x FROM jsonb_array_elements(p) x LOOP
    IF NOT exam.auto_ingest_str(e, p_min, p_max) THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END;
$$;

-- 그림 자리: [{page,x,y,w,h}] 20개까지, 쪽은 1..쪽 수, 좌표는 쪽 대비 0~1(가로·세로 0.001 이상)
CREATE OR REPLACE FUNCTION exam.auto_ingest_figures_ok(p jsonb, p_pages int)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
DECLARE f jsonb;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'array' OR jsonb_array_length(p) > 20 THEN RETURN false; END IF;
  FOR f IN SELECT x FROM jsonb_array_elements(p) x LOOP
    IF NOT exam.auto_ingest_keys_ok(f, '{page,x,y,w,h}', '{page,x,y,w,h}')
       OR NOT exam.auto_ingest_num(f -> 'page', 1, p_pages, true)
       OR NOT exam.auto_ingest_num(f -> 'x', 0, 1, false) OR NOT exam.auto_ingest_num(f -> 'y', 0, 1, false)
       OR NOT exam.auto_ingest_num(f -> 'w', 0.001, 1, false) OR NOT exam.auto_ingest_num(f -> 'h', 0.001, 1, false) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION exam.auto_ingest_uuid_re() RETURNS text LANGUAGE sql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$ SELECT '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text $$;

-- 지문 하나
CREATE OR REPLACE FUNCTION exam.auto_ingest_passage_ok(p jsonb, p_pages int)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
DECLARE w jsonb;
BEGIN
  IF NOT exam.auto_ingest_keys_ok(p, '{id,key,order,label,html,pageNo,areaPath,works,figures}',
                                     '{id,key,order,label,html,pageNo,areaPath,works,figures}')
     OR NOT exam.auto_ingest_str(p -> 'id', 36, 36, exam.auto_ingest_uuid_re())
     OR NOT exam.auto_ingest_str(p -> 'key', 1, 20, '^[A-Za-z0-9_-]+$')
     OR NOT exam.auto_ingest_num(p -> 'order', 0, 999, true)
     OR NOT exam.auto_ingest_str(p -> 'label', 0, 60)
     OR NOT exam.auto_ingest_str(p -> 'html', 1, 50000)
     OR NOT exam.auto_ingest_num(p -> 'pageNo', 1, p_pages, true)
     OR NOT exam.auto_ingest_strs(p -> 'areaPath', 4, 1, 60)
     OR NOT exam.auto_ingest_figures_ok(p -> 'figures', p_pages)
     OR jsonb_typeof(p -> 'works') IS DISTINCT FROM 'array' THEN
    RETURN false;
  END IF;
  IF jsonb_array_length(p -> 'works') > 8 THEN RETURN false; END IF;
  FOR w IN SELECT x FROM jsonb_array_elements(p -> 'works') x LOOP
    IF NOT exam.auto_ingest_keys_ok(w, '{label,title,author}', '{label,title,author}')
       OR NOT exam.auto_ingest_str(w -> 'label', 0, 10) OR NOT exam.auto_ingest_str(w -> 'title', 1, 200)
       OR NOT exam.auto_ingest_str(w -> 'author', 0, 100) THEN
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END;
$$;

-- 문항 자리 열쇠 — '3' 또는 '서술형 3'. 서술형이거나 서답형 구역(essaySection true)이면 서술형 구역(코덱스 12R).
-- 앱 problem-slot.ts 의 problemSlotKey 와 같은 꼴이다 — 구역 칸이 없는 옛 초안은 유형으로만 정해 예전 열쇠 그대로.
CREATE OR REPLACE FUNCTION exam.auto_ingest_slot_key(q jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
  SELECT CASE WHEN q ->> 'type' = '서술형' OR q -> 'essaySection' = 'true'::jsonb THEN '서술형 ' ELSE '' END || (q ->> 'number');
$$;

-- 문항 하나 — 객관식은 선지 2~5개·정답 꼴(적재기와 같은 '1'·'1,3'·'4or5')이고 정답 번호마다 선지 수 이하, 그 밖은 선지 없음.
-- 정답이 비면 근거는 '비움'(그 역도). workTitles 는 작품명 8개까지(어느 지문의 것인지는 초안 전체에서 본다 — work_titles)
CREATE OR REPLACE FUNCTION exam.auto_ingest_problem_ok(q jsonb, p_pages int)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v_type text := q ->> 'type';
  v_choices int;
  v_blank boolean;
BEGIN
  IF NOT exam.auto_ingest_keys_ok(q, '{id,number,passageKey,type,html,choices,answer,answerSource,points,areaPath,pageNo,figures,workTitles,essaySection}',
                                     '{id,number,passageKey,type,html,choices,answer,answerSource,points,areaPath,pageNo,figures,workTitles}')
     OR (q ? 'essaySection' AND jsonb_typeof(q -> 'essaySection') <> 'boolean')
     OR NOT exam.auto_ingest_str(q -> 'id', 36, 36, exam.auto_ingest_uuid_re())
     OR NOT exam.auto_ingest_num(q -> 'number', 1, 999, true)
     OR NOT (jsonb_typeof(q -> 'passageKey') = 'null' OR exam.auto_ingest_str(q -> 'passageKey', 1, 20, '^[A-Za-z0-9_-]+$'))
     OR NOT exam.auto_ingest_str(q -> 'type', 1, 3, '^(객관식|서술형|주관식)$')
     OR NOT exam.auto_ingest_str(q -> 'html', 1, 50000)
     OR NOT exam.auto_ingest_strs(q -> 'choices', 5, 1, 5000)
     OR NOT (jsonb_typeof(q -> 'answer') = 'null' OR exam.auto_ingest_str(q -> 'answer', 1, 2000))
     OR NOT exam.auto_ingest_str(q -> 'answerSource', 1, 20, '^(맞은 문항의 고른 번호|고쳐 적은 답|비움|선생님 입력)$')
     -- 배점은 소수 둘째 자리까지 — 은행 칸 NUMERIC(5,2) 가 반올림해 검수에서 본 값과 달라진다(앱 pointsIn 과 같다, 코덱스 25R)
     OR NOT (jsonb_typeof(q -> 'points') = 'null' OR (exam.auto_ingest_num(q -> 'points', 0, 100, false)
                                                      AND (q ->> 'points')::numeric = round((q ->> 'points')::numeric, 2)))
     OR NOT exam.auto_ingest_strs(q -> 'areaPath', 4, 1, 60)
     OR NOT exam.auto_ingest_num(q -> 'pageNo', 1, p_pages, true)
     OR NOT exam.auto_ingest_figures_ok(q -> 'figures', p_pages)
     OR NOT exam.auto_ingest_strs(q -> 'workTitles', 8, 1, 200) THEN
    RETURN false;
  END IF;
  v_choices := jsonb_array_length(q -> 'choices');
  v_blank := jsonb_typeof(q -> 'answer') = 'null';
  IF v_blank <> (q ->> 'answerSource' = '비움') THEN RETURN false; END IF;
  IF v_type <> '객관식' THEN RETURN v_choices = 0; END IF;
  IF v_choices < 2 THEN RETURN false; END IF;
  IF v_blank THEN RETURN true; END IF;
  IF (q ->> 'answer') !~ '^([1-5](,[1-5])*|[1-5]or[1-5])$' THEN RETURN false; END IF;
  RETURN NOT EXISTS (SELECT 1 FROM regexp_matches(q ->> 'answer', '[1-5]', 'g') m WHERE m[1]::int > v_choices);
END;
$$;

-- 경고 하나 — {code, level, message, target?{kind, id?, page?, label}}
CREATE OR REPLACE FUNCTION exam.auto_ingest_warning_ok(w jsonb, p_pages int)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
DECLARE t jsonb := w -> 'target';
BEGIN
  IF NOT exam.auto_ingest_keys_ok(w, '{code,level,message,target}', '{code,level,message}')
     OR NOT exam.auto_ingest_str(w -> 'code', 1, 60, '^[a-z0-9_]+$')
     OR NOT exam.auto_ingest_str(w -> 'level', 1, 5, '^(info|warn|block)$')
     OR NOT exam.auto_ingest_str(w -> 'message', 1, 300) THEN
    RETURN false;
  END IF;
  IF t IS NULL THEN RETURN true; END IF;
  IF NOT exam.auto_ingest_keys_ok(t, '{kind,id,page,label}', '{kind,label}')
     OR NOT exam.auto_ingest_str(t -> 'kind', 1, 7, '^(passage|problem|page)$')
     OR NOT exam.auto_ingest_str(t -> 'label', 1, 60) THEN
    RETURN false;
  END IF;
  IF t ? 'id' AND NOT exam.auto_ingest_str(t -> 'id', 36, 36, exam.auto_ingest_uuid_re()) THEN RETURN false; END IF;
  RETURN NOT (t ? 'page') OR exam.auto_ingest_num(t -> 'page', 1, p_pages, true);
END;
$$;

-- 초안 출처 — 작업의 시험 정체와 같아야 한다. 초안을 한 번 받은 뒤(source_id 있음)에는 출처 id·과목도 못 바꾼다
CREATE OR REPLACE FUNCTION exam.auto_ingest_source_ok(s jsonb, j exam.auto_ingest_jobs)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
BEGIN
  IF NOT exam.auto_ingest_keys_ok(s, '{school,year,grade,semester,examType,subject,textbook,sourceId}',
                                     '{school,year,grade,semester,examType,subject,textbook,sourceId}')
     OR NOT exam.auto_ingest_str(s -> 'school', 1, 100) OR NOT exam.auto_ingest_str(s -> 'grade', 2, 2)
     OR NOT exam.auto_ingest_str(s -> 'examType', 2, 2)
     OR NOT exam.auto_ingest_num(s -> 'year', coalesce(j.year, -1), coalesce(j.year, -1), true)
     OR NOT exam.auto_ingest_num(s -> 'semester', coalesce(j.semester, -1), coalesce(j.semester, -1), true)
     OR NOT (jsonb_typeof(s -> 'subject') = 'null' OR exam.auto_ingest_str(s -> 'subject', 1, 40))
     OR NOT (jsonb_typeof(s -> 'textbook') = 'null' OR exam.auto_ingest_str(s -> 'textbook', 1, 60))
     OR NOT exam.auto_ingest_str(s -> 'sourceId', 36, 36, exam.auto_ingest_uuid_re()) THEN
    RETURN false;
  END IF;
  IF NOT coalesce(s ->> 'school' = j.school_name AND s ->> 'grade' = j.grade AND s ->> 'examType' = j.exam_type, false) THEN
    RETURN false;
  END IF;
  IF j.source_id IS NULL THEN RETURN true; END IF;
  RETURN coalesce(s ->> 'sourceId' = j.source_id::text, false) AND (s ->> 'subject') IS NOT DISTINCT FROM j.subject;
END;
$$;

-- 초안 전체 — 맞으면 NULL, 아니면 어긋난 부분 이름(코드). 앱 parseDraft(draft-schema.ts)와 같은 규칙
CREATE OR REPLACE FUNCTION exam.auto_ingest_draft_error(p_draft jsonb, j exam.auto_ingest_jobs)
RETURNS text LANGUAGE plpgsql STABLE SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v_pages int;
  e jsonb;
  i int;
BEGIN
  IF NOT exam.auto_ingest_keys_ok(p_draft, '{version,source,pages,passages,problems,warnings}',
                                           '{version,source,pages,passages,problems,warnings}') THEN
    RETURN 'shape';
  END IF;
  IF NOT exam.auto_ingest_num(p_draft -> 'version', 1, 1, true) THEN RETURN 'version'; END IF;
  IF NOT exam.auto_ingest_source_ok(p_draft -> 'source', j) THEN RETURN 'source'; END IF;
  IF jsonb_typeof(p_draft -> 'pages') <> 'array' OR jsonb_array_length(p_draft -> 'pages') NOT BETWEEN 1 AND 30 THEN RETURN 'pages'; END IF;
  FOR e, i IN SELECT x, n FROM jsonb_array_elements(p_draft -> 'pages') WITH ORDINALITY AS t(x, n) LOOP
    IF NOT exam.auto_ingest_keys_ok(e, '{n,width,height}', '{n,width,height}') OR NOT exam.auto_ingest_num(e -> 'n', i, i, true)
       OR NOT exam.auto_ingest_num(e -> 'width', 1, 20000, true) OR NOT exam.auto_ingest_num(e -> 'height', 1, 20000, true) THEN
      RETURN 'pages';
    END IF;
  END LOOP;
  v_pages := jsonb_array_length(p_draft -> 'pages');
  IF jsonb_typeof(p_draft -> 'passages') <> 'array' OR jsonb_array_length(p_draft -> 'passages') > 80 THEN RETURN 'passages'; END IF;
  FOR e IN SELECT x FROM jsonb_array_elements(p_draft -> 'passages') x LOOP
    IF NOT exam.auto_ingest_passage_ok(e, v_pages) THEN RETURN 'passages'; END IF;
  END LOOP;
  IF jsonb_typeof(p_draft -> 'problems') <> 'array' OR jsonb_array_length(p_draft -> 'problems') NOT BETWEEN 1 AND 200 THEN RETURN 'problems'; END IF;
  FOR e IN SELECT x FROM jsonb_array_elements(p_draft -> 'problems') x LOOP
    IF NOT exam.auto_ingest_problem_ok(e, v_pages) THEN RETURN 'problems'; END IF;
  END LOOP;
  IF jsonb_typeof(p_draft -> 'warnings') <> 'array' OR jsonb_array_length(p_draft -> 'warnings') > 500 THEN RETURN 'warnings'; END IF;
  FOR e IN SELECT x FROM jsonb_array_elements(p_draft -> 'warnings') x LOOP
    IF NOT exam.auto_ingest_warning_ok(e, v_pages) THEN RETURN 'warnings'; END IF;
  END LOOP;
  -- 지문·문항 id 는 서로 겹치지 않는다(그림 열쇠가 id 로 정해진다)
  IF (SELECT count(*) <> count(DISTINCT x ->> 'id') FROM (
        SELECT x FROM jsonb_array_elements(p_draft -> 'passages') x
        UNION ALL SELECT x FROM jsonb_array_elements(p_draft -> 'problems') x) a) THEN
    RETURN 'ids';
  END IF;
  IF (SELECT count(*) <> count(DISTINCT x ->> 'key') FROM jsonb_array_elements(p_draft -> 'passages') x) THEN RETURN 'passage_keys'; END IF;
  -- 번호는 구역마다 — 서술형(서답형)은 은행·적재기가 따로 센다(객관식 1번과 서술형 1번·서답형 단답 1번이 함께 있을 수 있다)
  IF (SELECT count(*) <> count(DISTINCT exam.auto_ingest_slot_key(x))
        FROM jsonb_array_elements(p_draft -> 'problems') x) THEN
    RETURN 'numbers';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_draft -> 'problems') q
              WHERE jsonb_typeof(q -> 'passageKey') = 'string'
                AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_draft -> 'passages') p WHERE p ->> 'key' = q ->> 'passageKey')) THEN
    RETURN 'passage_ref';
  END IF;
  -- 작품명 하나는 은행이 나누는 규칙(sql/33 split_work_titles — 이음 기호 ·•・)으로 꼭 한 작품이어야 한다. 'A · B' 를 은행은
  -- 두 작품으로 나누고 8편에서 잘라, 원래 마지막 작품이 소리 없이 빠졌다(코덱스 5R)
  -- 이음 기호가 하나라도 있으면 갈린 개수와 상관없이 거절한다 — '동백꽃 ·' 은 한 조각이지만 이미 있는 '동백꽃' 과 은행에서 하나로
  -- 접혔다(코덱스 6R). 선생님 저장·commit 의 엄격 검사다(전사 초안은 finish_draft 가 먼저 나눠 맞춘다)
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_draft -> 'passages') p, jsonb_array_elements(p -> 'works') w
              WHERE w ->> 'title' ~ '[·•・]' OR cardinality(exam.split_work_titles(w ->> 'title')) <> 1) THEN
    RETURN 'work_split';
  END IF;
  -- 한 지문 안 작품명은 겹치지 않는다 — 문항은 작품을 제목으로 가리켜, 둘이면 어느 쪽인지 모른다(코덱스 3R).
  -- 은행 규칙으로 견준다: 대표 표기(sql/47 canonical_work_title — 동의어 대장)를 거친 열쇠(sql/50 work_title_key — 공백·한자 괄호·
  -- 옛 글자 접기)가 같으면 같은 작품이다 — 은행 트리거가 둘을 한 작품으로 합쳐 문항이 가리킬 곳이 사라진다(코덱스 4R)
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_draft -> 'passages') p
              WHERE (SELECT count(*) <> count(DISTINCT exam.work_title_key(exam.canonical_work_title((exam.split_work_titles(w ->> 'title'))[1])))
                       FROM jsonb_array_elements(p -> 'works') w)) THEN
    RETURN 'work_dupes';
  END IF;
  -- 문항의 작품은 자기 지문 works 의 title 중에서만(지문이 없으면 비어 있다)
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_draft -> 'problems') q, jsonb_array_elements_text(q -> 'workTitles') t
              WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_draft -> 'passages') p, jsonb_array_elements(p -> 'works') w
                                 WHERE p ->> 'key' = q ->> 'passageKey' AND w ->> 'title' = t)) THEN
    RETURN 'work_titles';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_draft -> 'problems') q
              WHERE (SELECT count(*) <> count(DISTINCT t) FROM jsonb_array_elements_text(q -> 'workTitles') t)) THEN
    RETURN 'work_titles';
  END IF;
  RETURN NULL;
END;
$$;

-- ---------------------------------------------
-- 3. 작업 헬퍼(내부)
-- ---------------------------------------------
-- 은행에 같은 시험이 있는가 — 적재기 assertNoClobber 의 SQL 그대로(과목은 안 본다)
CREATE OR REPLACE FUNCTION exam.auto_ingest_in_bank(p_source_id uuid, p_school text, p_year int, p_grade text, p_semester int, p_exam_type text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = exam, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM exam.problem_sources
     WHERE id = p_source_id
        OR (source_type = '내신기출'
            AND regexp_replace(normalize(school_name, NFC), '\s+', '', 'g') = regexp_replace(normalize(p_school, NFC), '\s+', '', 'g')
            AND year = p_year::text AND grade = p_grade AND semester = p_semester::text || '학기' AND exam_type = p_exam_type))
$$;

-- 시험 정체가 같은가(학교·학년도·학년·학기·시험)
CREATE OR REPLACE FUNCTION exam.auto_ingest_same_exam(j exam.auto_ingest_jobs, p_school text, p_year int, p_grade text, p_semester int, p_exam_type text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
  SELECT j.school_name IS NOT DISTINCT FROM p_school AND j.year IS NOT DISTINCT FROM p_year AND j.grade IS NOT DISTINCT FROM p_grade
     AND j.semester IS NOT DISTINCT FROM p_semester AND j.exam_type IS NOT DISTINCT FROM p_exam_type
$$;

CREATE OR REPLACE FUNCTION exam.auto_ingest_result(j exam.auto_ingest_jobs)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$ SELECT jsonb_build_object('status', j.status, 'reason', j.skip_reason, 'job_id', j.id) $$;

-- 작업을 닫는다(끝 상태 + 사유) — 임대를 비우고, 그 작업이 묶었던 사진 묶음만 푼다. 취소·만료·버림은 초안·묶음 결과도 비운다
-- (확인 전 글을 오래 들고 있지 않는다). 확인 임대(confirm_*)는 건드리지 않는다 — 도는 확인 라우트가 끝에 end_confirm 으로 푼다.
-- ⚠️ 부르는 쪽이 분석 → 묶음 → 작업 차례로 잠가 둔다(auto_ingest_lock_job, enqueue 는 분석 FOR UPDATE 아래)
CREATE OR REPLACE FUNCTION exam.auto_ingest_close(p_job_id uuid, p_status text, p_reason text)
RETURNS exam.auto_ingest_jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v exam.auto_ingest_jobs;
  v_clear boolean := p_status IN ('취소', '만료', '버림');
BEGIN
  UPDATE exam.auto_ingest_jobs
     SET status = p_status, skip_reason = p_reason, lease_until = NULL, lease_token = NULL, retry_after = NULL,
         draft = CASE WHEN v_clear THEN NULL ELSE draft END,
         batches = CASE WHEN v_clear THEN '{}'::jsonb ELSE batches END
   WHERE id = p_job_id
  RETURNING * INTO v;
  IF v.upload_id IS NOT NULL THEN PERFORM public.release_exam_paper_upload(v.upload_id, v.id); END IF;
  RETURN v;
END;
$$;

-- 이 파일이 쓰는 사유 코드(skip_reason CHECK 와 같은 목록)
CREATE OR REPLACE FUNCTION exam.auto_ingest_is_reason(p text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
  SELECT coalesce(p IN ('no_school', 'no_year', 'no_exam', 'no_grade', 'already_in_bank', 'no_upload', 'upload_expired',
                        'upload_not_analyzed', 'upload_not_owner', 'upload_bound_elsewhere', 'not_staff', 'not_author',
                        'header_mismatch', 'auto_ingest_paused', 'owner_left', 'read_failed'), false)
$$;

-- 묶기 응답 → 건너뜀 사유(모르는 응답은 NULL — 부르는 쪽이 RAISE)
CREATE OR REPLACE FUNCTION exam.auto_ingest_bind_reason(p_bind text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
  SELECT CASE p_bind
    WHEN 'not_owner' THEN 'upload_not_owner' WHEN 'not_analyzed' THEN 'upload_not_analyzed'
    WHEN 'bound_elsewhere' THEN 'upload_bound_elsewhere' WHEN 'expired' THEN 'upload_expired'
    WHEN 'no_upload' THEN 'no_upload' WHEN 'not_staff' THEN 'not_staff' WHEN 'not_author' THEN 'not_author'
    ELSE NULL END
$$;

-- 작업 하나를 분석 → 묶음 → 작업 차례로 잠근다(분석 삭제의 FK SET NULL 과 같은 차례 — 엇갈려 교착하지 않게).
--   p_share: 분석을 FOR SHARE(넣기 — 넣는 동안 분석 저장을 막아 정체 대조가 흔들리지 않게), 아니면 FOR KEY SHARE(지우기만 막는다).
--   p_skip: 정리용 — 하나라도 남이 잡고 있으면 기다리지 않고 NULL(다음 정리가 본다). 없는 작업도 NULL.
-- 작업의 analysis_id 는 NULL 로만 바뀌고 upload_id 는 안 바뀐다 — 잠그기 전에 읽은 값으로 잠가도 된다.
CREATE OR REPLACE FUNCTION exam.auto_ingest_lock_job(p_job_id uuid, p_share boolean, p_skip boolean)
RETURNS exam.auto_ingest_jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v_analysis uuid;
  v_upload uuid;
  v exam.auto_ingest_jobs;
BEGIN
  SELECT analysis_id, upload_id INTO v_analysis, v_upload FROM exam.auto_ingest_jobs WHERE id = p_job_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_analysis IS NOT NULL AND p_skip THEN
    PERFORM 1 FROM public.exam_analyses WHERE id = v_analysis FOR KEY SHARE SKIP LOCKED;
    IF NOT FOUND AND EXISTS (SELECT 1 FROM public.exam_analyses WHERE id = v_analysis) THEN RETURN NULL; END IF;
  ELSIF v_analysis IS NOT NULL AND p_share THEN
    PERFORM 1 FROM public.exam_analyses WHERE id = v_analysis FOR SHARE;
  ELSIF v_analysis IS NOT NULL THEN
    PERFORM 1 FROM public.exam_analyses WHERE id = v_analysis FOR KEY SHARE;
  END IF;
  IF v_upload IS NOT NULL AND p_skip THEN
    PERFORM 1 FROM public.exam_paper_uploads WHERE id = v_upload FOR UPDATE SKIP LOCKED;
    IF NOT FOUND AND EXISTS (SELECT 1 FROM public.exam_paper_uploads WHERE id = v_upload) THEN RETURN NULL; END IF;
  ELSIF v_upload IS NOT NULL THEN
    PERFORM 1 FROM public.exam_paper_uploads WHERE id = v_upload FOR UPDATE;
  END IF;
  IF p_skip THEN
    SELECT * INTO v FROM exam.auto_ingest_jobs WHERE id = p_job_id FOR UPDATE SKIP LOCKED;
  ELSE
    SELECT * INTO v FROM exam.auto_ingest_jobs WHERE id = p_job_id FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN v;
END;
$$;

-- 분석 글에서 시험 정체를 낸다(순수) — 관리자센터 bankIngest.bankIngestEligibility 와 같은 규칙(그쪽이 enqueue 에 넘긴 값과 견준다).
--   학교: schools.name 앞뒤 공백을 걷은 것(enqueue 처럼 100자) · 학년도: content.meta.examYear 의 Number() — 숫자이거나 숫자 글자,
--   2000~2100 정수 · 학기·시험: semester 글자에서 '1학기 중간고사'·'1학기 기말고사'·'2학기 중간고사'·'2학기 기말고사' 중 처음 든 것
--   (examIdentity.naesinSlotOf) · 학년: examGrade 글자의 첫 1~6 숫자, '초'가 있거나 3 넘으면 없음, 학교급은 글자의 고·중 → school_level.
--   하나라도 못 정하면 NULL. 받아들인 차이: JS Number 의 16진·배열 같은 드문 꼴은 NULL(= 정체가 바뀐 것으로 본다 — 넣지 않는 쪽)
CREATE OR REPLACE FUNCTION exam.auto_ingest_identity_of(p_school_name text, p_content jsonb, p_semester text, p_school_level text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v_school text := left(nullif(btrim(regexp_replace(coalesce(p_school_name, ''), '^\s+|\s+$', '', 'g')), ''), 100);
  v_meta jsonb := CASE WHEN jsonb_typeof(p_content -> 'meta') = 'object' THEN p_content -> 'meta' ELSE '{}'::jsonb END;
  v_year_raw jsonb := v_meta -> 'examYear';
  v_year numeric;
  v_sem text := coalesce(p_semester, '');
  v_slot text;
  v_g text := CASE WHEN jsonb_typeof(v_meta -> 'examGrade') = 'string' THEN v_meta ->> 'examGrade' ELSE '' END;
  v_no text;
  v_level text;
BEGIN
  IF v_school IS NULL THEN RETURN NULL; END IF;
  IF jsonb_typeof(v_year_raw) = 'number' THEN
    v_year := (v_year_raw #>> '{}')::numeric;
  ELSIF jsonb_typeof(v_year_raw) = 'string'
        AND (v_year_raw #>> '{}') ~ '^\s*[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?\s*$' THEN
    v_year := btrim(v_year_raw #>> '{}')::numeric;
  END IF;
  IF v_year IS NULL OR v_year <> trunc(v_year) OR v_year NOT BETWEEN 2000 AND 2100 THEN RETURN NULL; END IF;
  v_slot := CASE WHEN strpos(v_sem, '1학기 중간고사') > 0 THEN '1중간' WHEN strpos(v_sem, '1학기 기말고사') > 0 THEN '1기말'
                 WHEN strpos(v_sem, '2학기 중간고사') > 0 THEN '2중간' WHEN strpos(v_sem, '2학기 기말고사') > 0 THEN '2기말' END;
  IF v_slot IS NULL THEN RETURN NULL; END IF;
  v_no := substring(v_g from '[1-6]');
  IF v_no IS NULL OR v_g ~ '초' OR v_no::int > 3 THEN RETURN NULL; END IF;
  v_level := CASE WHEN v_g ~ '고' THEN '고' WHEN v_g ~ '중' THEN '중'
                  WHEN p_school_level = '중등' THEN '중' WHEN p_school_level = '고등' THEN '고' END;
  IF v_level IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('school', v_school, 'year', v_year::int, 'grade', v_level || v_no,
                            'semester', left(v_slot, 1)::int, 'examType', substr(v_slot, 2));
END;
$$;

-- 작업이 지금 분석·묶음과 그대로인가 — 분석 잠금 아래에서 부른다(begin_confirm·commit).
--   ① 묶음 행이 이 분석·이 작업에 묶여 있다 ② 분석의 사진 칸이 **바로 이 묶음**이다(비었어도 아니다 — 붙여 넣은 글로 바꾸면
--   관리자센터가 사진 칸을 비우고 enqueue 를 안 부른다. 그 분석은 이제 사진에서 온 글이 아니라 이 초안을 넣지 않는다, 코덱스 26R)
--   ③ 분석 글의 시험 정체가 작업과 같다
CREATE OR REPLACE FUNCTION exam.auto_ingest_analysis_ok(j exam.auto_ingest_jobs)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v_photo uuid;
  v_id jsonb;
BEGIN
  IF j.analysis_id IS NULL OR j.upload_id IS NULL THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.exam_paper_uploads u
                  WHERE u.id = j.upload_id AND u.analysis_id = j.analysis_id AND u.ingest_job_id = j.id) THEN
    RETURN false;
  END IF;
  SELECT a.photo_upload_id, exam.auto_ingest_identity_of(s.name, a.content, a.semester, a.school_level)
    INTO v_photo, v_id
    FROM public.exam_analyses a LEFT JOIN public.schools s ON s.id = a.school_id
   WHERE a.id = j.analysis_id;
  IF NOT FOUND OR v_photo IS DISTINCT FROM j.upload_id OR v_id IS NULL THEN RETURN false; END IF;
  RETURN exam.auto_ingest_same_exam(j, v_id ->> 'school', (v_id ->> 'year')::int, v_id ->> 'grade',
                                    (v_id ->> 'semester')::int, v_id ->> 'examType');
END;
$$;

-- 시험 정체 열쇠(내부) — 은행 중복 판정(auto_ingest_in_bank)과 같은 정체: 학교 NFC·공백 제거|학년도|학년|학기|시험(과목 없음).
-- 적재기(ingest-exam.js)도 같은 글자로 'ingest-exam:' 잠금을 잡는다 — 바꾸면 그쪽도 함께
CREATE OR REPLACE FUNCTION exam.auto_ingest_exam_key(j exam.auto_ingest_jobs)
RETURNS text LANGUAGE sql STABLE SET search_path = exam, public, pg_temp
AS $$
  SELECT concat_ws('|', regexp_replace(normalize(j.school_name, NFC), '\s+', '', 'g'), j.year::text, j.grade, j.semester::text, j.exam_type)
$$;

-- 같은 시험의 **다른** 작업이 확인 임대를 쥐고 있는가(내부) — 같은 정체이거나 초안 출처 id 가 같으면 같은 쪽 사진 열쇠를 쓴다.
-- 'auto-ingest-confirm:'||정체 자문 잠금 아래에서 부른다(보고 → 잡기 사이에 다른 작업이 끼지 않게)
CREATE OR REPLACE FUNCTION exam.auto_ingest_exam_busy(j exam.auto_ingest_jobs)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM exam.auto_ingest_jobs o
     WHERE o.id <> j.id AND o.confirm_until > now()
       AND (exam.auto_ingest_exam_key(o) = exam.auto_ingest_exam_key(j)
            OR (o.draft #>> '{source,sourceId}') = (j.draft #>> '{source,sourceId}')))
$$;

-- 분석의 사진 칸이 이 작업의 묶음이 아닌가(비었으면 아니다 — NULL 과 값은 다르다, 코덱스 26R). 분석 잠금 아래에서 부른다
CREATE OR REPLACE FUNCTION exam.auto_ingest_photo_changed(j exam.auto_ingest_jobs)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.exam_analyses a
                  WHERE a.id = j.analysis_id AND a.photo_upload_id IS DISTINCT FROM j.upload_id)
$$;

-- 사진 칸이 바뀌어 작업을 '취소'로 닫고 그 까닭을 남긴다(내부) — 열어 둔 화면의 확인·고치기가 not_ready 대신 photo_changed 를
-- 받게(코덱스 27R). auto_ingest_close 와 같은 잠금 아래에서 부른다
CREATE OR REPLACE FUNCTION exam.auto_ingest_photo_cancel(p_job_id uuid)
RETURNS exam.auto_ingest_jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE v exam.auto_ingest_jobs;
BEGIN
  v := exam.auto_ingest_close(p_job_id, '취소', NULL);
  UPDATE exam.auto_ingest_jobs SET cancel_reason = 'photo_changed' WHERE id = v.id RETURNING * INTO v;
  RETURN v;
END;
$$;

-- 확인(넣기·확인 임대)의 공통 거절 — 통과면 NULL. 차례: forbidden · photo_changed(사진 때문에 닫힌 작업, 코덱스 27R) ·
--   analysis_gone(분석을 지워 닫힌 작업, 29R) · not_ready ·
--   analysis_gone · photo_changed · expired · stale_rev ·
--   analysis_changed · bad_draft(part 는 부르는 쪽이 다시 낸다) · blocked. 분석·묶음·작업 잠금 아래에서 부른다
CREATE OR REPLACE FUNCTION exam.auto_ingest_confirm_error(v exam.auto_ingest_jobs, p_actor uuid, p_is_admin boolean, p_rev int)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
BEGIN
  IF p_actor IS NULL OR (v.owner_id IS DISTINCT FROM p_actor AND NOT coalesce(p_is_admin, false)) THEN RETURN 'forbidden'; END IF;
  IF v.cancel_reason = 'photo_changed' THEN RETURN 'photo_changed'; END IF;
  IF v.cancel_reason = 'analysis_gone' THEN RETURN 'analysis_gone'; END IF;
  IF v.status <> '확인대기' THEN RETURN 'not_ready'; END IF;
  IF v.analysis_id IS NULL THEN RETURN 'analysis_gone'; END IF;
  IF exam.auto_ingest_photo_changed(v) THEN RETURN 'photo_changed'; END IF;
  IF v.expires_at <= now() THEN RETURN 'expired'; END IF;
  IF p_rev IS DISTINCT FROM v.draft_rev THEN RETURN 'stale_rev'; END IF;
  IF NOT exam.auto_ingest_analysis_ok(v) THEN RETURN 'analysis_changed'; END IF;
  IF exam.auto_ingest_draft_error(v.draft, v) IS NOT NULL THEN RETURN 'bad_draft'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v.warnings) w WHERE w ->> 'level' = 'block') THEN RETURN 'blocked'; END IF;
  RETURN NULL;
END;
$$;

-- 거절 코드 → 응답(bad_draft 면 어긋난 부분까지)
CREATE OR REPLACE FUNCTION exam.auto_ingest_refusal(p_code text, v exam.auto_ingest_jobs)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
  SELECT CASE WHEN p_code = 'bad_draft'
    THEN jsonb_build_object('ok', false, 'code', p_code, 'part', exam.auto_ingest_draft_error(v.draft, v))
    ELSE jsonb_build_object('ok', false, 'code', p_code) END
$$;

-- 관리자센터가 분석의 사진 칸을 바꾸거나 비우면(붙여 넣은 글로 바꾸면 enqueue 를 부르지 않는다) 그 분석의 확인 전 작업 중 묶음이
-- 새 사진 칸과 다른 것을 **그 저장 트랜잭션 안에서** '취소'로 닫는다(코덱스 26R — 옛 작업이 확인·넣기 가능한 채 남았다).
-- auto_ingest_close 와 같다(임대·초안·묶음 결과를 비우고 그 작업이 묶은 묶음을 푼다, skip_reason 없음 — 까닭은 cancel_reason, 27R).
-- 잠금 차례: 분석(이 UPDATE 가 쥔다) → 묶음 → 작업(auto_ingest_lock_job). 같은 사진으로 다시 적는 저장은 WHEN 이 거른다.
-- 넣는 중인 작업은 분석을 FOR SHARE 로 쥐어 이 UPDATE 가 기다린다 — 끝나면 '완료'라 건드리지 않는다
CREATE OR REPLACE FUNCTION exam.auto_ingest_photo_close()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  r record;
  v exam.auto_ingest_jobs;
BEGIN
  FOR r IN SELECT id FROM exam.auto_ingest_jobs
            WHERE analysis_id = NEW.id AND status IN ('대기', '진행중', '확인대기')
              AND upload_id IS DISTINCT FROM NEW.photo_upload_id
            ORDER BY id LOOP
    v := exam.auto_ingest_lock_job(r.id, false, false);
    IF v.id IS NOT NULL AND v.analysis_id = NEW.id AND v.status IN ('대기', '진행중', '확인대기')
       AND v.upload_id IS DISTINCT FROM NEW.photo_upload_id THEN
      PERFORM exam.auto_ingest_photo_cancel(v.id);
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

-- DROP 없이 갈아 끼운다(PG14+ — DROP TRIGGER 는 관리자센터 표에 ACCESS EXCLUSIVE 를 잡는다)
CREATE OR REPLACE TRIGGER auto_ingest_photo_close AFTER UPDATE OF photo_upload_id ON public.exam_analyses
  FOR EACH ROW WHEN (OLD.photo_upload_id IS DISTINCT FROM NEW.photo_upload_id)
  EXECUTE FUNCTION exam.auto_ingest_photo_close();

-- ---------------------------------------------
-- 4. 올리기(관리자센터가 부른다 — 이름·인자를 바꾸지 말 것)
-- ---------------------------------------------
-- 결과 {status, reason(코드|null), job_id} 또는 판정한 저장본이 그 사이 다시 저장됐으면 {retry:true}(라우트가 다시 읽어 한 번 더).
-- 차례: 분석 잠금(판정한 저장본인지) → 그 분석의 작업 잠금 → 재사용(살아 있고 묶음·시험 정체가 같음 / 같은 시험으로 완료됨)
--   → 건너뜀 사유(받은 사유, 없으면 은행에 같은 시험) → 다른 살아 있는 작업은 '취소'(그 작업이 묶은 묶음만 풂)
--   → 건너뜀 행(같은 사유·정체의 마지막 건너뜀이면 그대로) 또는 새 '대기' 작업 + 묶기(bind 실패 코드는 건너뜀 사유로).
CREATE OR REPLACE FUNCTION exam.auto_ingest_enqueue(
  p_analysis_id uuid, p_upload_id uuid, p_owner_id uuid, p_school_name text, p_year int, p_grade text,
  p_semester int, p_exam_type text, p_skip_reason text, p_analysis_updated_at timestamptz
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v_school text := left(nullif(btrim(p_school_name), ''), 100);
  v_reason text := p_skip_reason;
  v_updated timestamptz;
  v_photo uuid;
  v_last exam.auto_ingest_jobs;
  v_live exam.auto_ingest_jobs;
  v_new exam.auto_ingest_jobs;
  v_bind text;
BEGIN
  IF p_analysis_id IS NULL OR p_owner_id IS NULL THEN
    RAISE EXCEPTION 'auto_ingest_enqueue: 분석·주인이 없다' USING ERRCODE = '22023';
  END IF;
  IF v_reason IS NOT NULL AND NOT exam.auto_ingest_is_reason(v_reason) THEN
    RAISE EXCEPTION 'auto_ingest_enqueue: 모르는 사유 코드' USING ERRCODE = '22023';
  END IF;
  IF v_reason IS NULL AND (v_school IS NULL OR p_year IS NULL OR p_grade IS NULL OR p_semester IS NULL
                           OR p_exam_type IS NULL OR p_upload_id IS NULL) THEN
    RAISE EXCEPTION 'auto_ingest_enqueue: 자격이 있는데 시험 정체·사진이 비었다' USING ERRCODE = '22023';
  END IF;

  -- ① 분석 행 잠금 — 판정한 저장본·그 저장이 적은 묶음이 아니면 다시(bind 와 같은 판정)
  SELECT updated_at, photo_upload_id INTO v_updated, v_photo FROM public.exam_analyses WHERE id = p_analysis_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'auto_ingest_enqueue: 분석이 없다' USING ERRCODE = 'P0002'; END IF;
  IF (p_analysis_updated_at IS NOT NULL AND v_updated IS DISTINCT FROM p_analysis_updated_at)
     OR v_photo IS DISTINCT FROM p_upload_id THEN
    RETURN jsonb_build_object('retry', true);
  END IF;

  -- ② 작업 잠금(분석 → 작업)
  SELECT * INTO v_last FROM exam.auto_ingest_jobs WHERE analysis_id = p_analysis_id
   ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE;
  SELECT * INTO v_live FROM exam.auto_ingest_jobs WHERE analysis_id = p_analysis_id
     AND status IN ('대기', '진행중', '확인대기') FOR UPDATE;

  -- ③ 재사용 — 여러 번 저장해도 작업은 하나
  IF v_reason IS NULL AND v_live.id IS NOT NULL AND v_live.upload_id = p_upload_id
     AND exam.auto_ingest_same_exam(v_live, v_school, p_year, p_grade, p_semester, p_exam_type) THEN
    RETURN exam.auto_ingest_result(v_live);
  END IF;
  IF v_reason IS NULL AND v_live.id IS NULL AND v_last.status = '완료'
     AND exam.auto_ingest_same_exam(v_last, v_school, p_year, p_grade, p_semester, p_exam_type) THEN
    RETURN exam.auto_ingest_result(v_last);
  END IF;

  -- ④ 은행에 같은 시험이 있으면 건너뜀
  IF v_reason IS NULL AND exam.auto_ingest_in_bank(NULL, v_school, p_year, p_grade, p_semester, p_exam_type) THEN
    v_reason := 'already_in_bank';
  END IF;

  -- ⑤ 묶음이나 시험 정체가 다른 살아 있는 작업은 확인 전이므로 닫는다
  IF v_live.id IS NOT NULL THEN PERFORM exam.auto_ingest_close(v_live.id, '취소', NULL); END IF;

  -- ⑥ 건너뜀 — 사진은 묶지 않는다(하루 뒤 정리된다)
  IF v_reason IS NOT NULL THEN
    IF v_live.id IS NULL AND v_last.status = '건너뜀' AND v_last.skip_reason = v_reason
       AND v_last.upload_id IS NOT DISTINCT FROM p_upload_id
       AND exam.auto_ingest_same_exam(v_last, v_school, p_year, p_grade, p_semester, p_exam_type) THEN
      RETURN exam.auto_ingest_result(v_last);
    END IF;
    INSERT INTO exam.auto_ingest_jobs (analysis_id, upload_id, owner_id, school_name, year, grade, semester, exam_type, status, skip_reason)
    VALUES (p_analysis_id, p_upload_id, p_owner_id, v_school, p_year, p_grade, p_semester, p_exam_type, '건너뜀', v_reason)
    RETURNING * INTO v_new;
    RETURN exam.auto_ingest_result(v_new);
  END IF;

  -- ⑦ 새 작업 + 묶기(작업 → 묶음). 잠금 아래 ① 을 봤으므로 stale 은 나올 수 없지만, 나오면 통째로 되돌리고 다시
  BEGIN
    INSERT INTO exam.auto_ingest_jobs (analysis_id, upload_id, owner_id, school_name, year, grade, semester, exam_type, status)
    VALUES (p_analysis_id, p_upload_id, p_owner_id, v_school, p_year, p_grade, p_semester, p_exam_type, '대기')
    RETURNING * INTO v_new;
    v_bind := public.bind_exam_paper_upload(p_upload_id, p_analysis_id, p_owner_id, v_new.id, p_analysis_updated_at);
    IF v_bind = 'stale' THEN RAISE EXCEPTION 'auto_ingest_enqueue: stale' USING ERRCODE = 'P0R01'; END IF;
  EXCEPTION WHEN SQLSTATE 'P0R01' THEN
    RETURN jsonb_build_object('retry', true);
  END;
  IF v_bind IN ('bound', 'already') THEN RETURN exam.auto_ingest_result(v_new); END IF;
  v_reason := exam.auto_ingest_bind_reason(v_bind);
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'auto_ingest_enqueue: 묶기 응답을 모른다 (%)', v_bind USING ERRCODE = 'P0001';
  END IF;
  UPDATE exam.auto_ingest_jobs SET status = '건너뜀', skip_reason = v_reason WHERE id = v_new.id RETURNING * INTO v_new;
  RETURN exam.auto_ingest_result(v_new);
END;
$$;

-- 분석마다 가장 최근 작업(카드 상태 줄). 한 번에 500개까지
CREATE OR REPLACE FUNCTION exam.auto_ingest_status(p_analysis_ids uuid[])
RETURNS TABLE (analysis_id uuid, status text, reason text, job_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
  SELECT DISTINCT ON (j.analysis_id) j.analysis_id, j.status, j.skip_reason, j.id
    FROM exam.auto_ingest_jobs j
   WHERE j.analysis_id = ANY ((p_analysis_ids)[1:500])
   ORDER BY j.analysis_id, j.created_at DESC, j.id DESC
$$;

-- 초안 준비 DM 카드(관리자센터 bankDraftReadyIntake.bankDraftCardOf 가 검사하는 모양). 작업이 없으면 NULL.
-- warnings 는 '확인할 곳' 수 — warn·block 수준만 센다
CREATE OR REPLACE FUNCTION exam.auto_ingest_ready_card(p_job_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'status', j.status, 'owner_id', j.owner_id, 'school_name', j.school_name, 'year', j.year, 'grade', j.grade,
    'semester', j.semester, 'exam_type', j.exam_type,
    'problems', CASE WHEN jsonb_typeof(j.draft -> 'problems') = 'array' THEN jsonb_array_length(j.draft -> 'problems') ELSE 0 END,
    'passages', CASE WHEN jsonb_typeof(j.draft -> 'passages') = 'array' THEN jsonb_array_length(j.draft -> 'passages') ELSE 0 END,
    'warnings', (SELECT count(*)::int FROM jsonb_array_elements(j.warnings) w WHERE w ->> 'level' IN ('warn', 'block')))
    FROM exam.auto_ingest_jobs j WHERE j.id = p_job_id
$$;

-- ---------------------------------------------
-- 5. 크론(ara-exam 서버, service_role)
-- ---------------------------------------------
-- 집기: 대기이고 다시 볼 때가 된 작업을, 진행 중(임대가 살아 있는) 작업이 2건 미만일 때까지. 임대 15분·새 토큰.
-- 겹친 크론 두 벌이 상한을 함께 넘지 않게 전역 자문 잠금으로 줄을 세운다(행은 SKIP LOCKED)
CREATE OR REPLACE FUNCTION exam.auto_ingest_claim(p_limit int DEFAULT 1)
RETURNS SETOF exam.auto_ingest_jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE v_room int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('exam.auto_ingest_claim'));
  SELECT 2 - count(*) INTO v_room FROM exam.auto_ingest_jobs WHERE status = '진행중' AND lease_until > now();
  v_room := least(greatest(coalesce(p_limit, 1), 0), v_room);
  IF v_room <= 0 THEN RETURN; END IF;
  RETURN QUERY
  UPDATE exam.auto_ingest_jobs j
     SET status = '진행중', lease_token = gen_random_uuid(), lease_until = now() + interval '15 minutes', retry_after = NULL
   WHERE j.id IN (
     SELECT c.id FROM exam.auto_ingest_jobs c
      WHERE c.status = '대기' AND c.analysis_id IS NOT NULL AND (c.retry_after IS NULL OR c.retry_after <= now())
      ORDER BY coalesce(c.retry_after, c.created_at), c.created_at
      LIMIT v_room FOR UPDATE SKIP LOCKED)
  RETURNING j.*;
END;
$$;

-- 묶음 결과 하나 저장(이어 하기) — batches[p_key] = p_value. 임대 토큰이 맞을 때만. 맞지 않으면 false
CREATE OR REPLACE FUNCTION exam.auto_ingest_save_progress(p_job_id uuid, p_token uuid, p_key text, p_value jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
BEGIN
  IF p_key IS NULL OR p_key !~ '^[a-z0-9_-]{1,40}$' OR p_value IS NULL THEN
    RAISE EXCEPTION 'auto_ingest_save_progress: 열쇠·값이 올바르지 않다' USING ERRCODE = '22023';
  END IF;
  UPDATE exam.auto_ingest_jobs SET batches = batches || jsonb_build_object(p_key, p_value)
   WHERE id = p_job_id AND status = '진행중' AND lease_token = p_token
     AND (batches ? p_key OR (SELECT count(*) FROM jsonb_object_keys(batches)) < 100);
  RETURN FOUND;
END;
$$;

-- 한 실행의 시간 예산이 끝나 남은 묶음을 다음 실행에 넘긴다 — 대기로 돌리고 시도 횟수는 그대로(실패가 아니다)
CREATE OR REPLACE FUNCTION exam.auto_ingest_yield(p_job_id uuid, p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
BEGIN
  UPDATE exam.auto_ingest_jobs SET status = '대기', lease_token = NULL, lease_until = NULL, retry_after = NULL
   WHERE id = p_job_id AND status = '진행중' AND lease_token = p_token;
  RETURN FOUND;
END;
$$;

-- 전사 작품명을 은행 정본으로 맞춘다(내부 — finish_draft 가 검사 **전에**, 코덱스 5R). 전사가 동의어 둘(두꺼비·두터비)이나
-- 'A · B' 를 읽어도 초안이 거절돼 read_failed 로 끝나지 않게:
--   지문마다 작품명을 은행 규칙으로 나누고(split_work_titles — 갈리면 별개 작품으로 넣고 warn 'work_split'), 대표 표기
--   (canonical_work_title)로 바꾸고, 같은 열쇠(work_title_key)는 하나로 합친다(지은이는 비지 않은 쪽 — info 'work_merged'
--   '작품명 X·Y 를 하나로 합쳤어요'). 8편 상한은 합친 **뒤에** 건다 — 합쳐질 조각은 자리를 쓰지 않고, 새 작품이 8편을 넘으면
--   버린다(warn 'work_overflow'). 앱은 전사 후보를 16편까지 들고 온다(코덱스 6R). 그 지문 문항의 workTitles 는 살아남은
--   제목으로 다시 잇고 겹침을 지운다(8개까지). 경고는 상한(500)까지만 더한다. 모양이 틀린 초안은 그대로 돌려준다(검사가 거절).
-- 결과: 맞춘 초안
CREATE OR REPLACE FUNCTION exam.auto_ingest_canon_works(p_draft jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v_passages jsonb := '[]'::jsonb;
  v_problems jsonb := '[]'::jsonb;
  v_warn jsonb := '[]'::jsonb;
  v_maps jsonb := '{}'::jsonb;
  p jsonb; w jsonb; q jsonb; v_target jsonb;
  v_works jsonb; v_map jsonb; v_titles jsonb; v_keys text[];
  v_parts text[]; v_part text; v_canon text; v_i int; v_first boolean; t text; u text;
BEGIN
  IF jsonb_typeof(p_draft) IS DISTINCT FROM 'object' OR jsonb_typeof(p_draft -> 'passages') IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_draft -> 'problems') IS DISTINCT FROM 'array' OR jsonb_typeof(p_draft -> 'warnings') IS DISTINCT FROM 'array' THEN
    RETURN p_draft;
  END IF;
  FOR p IN SELECT e FROM jsonb_array_elements(p_draft -> 'passages') e LOOP
    -- 전사 후보는 지문마다 16편까지 받는다(앱 auto-ingest/types.ts WORK_CANDIDATES_MAX — 합친 뒤 8편으로 자른다, 코덱스 6R). 넘으면 손대지 않는다
    IF jsonb_typeof(p) <> 'object' OR jsonb_typeof(p -> 'works') IS DISTINCT FROM 'array' OR jsonb_typeof(p -> 'key') IS DISTINCT FROM 'string'
       OR jsonb_array_length(p -> 'works') > 16 THEN
      RETURN p_draft;
    END IF;
    v_target := jsonb_build_object('kind', 'passage', 'label', CASE
      WHEN coalesce(p ->> 'label', '') <> '' THEN left(p ->> 'label', 60)
      WHEN jsonb_typeof(p -> 'order') = 'number' THEN (round((p ->> 'order')::numeric) + 1)::text || '번째 지문' ELSE '지문' END);
    IF jsonb_typeof(p -> 'id') = 'string' AND p ->> 'id' ~ exam.auto_ingest_uuid_re() THEN v_target := v_target || jsonb_build_object('id', p -> 'id'); END IF;
    v_works := '[]'::jsonb; v_keys := '{}'; v_map := '{}'::jsonb;
    FOR w IN SELECT e FROM jsonb_array_elements(p -> 'works') e LOOP
      IF jsonb_typeof(w) <> 'object' OR jsonb_typeof(w -> 'title') IS DISTINCT FROM 'string' THEN RETURN p_draft; END IF;
      v_parts := exam.split_work_titles(w ->> 'title');
      v_map := jsonb_set(v_map, ARRAY[w ->> 'title'], coalesce(v_map -> (w ->> 'title'), '[]'::jsonb));
      IF cardinality(v_parts) > 1 THEN
        v_warn := v_warn || jsonb_build_array(jsonb_build_object('code', 'work_split', 'level', 'warn', 'target', v_target,
          'message', format('작품명 "%s" 을(를) 작품 %s개로 나눴어요. 맞는지 확인해 주세요.', left(w ->> 'title', 120), cardinality(v_parts))));
      END IF;
      v_first := true;
      FOREACH v_part IN ARRAY v_parts LOOP
        v_canon := exam.canonical_work_title(v_part);
        v_i := array_position(v_keys, exam.work_title_key(v_canon));
        IF v_i IS NOT NULL THEN
          IF coalesce(v_works #>> ARRAY[(v_i - 1)::text, 'author'], '') = '' AND coalesce(w ->> 'author', '') <> '' THEN
            v_works := jsonb_set(v_works, ARRAY[(v_i - 1)::text, 'author'], w -> 'author');
          END IF;
          v_canon := v_works #>> ARRAY[(v_i - 1)::text, 'title'];
          IF v_part IS DISTINCT FROM v_canon THEN
            v_warn := v_warn || jsonb_build_array(jsonb_build_object('code', 'work_merged', 'level', 'info', 'target', v_target,
              'message', format('작품명 %s·%s 를 하나로 합쳤어요(문제은행의 같은 작품).', left(v_canon, 120), left(v_part, 120))));
          END IF;
        ELSIF cardinality(v_keys) >= 8 THEN
          v_warn := v_warn || jsonb_build_array(jsonb_build_object('code', 'work_overflow', 'level', 'warn', 'target', v_target,
            'message', format('한 지문엔 작품이 8편까지라 "%s" 은(는) 뺐어요.', left(v_part, 120))));
          CONTINUE;
        ELSE
          v_keys := v_keys || exam.work_title_key(v_canon);
          v_works := v_works || jsonb_build_array(jsonb_build_object(
            'label', CASE WHEN v_first THEN coalesce(w -> 'label', '""'::jsonb) ELSE '""'::jsonb END,
            'title', v_canon, 'author', coalesce(w -> 'author', '""'::jsonb)));
        END IF;
        v_first := false;
        v_map := jsonb_set(v_map, ARRAY[w ->> 'title'], coalesce(v_map -> (w ->> 'title'), '[]'::jsonb) || to_jsonb(v_canon));
      END LOOP;
    END LOOP;
    v_maps := jsonb_set(v_maps, ARRAY[p ->> 'key'], v_map);
    v_passages := v_passages || jsonb_build_array(jsonb_set(p, '{works}', v_works));
  END LOOP;
  FOR q IN SELECT e FROM jsonb_array_elements(p_draft -> 'problems') e LOOP
    IF jsonb_typeof(q) = 'object' AND jsonb_typeof(q -> 'passageKey') = 'string' AND jsonb_typeof(q -> 'workTitles') = 'array'
       AND v_maps ? (q ->> 'passageKey') THEN
      v_titles := '[]'::jsonb;
      -- 지문에 없던 제목은 그대로 둔다(검사가 work_titles 로 거절), 8편 밖으로 빠진 제목은 지운다
      FOR t IN SELECT y FROM jsonb_array_elements_text(q -> 'workTitles') WITH ORDINALITY z(y, n) ORDER BY n LOOP
        FOR u IN SELECT jsonb_array_elements_text(coalesce(v_maps -> (q ->> 'passageKey') -> t, jsonb_build_array(t))) LOOP
          IF NOT v_titles ? u AND jsonb_array_length(v_titles) < 8 THEN v_titles := v_titles || to_jsonb(u); END IF;
        END LOOP;
      END LOOP;
      q := jsonb_set(q, '{workTitles}', v_titles);
    END IF;
    v_problems := v_problems || jsonb_build_array(q);
  END LOOP;
  v_warn := (SELECT coalesce(jsonb_agg(x ORDER BY n), '[]'::jsonb) FROM jsonb_array_elements(v_warn) WITH ORDINALITY y(x, n)
              WHERE n <= 500 - jsonb_array_length(p_draft -> 'warnings'));
  RETURN p_draft || jsonb_build_object('passages', v_passages, 'problems', v_problems,
                                       'warnings', (p_draft -> 'warnings') || v_warn);
END;
$$;

-- 초안 완성 → '확인대기'(30일 뒤 만료). 은행에 그 사이 같은 시험이 들어왔으면 '건너뜀'(already_in_bank).
-- 작품명은 검사 전에 은행 정본으로 맞춘다(auto_ingest_canon_works — 코덱스 5R, 앱 파이프라인은 그대로 보낸다).
-- 결과 {ok:true, status, reason} | {ok:false, code:'lease_lost'|'bad_draft', part?}
CREATE OR REPLACE FUNCTION exam.auto_ingest_finish_draft(p_job_id uuid, p_token uuid, p_draft jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v exam.auto_ingest_jobs;
  v_err text;
  v_src uuid;
BEGIN
  v := exam.auto_ingest_lock_job(p_job_id, false, false);
  IF v.id IS NULL OR v.status <> '진행중' OR v.lease_token IS DISTINCT FROM p_token THEN
    RETURN jsonb_build_object('ok', false, 'code', 'lease_lost');
  END IF;
  p_draft := exam.auto_ingest_canon_works(p_draft);
  v_err := exam.auto_ingest_draft_error(p_draft, v);
  IF v_err IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'bad_draft', 'part', v_err); END IF;
  v_src := (p_draft #>> '{source,sourceId}')::uuid;
  IF exam.auto_ingest_in_bank(v_src, v.school_name, v.year, v.grade, v.semester, v.exam_type) THEN
    v := exam.auto_ingest_close(v.id, '건너뜀', 'already_in_bank');
    RETURN jsonb_build_object('ok', true, 'status', v.status, 'reason', v.skip_reason);
  END IF;
  UPDATE exam.auto_ingest_jobs
     SET status = '확인대기', skip_reason = NULL, draft = p_draft, draft_rev = draft_rev + 1, warnings = p_draft -> 'warnings',
         source_id = v_src, subject = p_draft #>> '{source,subject}', expires_at = now() + interval '30 days',
         lease_token = NULL, lease_until = NULL, retry_after = NULL
   WHERE id = v.id RETURNING * INTO v;
  RETURN jsonb_build_object('ok', true, 'status', v.status, 'reason', NULL);
END;
$$;

-- 실패·멈춤. 사유마다:
--   auto_ingest_paused → '대기' + 6시간 뒤(시도 횟수 안 셈) · owner_left → '취소' · header_mismatch → '보류' ·
--   already_in_bank → '건너뜀' · read_failed → 시도 +1, 3번째면 '실패' 아니면 '대기' + 10분 × 시도 뒤
-- 끝 상태는 그 작업이 묶은 묶음을 푼다. 결과 {ok:true, status, reason} | {ok:false, code:'lease_lost'}
CREATE OR REPLACE FUNCTION exam.auto_ingest_fail(p_job_id uuid, p_token uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE v exam.auto_ingest_jobs;
BEGIN
  IF p_reason IS NULL OR p_reason NOT IN ('read_failed', 'header_mismatch', 'auto_ingest_paused', 'owner_left', 'already_in_bank') THEN
    RAISE EXCEPTION 'auto_ingest_fail: 모르는 사유 코드' USING ERRCODE = '22023';
  END IF;
  v := exam.auto_ingest_lock_job(p_job_id, false, false);
  IF v.id IS NULL OR v.status <> '진행중' OR v.lease_token IS DISTINCT FROM p_token THEN
    RETURN jsonb_build_object('ok', false, 'code', 'lease_lost');
  END IF;
  IF p_reason = 'auto_ingest_paused' THEN
    UPDATE exam.auto_ingest_jobs SET status = '대기', skip_reason = p_reason, retry_after = now() + interval '6 hours',
           lease_token = NULL, lease_until = NULL
     WHERE id = v.id RETURNING * INTO v;
  ELSIF p_reason = 'owner_left' THEN
    v := exam.auto_ingest_close(v.id, '취소', p_reason);
  ELSIF p_reason = 'header_mismatch' THEN
    v := exam.auto_ingest_close(v.id, '보류', p_reason);
  ELSIF p_reason = 'already_in_bank' THEN
    v := exam.auto_ingest_close(v.id, '건너뜀', p_reason);
  ELSIF v.attempts + 1 >= 3 THEN
    UPDATE exam.auto_ingest_jobs SET attempts = attempts + 1 WHERE id = v.id;
    v := exam.auto_ingest_close(v.id, '실패', p_reason);
  ELSE
    UPDATE exam.auto_ingest_jobs SET status = '대기', skip_reason = p_reason, attempts = attempts + 1,
           retry_after = now() + (attempts + 1) * interval '10 minutes', lease_token = NULL, lease_until = NULL
     WHERE id = v.id RETURNING * INTO v;
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', v.status, 'reason', v.skip_reason);
END;
$$;

-- 초안 준비 DM 보낼 작업을 집는다 — 확인대기·아직 안 닿음·다시 볼 때가 됨·5번 미만. 집으면서 다음 차례를 미리 적는다
-- (notify_after = 지금 + 10분 × 시도, 시도 +1) — 겹친 크론 틱은 SKIP LOCKED 로 서로 다른 작업을 집고, 닿으면 mark_notified 가 끝낸다
CREATE OR REPLACE FUNCTION exam.auto_ingest_claim_notify(p_limit int DEFAULT 5)
RETURNS SETOF uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  UPDATE exam.auto_ingest_jobs j
     SET notify_attempts = j.notify_attempts + 1, notify_after = now() + (j.notify_attempts + 1) * interval '10 minutes'
   WHERE j.id IN (
     SELECT c.id FROM exam.auto_ingest_jobs c
      WHERE c.status = '확인대기' AND c.notified_at IS NULL AND c.notify_attempts < 5
        AND (c.notify_after IS NULL OR c.notify_after <= now())
      ORDER BY coalesce(c.notify_after, c.created_at), c.created_at
      LIMIT least(greatest(coalesce(p_limit, 5), 0), 50) FOR UPDATE SKIP LOCKED)
  RETURNING j.id;
END;
$$;

-- 초안 준비 DM 이 닿았다(한 번만). 확인대기가 아니거나 이미 적혔으면 false
CREATE OR REPLACE FUNCTION exam.auto_ingest_mark_notified(p_job_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
BEGIN
  UPDATE exam.auto_ingest_jobs SET notified_at = now()
   WHERE id = p_job_id AND status = '확인대기' AND notified_at IS NULL;
  RETURN FOUND;
END;
$$;

-- 정리(매 크론 앞): ① 분석이 지워진 살아 있는 작업 '취소' ② 30일 지난 확인대기 '만료' ③ 임대가 끝난 진행중은 시도 +1 —
--   3번째면 '실패'(read_failed) 아니면 '대기'. 끝 상태는 묶음을 풀고, 취소·만료는 초안을 비운다. 한 번에 종류마다 p_limit 건(기본 200).
--   후보는 잠그지 않고 고른 뒤 하나씩 분석 → 묶음 → 작업 차례로 기다리지 않고 잠근다(못 잡으면 다음 정리) — 잠근 뒤 조건을 다시 본다
CREATE OR REPLACE FUNCTION exam.auto_ingest_sweep(p_limit int DEFAULT 200)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v exam.auto_ingest_jobs;
  v_id uuid;
  n_cancel int := 0; n_expire int := 0; n_retry int := 0; n_fail int := 0;
  v_limit int := least(greatest(coalesce(p_limit, 200), 1), 1000);
BEGIN
  FOR v_id IN SELECT id FROM exam.auto_ingest_jobs WHERE analysis_id IS NULL AND status IN ('대기', '진행중', '확인대기')
               ORDER BY created_at LIMIT v_limit LOOP
    v := exam.auto_ingest_lock_job(v_id, false, true);
    CONTINUE WHEN v.id IS NULL OR v.analysis_id IS NOT NULL OR v.status NOT IN ('대기', '진행중', '확인대기');
    PERFORM exam.auto_ingest_close(v.id, '취소', NULL);
    n_cancel := n_cancel + 1;
  END LOOP;
  FOR v_id IN SELECT id FROM exam.auto_ingest_jobs WHERE status = '확인대기' AND expires_at <= now()
               ORDER BY expires_at LIMIT v_limit LOOP
    v := exam.auto_ingest_lock_job(v_id, false, true);
    CONTINUE WHEN v.id IS NULL OR v.status <> '확인대기' OR v.expires_at > now();
    PERFORM exam.auto_ingest_close(v.id, '만료', NULL);
    n_expire := n_expire + 1;
  END LOOP;
  FOR v_id IN SELECT id FROM exam.auto_ingest_jobs WHERE status = '진행중' AND lease_until <= now()
               ORDER BY lease_until LIMIT v_limit LOOP
    v := exam.auto_ingest_lock_job(v_id, false, true);
    CONTINUE WHEN v.id IS NULL OR v.status <> '진행중' OR v.lease_until > now();
    IF v.attempts + 1 >= 3 THEN
      UPDATE exam.auto_ingest_jobs SET attempts = attempts + 1 WHERE id = v.id;
      PERFORM exam.auto_ingest_close(v.id, '실패', 'read_failed');
      n_fail := n_fail + 1;
    ELSE
      UPDATE exam.auto_ingest_jobs SET status = '대기', attempts = attempts + 1, lease_token = NULL, lease_until = NULL, retry_after = now()
       WHERE id = v.id;
      n_retry := n_retry + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('canceled', n_cancel, 'expired', n_expire, 'retried', n_retry, 'failed', n_fail);
END;
$$;

-- ---------------------------------------------
-- 6. 확인 화면(라우트가 로그인·주인 또는 원장을 본 뒤 service_role 로 부른다 — 함수도 p_actor·p_is_admin 으로 다시 본다)
-- ---------------------------------------------
-- 초안 고치기 — 화면이 본 판(draft_rev)과 같을 때만. 결과 {ok:true, rev} | {ok:false, code, part?}
CREATE OR REPLACE FUNCTION exam.auto_ingest_update_draft(p_job_id uuid, p_actor uuid, p_is_admin boolean, p_rev int, p_draft jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v exam.auto_ingest_jobs;
  v_err text;
BEGIN
  SELECT * INTO v FROM exam.auto_ingest_jobs WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'not_found'); END IF;
  IF p_actor IS NULL OR (v.owner_id IS DISTINCT FROM p_actor AND NOT coalesce(p_is_admin, false)) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'forbidden');
  END IF;
  IF v.cancel_reason = 'photo_changed' THEN RETURN jsonb_build_object('ok', false, 'code', 'photo_changed'); END IF;
  IF v.cancel_reason = 'analysis_gone' THEN RETURN jsonb_build_object('ok', false, 'code', 'analysis_gone'); END IF;
  IF v.status <> '확인대기' THEN RETURN jsonb_build_object('ok', false, 'code', 'not_ready'); END IF;
  -- 분석이 지워진 작업은 고치지 않는다(트리거가 닫기 전에 생긴 옛 행 대비 — 코덱스 11R)
  IF v.analysis_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'analysis_gone'); END IF;
  IF v.expires_at <= now() THEN RETURN jsonb_build_object('ok', false, 'code', 'expired'); END IF;
  IF p_rev IS DISTINCT FROM v.draft_rev THEN RETURN jsonb_build_object('ok', false, 'code', 'stale_rev'); END IF;
  v_err := exam.auto_ingest_draft_error(p_draft, v);
  IF v_err IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'bad_draft', 'part', v_err); END IF;
  UPDATE exam.auto_ingest_jobs SET draft = p_draft, draft_rev = draft_rev + 1, warnings = p_draft -> 'warnings'
   WHERE id = v.id RETURNING * INTO v;
  RETURN jsonb_build_object('ok', true, 'rev', v.draft_rev);
END;
$$;

-- 버리기 — 살아 있는 작업만 '버림' + 묶음 풂(초안은 비운다). 결과 {ok:true, status} | {ok:false, code}
CREATE OR REPLACE FUNCTION exam.auto_ingest_discard(p_job_id uuid, p_actor uuid, p_is_admin boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE v exam.auto_ingest_jobs;
BEGIN
  v := exam.auto_ingest_lock_job(p_job_id, false, false);
  IF v.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'not_found'); END IF;
  IF p_actor IS NULL OR (v.owner_id IS DISTINCT FROM p_actor AND NOT coalesce(p_is_admin, false)) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'forbidden');
  END IF;
  IF v.status NOT IN ('대기', '진행중', '확인대기') THEN RETURN jsonb_build_object('ok', false, 'code', 'not_ready'); END IF;
  v := exam.auto_ingest_close(v.id, '버림', NULL);
  RETURN jsonb_build_object('ok', true, 'status', v.status);
END;
$$;

-- 닮은 작품명(내부) — 초안 지문의 작품을 넣기 **전에** sql/131 로 본다(제목마다 처음 지은이로 한 번, 200개씩).
-- 결과 [{title, similar, author, reason}] — 없으면 빈 배열
CREATE OR REPLACE FUNCTION exam.auto_ingest_title_suspects(p_draft jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v_titles text[];
  v_authors text[];
  v_out jsonb := '[]'::jsonb;
  v_start int := 1;
  v_n int;
BEGIN
  SELECT coalesce(array_agg(t ORDER BY first_at), '{}'), coalesce(array_agg(a ORDER BY first_at), '{}')
    INTO v_titles, v_authors
    FROM (SELECT DISTINCT ON (wk.e ->> 'title') wk.e ->> 'title' AS t, wk.e ->> 'author' AS a, (p.n * 100 + wk.m) AS first_at
            FROM jsonb_array_elements(p_draft -> 'passages') WITH ORDINALITY AS p(x, n),
                 jsonb_array_elements(p.x -> 'works') WITH ORDINALITY AS wk(e, m)
           ORDER BY wk.e ->> 'title', p.n, wk.m) d;
  v_n := cardinality(v_titles);
  WHILE v_start <= v_n LOOP
    SELECT v_out || coalesce(jsonb_agg(jsonb_build_object('title', s.input_title, 'similar', s.title, 'author', s.author,
                                                           'reason', s.reason) ORDER BY s.input_no, s.title), '[]'::jsonb)
      INTO v_out
      FROM exam.work_title_suspects_for_many(v_titles[v_start:v_start + 199], v_authors[v_start:v_start + 199]) s;
    v_start := v_start + 200;
  END LOOP;
  RETURN v_out;
END;
$$;

-- 은행에 넣기(내부) — 적재기 writeRows 와 같은 칸·모양. 쪽 사진·그림은 앱이 commit **뒤에** 이 고정 열쇠로 올린다(assets_pending).
-- 출처 page_count 는 **0 으로** 넣는다 — 쪽 사진을 다 올려 assets_done 이 실제 쪽 수로 올리기 전(그리고 포기한 동안)엔 은행 화면이
-- 그 고정 열쇠(sources/{id}/pages/{n}.jpg)를 서명하지 않는다: 지운 앞 출처·포기한 작업이 남긴 옛 쪽 사진이 보이지 않게(코덱스 6R).
-- 그림은 새 행 id 열쇠라 옛 파일과 겹치지 않는다
CREATE OR REPLACE FUNCTION exam.auto_ingest_write_bank(j exam.auto_ingest_jobs, p_draft jsonb, p_actor uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v_src uuid := (p_draft #>> '{source,sourceId}')::uuid;
  v_subject text := p_draft #>> '{source,subject}';
  v_pages int := jsonb_array_length(p_draft -> 'pages');
  v_school uuid;
  v_meta jsonb;
BEGIN
  SELECT CASE WHEN count(*) = 1 THEN min(id::text)::uuid END INTO v_school FROM public.schools WHERE name = j.school_name;
  v_meta := jsonb_build_object(
    'pages', (SELECT jsonb_agg(n) FROM generate_series(1, v_pages) n), 'batches', v_pages, 'retries', j.attempts,
    'textSource', 'none', 'durationMs', 0, 'imagesSent', v_pages, 'answerKeyFiles', 0,
    'warnings', coalesce((SELECT jsonb_agg(jsonb_build_object('message', w ->> 'message', 'targets',
                            CASE WHEN w ? 'target' THEN jsonb_build_array(w -> 'target') ELSE '[]'::jsonb END) ORDER BY o)
                          FROM (SELECT w, o FROM jsonb_array_elements(p_draft -> 'warnings') WITH ORDINALITY AS t(w, o)
                                 ORDER BY CASE w ->> 'level' WHEN 'block' THEN 0 WHEN 'warn' THEN 1 ELSE 2 END, o LIMIT 20) top),
                         '[]'::jsonb),
    'ranAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'auto_ingest', jsonb_build_object('job', j.id, 'confirmedBy', p_actor,
      -- 열쇠는 문항 자리: 객관식·주관식은 '3', 서술형·서답형 구역은 '서술형 3'(번호가 구역마다 다시 시작한다)
      'answerSources', (SELECT jsonb_object_agg(exam.auto_ingest_slot_key(q),
                                                 q ->> 'answerSource')
                          FROM jsonb_array_elements(p_draft -> 'problems') q)));

  INSERT INTO exam.problem_sources (id, source_type, title, school_name, year, grade, semester, exam_type, publisher, file_path,
                                    page_count, status, ocr_meta, notes, answer_key_paths, school_id, textbook, user_id)
  VALUES (v_src, '내신기출',
          concat_ws(' ', j.year::text, j.school_name, j.grade, j.semester::text || '학기', j.exam_type, v_subject),
          j.school_name, j.year::text, j.grade, j.semester::text || '학기', j.exam_type, '', '', 0, '검수중', v_meta, '',
          '{}', v_school, coalesce(p_draft #>> '{source,textbook}', ''), p_actor);

  -- bbox 에는 초안 차례만 적는다 — 은행 검수 화면이 한 쪽의 지문들을 그 차례로 세운다(없으면 무작위 id 차례라 '앞 지문에 붙이기' 가
  -- 엉뚱한 지문을 골랐다, 코덱스 30R). 읽는 쪽: 앱 src/lib/problem-bank/reading-order.ts
  INSERT INTO exam.passages (id, source_id, label, html, page_no, bbox, area_path, unit_path, works, figure_paths, user_id)
  SELECT (p ->> 'id')::uuid, v_src, p ->> 'label', p ->> 'html', (p ->> 'pageNo')::int,
         jsonb_build_object('order', (p ->> 'order')::int), ARRAY(SELECT jsonb_array_elements_text(p -> 'areaPath')), '{}', p -> 'works',
         ARRAY(SELECT format('passages/%s/figure-%s.jpg', p ->> 'id', n) FROM generate_series(1, jsonb_array_length(p -> 'figures')) n),
         p_actor
    FROM jsonb_array_elements(p_draft -> 'passages') p
   ORDER BY (p ->> 'order')::int;

  INSERT INTO exam.problems (id, source_id, passage_id, number, question_type, stem_html, choices, answer, score, area_path, unit_path,
                             grammar_paths, figure_paths, page_no, user_id, explanation_html, tags, work_titles)
  SELECT (q ->> 'id')::uuid, v_src,
         (SELECT (p ->> 'id')::uuid FROM jsonb_array_elements(p_draft -> 'passages') p WHERE p ->> 'key' = q ->> 'passageKey'),
         (q ->> 'number')::int, q ->> 'type', q ->> 'html', q -> 'choices', coalesce(q ->> 'answer', ''), (q ->> 'points')::numeric,
         ARRAY(SELECT jsonb_array_elements_text(q -> 'areaPath')), '{}', '{}',
         ARRAY(SELECT format('problems/%s/figure-%s.jpg', q ->> 'id', n) FROM generate_series(1, jsonb_array_length(q -> 'figures')) n),
         (q ->> 'pageNo')::int, p_actor, '', '{}', ARRAY(SELECT jsonb_array_elements_text(q -> 'workTitles'))
    FROM jsonb_array_elements(p_draft -> 'problems') q
   ORDER BY exam.auto_ingest_slot_key(q) LIKE '서술형 %', (q ->> 'number')::int;
  RETURN v_src;
END;
$$;

-- 넣을 작품명 전체를 대장에 먼저 등록한다(내부) — 지문 works 의 제목(문항 workTitles 는 그 부분집합이다). register_work_titles 가
-- 정규 열쇠 차례로 한 번에 넣어, 지문·문항 트리거가 초안 차례로 대장 줄을 하나씩 잡지 않게 한다
CREATE OR REPLACE FUNCTION exam.auto_ingest_register_titles(p_draft jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE v_titles text[];
BEGIN
  SELECT coalesce(array_agg(DISTINCT w ->> 'title'), '{}') INTO v_titles
    FROM jsonb_array_elements(p_draft -> 'passages') p, jsonb_array_elements(p -> 'works') w;
  IF cardinality(v_titles) > 0 THEN PERFORM exam.register_work_titles(v_titles); END IF;
END;
$$;

-- 확인 임대 잡기 — 넣기 전에. 결과 {ok:true, token} | {ok:false, code(, part)}
--   code: not_found·forbidden·photo_changed·not_ready·busy(이 작업이나 같은 시험의 다른 작업에서 넣기가 도는 중)·analysis_gone·expired·
--   stale_rev·analysis_changed·bad_draft·blocked. 임대 6분. 아무 파일도 올리지 않는다(올리기는 커밋 뒤)
CREATE OR REPLACE FUNCTION exam.auto_ingest_begin_confirm(p_job_id uuid, p_actor uuid, p_is_admin boolean, p_rev int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v exam.auto_ingest_jobs;
  v_code text;
BEGIN
  v := exam.auto_ingest_lock_job(p_job_id, true, false);
  IF v.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'not_found'); END IF;
  IF p_actor IS NULL OR (v.owner_id IS DISTINCT FROM p_actor AND NOT coalesce(p_is_admin, false)) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'forbidden');
  END IF;
  IF v.cancel_reason = 'photo_changed' THEN RETURN jsonb_build_object('ok', false, 'code', 'photo_changed'); END IF;
  IF v.cancel_reason = 'analysis_gone' THEN RETURN jsonb_build_object('ok', false, 'code', 'analysis_gone'); END IF;
  IF v.status <> '확인대기' THEN RETURN jsonb_build_object('ok', false, 'code', 'not_ready'); END IF;
  IF v.confirm_until > now() THEN RETURN jsonb_build_object('ok', false, 'code', 'busy'); END IF;
  -- 같은 시험의 다른 작업과 줄 세우기 — 잠금 뒤의 보기는 새 문장이라 앞선 임대의 커밋을 본다
  PERFORM pg_advisory_xact_lock(hashtext('auto-ingest-confirm:' || exam.auto_ingest_exam_key(v)));
  IF exam.auto_ingest_exam_busy(v) THEN RETURN jsonb_build_object('ok', false, 'code', 'busy'); END IF;
  v_code := exam.auto_ingest_confirm_error(v, p_actor, p_is_admin, p_rev);
  -- 사진 칸이 바뀐(비워진) 분석의 작업은 닫는다 — 분석이 지워진 작업처럼 초안·묶음 결과를 비우고 묶음을 푼다(코덱스 26R)
  IF v_code = 'photo_changed' AND v.status = '확인대기' THEN PERFORM exam.auto_ingest_photo_cancel(v.id); END IF;
  IF v_code IS NOT NULL THEN RETURN exam.auto_ingest_refusal(v_code, v); END IF;
  UPDATE exam.auto_ingest_jobs SET confirm_token = gen_random_uuid(), confirm_until = now() + interval '6 minutes'
   WHERE id = v.id RETURNING * INTO v;
  RETURN jsonb_build_object('ok', true, 'token', v.confirm_token);
END;
$$;

-- 확인 임대 풀기 — 토큰이 맞을 때만(넣기가 확실히 실패했을 때 라우트가 부른다). 작업 상태와 상관없다
-- (넣기가 already_in_bank 로 닫은 뒤에도 푼다). 결과: 풀었으면 true
CREATE OR REPLACE FUNCTION exam.auto_ingest_end_confirm(p_job_id uuid, p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
BEGIN
  IF p_token IS NULL THEN RAISE EXCEPTION 'auto_ingest_end_confirm: 토큰이 없다' USING ERRCODE = '22023'; END IF;
  UPDATE exam.auto_ingest_jobs SET confirm_token = NULL, confirm_until = NULL WHERE id = p_job_id AND confirm_token = p_token;
  RETURN FOUND;
END;
$$;

-- 커밋 뒤 올리기를 끝낸다(내부) — assets_pending·올리기 토큰을 끄고, commit 이 걸어 둔 사진 정리 미루기(purge_retry_after)를
-- 되돌린 뒤 사진 묶음을 푼다(관리자센터 하루 정리가 다시 지울 수 있게). 부르는 쪽이 auto_ingest_lock_job 으로 잠가 둔다
CREATE OR REPLACE FUNCTION exam.auto_ingest_assets_clear(v exam.auto_ingest_jobs)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
BEGIN
  UPDATE exam.auto_ingest_jobs SET assets_pending = false, assets_after = NULL, assets_token = NULL WHERE id = v.id;
  IF v.upload_id IS NOT NULL THEN
    UPDATE public.exam_paper_uploads SET purge_retry_after = NULL
     WHERE id = v.upload_id AND (ingest_job_id IS NULL OR ingest_job_id = v.id);
    PERFORM public.release_exam_paper_upload(v.upload_id, v.id);
  END IF;
END;
$$;

-- 커밋 뒤 쪽 사진·그림을 다 올렸다(확인 라우트·크론) — 지금 올리기 권한을 쥔 쪽만: 토큰은 확인 라우트면 확인 임대 토큰(commit 이
-- 올리기 토큰으로 옮겨 둔다), 크론이면 claim_assets 가 준 토큰. 크론이 집으면 토큰이 바뀌어 늦게 끝난 라우트는 끝내지 못한다.
-- 멱등: 이미 끝났거나 토큰이 다르면 false. 토큰이 없으면 22023. 결과: 이번에 끝냈으면 true
DROP FUNCTION IF EXISTS exam.auto_ingest_assets_done(uuid);
CREATE OR REPLACE FUNCTION exam.auto_ingest_assets_done(p_job_id uuid, p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v exam.auto_ingest_jobs;
BEGIN
  IF p_token IS NULL THEN RAISE EXCEPTION 'auto_ingest_assets_done: 토큰이 없다' USING ERRCODE = '22023'; END IF;
  v := exam.auto_ingest_lock_job(p_job_id, false, false);
  IF v.id IS NULL OR NOT v.assets_pending OR v.assets_token IS DISTINCT FROM p_token THEN RETURN false; END IF;
  PERFORM exam.auto_ingest_assets_clear(v);
  -- 쪽 사진을 다 올렸으니 이제 은행이 쪽을 보인다(commit 은 0 으로 넣었다 — 코덱스 6R). 그 출처가 이 작업의 것일 때만
  UPDATE exam.problem_sources SET page_count = jsonb_array_length(v.draft -> 'pages')
   WHERE id::text = v.draft #>> '{source,sourceId}' AND ocr_meta #>> '{auto_ingest,job}' = v.id::text;
  RETURN true;
END;
$$;

-- 커밋 뒤 올리기를 포기한다(원장 복구용 — 적재기가 멈추며 이 명령을 알려 준다, 코덱스 5R). service_role 만.
-- 올리기 임대(라우트 창·크론 임대 = assets_after, 확인 임대 = confirm_until)가 살아 있으면 거절(busy) — 다섯째 시도라도 아직
-- 올리는 중이면 끊지 않는다. 아니면 assets_clear 와 같은 정리(사진 정리 미루기 되돌림·묶음 풀기)를 하고 assets_abandoned_at 에
-- 포기한 시각을 남긴다(확인 화면이 '올리기를 멈췄어요' 로 보인다 — 은행의 그 시험 쪽·그림은 빈 채일 수 있다).
-- 결과 {ok:true} | {ok:false, code: not_found·not_pending·busy}
CREATE OR REPLACE FUNCTION exam.auto_ingest_assets_abandon(p_job_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v exam.auto_ingest_jobs;
BEGIN
  v := exam.auto_ingest_lock_job(p_job_id, false, false);
  IF v.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'not_found'); END IF;
  IF NOT v.assets_pending THEN RETURN jsonb_build_object('ok', false, 'code', 'not_pending'); END IF;
  IF coalesce(v.assets_after > now(), false) OR coalesce(v.confirm_until > now(), false) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'busy');
  END IF;
  PERFORM exam.auto_ingest_assets_clear(v);
  UPDATE exam.auto_ingest_jobs SET assets_abandoned_at = now() WHERE id = v.id;
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 올리기가 남은 작업을 집는다(크론) — 기다리지 않고(잠긴 것은 건너뜀) 시도 수를 올리고 15분 임대(크론 maxDuration 800초보다 길다)를
-- 잡는다. 집을 때마다 올리기 토큰(assets_token)을 새로 준다 — 그 토큰으로만 assets_done 을 부를 수 있다. 5번 시도한 작업은 더
-- 집지 않는다. 그 출처가 이 작업의 것이 아니면(다른 적재가 같은 시험을 다시 넣었다) 올리지 않고 끝낸다.
-- 결과: 집은 작업 행(올릴 것 — assets_token 포함)
CREATE OR REPLACE FUNCTION exam.auto_ingest_claim_assets(p_limit int DEFAULT 2)
RETURNS SETOF exam.auto_ingest_jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v exam.auto_ingest_jobs;
  v_id uuid;
BEGIN
  FOR v_id IN SELECT id FROM exam.auto_ingest_jobs
               WHERE assets_pending AND assets_attempts < 5 AND coalesce(assets_after <= now(), true)
               ORDER BY assets_after NULLS FIRST LIMIT least(greatest(coalesce(p_limit, 2), 0), 20) LOOP
    v := exam.auto_ingest_lock_job(v_id, false, true);
    CONTINUE WHEN v.id IS NULL OR NOT v.assets_pending OR v.assets_attempts >= 5 OR v.assets_after > now();
    IF NOT EXISTS (SELECT 1 FROM exam.problem_sources s
                    WHERE s.id::text = v.draft #>> '{source,sourceId}' AND s.ocr_meta #>> '{auto_ingest,job}' = v.id::text) THEN
      PERFORM exam.auto_ingest_assets_clear(v);
      CONTINUE;
    END IF;
    UPDATE exam.auto_ingest_jobs SET assets_attempts = assets_attempts + 1, assets_after = now() + interval '15 minutes',
           assets_token = gen_random_uuid()
     WHERE id = v.id RETURNING * INTO v;
    RETURN NEXT v;
  END LOOP;
END;
$$;

-- 확인하고 문제은행에 넣기 — begin_confirm 이 준 토큰으로. 결과 {ok:true, source_id} | {ok:false, code(, part)} — code:
--   not_found·forbidden·photo_changed·not_ready·analysis_gone·expired·stale_rev·analysis_changed·bad_draft(+part)·blocked·confirm_lost(임대를 잃음)·
--   busy(자문 잠금)·already_in_bank(작업은 '건너뜀'으로 닫고 커밋된다 — 임대는 남아 라우트가 end_confirm 으로 푼다)·
--   assets_publishing(같은 출처·정체의 다른 작업이 아직 그림을 올리는 중 — 코덱스 5R).
-- 닮은 작품명이 있으면 RAISE 'auto_ingest_similar_title'(ERRCODE P0001, DETAIL = JSON 목록) — 통째로 되돌린다.
-- 잠금: 분석 FOR SHARE → 묶음 → 작업(auto_ingest_lock_job) → 자문 잠금(기다리지 않음) → 작품명 등록 → 넣기 → 작업 '완료'.
-- 성공하면 작업은 '완료' + assets_pending(쪽 사진·그림은 이제 올린다 — 라우트가 6분 동안 확인 토큰으로 먼저 하고(assets_token =
-- p_token), 못 하면 크론이 새 토큰으로 이어 한다). 사진 묶음은 여기서 풀지 않는다 — 올리기가 끝나 auto_ingest_assets_done 이 푼다.
-- 사진은 분석 삭제·다시 묶기로 묶음이 풀려도 관리자센터 하루 정리가 지우지 않게 7일 미룬다(purge_retry_after — 정리기는
-- analysis_id IS NULL AND (purge_retry_after IS NULL OR <= now()) 만 지운다). assets_clear 가 되돌린다
DROP FUNCTION IF EXISTS exam.auto_ingest_commit(uuid, uuid, boolean, int);
CREATE OR REPLACE FUNCTION exam.auto_ingest_commit(p_job_id uuid, p_actor uuid, p_is_admin boolean, p_rev int, p_token uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = exam, public, pg_temp
AS $$
DECLARE
  v exam.auto_ingest_jobs;
  v_code text;
  v_src uuid;
  v_similar jsonb;
BEGIN
  v := exam.auto_ingest_lock_job(p_job_id, true, false);
  IF v.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'not_found'); END IF;
  v_code := exam.auto_ingest_confirm_error(v, p_actor, p_is_admin, p_rev);
  -- 사진 칸이 바뀐(비워진) 분석의 작업은 닫는다 — 분석이 지워진 작업처럼 초안·묶음 결과를 비우고 묶음을 푼다(코덱스 26R)
  IF v_code = 'photo_changed' AND v.status = '확인대기' THEN PERFORM exam.auto_ingest_photo_cancel(v.id); END IF;
  IF v_code IS NOT NULL THEN RETURN exam.auto_ingest_refusal(v_code, v); END IF;
  IF p_token IS NULL OR v.confirm_token IS DISTINCT FROM p_token OR NOT coalesce(v.confirm_until > now(), false) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'confirm_lost');
  END IF;

  v_src := (v.draft #>> '{source,sourceId}')::uuid;
  IF NOT pg_try_advisory_xact_lock(hashtext('ingest:' || concat_ws('|', v.school_name, v.year::text, v.grade,
                                                                   v.semester::text || '학기', v.exam_type, v.subject)))
     OR NOT pg_try_advisory_xact_lock(hashtext('ingest-src:' || v_src::text))
     OR NOT pg_try_advisory_xact_lock(hashtext('ingest-exam:' || exam.auto_ingest_exam_key(v))) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'busy');
  END IF;
  -- 같은 출처·정체의 다른 작업이 아직 그림을 올리는 중이면(은행에서 그 출처를 지운 뒤라도) 넣지 않는다 — 같은 쪽 열쇠를 두 작업이
  -- 덮게 된다(코덱스 5R). 그 작업이 멈춰도(stuck) 막는다 — 풀기는 auto_ingest_assets_abandon 으로만. 출처·정체 잠금 아래라
  -- 그 작업의 커밋(같은 잠금)과 겹치지 않는다. already_in_bank **앞에서** 본다 — 다시 할 수 있는 응답이 먼저다(그 출처가 아직
  -- 있을 때 already_in_bank 로 이 작업을 닫으면, 원장이 그 출처를 지운 뒤 이 초안을 다시 넣을 길이 없다, 코덱스 6R)
  IF EXISTS (SELECT 1 FROM exam.auto_ingest_jobs o
              WHERE o.assets_pending AND o.id <> v.id
                AND (o.draft #>> '{source,sourceId}' = v_src::text OR exam.auto_ingest_exam_key(o) = exam.auto_ingest_exam_key(v))) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'assets_publishing');
  END IF;
  IF exam.auto_ingest_in_bank(v_src, v.school_name, v.year, v.grade, v.semester, v.exam_type) THEN
    PERFORM exam.auto_ingest_close(v.id, '건너뜀', 'already_in_bank');
    RETURN jsonb_build_object('ok', false, 'code', 'already_in_bank');
  END IF;
  v_similar := exam.auto_ingest_title_suspects(v.draft);
  IF jsonb_array_length(v_similar) > 0 THEN
    RAISE EXCEPTION 'auto_ingest_similar_title' USING ERRCODE = 'P0001', DETAIL = v_similar::text;
  END IF;

  PERFORM exam.auto_ingest_register_titles(v.draft);
  PERFORM exam.auto_ingest_write_bank(v, v.draft, p_actor);
  UPDATE exam.auto_ingest_jobs
     SET status = '완료', skip_reason = NULL, lease_until = NULL, lease_token = NULL, retry_after = NULL,
         confirmed_by = p_actor, confirmed_at = now(), confirm_token = NULL, confirm_until = NULL,
         assets_pending = true, assets_attempts = 0, assets_after = now() + interval '6 minutes', assets_token = p_token
   WHERE id = v.id;
  IF v.upload_id IS NOT NULL THEN
    UPDATE public.exam_paper_uploads SET purge_retry_after = now() + interval '7 days' WHERE id = v.upload_id;
  END IF;
  RETURN jsonb_build_object('ok', true, 'source_id', v_src);
END;
$$;

-- ---------------------------------------------
-- 7. 권한 — 공개 함수는 service_role 만, 내부 헬퍼는 아무도(공개 함수가 주인 권한으로 부른다)
-- ---------------------------------------------
DO $grants$
DECLARE
  f text;
  v_public text[] := ARRAY[
    'exam.auto_ingest_enqueue(uuid, uuid, uuid, text, int, text, int, text, text, timestamptz)',
    'exam.auto_ingest_status(uuid[])', 'exam.auto_ingest_ready_card(uuid)', 'exam.auto_ingest_claim(int)',
    'exam.auto_ingest_save_progress(uuid, uuid, text, jsonb)', 'exam.auto_ingest_yield(uuid, uuid)',
    'exam.auto_ingest_finish_draft(uuid, uuid, jsonb)', 'exam.auto_ingest_fail(uuid, uuid, text)',
    'exam.auto_ingest_mark_notified(uuid)', 'exam.auto_ingest_sweep(int)',
    'exam.auto_ingest_update_draft(uuid, uuid, boolean, int, jsonb)', 'exam.auto_ingest_discard(uuid, uuid, boolean)',
    'exam.auto_ingest_commit(uuid, uuid, boolean, int, uuid)', 'exam.auto_ingest_begin_confirm(uuid, uuid, boolean, int)',
    'exam.auto_ingest_end_confirm(uuid, uuid)', 'exam.auto_ingest_claim_assets(int)', 'exam.auto_ingest_assets_done(uuid, uuid)',
    'exam.auto_ingest_assets_abandon(uuid)',
    'exam.auto_ingest_claim_notify(int)'];
  v_private text[] := ARRAY[
    'exam.auto_ingest_keys_ok(jsonb, text[], text[])', 'exam.auto_ingest_num(jsonb, numeric, numeric, boolean)',
    'exam.auto_ingest_str(jsonb, int, int, text)', 'exam.auto_ingest_strs(jsonb, int, int, int)',
    'exam.auto_ingest_figures_ok(jsonb, int)', 'exam.auto_ingest_uuid_re()', 'exam.auto_ingest_passage_ok(jsonb, int)',
    'exam.auto_ingest_problem_ok(jsonb, int)', 'exam.auto_ingest_warning_ok(jsonb, int)', 'exam.auto_ingest_slot_key(jsonb)',
    'exam.auto_ingest_source_ok(jsonb, exam.auto_ingest_jobs)', 'exam.auto_ingest_draft_error(jsonb, exam.auto_ingest_jobs)',
    'exam.auto_ingest_in_bank(uuid, text, int, text, int, text)',
    'exam.auto_ingest_same_exam(exam.auto_ingest_jobs, text, int, text, int, text)', 'exam.auto_ingest_result(exam.auto_ingest_jobs)',
    'exam.auto_ingest_close(uuid, text, text)', 'exam.auto_ingest_is_reason(text)', 'exam.auto_ingest_bind_reason(text)',
    'exam.auto_ingest_title_suspects(jsonb)', 'exam.auto_ingest_write_bank(exam.auto_ingest_jobs, jsonb, uuid)',
    'exam.auto_ingest_lock_job(uuid, boolean, boolean)', 'exam.auto_ingest_identity_of(text, jsonb, text, text)',
    'exam.auto_ingest_analysis_ok(exam.auto_ingest_jobs)', 'exam.auto_ingest_assets_clear(exam.auto_ingest_jobs)', 'exam.auto_ingest_canon_works(jsonb)',
    'exam.auto_ingest_confirm_error(exam.auto_ingest_jobs, uuid, boolean, int)',
    'exam.auto_ingest_refusal(text, exam.auto_ingest_jobs)', 'exam.auto_ingest_register_titles(jsonb)',
    'exam.auto_ingest_exam_key(exam.auto_ingest_jobs)', 'exam.auto_ingest_exam_busy(exam.auto_ingest_jobs)',
    'exam.auto_ingest_orphan_close()', 'exam.auto_ingest_photo_changed(exam.auto_ingest_jobs)', 'exam.auto_ingest_photo_close()',
    'exam.auto_ingest_photo_cancel(uuid)'];
BEGIN
  FOREACH f IN ARRAY v_public LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY v_private LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f);
  END LOOP;
END
$grants$;

-- ---------------------------------------------
-- 8. 검증(NOTICE) — 실패하면 통째로 되돌린다. 운영 행을 읽거나 잠그지 않는다
-- ---------------------------------------------
DO $verify$
DECLARE
  f record;
  j exam.auto_ingest_jobs;
  k exam.auto_ingest_jobs;
  d jsonb;
  v_src text := '00000000-0000-4000-8000-000000000001';
  v_n int;
  v_upload uuid;
  d2 jsonb;
  v_def text;
BEGIN
  -- 표: RLS · 브라우저 롤 권한 없음 · service_role 은 SELECT 만 · 분석 FK 는 SET NULL · 살아 있는 작업 유일
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'exam.auto_ingest_jobs'::regclass) THEN
    RAISE EXCEPTION 'sql/145 검증: RLS 가 꺼져 있다';
  END IF;
  IF has_table_privilege('authenticated', 'exam.auto_ingest_jobs', 'SELECT') OR has_table_privilege('anon', 'exam.auto_ingest_jobs', 'SELECT')
     OR has_table_privilege('service_role', 'exam.auto_ingest_jobs', 'INSERT') OR has_table_privilege('service_role', 'exam.auto_ingest_jobs', 'UPDATE')
     OR NOT has_table_privilege('service_role', 'exam.auto_ingest_jobs', 'SELECT') THEN
    RAISE EXCEPTION 'sql/145 검증: 표 권한이 어긋났다';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'exam.auto_ingest_jobs'::regclass AND contype = 'f'
                   AND confrelid = 'public.exam_analyses'::regclass AND confdeltype = 'n') THEN
    RAISE EXCEPTION 'sql/145 검증: 분석 외래 키가 ON DELETE SET NULL 이 아니다';
  END IF;
  -- 분석 삭제(SET NULL)가 확인 전 작업을 그 자리에서 닫는다(코덱스 11R — 동작은 PGlite 하네스가 본다, 운영 분석 행은 만들지 않는다)
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'exam.auto_ingest_jobs'::regclass AND t.tgname = 'auto_ingest_jobs_orphan_close'
                   AND t.tgfoid = 'exam.auto_ingest_orphan_close()'::regprocedure AND t.tgenabled <> 'D') THEN
    RAISE EXCEPTION 'sql/145 검증: 분석 삭제 때 작업을 닫는 트리거가 없다';
  END IF;
  -- 분석의 사진 칸을 바꾸거나 비우면 옛 묶음의 확인 전 작업을 닫는다(코덱스 26R — 동작은 PGlite 하네스가 본다)
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.exam_analyses'::regclass AND t.tgname = 'auto_ingest_photo_close'
                   AND t.tgfoid = 'exam.auto_ingest_photo_close()'::regprocedure AND t.tgenabled <> 'D') THEN
    RAISE EXCEPTION 'sql/145 검증: 분석 사진 칸이 바뀔 때 작업을 닫는 트리거가 없다';
  END IF;
  IF to_regclass('exam.uq_auto_ingest_jobs_live_analysis') IS NULL THEN
    RAISE EXCEPTION 'sql/145 검증: 살아 있는 작업 유일 인덱스가 없다';
  END IF;

  -- 함수 권한: 공개는 service_role 만, 내부는 아무도
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p
            WHERE p.pronamespace = 'exam'::regnamespace AND p.proname LIKE 'auto\_ingest\_%' LOOP
    IF has_function_privilege('authenticated', f.sig, 'EXECUTE') OR has_function_privilege('anon', f.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'sql/145 검증: 브라우저 롤이 % 를 부를 수 있다', f.sig;
    END IF;
    IF f.proname IN ('auto_ingest_enqueue', 'auto_ingest_status', 'auto_ingest_ready_card', 'auto_ingest_claim',
                     'auto_ingest_save_progress', 'auto_ingest_yield', 'auto_ingest_finish_draft', 'auto_ingest_fail',
                     'auto_ingest_mark_notified', 'auto_ingest_sweep', 'auto_ingest_update_draft', 'auto_ingest_discard',
                     'auto_ingest_commit', 'auto_ingest_begin_confirm', 'auto_ingest_end_confirm',
                     'auto_ingest_claim_assets', 'auto_ingest_assets_done', 'auto_ingest_assets_abandon', 'auto_ingest_claim_notify') THEN
      IF NOT has_function_privilege('service_role', f.sig, 'EXECUTE') THEN
        RAISE EXCEPTION 'sql/145 검증: service_role 이 % 를 못 부른다', f.sig;
      END IF;
    ELSIF has_function_privilege('service_role', f.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'sql/145 검증: 내부 헬퍼 % 가 service_role 에 열려 있다', f.sig;
    END IF;
  END LOOP;

  -- 읽기 함수: 빈 목록 · 없는 작업
  SELECT count(*) INTO v_n FROM exam.auto_ingest_status('{}'::uuid[]);
  IF v_n <> 0 THEN RAISE EXCEPTION 'sql/145 검증: 빈 목록 상태가 행을 냈다'; END IF;
  IF exam.auto_ingest_ready_card(gen_random_uuid()) IS NOT NULL THEN RAISE EXCEPTION 'sql/145 검증: 없는 작업의 카드가 나왔다'; END IF;
  BEGIN
    PERFORM exam.auto_ingest_enqueue(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), '학교', 2025, '중2', 1, '중간', NULL, NULL);
    RAISE EXCEPTION 'sql/145 검증: 없는 분석의 올리기가 지나갔다';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;

  -- 초안 모양: 견본은 통과, 고친 견본은 그 부분 코드
  j.school_name := '검증중학교'; j.year := 2025; j.grade := '중2'; j.semester := 1; j.exam_type := '중간';
  d := jsonb_build_object('version', 1,
    'source', jsonb_build_object('school', '검증중학교', 'year', 2025, 'grade', '중2', 'semester', 1, 'examType', '중간',
                                 'subject', NULL, 'textbook', NULL, 'sourceId', v_src),
    'pages', '[{"n":1,"width":1000,"height":1400}]'::jsonb,
    'passages', '[{"id":"00000000-0000-4000-8000-000000000002","key":"p1","order":0,"label":"(가)","html":"<p>지문</p>","pageNo":1,
                   "areaPath":["문학"],"works":[{"label":"","title":"동백꽃","author":"김유정"}],"figures":[]}]'::jsonb,
    'problems', '[{"id":"00000000-0000-4000-8000-000000000003","number":1,"passageKey":"p1","type":"객관식","html":"<p>물음</p>",
                   "choices":["가","나","다","라","마"],"answer":"3","answerSource":"맞은 문항의 고른 번호","points":4.5,
                   "areaPath":["문학"],"pageNo":1,"figures":[{"page":1,"x":0.1,"y":0.1,"w":0.2,"h":0.2}],
                   "workTitles":["동백꽃"]}]'::jsonb,
    'warnings', '[{"code":"check_answer","level":"warn","message":"정답 확인","target":{"kind":"problem","label":"1번"}}]'::jsonb);
  IF exam.auto_ingest_draft_error(d, j) IS NOT NULL THEN
    RAISE EXCEPTION 'sql/145 검증: 견본 초안이 거절됐다 (%)', exam.auto_ingest_draft_error(d, j);
  END IF;
  IF exam.auto_ingest_draft_error(jsonb_set(d, '{problems}', '[]'), j) IS DISTINCT FROM 'problems'
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{source,school}', '"다른학교"'), j) IS DISTINCT FROM 'source'
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{problems,0,passageKey}', '"zz"'), j) IS DISTINCT FROM 'passage_ref'
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{problems,1}',
          jsonb_set(d #> '{problems,0}', '{id}', '"00000000-0000-4000-8000-000000000004"'), true), j) IS DISTINCT FROM 'numbers'
     OR exam.auto_ingest_draft_error(d || '{"extra":1}', j) IS DISTINCT FROM 'shape'
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{problems,0,answer}', '"6"'), j) IS DISTINCT FROM 'problems'
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{problems,0,answer}', 'null'), j) IS DISTINCT FROM 'problems'
     -- 배점은 소수 둘째 자리까지(코덱스 25R)
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{problems,0,points}', '4.25'), j) IS NOT NULL
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{problems,0,points}', '4.125'), j) IS DISTINCT FROM 'problems'
     -- 정답 번호는 선지 수 이하
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{problems,0,choices}', '["가","나","다","라"]'), j) IS NOT NULL
     OR exam.auto_ingest_draft_error(jsonb_set(jsonb_set(d, '{problems,0,choices}', '["가","나","다","라"]'),
                                               '{problems,0,answer}', '"2,5"'), j) IS DISTINCT FROM 'problems'
     -- 작품은 자기 지문의 것만, 겹치지 않게
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{problems,0,workTitles}', '["메밀꽃 필 무렵"]'), j) IS DISTINCT FROM 'work_titles'
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{problems,0,workTitles}', '["동백꽃","동백꽃"]'), j) IS DISTINCT FROM 'work_titles'
     -- 한 지문에 같은 작품명 둘은 거절(작품명이 다르면 된다)
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{passages,0,works,1}', '{"label":"","title":"동백꽃","author":""}', true), j)
          IS DISTINCT FROM 'work_dupes'
     -- 은행이 둘로 나누는 작품명은 거절(코덱스 5R)
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{passages,0,works,0,title}', '"봄봄 · 동백꽃"'), j) IS DISTINCT FROM 'work_split'
     -- 한 조각뿐이어도 이음 기호가 있으면 거절('동백꽃 ·' 은 은행에서 '동백꽃' 과 하나로 접힌다, 코덱스 6R)
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{passages,0,works,1}', '{"label":"","title":"동백꽃 ·","author":""}', true), j)
          IS DISTINCT FROM 'work_split'
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{passages,0,works,1}', '{"label":"","title":"•봄봄","author":""}', true), j)
          IS DISTINCT FROM 'work_split'
     -- 은행 열쇠로 같으면(띄어쓰기만 다름) 같은 작품명이다
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{passages,0,works,1}', '{"label":"","title":"동백 꽃","author":""}', true), j)
          IS DISTINCT FROM 'work_dupes'
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{passages,0,works,1}', '{"label":"","title":"봄봄","author":""}', true), j) IS NOT NULL
     OR exam.auto_ingest_draft_error(jsonb_set(d, '{problems,0}', (d #> '{problems,0}') - 'workTitles'), j) IS DISTINCT FROM 'problems' THEN
    RAISE EXCEPTION 'sql/145 검증: 어긋난 초안의 코드가 다르다';
  END IF;
  -- 전사 작품명 맞추기(코덱스 5R): 띄어쓰기만 다른 둘은 하나로(info 경고), 'A · B' 는 두 작품으로 나누고 문항 연결도 따라간다
  d2 := exam.auto_ingest_canon_works(jsonb_set(d, '{passages,0,works,1}', '{"label":"","title":"동백 꽃","author":"김유정"}', true));
  IF jsonb_array_length(d2 #> '{passages,0,works}') <> 1 OR exam.auto_ingest_draft_error(d2, j) IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d2 -> 'warnings') x WHERE x ->> 'code' = 'work_merged' AND x ->> 'level' = 'info') THEN
    RAISE EXCEPTION 'sql/145 검증: 같은 열쇠의 두 작품명을 하나로 합치지 못했다';
  END IF;
  d2 := exam.auto_ingest_canon_works(jsonb_set(jsonb_set(d, '{passages,0,works,0,title}', '"봄봄 · 동백꽃"'),
                                               '{problems,0,workTitles}', '["봄봄 · 동백꽃"]'));
  IF jsonb_array_length(d2 #> '{passages,0,works}') <> 2 OR jsonb_array_length(d2 #> '{problems,0,workTitles}') <> 2
     OR exam.auto_ingest_draft_error(d2, j) IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d2 -> 'warnings') x WHERE x ->> 'code' = 'work_split' AND x ->> 'level' = 'warn') THEN
    RAISE EXCEPTION 'sql/145 검증: 이어 적은 작품명을 나누지 못했다';
  END IF;
  IF exam.auto_ingest_canon_works('{"x":1}') <> '{"x":1}' THEN RAISE EXCEPTION 'sql/145 검증: 모양이 틀린 초안을 바꿨다'; END IF;
  -- 8편 상한은 합친 뒤에: 동백꽃·동백 꽃 + 다른 7편(후보 9) → 8편, 넘침 경고 없음(코덱스 6R)
  d2 := exam.auto_ingest_canon_works(jsonb_set(d, '{passages,0,works}', (
          SELECT jsonb_agg(jsonb_build_object('label', '', 'title', t, 'author', '') ORDER BY n)
            FROM unnest(ARRAY['동백꽃', '동백 꽃', '검증작품가', '검증작품나', '검증작품다', '검증작품라', '검증작품마', '검증작품바', '검증작품사'])
                 WITH ORDINALITY u(t, n))));
  IF jsonb_array_length(d2 #> '{passages,0,works}') <> 8 OR exam.auto_ingest_draft_error(d2, j) IS NOT NULL
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(d2 -> 'warnings') x WHERE x ->> 'code' = 'work_overflow') THEN
    RAISE EXCEPTION 'sql/145 검증: 8편 상한이 동의어 합치기 앞에서 걸렸다';
  END IF;
  -- 번호는 구역마다: 서술형 1번은 객관식 1번과 함께 있을 수 있다
  IF exam.auto_ingest_draft_error(jsonb_set(d, '{problems,1}', jsonb_build_object(
       'id', '00000000-0000-4000-8000-000000000005', 'number', 1, 'passageKey', NULL, 'type', '서술형', 'html', '<p>쓰기</p>',
       'choices', '[]'::jsonb, 'answer', NULL, 'answerSource', '비움', 'points', NULL, 'areaPath', '[]'::jsonb, 'pageNo', 1,
       'figures', '[]'::jsonb, 'workTitles', '[]'::jsonb), true), j) IS NOT NULL THEN
    RAISE EXCEPTION 'sql/145 검증: 서술형 1번과 객관식 1번이 함께 있는 초안이 거절됐다';
  END IF;
  -- 서답형 구역(essaySection)의 단답 1번도 객관식 1번과 함께, 같은 구역 안 1번 둘은 거절, 참·거짓이 아니면 거절(코덱스 12R)
  d2 := jsonb_set(d, '{problems,1}', jsonb_build_object(
       'id', '00000000-0000-4000-8000-000000000005', 'number', 1, 'passageKey', NULL, 'type', '주관식', 'html', '<p>쓰기</p>',
       'choices', '[]'::jsonb, 'answer', '은유법', 'answerSource', '고쳐 적은 답', 'points', NULL, 'areaPath', '[]'::jsonb, 'pageNo', 1,
       'figures', '[]'::jsonb, 'workTitles', '[]'::jsonb, 'essaySection', true), true);
  IF exam.auto_ingest_draft_error(d2, j) IS NOT NULL
     OR exam.auto_ingest_slot_key(d2 #> '{problems,1}') <> '서술형 1' OR exam.auto_ingest_slot_key(d2 #> '{problems,0}') <> '1' THEN
    RAISE EXCEPTION 'sql/145 검증: 서답형 구역 단답 1번과 객관식 1번이 함께 있는 초안이 거절됐다';
  END IF;
  IF exam.auto_ingest_draft_error(jsonb_set(d2, '{problems,2}', jsonb_build_object(
       'id', '00000000-0000-4000-8000-000000000006', 'number', 1, 'passageKey', NULL, 'type', '서술형', 'html', '<p>쓰기</p>',
       'choices', '[]'::jsonb, 'answer', NULL, 'answerSource', '비움', 'points', NULL, 'areaPath', '[]'::jsonb, 'pageNo', 1,
       'figures', '[]'::jsonb, 'workTitles', '[]'::jsonb), true), j) IS DISTINCT FROM 'numbers'
     OR exam.auto_ingest_draft_error(jsonb_set(d2, '{problems,1,essaySection}', '"yes"'), j) IS DISTINCT FROM 'problems'
     OR exam.auto_ingest_slot_key(jsonb_set(d2 #> '{problems,1}', '{essaySection}', 'false')) <> '1' THEN
    RAISE EXCEPTION 'sql/145 검증: 서답형 구역 번호·모양 검사가 틀렸다';
  END IF;
  -- 분석 정체(관리자센터 bankIngestEligibility 거울)
  IF exam.auto_ingest_identity_of(' 검증중학교 ', '{"meta":{"examYear":"2025","examGrade":"2학년"}}', '2025 1학기 중간고사', '중등')
       IS DISTINCT FROM '{"school":"검증중학교","year":2025,"grade":"중2","semester":1,"examType":"중간"}'::jsonb
     OR exam.auto_ingest_identity_of('학교', '{"meta":{"examYear":2026,"examGrade":"고3"}}', '2학기 기말고사', '중등') ->> 'grade' <> '고3'
     OR exam.auto_ingest_identity_of('학교', '{"meta":{"examYear":2026,"examGrade":"초6"}}', '2학기 기말고사', '중등') IS NOT NULL
     OR exam.auto_ingest_identity_of('학교', '{"meta":{"examYear":2026,"examGrade":"4"}}', '2학기 기말고사', '고등') IS NOT NULL
     OR exam.auto_ingest_identity_of('학교', '{"meta":{"examYear":2026,"examGrade":"1"}}', '2학기', '고등') IS NOT NULL
     OR exam.auto_ingest_identity_of('학교', '{"meta":{"examYear":"20x6","examGrade":"1"}}', '1학기 기말고사', '고등') IS NOT NULL
     OR exam.auto_ingest_identity_of('  ', '{"meta":{"examYear":2026,"examGrade":"1"}}', '1학기 기말고사', '고등') IS NOT NULL THEN
    RAISE EXCEPTION 'sql/145 검증: 분석 정체 계산이 관리자센터와 다르다';
  END IF;

  -- 작업 행으로 보는 동작(블록 안에서 만들고 되돌린다 — 운영 행은 건드리지 않는다)
  BEGIN
    INSERT INTO exam.auto_ingest_jobs (owner_id, school_name, year, grade, semester, exam_type, status, draft, draft_rev, expires_at)
    VALUES (gen_random_uuid(), '검증중학교', 2025, '중2', 1, '중간', '확인대기', d, 1, now() + interval '1 day')
    RETURNING * INTO j;
    -- 분석이 없는 작업은 정체를 못 맞춘다 · 확인 거절은 analysis_gone
    IF exam.auto_ingest_analysis_ok(j) OR exam.auto_ingest_confirm_error(j, j.owner_id, false, 1) IS DISTINCT FROM 'analysis_gone' THEN
      RAISE EXCEPTION 'sql/145 검증: 분석 없는 작업의 확인 거절이 다르다';
    END IF;
    -- 알림 집기: 한 번 집으면 10분 동안 다시 안 집힌다(부작용이 있는 호출은 한 문장에 하나씩 — OR 의 평가 차례는 정해져 있지 않다)
    IF NOT EXISTS (SELECT 1 FROM exam.auto_ingest_claim_notify(5) x WHERE x = j.id) THEN
      RAISE EXCEPTION 'sql/145 검증: 알림 집기가 작업을 못 집었다';
    END IF;
    IF EXISTS (SELECT 1 FROM exam.auto_ingest_claim_notify(5) x WHERE x = j.id) THEN
      RAISE EXCEPTION 'sql/145 검증: 알림 집기가 겹쳐 집혔다';
    END IF;
    -- 같은 시험(학교 띄어쓰기만 다름)의 다른 작업: j 가 확인 임대를 쥔 동안 k 의 확인 임대는 busy
    UPDATE exam.auto_ingest_jobs SET confirm_token = gen_random_uuid(), confirm_until = now() + interval '6 minutes'
     WHERE id = j.id RETURNING * INTO j;
    IF exam.auto_ingest_begin_confirm(j.id, j.owner_id, false, 1) ->> 'code' IS DISTINCT FROM 'busy' THEN
      RAISE EXCEPTION 'sql/145 검증: 임대 중 같은 작업의 확인 임대가 busy 가 아니다';
    END IF;
    INSERT INTO exam.auto_ingest_jobs (owner_id, school_name, year, grade, semester, exam_type, status, draft, draft_rev, expires_at)
    VALUES (j.owner_id, '검증 중학교', 2025, '중2', 1, '중간', '확인대기', d, 1, now() + interval '1 day')
    RETURNING * INTO k;
    IF exam.auto_ingest_exam_key(k) <> exam.auto_ingest_exam_key(j) THEN RAISE EXCEPTION 'sql/145 검증: 띄어쓰기만 다른 학교의 정체 열쇠가 갈렸다'; END IF;
    IF exam.auto_ingest_begin_confirm(k.id, k.owner_id, false, 1) ->> 'code' IS DISTINCT FROM 'busy' THEN
      RAISE EXCEPTION 'sql/145 검증: 같은 시험의 임대 중 다른 작업의 확인 임대가 busy 가 아니다';
    END IF;
    IF exam.auto_ingest_end_confirm(j.id, gen_random_uuid()) THEN RAISE EXCEPTION 'sql/145 검증: 틀린 토큰으로 임대가 풀렸다'; END IF;
    IF NOT exam.auto_ingest_end_confirm(j.id, j.confirm_token) THEN RAISE EXCEPTION 'sql/145 검증: 맞는 토큰으로 임대가 안 풀렸다'; END IF;
    -- 임대가 풀리면 같은 시험의 다른 작업도 다시 본다(이제 busy 가 아니라 제 거절)
    IF exam.auto_ingest_begin_confirm(k.id, k.owner_id, false, 1) ->> 'code' IS DISTINCT FROM 'analysis_gone' THEN
      RAISE EXCEPTION 'sql/145 검증: 임대가 풀린 뒤에도 다른 작업의 확인 임대가 막혔다';
    END IF;
    IF exam.auto_ingest_update_draft(k.id, k.owner_id, false, 1, d) ->> 'code' IS DISTINCT FROM 'analysis_gone' THEN
      RAISE EXCEPTION 'sql/145 검증: 분석 없는 작업의 초안 고치기가 analysis_gone 이 아니다';
    END IF;
    IF exam.auto_ingest_commit(j.id, j.owner_id, false, 1, j.confirm_token) ->> 'code' IS DISTINCT FROM 'analysis_gone' THEN
      RAISE EXCEPTION 'sql/145 검증: 분석 없는 작업의 넣기가 analysis_gone 이 아니다';
    END IF;
    -- 커밋은 사진 정리를 7일 미룬다(본문 확인 — 성공하는 커밋은 여기서 못 만든다)
    IF position('purge_retry_after = now() + interval ''7 days''' IN
                pg_get_functiondef('exam.auto_ingest_commit(uuid, uuid, boolean, int, uuid)'::regprocedure)) = 0 THEN
      RAISE EXCEPTION 'sql/145 검증: 커밋이 사진 정리를 미루지 않는다';
    END IF;
    -- 커밋 뒤 올리기: 5번 시도한 작업은 안 집힌다 · assets_done 은 올리기 토큰을 쥔 쪽만, 한 번만 끝낸다 ·
    -- 끝내면 사진 정리 미루기를 되돌리고 묶음을 푼다
    INSERT INTO public.exam_paper_uploads (id, page_count, ingest_job_id, purge_retry_after)
    VALUES (gen_random_uuid(), 1, j.id, now() + interval '7 days') RETURNING id INTO v_upload;
    UPDATE exam.auto_ingest_jobs SET status = '완료', upload_id = v_upload, assets_pending = true, assets_attempts = 5,
           assets_after = now() - interval '1 minute', assets_token = gen_random_uuid()
     WHERE id = j.id RETURNING * INTO j;
    IF EXISTS (SELECT 1 FROM exam.auto_ingest_claim_assets(20) x WHERE x.id = j.id) THEN
      RAISE EXCEPTION 'sql/145 검증: 다섯 번 시도한 올리기가 또 집혔다';
    END IF;
    BEGIN
      PERFORM exam.auto_ingest_assets_done(j.id, NULL);
      RAISE EXCEPTION 'sql/145 검증: 토큰 없는 올리기 끝내기가 받아들여졌다';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    IF exam.auto_ingest_assets_done(j.id, gen_random_uuid()) THEN RAISE EXCEPTION 'sql/145 검증: 틀린 토큰으로 올리기가 끝났다'; END IF;
    IF (SELECT purge_retry_after FROM public.exam_paper_uploads WHERE id = v_upload) IS NULL THEN
      RAISE EXCEPTION 'sql/145 검증: 끝나지 않은 올리기의 사진 정리 미루기가 풀렸다';
    END IF;
    IF NOT exam.auto_ingest_assets_done(j.id, j.assets_token) THEN RAISE EXCEPTION 'sql/145 검증: 올리기 끝내기가 안 됐다'; END IF;
    IF exam.auto_ingest_assets_done(j.id, j.assets_token) THEN RAISE EXCEPTION 'sql/145 검증: 올리기 끝내기가 두 번 됐다'; END IF;
    IF EXISTS (SELECT 1 FROM public.exam_paper_uploads WHERE id = v_upload AND (purge_retry_after IS NOT NULL OR ingest_job_id IS NOT NULL))
       OR (SELECT assets_token FROM exam.auto_ingest_jobs WHERE id = j.id) IS NOT NULL THEN
      RAISE EXCEPTION 'sql/145 검증: 올리기가 끝났는데 사진 정리 미루기·묶음·올리기 토큰이 남았다';
    END IF;
    -- 포기(원장 복구): 올리기 임대가 살아 있으면 거절, 끝난 뒤엔 정리 + 포기 시각(코덱스 5R)
    UPDATE public.exam_paper_uploads SET ingest_job_id = j.id, purge_retry_after = now() + interval '7 days' WHERE id = v_upload;
    UPDATE exam.auto_ingest_jobs SET assets_pending = true, assets_after = now() + interval '1 minute' WHERE id = j.id;
    IF exam.auto_ingest_assets_abandon(j.id) ->> 'code' IS DISTINCT FROM 'busy' THEN
      RAISE EXCEPTION 'sql/145 검증: 올리는 중인 작업의 포기가 거절되지 않았다';
    END IF;
    UPDATE exam.auto_ingest_jobs SET assets_after = now() - interval '1 minute' WHERE id = j.id;
    IF NOT coalesce((exam.auto_ingest_assets_abandon(j.id) ->> 'ok')::boolean, false) THEN
      RAISE EXCEPTION 'sql/145 검증: 임대가 끝난 작업의 포기가 안 됐다';
    END IF;
    IF (SELECT assets_pending OR assets_abandoned_at IS NULL FROM exam.auto_ingest_jobs WHERE id = j.id)
       OR EXISTS (SELECT 1 FROM public.exam_paper_uploads WHERE id = v_upload AND (purge_retry_after IS NOT NULL OR ingest_job_id IS NOT NULL))
       OR exam.auto_ingest_assets_abandon(j.id) ->> 'code' IS DISTINCT FROM 'not_pending' THEN
      RAISE EXCEPTION 'sql/145 검증: 포기 뒤 정리·포기 시각이 다르다';
    END IF;
    -- 같은 시험의 다른 작업이 올리는 중이면 커밋 거절(본문 확인 — 성공하는 커밋은 여기서 못 만든다)
    -- … 그리고 already_in_bank 보다 먼저(다시 할 수 있는 응답이 먼저, 코덱스 6R)
    v_def := pg_get_functiondef('exam.auto_ingest_commit(uuid, uuid, boolean, int, uuid)'::regprocedure);
    IF position('assets_publishing' IN v_def) = 0 OR position('assets_publishing' IN v_def) > position('auto_ingest_in_bank(v_src' IN v_def) THEN
      RAISE EXCEPTION 'sql/145 검증: 커밋이 같은 시험의 올리는 중인 작업을 already_in_bank 앞에서 보지 않는다';
    END IF;
    -- 쪽 수는 commit 때 0, assets_done 이 올린다(코덱스 6R)
    IF position('''검수중''' IN pg_get_functiondef('exam.auto_ingest_write_bank(exam.auto_ingest_jobs, jsonb, uuid)'::regprocedure)) = 0
       OR position(', 0, ''검수중''' IN pg_get_functiondef('exam.auto_ingest_write_bank(exam.auto_ingest_jobs, jsonb, uuid)'::regprocedure)) = 0
       OR position('page_count = jsonb_array_length' IN pg_get_functiondef('exam.auto_ingest_assets_done(uuid, uuid)'::regprocedure)) = 0 THEN
      RAISE EXCEPTION 'sql/145 검증: 출처 쪽 수를 commit 때 0 으로, assets_done 때 올리지 않는다';
    END IF;
    -- 그 출처가 이 작업의 것이 아니면(은행에 없음) 올리지 않고 끝낸다
    UPDATE exam.auto_ingest_jobs SET status = '완료', assets_pending = true, assets_attempts = 0, assets_after = now() - interval '1 minute'
     WHERE id = k.id;
    IF EXISTS (SELECT 1 FROM exam.auto_ingest_claim_assets(20) x WHERE x.id = k.id) THEN
      RAISE EXCEPTION 'sql/145 검증: 출처가 없는 작업의 올리기가 집혔다';
    END IF;
    IF (SELECT assets_pending FROM exam.auto_ingest_jobs WHERE id = k.id) THEN
      RAISE EXCEPTION 'sql/145 검증: 출처가 없는 작업의 올리기가 끝나지 않았다';
    END IF;
    BEGIN
      UPDATE exam.auto_ingest_jobs SET status = '확인대기', assets_pending = true WHERE id = k.id;
      RAISE EXCEPTION 'sql/145 검증: 확인대기 작업에 올리기 표시가 붙었다';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    RAISE EXCEPTION USING ERRCODE = 'P0R99';
  EXCEPTION WHEN SQLSTATE 'P0R99' THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM exam.auto_ingest_jobs WHERE school_name IN ('검증중학교', '검증 중학교') AND draft = d) THEN
    RAISE EXCEPTION 'sql/145 검증: 검증 작업 행이 남았다';
  END IF;

  RAISE NOTICE 'sql/145 OK — 표·권한·초안 모양·정체·임대·알림 집기·커밋 뒤 올리기 검증 통과';
END
$verify$;

COMMIT;
