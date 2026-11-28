-- =============================================
-- 116. 다시 그린 그림을 갈아 끼운 기록 (2026-11-28)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/116_figure_swaps.sql
-- =============================================
-- 배경: 그림 다시 그리기 도구(~/.claude/tools/exam-specs/figure-redraw/apply.cjs)가 `figure_paths` 를 바꾸는
--   **그 트랜잭션에서** 기록을 남긴다 — 커밋됐는데 기록이 없거나 그 반대인 상태가 생기지 않는다. 되돌리기는 이 기록의
--   옛 경로로 한다. (문항 글은 바꾸지 않는다.)
--     pending  올리려던 것(저장소에 올리기 전에 적는다 — 올리다 멈춰도 어느 파일인지 안다)
--     applied  행을 바꿨다
--     reverted 옛 그림으로 되돌렸다
-- 도구(DB 직접 연결)만 쓴다. 앱·계정은 읽지도 쓰지도 못한다(RLS 켬 · 정책 없음 · 권한 회수).
-- 멱등.

CREATE TABLE IF NOT EXISTS exam.figure_swaps (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL CHECK (kind IN ('problems', 'passages')),
  row_id      uuid NOT NULL,          -- 참조 키를 걸지 않는다: 재적재로 행이 지워져도 기록은 남아야 한다
  state       text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'applied', 'reverted')),
  items       jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) > 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  applied_at  timestamptz,
  reverted_at timestamptz
);
CREATE INDEX IF NOT EXISTS figure_swaps_row_idx ON exam.figure_swaps (row_id);

-- 글 지우기를 함께 하려던 때의 칸 — 이번 범위에서 빠졌다(2026-11-28, 쓰기 전에 걷음)
ALTER TABLE exam.figure_swaps DROP CONSTRAINT IF EXISTS figure_swaps_check;
ALTER TABLE exam.figure_swaps DROP COLUMN IF EXISTS html_before, DROP COLUMN IF EXISTS html_after;

ALTER TABLE exam.figure_swaps DROP CONSTRAINT IF EXISTS figure_swaps_state_check;
ALTER TABLE exam.figure_swaps ADD CONSTRAINT figure_swaps_state_check CHECK (state IN ('pending', 'applied', 'reverted'));

ALTER TABLE exam.figure_swaps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON exam.figure_swaps FROM PUBLIC, anon, authenticated;

DO $verify$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'exam.figure_swaps'::regclass) THEN
    RAISE EXCEPTION 'exam.figure_swaps 에 RLS 가 꺼져 있다';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'exam' AND tablename = 'figure_swaps') THEN
    RAISE EXCEPTION 'exam.figure_swaps 에 정책이 있으면 안 된다';
  END IF;
  IF has_table_privilege('authenticated', 'exam.figure_swaps', 'SELECT') OR has_table_privilege('anon', 'exam.figure_swaps', 'SELECT')
     OR has_table_privilege('authenticated', 'exam.figure_swaps', 'INSERT') THEN
    RAISE EXCEPTION 'exam.figure_swaps 에 계정 권한이 남아 있다';
  END IF;
  RAISE NOTICE '✓ exam.figure_swaps (도구 전용)';
END
$verify$;
