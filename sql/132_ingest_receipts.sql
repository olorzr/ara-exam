-- =============================================
-- 132. 적재 영수증 — 기출 공유 동기화가 결과를 모르던 적재를 가리는 근거 (2026-12-07)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/132_ingest_receipts.sql
-- =============================================
-- 배경: 기출 공유 동기화(exam-share scripts/sync)는 적재 도구(~/.claude/tools/ingest-exam.js)를 부를 때 시도마다 새 표지를
--   `--run-token` 으로 넘긴다. 적재 도구는 그 표지의 해시를 **출처 행을 넣는 그 트랜잭션에서** 이 표에 남기고(run_receipt),
--   커밋 뒤 스토리지 대조까지 맞으면 두 번째 해시(storage_receipt)를 더한다. 동기화는 결과를 모르던 건을 다음 실행에서
--   이 표로 가린다 — 영수증이 맞으면 그 시도의 커밋이 들어간 것이다.
--   · 출처 행(ocr_meta)에 두지 않는 까닭: problem_sources 는 선생님 계정도 고칠 수 있어, 영수증을 옮겨 적거나 옛 스냅샷으로
--     되살리면 다른 출처를 그 적재로 읽는다(코덱스 22·23R). 이 표는 도구(DB 직접 연결)만 읽고 쓴다.
--   · 출처를 지우면 영수증도 지워진다(ON DELETE CASCADE) — 재적재(지우고 다시 넣기)는 새 영수증을 받는다.
--   · 값은 sha256('run:' + 표지)·sha256('storage:' + 표지) 의 16진수다(원래 표지는 기출 공유 DB 에만 있다).
-- 앱·계정은 읽지도 쓰지도 못한다(RLS 켬 · 정책 없음 · 권한 회수 — service_role 도: RLS 를 건너뛰어 데이터 API 로 읽고 쓸 수 있고,
--   exam 스키마 기본 권한이 새 표에 ALL 을 준다, 코덱스 24R). 도구는 postgres 롤 직결(표 주인)이라 영향 없다. 멱등.

CREATE TABLE IF NOT EXISTS exam.ingest_receipts (
  source_id       uuid PRIMARY KEY REFERENCES exam.problem_sources (id) ON DELETE CASCADE,
  run_receipt     text NOT NULL CHECK (run_receipt ~ '^[0-9a-f]{64}$'),
  storage_receipt text CHECK (storage_receipt ~ '^[0-9a-f]{64}$'),
  created_at      timestamptz NOT NULL DEFAULT now(),
  verified_at     timestamptz
);

ALTER TABLE exam.ingest_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON exam.ingest_receipts FROM PUBLIC, anon, authenticated, service_role;

-- 공개 보류 — 적재 도구가 **이미 있는 시험**의 파일을 올리기 전에 커밋해 둔다(덮어쓰기·빠진 파일 채우기 모두). 올린 뒤 COMMIT 전에 멈추면
-- DB 는 옛 문항·스토리지는 새 파일이라, 기출 공유 가져오기(exam-share bank-reader)가 이 행이 있는 출처를 공개하지 않는다.
-- 재적재가 성공하면 출처를 지우고 다시 넣으며 CASCADE 로 사라진다(그 뒤엔 영수증의 storage_receipt 가 대조를 맡는다).
-- --put-storage 가 지금 참조하는 파일을 다 맞추면 released_at 을 적어 푼다 — 행(held_at = 세대)은 남겨 가져오기의 판이 바뀌게 한다
-- (보류 사이에 복사한 파일을, 복구 뒤 판이 원래대로 돌아왔다고 공개하지 않게, 코덱스 66R). 보류 중 = released_at IS NULL.
-- 실행 영수증과 따로 둔다 — 영수증을 바꾸면 앞선 커밋의 복구 기록(--put-storage)·동기화 정리가 그 커밋을 못 알아본다(코덱스 64R)
CREATE TABLE IF NOT EXISTS exam.ingest_publish_holds (
  source_id uuid PRIMARY KEY REFERENCES exam.problem_sources (id) ON DELETE CASCADE,
  held_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE exam.ingest_publish_holds ADD COLUMN IF NOT EXISTS released_at timestamptz;
-- 보류를 건 시도의 표지(부를 때마다 새 난수 64자 16진수, 코덱스 69R) — COMMIT 응답을 잃은 보류를 그 시도만 풀 수 있게(적재 도구 --release-hold, 코덱스 68R)
ALTER TABLE exam.ingest_publish_holds ADD COLUMN IF NOT EXISTS attempt text CHECK (attempt ~ '^[0-9a-f]{64}$');
-- 그 시도가 보류를 **새로** 걸었는가(fresh) · 이미 걸려 있던(풀리지 않은) 보류의 앞선 상태(prev_state) — 보류를 건 시도가 첫 파일을 보내기 전에
-- 강제 종료돼도(메모리의 판단이 사라져도) 적재 도구 --undo-unsent-hold 가 이 행만 보고 되돌린다: 새로 건 것이면 풀고, 아니면 앞선 상태로
-- (코덱스 102R). 모르는 값은 보수적으로 — fresh 기본 false(풀지 않음).
-- prev_state = {"attempt": 앞선 표지, "fresh": 앞선 fresh, "prev": 그 앞의 prev_state 또는 null} — 되돌릴 때 표지와 함께 그 시도의 fresh·prev 까지
-- 되살린다(시도 A 가 새로 건 보류를 B 가 덮었다 되돌려도 A 의 --undo-unsent-hold 가 계속 풀 수 있게, 코덱스 103R). 사슬이 4,000자를 넘으면 더 앞은
-- 버린다(그 앞까지 되돌리면 fresh 가 거짓이 되어 보류가 남는다 — 안전한 쪽)
ALTER TABLE exam.ingest_publish_holds ADD COLUMN IF NOT EXISTS fresh boolean NOT NULL DEFAULT false;
ALTER TABLE exam.ingest_publish_holds ADD COLUMN IF NOT EXISTS prev_state jsonb CHECK (
  prev_state IS NULL OR (
    jsonb_typeof(prev_state) = 'object'
    AND prev_state ->> 'attempt' ~ '^[0-9a-f]{64}$'
    AND jsonb_typeof(prev_state -> 'fresh') = 'boolean'
    AND coalesce(jsonb_typeof(prev_state -> 'prev'), 'null') IN ('null', 'object')
  )
);
ALTER TABLE exam.ingest_publish_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON exam.ingest_publish_holds FROM PUBLIC, anon, authenticated, service_role;

DO $verify$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['ingest_receipts', 'ingest_publish_holds'] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('exam.' || t)::regclass) THEN
      RAISE EXCEPTION 'exam.% 에 RLS 가 꺼져 있다', t;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'exam' AND tablename = t) THEN
      RAISE EXCEPTION 'exam.% 에 정책이 있으면 안 된다', t;
    END IF;
    IF EXISTS (
      SELECT 1 FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r(role)
       CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) AS p(priv)
       WHERE has_table_privilege(r.role, 'exam.' || t, p.priv)
    ) THEN
      RAISE EXCEPTION 'exam.% 에 계정 권한이 남아 있다(anon·authenticated·service_role)', t;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
       WHERE conrelid = ('exam.' || t)::regclass AND contype = 'f'
         AND confrelid = 'exam.problem_sources'::regclass AND confdeltype = 'c'
    ) THEN
      RAISE EXCEPTION 'exam.% 의 출처 참조가 ON DELETE CASCADE 가 아니다', t;
    END IF;
  END LOOP;
  RAISE NOTICE '✓ exam.ingest_receipts · exam.ingest_publish_holds (도구 전용, 출처와 함께 지워짐)';
END
$verify$;
