-- 138: 미니 모의고사 자동 조립 · 선생님 확인 · 학원 성적 등록 (2026-12-15)
--
-- 배경: 미니 모의고사(중1·중2·중3, 매주)는 지금까지 마더텅 「20분 미니모의고사」를 손으로 옮겨 만들었다.
--   2027년부터는 문제 은행의 **교육청 고1 학력평가**(2013~)에서 회차마다 지문 묶음을 뽑아 조립하고,
--   선생님 한 명이 [확인 완료] 하면(또는 시험 5일 전 자동으로) 학년판 문제지 세 장을 만들고
--   학원 시스템 미니모의 탭에 회차·정답·영역을 등록한다(학원 시스템 mig645 public.register_mini_mock_exam).
--
-- 한 벌 = (학원연도, 회차 번호). 학원 시스템이 회차를 학년별로 세므로 같은 회차를 학년마다 다른 주에 볼 수 있다 —
--   날짜가 아니라 회차 번호에 묶어야 쉬는 주가 나중에 바뀌어도 어긋나지 않는다.
--
-- 자리(slot)와 학년판(앱 src/lib/mini-mock/editions.ts 가 이름·차례를 거울로 든다 — sql-mirror.test 가 대조):
--   화작 3 · 문법 2 · 독서 4 · 문학 3 · 독서2 3
--   중3 = 화작·문법·독서·문학(12) / 중2 = 화작·독서·문학(10) / 중1 = 화작·독서·독서2(10)
--
-- 후보(뼈대 mini_mock_units + 본문 검사 mini_mock_unit_ok): 모의고사·교육청·고1 출처, 공개 보류(sql/132) 중이 아닌 것, 문항이 전부 객관식·선지 5개(다섯 자리 모두 채움)·
--   정답 한 개(1~5)·글 출제(render_mode 'text'), 지문 묶음의 문항 수가 자리와 딱 맞고 번호가 겹치지 않게 이어진 것,
--   지문이 문항과 같은 출처인 것. 발문은 상자·표 밖에 `…은?`·`…는?` 이 있고, 지문 본문은 글 100자 이상이거나 그림이 있고, 그림 경로에 빈 자리가 없으며
--   발문·지문의 그림 자리표시자가 표준 꼴이고 부르는 그림이 다 있는 것, 선지에는 그림이 없는 것(인쇄기가 선지의 그림을 버린다).
--   자리는 **지문 영역**으로 정하고, 딸린 문항 영역은 그 자리에 어울리는 것만 받는다 — 독서 지문에 작문 문항이 섞인
--   독서·작문 통합 세트는 뺀다(원장 결정 12-15). 독서·문학 지문의 어휘(언어) 문항은 그 자리로 센다. 문법은 지문 묶음
--   2문항 또는 같은 시험의 이웃한 단독 문법 두 문항. 쪽 그림으로 출제한 문항·지문(render_mode 'image')은 뺀다 —
--   학년판마다 번호를 다시 매기는데 그림 속 번호는 못 바꾼다. 글 출제 문항의 그림(figure_paths)은 받는다.
--
-- 고르기: 다른 벌이 아직 안 쓴 묶음 먼저(출처·번호가 하나라도 겹치면 쓴 것 — 다시 적재해도 같게 본다), 다 썼으면 가장 오래전 회차에 쓴 것부터.
--   같은 벌 안에서는 다른 시험지 출처를 먼저. 그 안에서는 벌 id·판으로 섞은 md5 차례(재현 가능).
--
-- 확정(mini_mock_confirm): 한 트랜잭션에서 학년판 문제지 세 장(스냅샷 — sql/103 과 같은 식) → 학원 시스템 등록 × 3.
--   선생님 확인은 화면이 본 내용의 지문(token)을 싣고, 그사이 원본이 고쳐졌으면 거절한다(⑤).
--   확정한 문제지는 문항을 빼거나 더하거나 차례를 바꾸거나 정답·영역을 바꿀 수 없다(⑥ 트리거) — 인쇄물과 학원 정답표가
--   어긋난다. 스냅샷은 통째로 굳는다(오타 정정은 트리거를 잠깐 끄고). 원본 문항이 지워져 참조가 끊기는 것은 된다. 문제지 지우기는 FK 가 막는다.
--   문제 은행 그림 파일은 선생님 롤이 지우거나 덮어쓸 수 없다(⑧ 저장소 정책 — 학교 프린트 print-scans/ 밖 전부).
--
-- 권한: 표는 service_role 읽기만, 쓰기는 공개 함수 넷(generate·redraw·preview·confirm, service_role 전용)으로만.
--   내부 함수는 아무 롤에도 열지 않는다(공개 함수가 SECURITY DEFINER 로 부른다).
--
-- 파괴적 작업 없음. 다시 돌려도 안전하다(IF NOT EXISTS · CREATE OR REPLACE · DROP … IF EXISTS).

BEGIN;

-- 잠금 0 — 미니 모의고사 쓰기 함수(generate·redraw·confirm)가 맨 먼저 잡는 자문 잠금을 기다리지 않고 먼저 잡는다.
--   확정은 이 잠금 → 벌 행 → 문제지 표 차례로 잡는다. 이 마이그레이션이 문제지 표를 먼저 쥔 채 아래 RLS 켜기에서
--   확정이 쥔 벌 표를 기다리면 서로 기다린다(교착). 쓰는 중이면 여기서 바로 실패하니 잠시 뒤 다시 돌린다
DO $lock$
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtext('exam.mini_mock_sets')) THEN
    RAISE EXCEPTION '미니 모의고사 뽑기·확정이 도는 중이다 — 잠시 뒤 다시 돌린다' USING ERRCODE = '55P03';
  END IF;
END
$lock$;

-- 잠금 0-1 — 다시 돌릴 때 아래 FK 맞추기·RLS 켜기가 이 파일의 표들을 강하게 잠근다. 읽는 쪽(미리보기·목록·확정)은
--   벌 → 자리 → 문제지 차례로 읽으므로, 표마다 따로 잡다 보면 읽기가 앞 표를 쥔 채 뒤 표를 기다려 서로 기다릴 수 있다.
--   표가 있으면 같은 차례로 처음에 한꺼번에, 기다리지 않고 잡는다(쓰는·읽는 중이면 바로 실패 — 잠시 뒤 다시 돌린다, 코덱스 15R)
DO $lock2$
BEGIN
  IF to_regclass('exam.mini_mock_sets') IS NOT NULL THEN
    LOCK TABLE exam.mini_mock_sets IN ACCESS EXCLUSIVE MODE NOWAIT;
  END IF;
  IF to_regclass('exam.mini_mock_set_groups') IS NOT NULL THEN
    LOCK TABLE exam.mini_mock_set_groups IN ACCESS EXCLUSIVE MODE NOWAIT;
  END IF;
  IF to_regclass('exam.mini_mock_papers') IS NOT NULL THEN
    LOCK TABLE exam.mini_mock_papers IN ACCESS EXCLUSIVE MODE NOWAIT;
  END IF;
  IF to_regclass('exam.mini_mock_detached') IS NOT NULL THEN
    LOCK TABLE exam.mini_mock_detached IN ACCESS EXCLUSIVE MODE NOWAIT;
  END IF;
END
$lock2$;

-- 잠금 — 아래 FK(문제지)와 ⑥ 트리거(항목)가 두 표의 잠금을 한 트랜잭션에서 잡는다. 문제지 만들기(sql/103
--   create_problem_paper)는 문제지 → 항목, 고치기(sql/142 update_problem_paper)는 항목 → 문제지 차례로 써서 어느
--   차례로 잡아도 한쪽과 교착할 수 있다. 처음에 둘 다 기다리지 않고(NOWAIT) 잡는다 — 쓰는 중이면 이 마이그레이션이
--   바로 실패해 아무것도 바뀌지 않으니 잠시 뒤 다시 돌린다.
LOCK TABLE exam.problem_paper_items IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE exam.problem_papers IN SHARE ROW EXCLUSIVE MODE NOWAIT;
-- 학원 회차 FK(mini_mock_papers.subtype_id) — 표를 만들 때 참조 표에 같은 잠금이 걸린다. 기다리지 않고 먼저 잡는다
LOCK TABLE public.exam_subtype IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $guard$
BEGIN
  IF to_regprocedure('public.register_mini_mock_exam(text,integer,integer,uuid,text,jsonb,integer,jsonb,uuid)') IS NULL
     OR to_regprocedure('exam.paper_item_snapshot(exam.problems,exam.passages,exam.problem_sources)') IS NULL
     OR to_regprocedure('public.vocab_format_lock_key(uuid)') IS NULL
     OR to_regprocedure('exam.paper_source_label(jsonb)') IS NULL
     OR to_regprocedure('exam.paper_settings_normalized(jsonb)') IS NULL
     OR to_regclass('exam.ingest_publish_holds') IS NULL
     OR to_regclass('public.mini_mock_calendar_rev') IS NULL THEN
    RAISE EXCEPTION '선행 마이그레이션이 없다 — 학원 시스템 mig645·mig646·mig649 · sql/103 · sql/122 · sql/132';
  END IF;
  -- 학원 시스템 mig646 — 한 번 등록된 회차는 같은 내용 재전송만 받는다. 없으면 확정 함수가 다른 학년판으로
  --   이미 등록된 회차의 정답표를 덮을 수 있다(mig645 만으로는 성적이 없을 때 덮어쓴다)
  IF position('MINI_MOCK_ALREADY_REGISTERED' IN pg_get_functiondef(
       'public.register_mini_mock_exam(text,integer,integer,uuid,text,jsonb,integer,jsonb,uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION '선행 마이그레이션이 없다 — 학원 시스템 mig646(회차 등록 잠금)을 먼저 적용할 것';
  END IF;
END
$guard$;

-- ---------------------------------------------
-- 1. 표
-- ---------------------------------------------
CREATE TABLE IF NOT EXISTS exam.mini_mock_sets (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  year           INT  NOT NULL CHECK (year BETWEEN 2027 AND 2099),
  round          INT  NOT NULL CHECK (round BETWEEN 1 AND 60),
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed')),
  -- 바꿔 뽑기·확정마다 오른다 — 화면이 본 판과 다르면 거절한다(겹친 두 선생님)
  revision       INT  NOT NULL DEFAULT 1,
  -- 확인한 선생님(auth.users.id). 자동 확정이면 NULL
  confirmed_by   UUID,
  confirmed_at   TIMESTAMPTZ,
  auto_confirmed BOOLEAN NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mini_mock_sets_year_round_key UNIQUE (year, round),
  CONSTRAINT mini_mock_sets_confirmed_shape CHECK ((status = 'confirmed') = (confirmed_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS exam.mini_mock_set_groups (
  set_id      UUID NOT NULL REFERENCES exam.mini_mock_sets(id) ON DELETE CASCADE,
  slot        TEXT NOT NULL CHECK (slot IN ('화작', '문법', '독서', '문학', '독서2')),
  -- 다시 적재해도 같은 열쇠 — 지문 묶음 'p:<출처>:<첫 번호>-<끝 번호>', 단독 문법 두 문항 'q:<출처>:<번호>,<번호>'.
  --   적재기는 _id 없는 스펙을 다시 올리면 출처 id 는 두고 지문·문항 id 를 새로 매긴다 — 문항 id 로 열쇠를 삼으면
  --   버린 묶음·쓴 묶음이 다시 올린 뒤 새 묶음처럼 돌아온다
  unit_key    TEXT NOT NULL,
  source_id   UUID NOT NULL,
  -- 번호 차례
  problem_ids UUID[] NOT NULL CHECK (cardinality(problem_ids) BETWEEN 1 AND 6),
  -- '<출처>:<번호>' 를 번호 차례로 — '이 문항을 다른 벌이 썼나' 를 다시 적재해도 같게 본다
  item_keys   TEXT[] NOT NULL CHECK (cardinality(item_keys) = cardinality(problem_ids)),
  -- 이 벌에서 버린 묶음(unit_key) — 바꿔 뽑기에서 다시 안 나온다
  rejected    TEXT[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (set_id, slot)
);
-- '이 묶음을 다른 벌이 썼나' — 출처·번호 겹침(&&)으로 찾는다
CREATE INDEX IF NOT EXISTS mini_mock_set_groups_item_keys_idx ON exam.mini_mock_set_groups USING gin (item_keys);

CREATE TABLE IF NOT EXISTS exam.mini_mock_papers (
  set_id     UUID NOT NULL REFERENCES exam.mini_mock_sets(id) ON DELETE RESTRICT,
  grade      TEXT NOT NULL CHECK (grade IN ('중1', '중2', '중3')),
  -- 지우기 막음 — 학원 시스템 회차가 이 문제지를 가리킨다(앱 deletePaper 가 이 FK 이름으로 안내를 고른다)
  paper_id   UUID NOT NULL CONSTRAINT mini_mock_papers_paper_id_fkey REFERENCES exam.problem_papers(id) ON DELETE RESTRICT,
  -- 학원 시스템 exam_subtype.id — 같은 DB 라 FK 로 묶는다(지우기 막음). 학원 쪽 가드는 성적 없는 연동 회차 삭제를 받는데,
  --   여기서 끊기면 확정 상태만 남고 confirm 이 already 를 돌려 회차가 영영 다시 안 생긴다
  subtype_id UUID NOT NULL CONSTRAINT mini_mock_papers_subtype_id_fkey REFERENCES public.exam_subtype(id) ON DELETE RESTRICT,
  -- 확정한 문제지 항목 id 를 번호 차례로 — 학원 정답표의 1..N 번과 짝이다(⑥ 트리거가 지킨다)
  item_ids   UUID[] NOT NULL CHECK (cardinality(item_ids) BETWEEN 1 AND 30),
  PRIMARY KEY (set_id, grade),
  CONSTRAINT mini_mock_papers_paper_key UNIQUE (paper_id)
);
-- 지문에서 떨어져 나간 문항 — 검수 화면에서 지문을 지우면 딸린 문항은 passage_id 만 비어(ON DELETE SET NULL) 단독 문법 문항과
--   똑같아 보인다. 발문 말투로 짐작하면 끝이 없어(코덱스 r105·r134~r137) 떨어지는 순간을 적어 둔다(아래 트리거). 지문 없는
--   묶음 후보만 본다. 외래 키는 두지 않는다 — 문항이 지워질 때 트리거가 기록도 지운다.
--   같은 id 로 다시 올린 문항은 그래서 새 문항으로 본다(때를 견주지 않는다 — now() 는 트랜잭션이 시작한 때라 뒤바뀔 수
--   있다, 코덱스 r138). detached_at 은 사람이 볼 기록일 뿐이다. 지문에 다시 붙으면 안 본다.
--   잘못 붙었던 지문에서 바로 떼어 낸 문항을 후보로 되돌리려면 이 표의 그 행을 지운다
CREATE TABLE IF NOT EXISTS exam.mini_mock_detached (
  problem_id  UUID PRIMARY KEY,
  detached_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION exam.mini_mock_note_detached()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM exam.mini_mock_detached WHERE problem_id = OLD.id;
    RETURN NULL;
  END IF;
  INSERT INTO exam.mini_mock_detached (problem_id) VALUES (NEW.id)
  ON CONFLICT (problem_id) DO UPDATE SET detached_at = EXCLUDED.detached_at;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_note_detached() FROM PUBLIC, anon, authenticated, service_role;
-- 둘 다 있으면 그대로 둔다(다시 돌릴 때 문항 표를 잠그지 않게 — 함수 본문은 위가 바꾼다). 문제지 항목 표는 이미 위에서 쥐었고
--   재적재는 문항 → 문제지 항목 차례로 잠그므로, 문항 표를 기다리면 서로 기다린다 — 기다리지 않고 잡는다(쓰는 중이면 바로
--   실패해 아무것도 바뀌지 않는다, 코덱스 r138)
DO $detached$
BEGIN
  IF (SELECT count(*) FROM pg_trigger
       WHERE tgrelid = 'exam.problems'::regclass AND NOT tgisinternal
         AND tgname IN ('mini_mock_note_detached', 'mini_mock_forget_detached')) < 2 THEN
    LOCK TABLE exam.problems IN SHARE ROW EXCLUSIVE MODE NOWAIT;
    CREATE OR REPLACE TRIGGER mini_mock_note_detached
      AFTER UPDATE OF passage_id ON exam.problems
      FOR EACH ROW WHEN (OLD.passage_id IS NOT NULL AND NEW.passage_id IS NULL)
      EXECUTE FUNCTION exam.mini_mock_note_detached();
    CREATE OR REPLACE TRIGGER mini_mock_forget_detached
      AFTER DELETE ON exam.problems
      FOR EACH ROW EXECUTE FUNCTION exam.mini_mock_note_detached();
  END IF;
END
$detached$;

-- 앞선 판의 이 파일로 표가 먼저 만들어졌으면 CREATE TABLE IF NOT EXISTS 가 정의를 건너뛴다 — 학원 회차 외래 키를 따로
--   맞춘다(없으면 더하고, 지우기 막음이 아니면 지우고 다시 건다). 학원 회차를 지워도 확정만 남으면 confirm 이 already 를 돌려
--   회차가 영영 다시 안 생긴다
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint
              WHERE conrelid = 'exam.mini_mock_papers'::regclass AND conname = 'mini_mock_papers_subtype_id_fkey'
                AND (contype <> 'f' OR confrelid <> 'public.exam_subtype'::regclass OR confdeltype <> 'r')) THEN
    ALTER TABLE exam.mini_mock_papers DROP CONSTRAINT mini_mock_papers_subtype_id_fkey;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'exam.mini_mock_papers'::regclass AND conname = 'mini_mock_papers_subtype_id_fkey') THEN
    ALTER TABLE exam.mini_mock_papers ADD CONSTRAINT mini_mock_papers_subtype_id_fkey
      FOREIGN KEY (subtype_id) REFERENCES public.exam_subtype(id) ON DELETE RESTRICT;
  END IF;
END $$;

DO $tables$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['exam.mini_mock_sets', 'exam.mini_mock_set_groups', 'exam.mini_mock_papers', 'exam.mini_mock_detached'] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %s FROM PUBLIC, anon, authenticated, service_role', t);
    EXECUTE format('GRANT SELECT ON %s TO service_role', t);
  END LOOP;
END
$tables$;

COMMENT ON TABLE exam.mini_mock_sets IS
  '미니 모의고사 한 벌 = (학원연도, 회차). 초안 → 선생님 확인/자동 확정(sql/138). 쓰기는 mini_mock_* 함수로만.';
COMMENT ON TABLE exam.mini_mock_set_groups IS
  '벌의 자리(화작·문법·독서·문학·독서2)마다 뽑은 지문 묶음(sql/138).';
COMMENT ON TABLE exam.mini_mock_detached IS
  '지문에서 떨어져 나간 문항과 그때 — 단독 문법 후보에서 뺀다(sql/138). 트리거 mini_mock_note_detached 가 쓴다.';
COMMENT ON TABLE exam.mini_mock_papers IS
  '확정한 벌의 학년판 문제지·항목 차례와 학원 시스템 회차(exam_subtype.id)(sql/138).';

-- ---------------------------------------------
-- 2. 자리·학년판 — ⚠️ 앱 src/lib/mini-mock/editions.ts 와 같아야 한다
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION exam.mini_mock_slots()
RETURNS TEXT[] LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$ SELECT ARRAY['화작', '문법', '독서', '문학', '독서2']::text[]; $$;

CREATE OR REPLACE FUNCTION exam.mini_mock_edition_slots(p_grade TEXT)
RETURNS TEXT[] LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT CASE p_grade
    WHEN '중3' THEN ARRAY['화작', '문법', '독서', '문학']
    WHEN '중2' THEN ARRAY['화작', '독서', '문학']
    WHEN '중1' THEN ARRAY['화작', '독서', '독서2']
  END::text[];
$$;

-- 성적표 영역(대영역) — 독서2 도 독서다
CREATE OR REPLACE FUNCTION exam.mini_mock_slot_area(p_slot TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$ SELECT CASE WHEN p_slot = '독서2' THEN '독서' ELSE p_slot END; $$;

-- ---------------------------------------------
-- 3. 후보 묶음
-- ---------------------------------------------
-- HTML 조각이 인쇄하면 보이는 글자를 담았나 — 태그를 걷고(그림 태그도: 문제지 화면의 sanitizeInlineHTML 이 선지·발문 글 속
--   <img> 를 지운다) 엔티티를 **전부**(브라우저가 받는 세미콜론 없는 꼴까지) 걷은 뒤, 공백·폭 없는 글자·소프트 하이픈·변형 선택자 같은 안 보이는 글자 밖의 글자가
--   하나라도 남는지 본다. 보이는 글자를 엔티티로만 쓴 조각('&lt;' 하나)도 비었다고 본다 — 빈 선지를 들이느니 후보 하나를 잃는다.
--   안 보이는 글자는 **명시 목록**이다(앱 figure-gaps.ts INVISIBLE_CLASS 와 글자 하나까지 같다) — `[[:space:]]`·JS `\s` 같은
--   방언의 공백 묶음은 서로 다른 글자를 품어(JS `\s` 는 U+FEFF 를 품는다) 두 판정이 갈렸다(코덱스 15R)
CREATE OR REPLACE FUNCTION exam.mini_mock_html_visible(p_html TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT COALESCE(
    regexp_replace(p_html, '<[^>]*>|&[A-Za-z][A-Za-z0-9]*;?|&#[0-9]+;?|&#[xX][0-9A-Fa-f]+;?', '', 'g')
      ~ E'[^\t\n\u000b\f\r \u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]',
    false);
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_html_visible(text) FROM PUBLIC, anon, authenticated, service_role;

-- 선지 HTML 이 인라인 정화기(sanitizeInlineHTML — strong·em·u·s·code·span·br 만 남기고 script·style 은 안의 글째 버린다)를
--   거쳐도 그대로인 단순한 꼴인가 — 단순한 태그를 다 지운 나머지에 < > 가 없고, 태그 이름이 모두 그 일곱 안이어야 한다.
--   `<script>정답</script>` 처럼 글자는 보이는데 인쇄에서 사라지는 선지를 빈 선지로 본다(앱 mini-mock/figure-gaps.ts
--   isPlainInlineMarkup 과 같은 식)
CREATE OR REPLACE FUNCTION exam.mini_mock_inline_plain(p_html TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT regexp_replace(COALESCE(p_html, ''),
           '<\/?[a-z][a-z0-9]*(?:[ \t\n\f\r]+[a-z][a-z0-9-]*(?:="[^"<>&]*")?)*[ \t\n\f\r]*\/?>', '', 'gi') !~ '[<>]'
     AND NOT EXISTS (SELECT 1 FROM regexp_matches(COALESCE(p_html, ''), '<\/?([a-z][a-z0-9]*)', 'gi') m
                      WHERE lower(m[1]) <> ALL (ARRAY['strong', 'em', 'u', 's', 'code', 'span', 'br']));
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_inline_plain(text) FROM PUBLIC, anon, authenticated, service_role;

-- 선지를 <br> 마다 가른 칸이 모두 보이는 글자를 담았나 — 인쇄기는 발문 끝 열 머리글(㉮ ㉯ · ㉠ ㉡ · A B …)을 보면 선지를
--   <br> 에서 갈라 표 칸으로 찍는다(src/lib/problem-bank/paired-choices.ts — 짝 선지는 ㉮·㉯ 표지를 떼고). `가<br>&nbsp;` 는
--   글자가 있는 선지로 보여도 빈 칸으로 인쇄된다(코덱스 14·15R). 인쇄기의 머리글·칸 판정(공백 글자 묶음)을 흉내 내면 정규식
--   방언 차이로 갈려서, 머리글과 상관없이 **모든 선지의 모든 칸**을 본다 — 표로 안 찍히는 선지(`3<br>`)도 걸리지만 빈 칸이 든
--   선지 하나 때문에 후보를 잃는 편이 안전하다. 앱 mini-mock/figure-gaps.ts hasEmptyChoiceCell 과 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_cells_filled(p_html TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM regexp_split_to_table(COALESCE(p_html, ''), '<br[^>]*>', 'i') c(t)
     WHERE NOT exam.mini_mock_html_visible(regexp_replace(c.t, '<u>[㉮㉯]</u>', '', 'gi')));
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_cells_filled(text) FROM PUBLIC, anon, authenticated, service_role;

-- 글자만 남긴 글 — 태그·엔티티·안 보이는 글자(띄어쓰기도)를 걷는다. 앱 mini-mock/choice-table.ts bareText 와 같은 식
-- 걷고 나서 NFC 로 모은다 — 자모로 풀어 적혔거나 한 음절 사이에 태그가 끼었어도 같은 글이다(코덱스 r159~r161)
CREATE OR REPLACE FUNCTION exam.mini_mock_bare_text(p_html TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT normalize(regexp_replace(regexp_replace(COALESCE(p_html, ''), '<[^>]*>|&[A-Za-z][A-Za-z0-9]*;?|&#[0-9]+;?|&#[xX][0-9A-Fa-f]+;?', '', 'g'),
                        E'[\t\n\u000b\f\r \u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]', '', 'g'), NFC);
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_bare_text(text) FROM PUBLIC, anon, authenticated, service_role;

-- 끝(과 끝 상자 안쪽 끝)의 빈 문단을 걷은 발문 — 편집기가 표·상자 뒤에 빈 문단을 붙이고 인쇄는 그것을 걷는다. 머리글을 찾기 전에 걷지
--   않으면 `…</table><p></p>` 의 머리글을 놓친다(코덱스 r115). 판정에만 쓰고 스냅샷은 그대로다. 띄어쓰기가 든 밑줄·취소선, 네모(비어도 테두리가 찍힌다)와 배경색 친 문단은 찍히는 칸이라 빈 문단이 아니고(r118),
--   빈 문단 앞의 줄바꿈도 걷어 머리글 바로 뒤에 상자 닫는 태그가 오게 한다(코덱스 r117). 앱 problem-bank/stem-tail.ts trimStemTail 과 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_trim_stem(p_stem TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT regexp_replace(COALESCE(p_stem, ''),
    E'[ \t\n\f\r]*(?:<p(?=[ \t\n\f\r/>])(?:(?!background)[^>])*>(?:[\t\n\u000b\f\r \u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]|&nbsp;|</?(?:br|strong|em|span)(?=[ \t\n\f\r/>])(?:(?!background)[^>])*>|<u(?=[ \t\n\f\r/>])[^>]*></u>|<s(?=[ \t\n\f\r/>])[^>]*></s>)*</p>[\t\n\u000b\f\r \u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]*)*((?:</blockquote>)?)[\t\n\u000b\f\r \u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]*(?:<p(?=[ \t\n\f\r/>])(?:(?!background)[^>])*>(?:[\t\n\u000b\f\r \u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]|&nbsp;|</?(?:br|strong|em|span)(?=[ \t\n\f\r/>])(?:(?!background)[^>])*>|<u(?=[ \t\n\f\r/>])[^>]*></u>|<s(?=[ \t\n\f\r/>])[^>]*></s>)*</p>[\t\n\u000b\f\r \u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]*)*$', '\1', 'i');
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_trim_stem(text) FROM PUBLIC, anon, authenticated, service_role;

-- 발문 끝의 머리글뿐인 표(`<td>` 없음)의 열 이름(차례대로) — 길이가 곧 열 수다. 은행의 표 선지는 열 이름을 거의 이렇게 적는다(47문항, 선지는
--   칸을 ` — ` 로 잇는다). 첫 줄의 칸을 colspan 만큼 센다(`<thead>` 를 칸으로 읽지 않게 이름 끝을 본다, 코덱스 r114). 이름 묶음이 통째로
--   되풀이되면(Ⓐ Ⓑ Ⓐ Ⓑ — 두 짝씩 나란히 찍은 표) 가장 짧은 묶음만(`가 나 나 가 나 나` 는 세 열) — 이름 몇 개가 겹칠 뿐이거나(`가 나 나`) 모두 같으면 줄이지 않는다. 합친 칸이 있으면 이름을 모르니 빈 글로 채운다. 머리글 표가 없거나 열이 하나면 빈 배열.
--   앱 mini-mock/choice-table.ts tableHeaderNames 와 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_header_names(p_stem TEXT)
RETURNS TEXT[] LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  WITH r AS (
    SELECT (regexp_split_to_array((regexp_match(exam.mini_mock_trim_stem(p_stem),
             '<table[^>]*>((?:(?!<td|</table>).)*)</table>(?:</blockquote>)?\s*$', 'i'))[1], '</tr>', 'i'))[1] AS html
  ), t AS (
    SELECT h.no, COALESCE((regexp_match(h.m[1], 'colspan="([1-9])"', 'i'))[1]::int, 1) AS span,
           regexp_replace(exam.mini_mock_bare_text(h.m[2]), '^[[(（［]+|[\])）］]+$', '', 'g') AS name
      FROM r, regexp_matches(COALESCE(r.html, ''), '<th(?=[ \t\n\f\r>])([^>]*)>((?:(?!</th>).)*)', 'gi') WITH ORDINALITY AS h(m, no)
  ), a AS (
    SELECT COALESCE(sum(t.span), 0)::int AS total, count(*)::int AS n, array_agg(t.name ORDER BY t.no) AS names FROM t
  ), p AS (
    -- 되풀이되는 가장 짧은 묶음의 길이 — 되풀이가 없으면 열 수 그대로다
    SELECT min(g) AS len FROM a, generate_series(1, a.n) AS g
     WHERE a.n % g = 0 AND (SELECT bool_and(a.names[i] = a.names[(i - 1) % g + 1]) FROM generate_series(1, a.n) AS i)
  )
  SELECT CASE WHEN a.total < 2 THEN ARRAY[]::text[]
              WHEN a.total <> a.n THEN array_fill(''::text, ARRAY[a.total])
              WHEN p.len > 1 AND array_position(a.names, '') IS NULL THEN a.names[1:p.len]
              ELSE a.names END FROM a, p;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_header_names(text) FROM PUBLIC, anon, authenticated, service_role;

-- 머리글 기호 옆에 답칸이 있는가 — 찍히는 칸(밑줄·네모·취소선·배경색)이 띄어쓰기뿐이거나, 기호 하나와 폭이 남는 띄어쓰기(전각 공백·nbsp)를 함께
--   담았다(`<u>　㉠　</u>`·`<code>㉠&nbsp;&nbsp;</code>`, 인쇄기 blanks.ts, 코덱스 r117~r119). 기호가 둘이면(`<u>㉠　㉡</u>`) 머리글 전체에 친 밑줄이다.
--   겹쳐 있을 수 있어 태그마다 따로 찾는다. 앱 mini-mock/choice-table.ts holdsAnswerBlank 와 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_answer_blank(p_paragraph TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  -- 네모는 테두리째 찍히는 자료다 — 비었든 기호가 들었든, 닫는 태그가 빠졌든 열 이름이 아니다(코덱스 r121~r123)
  SELECT p_paragraph ~* '<code(?=[ \t\n\f\r/>])' OR EXISTS (
    SELECT 1 FROM (
      SELECT regexp_replace(m[1], '<[^>]*>', '', 'g') AS txt, char_length(exam.mini_mock_bare_text(m[1])) AS marks
        FROM (VALUES
               ('<u(?=[ \t\n\f\r/>])[^>]*>((?:(?!</u>).)*)</u>'),
               ('<s(?=[ \t\n\f\r/>])[^>]*>((?:(?!</s>).)*)</s>'),
               ('<span [^>]*background[^>]*>((?:(?!</span>).)*)</span>'),
               ('<strong [^>]*background[^>]*>((?:(?!</strong>).)*)</strong>'),
               ('<em [^>]*background[^>]*>((?:(?!</em>).)*)</em>')) AS p(re),
             regexp_matches(p_paragraph, p.re, 'gi') AS m
    ) x WHERE (x.marks = 0 AND x.txt <> '') OR (x.marks = 1 AND x.txt ~* E'[\u3000\u00a0]|&(?:nbsp|#160|#12288);')
  );
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_answer_blank(text) FROM PUBLIC, anon, authenticated, service_role;

-- 발문 끝 머리글 문단의 열 기호 — 끝 문단(안에 꾸밈 태그뿐 — `<u>㉠</u>　<u>㉡</u>`, 코덱스 r116)에서 꾸밈 태그·띄어쓰기 엔티티·안 보이는 글자를
--   걷은 글이 머리글 글자만일 때 그 글, 아니면 NULL. 기호 하나는 머리글이 아니라 빈칸 표시다(`㉮ ____`). 답칸(mini_mock_answer_blank)이
--   있어도 머리글이 아니다(코덱스 r117). `&gt;` 같은 글자 엔티티는 남긴다(`A &gt; B` 를 머리글로 읽지 않게).
--   p_stem 은 mini_mock_trim_stem 을 거친 글이다. 앱 mini-mock/choice-table.ts headerMarks 와 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_header_marks(p_stem TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT CASE WHEN y.t ~ '^(?:[㉠㉡㉢㉮㉯㉰ⓐⓑⓒⓓABCD]{2,}|질문분석답변전략)$'
               AND NOT exam.mini_mock_answer_blank(y.p) THEN y.t END
    FROM (SELECT x.p, normalize(regexp_replace(regexp_replace(x.p, '<[^>]*>|&(?:nbsp|ensp|emsp|thinsp|#160|#12288);', '', 'gi'),
                                     E'[\t\n\u000b\f\r \u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]', '', 'g'), NFC) AS t
            FROM (SELECT (regexp_match(p_stem, '<p[^>]*>((?:[^<]|</?(?:strong|em|u|s|code|span)(?=[ \t\n\f\r/>])[^>]*>)*)</p>(?:</blockquote>)?\s*$', 'i'))[1] AS p) x) y;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_header_marks(text) FROM PUBLIC, anon, authenticated, service_role;

-- 인쇄기가 표 선지의 열 머리글을 떼고 남기는 발문 — 끝 문단(안에 꾸밈 태그뿐, 뒤에 </blockquote> 만)이 안 보이는
--   글자를 걷으면 머리글 글자(㉠㉡㉢㉮㉯㉰ⓐⓑⓒⓓABCD 또는 '질문분석답변전략')만이면 그 문단과 뒤를 뗀다. 인쇄기보다 넓게 머리글로
--   본다 — '뗀 나머지가 비었나' 판정이 인쇄기보다 엄해진다(머리글만 있는 발문은 인쇄기가 떼서 번호와 표만 찍힌다, 코덱스 15R).
--   엔티티는 걷지 않는다(인쇄기도 날 글자로 본다 — `A &gt; B` 를 머리글로 읽지 않게).
--   머리글 뒤 상자 닫는 태그는 남긴다 — 인쇄기도 남기고, 상자 본문 검사(mini_mock_boxes_filled)가 닫는 태그를 찾는다(코덱스 r45).
--   앱 mini-mock/choice-table.ts stemBody 와 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_stem_body(p_stem TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT CASE
           -- 머리글 표만 남은 발문에는 물음이 없다 — 표의 열 이름을 발문 글로 세지 않는다(코덱스 r114)
           WHEN cardinality(exam.mini_mock_header_names(x.s)) > 0
             THEN regexp_replace(x.s, '<table[^>]*>(?:(?!<td|</table>).)*</table>((?:</blockquote>)?)\s*$', '\1', 'i')
           WHEN exam.mini_mock_header_marks(x.s) IS NOT NULL
             THEN regexp_replace(x.s, '<p[^>]*>(?:[^<]|</?(?:strong|em|u|s|code|span)(?=[ \t\n\f\r/>])[^>]*>)*</p>((?:</blockquote>)?)\s*$', '\1', 'i')
           ELSE x.s
         END
    FROM (SELECT exam.mini_mock_trim_stem(p_stem) AS s) x;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_stem_body(text) FROM PUBLIC, anon, authenticated, service_role;

-- 선지 여는 태그의 배경색 — 'bg'(보이는 배경) · 'none'(배경 없음) · NULL(견줄 수 없음). 정화기는 선지 꾸밈 태그의
--   style 중 background-color 를 남겨, 배경색만 다른 두 선지는 다르게 찍힌다(코덱스 r55). 색 값은 적지 않는다(#ff0 과 yellow
--   처럼 같은 색을 다르게 적을 수 있어 색만 다른 선지는 같은 글로 보고 받지 않는다 — 엄한 쪽). 흰색·투명처럼 종이와 같아 보일 수
--   있는 값, 글자(#111)를 가리는 어두운 값(정수 밝기 합 299R+587G+114B 가 128,000 미만, 코덱스 r62), 16진 3·6자리·rgb(정수 셋)
--   밖의 꼴, 큰따옴표 style 하나가 아닌 꼴은 견줄 수 없다. 앱 choice-background.ts 와 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_bg_of(p_tok TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_style TEXT[];
  v_decl TEXT;
  v_body TEXT;
  v_colon INT;
  v_name TEXT;
  v_vals TEXT[] := '{}';
  v_rgb TEXT[];
BEGIN
  IF COALESCE(p_tok, '') !~* 'background' THEN RETURN 'none'; END IF;
  -- style 속성은 하나뿐이어야 한다(값 없는 style 포함) — 둘이면 브라우저는 첫 것만 남겨 뒤의 배경이 안 찍힌다(코덱스 r57)
  IF (SELECT count(*) FROM regexp_matches(p_tok, '[ \t\n\f\r/]style(?=[ \t\n\f\r/>=]|$)', 'gi')) <> 1 THEN RETURN NULL; END IF;
  v_style := regexp_match(p_tok, '[ \t\n\f\r]style="([^"]*)"', 'i');
  IF v_style IS NULL THEN RETURN NULL; END IF;
  -- 선언은 첫 ':' 에서 이름·값으로 나누고 둘 다 CSS 공백 다섯 글자만 걷는다(앱 choice-background.ts 와 같은 식 —
  --   정규식 '.' 은 PostgreSQL 에선 줄바꿈을 잡고 JS 에선 못 잡아 값 안 줄바꿈에서 갈렸다, 코덱스 r58)
  FOREACH v_decl IN ARRAY string_to_array(v_style[1], ';') LOOP
    v_body := btrim(v_decl, E' \t\n\f\r');
    IF v_body = '' THEN CONTINUE; END IF;
    v_colon := position(':' IN v_body);
    IF v_colon = 0 THEN RETURN NULL; END IF;
    v_name := btrim(substr(v_body, 1, v_colon - 1), E' \t\n\f\r');
    IF v_name !~* '^[a-z-]+$' THEN RETURN NULL; END IF;
    IF lower(v_name) = 'background-color' THEN
      v_vals := v_vals || btrim(substr(v_body, v_colon + 1), E' \t\n\f\r');
    ELSIF v_decl ~* 'background' THEN RETURN NULL;
    END IF;
  END LOOP;
  IF cardinality(v_vals) <> 1 THEN RETURN NULL; END IF;
  IF v_vals[1] ~* '^#[0-9a-f]{3}$' THEN
    v_rgb := ARRAY[(('x' || lpad(substr(v_vals[1], 2, 1), 8, '0'))::bit(32)::int * 17)::text,
                   (('x' || lpad(substr(v_vals[1], 3, 1), 8, '0'))::bit(32)::int * 17)::text,
                   (('x' || lpad(substr(v_vals[1], 4, 1), 8, '0'))::bit(32)::int * 17)::text];
  ELSIF v_vals[1] ~* '^#[0-9a-f]{6}$' THEN
    v_rgb := ARRAY[('x' || lpad(substr(v_vals[1], 2, 2), 8, '0'))::bit(32)::int::text,
                   ('x' || lpad(substr(v_vals[1], 4, 2), 8, '0'))::bit(32)::int::text,
                   ('x' || lpad(substr(v_vals[1], 6, 2), 8, '0'))::bit(32)::int::text];
  ELSE
    -- rgb 는 소문자만(대소문자 구분) — 정화기가 소문자 rgb( 만 남긴다(앱 choice-background.ts 와 같은 식, 코덱스 r56)
    v_rgb := regexp_match(v_vals[1],
      '^rgb\([ \t\n\f\r]*(\d{1,3})[ \t\n\f\r]*,[ \t\n\f\r]*(\d{1,3})[ \t\n\f\r]*,[ \t\n\f\r]*(\d{1,3})[ \t\n\f\r]*\)$');
  END IF;
  IF v_rgb IS NULL THEN RETURN NULL; END IF;
  IF greatest(v_rgb[1]::int, v_rgb[2]::int, v_rgb[3]::int) > 255 THEN RETURN NULL; END IF;
  IF least(v_rgb[1]::int, v_rgb[2]::int, v_rgb[3]::int) = 255 THEN RETURN NULL; END IF;
  -- 글자(#111)를 가리는 어두운 배경은 받지 않는다 — 정수 밝기 합(299·587·114)이 128,000 미만(앱과 같은 식, 코덱스 r62)
  RETURN CASE WHEN v_rgb[1]::int * 299 + v_rgb[2]::int * 587 + v_rgb[3]::int * 114 < 128000 THEN NULL ELSE 'bg' END;
END;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_bg_of(text) FROM PUBLIC, anon, authenticated, service_role;

-- 선지 다섯 자리가 모두 보이는 글자를 담았나(위 판정) — 빈 자리·그림만 있는 자리·공백 엔티티만 있는 자리는 빈 선지다.
--   그리고 선지에 그림 태그가 없어야 한다 — 인쇄기는 선지를 sanitizeInlineHTML(인라인 정화기 — figure 를 버린다)로 찍어
--   글자 + 그림 선지는 그림만 사라진 채 인쇄된다(앱 mini-mock/figure-gaps.ts 가 미리보기에서 같은 선지를 빈자리로 센다)
-- 선지를 견줄 글 — 인쇄된 두 선지가 같아 보이면 같은 글이 되게 한다(코덱스 r47·r48·r49). 글자마다 붙은 꾸밈(u·strong·em·s·code —
--   이름은 대소문자 무시, 겹친 차례·쪼갠 태그·빈 태그와 상관없이 집합으로 — `<U>가</U>` 와 `<u>가</u>`, `가<u></u>나` 와 `가나`
--   는 같다)과 함께 적고, 실제 줄바꿈 `<br>` 은 글이 아닌 표시 `{br}` 로 남긴다(표 선지는 `<br>` 에서 칸이 갈린다 — `가<br>나 다` 와
--   `가 나<br>다` 는 다르고, 엔티티로 적은 `&lt;br&gt;` 는 글자 그대로 찍혀 실제 줄바꿈과 다르다). 그 밖의 태그(span)는 걷고, 아는
--   엔티티(&nbsp; &lt; &gt; &quot; &#39; &apos; &amp; — 숫자 꼴 포함, &amp; 는 맨 나중)를 풀고, 안 보이는 글자(위
--   mini_mock_html_visible 의 목록 — 띄어쓰기 포함) 묶음은 한 칸으로 접고, 브라우저처럼 이어진 칸은 첫 칸만 남기고 줄 앞뒤 칸과
--   앞뒤 줄바꿈을 걷는다. 띄어쓰기를 아예 걷지 않는다 — 띄어쓰기 문항은 선지가 띄어쓰기만 다르다.
--   **견줄 수 없는 선지는 NULL**(코덱스 r50 — 견주는 규칙을 넓히는 대신 그 문항을 받지 않는다): 띄어쓰기로 안 접히는 안 보이는
--   글자(nbsp·폭 없는 글자 — 인쇄 간격이 글자와 따로 논다, 그래서 접는 글자는 HTML 띄어쓰기(탭·줄바꿈·폼 피드·CR·공백)뿐이다),
--   nbsp 를 포함해 아는 엔티티(&lt; &gt; &quot; &#39; &apos; &amp;) 밖의 &, 스스로 닫는 꾸밈 태그(`<u/>`), 꾸밈이 열린 채
--   `<br>` 을 넘는 선지(`<u>가<br>나</u>` — 표 선지는 `<br>` 에서 칸이 갈려 다음 칸의 꾸밈이 풀린다). 모르는 엔티티가 든 선지는
--   견줄 수 없어 받지 않는다(mini_mock_choices_filled — `&middot;` 와 `·` 를 다르게 보면 같은 선지 둘이 지나간다).
--   글 묶음은 `{꾸밈들}글`(글 속 `\` `{` 는 `\` 를 붙여 적는다), 줄바꿈은 `{br}`. 네모(code)는 요소마다 테두리를 그려 몇째
--   네모인지(`code:2`) 함께 적고, 겹친 네모·빈 네모는 견줄 수 없다. 묶음 글은 NFC 로 맞춘다(코덱스 r52).
--   앱 mini-mock/choice-key.ts choiceKey·hasUnknownEntity 와 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_choice_key(p_html TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_tok TEXT;
  v_mark TEXT[];
  v_text TEXT;
  v_marks TEXT;
  v_n INT := 0;
  v_runs TEXT[] := '{}';
  v_kinds TEXT[] := '{}';   -- 꾸밈 글(쉼표로 이은 이름들) 또는 NULL(줄바꿈)
  v_code INT := 0; v_em INT := 0; v_s INT := 0; v_strong INT := 0; v_u INT := 0;
  v_last_space BOOLEAN := true;
  v_out TEXT := '';
  v_code_box INT := 0;          -- 몇째 네모(code)인가 — 요소마다 테두리를 그린다(코덱스 r52)
  v_code_filled BOOLEAN := false;
  v_stack TEXT[] := '{}';       -- 열린 태그 이름들 — 여닫는 차례가 어긋나면 견줄 수 없다(코덱스 r53)
  v_bgs BOOLEAN[] := '{}';      -- 열린 태그마다 배경색이 있는가(v_stack 과 같은 차례, 코덱스 r55 — mini_mock_bg_of)
  v_bg TEXT;
  v_tag TEXT[];
BEGIN
  -- 견줄 수 없는 선지는 NULL(코덱스 r50) — 띄어쓰기로 안 접히는 안 보이는 글자, 아는 엔티티 밖의 & (nbsp 엔티티 포함)
  IF COALESCE(p_html, '') ~ E'[\u000b\u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]'
     OR COALESCE(p_html, '') ~ '&(?!(?:lt|gt|quot|apos|amp|#39);)' THEN
    RETURN NULL;
  END IF;
  FOR v_tok IN SELECT m[1] FROM regexp_matches(COALESCE(p_html, ''), '(<[^>]*>|[^<]+|<)', 'g') AS m LOOP
    -- br 로 시작하는 태그는 줄바꿈 문법(`<br>`·`<br/>`·`<br 속성…>`)만 — 닫는 `</br>`(브라우저는 줄바꿈으로 읽는다)·`<br한/>` 은
    --   견줄 수 없다(코덱스 r51 — 단어 경계 \y 는 앱 \b 와 한글 앞에서 갈렸다. 앱 KEY_BREAK_RE·KEY_BR_TAG_RE 와 같은 식)
    IF v_tok ~* '^</?br' AND v_tok !~* '^<br(?:[ \t\n\f\r][^>]*|/)?>$' THEN RETURN NULL; END IF;
    -- 스스로 닫는 줄바꿈 밖의 태그(`<u/>` — 브라우저는 여는 태그로 읽는다)
    IF v_tok !~* '^<br(?:[ \t\n\f\r][^>]*|/)?>$' AND left(v_tok, 1) = '<' AND right(v_tok, 2) = '/>' THEN RETURN NULL; END IF;
    -- 여닫는 차례가 어긋난 태그(`<span><code>가</span>나</code>`)는 브라우저가 고쳐 네모를 나눠 그린다 — 여는 태그는 올리고,
    --   닫는 태그는 맨 위와 같아야 내린다(짝 없는 닫는 태그도 견줄 수 없다, 코덱스 r53 — 앱 choice-key.ts nestOk 와 같은 식)
    IF v_tok !~* '^<br(?:[ \t\n\f\r][^>]*|/)?>$' THEN
      v_tag := regexp_match(v_tok, '^<(/?)([a-z][a-z0-9]*)', 'i');
      IF v_tag IS NOT NULL AND COALESCE(v_tag[1], '') = '' THEN
        v_stack := v_stack || lower(v_tag[2]);
        v_bg := exam.mini_mock_bg_of(v_tok);
        IF v_bg IS NULL THEN RETURN NULL; END IF;
        v_bgs := v_bgs || (v_bg = 'bg');
      ELSIF v_tag IS NOT NULL THEN
        IF cardinality(v_stack) = 0 OR v_stack[cardinality(v_stack)] <> lower(v_tag[2]) THEN RETURN NULL; END IF;
        v_stack := v_stack[1:cardinality(v_stack) - 1];
        v_bgs := v_bgs[1:cardinality(v_bgs) - 1];
      END IF;
    END IF;
    IF v_tok ~* '^<br(?:[ \t\n\f\r][^>]*|/)?>$' THEN
      -- 꾸밈이 열린 채 줄바꿈을 넘는 선지 — 표 선지는 거기서 칸이 갈려 꾸밈이 풀린다
      IF v_code + v_em + v_s + v_strong + v_u > 0 OR true = ANY(v_bgs) THEN RETURN NULL; END IF;
      -- 줄 끝 칸 걷기
      IF v_n > 0 AND v_kinds[v_n] IS NOT NULL AND right(v_runs[v_n], 1) = ' ' THEN
        v_runs[v_n] := left(v_runs[v_n], -1);
        IF v_runs[v_n] = '' THEN v_runs := v_runs[1:v_n - 1]; v_kinds := v_kinds[1:v_n - 1]; v_n := v_n - 1; END IF;
      END IF;
      IF v_n > 0 THEN v_n := v_n + 1; v_runs[v_n] := ''; v_kinds[v_n] := NULL; END IF;
      v_last_space := true;
      CONTINUE;
    END IF;
    v_mark := regexp_match(v_tok, '^<(/?)(u|strong|em|s|code)(?:[ \t\n\f\r][^>]*)?>$', 'i');
    IF v_mark IS NOT NULL THEN
      CASE lower(v_mark[2])
        WHEN 'code' THEN
          -- 겹친 네모(테두리 둘)와 빈 네모(글 없이 테두리만)는 견줄 수 없다(코덱스 r52)
          IF COALESCE(v_mark[1], '') = '' AND v_code > 0 THEN RETURN NULL; END IF;
          IF COALESCE(v_mark[1], '') = '' THEN v_code_box := v_code_box + 1; v_code_filled := false; END IF;
          IF v_mark[1] = '/' AND v_code = 1 AND NOT v_code_filled THEN RETURN NULL; END IF;
          v_code := CASE WHEN v_mark[1] = '/' THEN greatest(v_code - 1, 0) ELSE v_code + 1 END;
        WHEN 'em' THEN v_em := CASE WHEN v_mark[1] = '/' THEN greatest(v_em - 1, 0) ELSE v_em + 1 END;
        WHEN 's' THEN v_s := CASE WHEN v_mark[1] = '/' THEN greatest(v_s - 1, 0) ELSE v_s + 1 END;
        WHEN 'strong' THEN v_strong := CASE WHEN v_mark[1] = '/' THEN greatest(v_strong - 1, 0) ELSE v_strong + 1 END;
        ELSE v_u := CASE WHEN v_mark[1] = '/' THEN greatest(v_u - 1, 0) ELSE v_u + 1 END;
      END CASE;
      CONTINUE;
    END IF;
    IF length(v_tok) > 1 AND left(v_tok, 1) = '<' THEN CONTINUE; END IF;
    v_text := regexp_replace(
                replace(replace(replace(replace(replace(replace(
                  v_tok,
                  '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&#39;', ''''), '&apos;', ''''), '&amp;', '&'),
                E'[\t\n\f\r ]+', ' ', 'g');
    IF v_last_space AND left(v_text, 1) = ' ' THEN v_text := substr(v_text, 2); END IF;
    IF v_text = '' THEN CONTINUE; END IF;
    v_last_space := right(v_text, 1) = ' ';
    -- 띄어쓰기뿐인 네모는 줄 끝 칸 걷기에 사라진다 — 보이는 글자가 있어야 채운 네모다(코덱스 r53)
    IF v_code > 0 AND v_text ~ '[^ ]' THEN v_code_filled := true; END IF;
    v_marks := concat_ws(',', CASE WHEN v_code > 0 THEN 'code:' || v_code_box END, CASE WHEN v_em > 0 THEN 'em' END,
                         CASE WHEN v_s > 0 THEN 's' END, CASE WHEN v_strong > 0 THEN 'strong' END,
                         CASE WHEN v_u > 0 THEN 'u' END, CASE WHEN true = ANY(v_bgs) THEN 'bg' END);
    IF v_n > 0 AND v_kinds[v_n] IS NOT DISTINCT FROM v_marks AND v_kinds[v_n] IS NOT NULL THEN
      v_runs[v_n] := v_runs[v_n] || v_text;
    ELSE
      v_n := v_n + 1; v_runs[v_n] := v_text; v_kinds[v_n] := v_marks;
    END IF;
  END LOOP;
  -- 끝까지 열린 태그(`가<code> `)는 닫는 태그의 빈 네모 검사를 건너뛴다 — 견줄 수 없다(코덱스 r54, 앱 choiceKey 와 같은 식)
  IF cardinality(v_stack) > 0 THEN RETURN NULL; END IF;
  -- 끝 칸·끝 줄바꿈 걷기
  IF v_n > 0 AND v_kinds[v_n] IS NOT NULL AND right(v_runs[v_n], 1) = ' ' THEN
    v_runs[v_n] := left(v_runs[v_n], -1);
    IF v_runs[v_n] = '' THEN v_n := v_n - 1; END IF;
  END IF;
  WHILE v_n > 0 AND v_kinds[v_n] IS NULL LOOP v_n := v_n - 1; END LOOP;
  FOR i IN 1 .. v_n LOOP
    v_out := v_out || CASE WHEN v_kinds[i] IS NULL THEN '{br}'
                           -- 조합형·완성형으로 적은 같은 글자는 같게 찍힌다 — 묶음마다 NFC 로 맞춘다(코덱스 r52)
                           ELSE '{' || v_kinds[i] || '}' || replace(replace(normalize(v_runs[i], NFC), '\', '\\'), '{', '\{') END;
  END LOOP;
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_choice_key(text) FROM PUBLIC, anon, authenticated, service_role;

-- 짝 선지(㉮ ㉯ 표) 줄의 견줄 글 — 인쇄기(paired-choices.ts ROW)는 `<u>㉮</u>` 로 시작하고 `<br><u>㉯</u>` 가 있는 선지를 두 칸으로
--   가르고 표지와 그 뒤 띄어쓰기를 뗀다(`<u>㉮</u> 가<br><u>㉯</u> 나` 와 `<u>㉮</u>가<br><u>㉯</u>나` 는 같은 줄로 찍힌다, 코덱스 r51).
--   두 칸을 따로 견줄 글로 만들어 잇는다. 짝 선지 꼴이 아니면 NULL, 칸 가름이 둘이 아니거나 칸을 견줄 수 없으면 '' (견줄 수 없음).
--   띄어쓰기는 HTML 띄어쓰기만 — 그 밖의 공백 글자는 mini_mock_choice_key 가 이미 받지 않는다. 앱 choice-key.ts rowKey 와 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_row_key(p_html TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT CASE
           WHEN NOT (COALESCE(p_html, '') ~* '^<u>㉮</u>'
                     AND COALESCE(p_html, '') ~* '<br[ \t\n\f\r]*/?[ \t\n\f\r]*>[ \t\n\f\r]*<u>㉯</u>') THEN NULL
           WHEN cardinality(c.cells) <> 2 THEN ''
           ELSE COALESCE(exam.mini_mock_choice_key(c.cells[1]) || '{cell}' || exam.mini_mock_choice_key(c.cells[2]), '')
         END
    FROM (SELECT regexp_split_to_array(regexp_replace(COALESCE(p_html, ''), '^<u>㉮</u>', '', 'i'),
                   '<br[ \t\n\f\r]*/?[ \t\n\f\r]*>[ \t\n\f\r]*<u>㉯</u>', 'i') AS cells) c;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_row_key(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION exam.mini_mock_choices_filled(p_choices JSONB)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT jsonb_typeof(p_choices) = 'array'
     AND NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(p_choices) e
        WHERE jsonb_typeof(e) <> 'string' OR NOT exam.mini_mock_html_visible(e #>> '{}')
           OR (e #>> '{}') ~* '<figure\y' OR NOT exam.mini_mock_inline_plain(e #>> '{}')
           OR NOT exam.mini_mock_cells_filled(e #>> '{}')
           -- 기호만 있는 선지(①~⑤) — 내용이 발문 표에 있다는 뜻인데 표 칸이 비었는지 가릴 수 없어 받지 않는다(코덱스 16R)
           --   (①~⑤ 를 걷으면 보이는 글자가 없다 — 엔티티·폭 없는 글자도 보이지 않는 것으로 보는 위 판정을 그대로 쓴다)
           OR NOT exam.mini_mock_html_visible(regexp_replace(e #>> '{}', '[①②③④⑤]', '', 'g'))
           -- 모르는 엔티티(또는 엔티티가 아닌 &)가 든 선지 — 견줄 글을 만들 수 없어 받지 않는다(코덱스 r48, mini_mock_choice_key)
           OR (e #>> '{}') ~ '&(?!(?:nbsp|lt|gt|quot|apos|amp|#160|#x[aA]0|#39);)')
     -- 다섯 선지가 저마다 제 번호(①~⑤)로 시작하면 받지 않는다 — 원본 번호가 글에 남은 것이라 인쇄하면 번호가 두 번 찍히고, 번호만
     --   다른 같은 글 둘이 겹침 판정을 지나간다(코덱스 r133). 앱 choice-key.ts hasNumberedChoices 와 같은 식
     AND NOT (SELECT count(*) = 5 AND bool_and(left(exam.mini_mock_bare_text(c.t), 1) = substr('①②③④⑤', c.ord::int, 1))
                FROM jsonb_array_elements_text(p_choices) WITH ORDINALITY AS c(t, ord))
     -- 같은 글로 찍히는 선지가 둘이면 받지 않는다 — 정답과 같은 오답 선지가 있으면 맞게 고른 학생이 틀린 것으로 채점된다(코덱스 r47)
     --   견줄 수 없는 선지(키가 NULL)가 있어도 받지 않는다(코덱스 r50)
     AND (SELECT count(DISTINCT k.key) = count(*) AND bool_and(k.key IS NOT NULL)
            FROM (SELECT exam.mini_mock_choice_key(e #>> '{}') AS key FROM jsonb_array_elements(p_choices) e) k)
     -- 다섯 선지가 다 짝 선지 꼴이면 표로 찍힐 수 있다 — 발문 머리글과 상관없이 칸끼리도 견준다(더 엄하게만 본다, 코덱스 r51)
     AND (SELECT NOT bool_and(r.key IS NOT NULL)
                 OR (count(DISTINCT r.key) = count(*) AND NOT bool_or(r.key = ''))
            FROM (SELECT exam.mini_mock_row_key(e #>> '{}') AS key FROM jsonb_array_elements(p_choices) e) r);
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_choices_filled(jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- 그림이 다 있나 — 그림 경로에 빈 자리가 없고, 경로마다 문제 은행 버킷(exam-problem-bank, 앱 storage-paths.ts)에 파일이
--   실제로 있고(경로만 남고 파일이 사라진 지문을 자동 확정하지 않게 — 없으면 그 묶음이 후보에서 빠져 확정 때 stale 이 되고
--   그 자리만 바꿔 뽑는다), HTML 의 그림 자리표시자마다 n 번째 경로가 있어야 한다. 자리표시자는 **표준 꼴 한 가지**만 읽는다 —
--   여는 태그 전체가 `<figure` + 큰따옴표 속성들(값에 " < > 없음) 중 data-figure="n" 이 꼭 하나 + `>` 인 것. 그 밖의 `<figure`
--   (따옴표 없는 값 `data-figure=1/` — 브라우저는 '1/' 로 읽고 정화기가 버린다, 작은따옴표·엔티티 값, 속성값 속 `>`, 겹친
--   data-figure, `/>`, `<figure/…`)는 원본 글자와 브라우저가 다르게 읽을 수 있어 통째로 받지 않는다(후보에서 빠진다).
--   앱 mini-mock/figure-gaps.ts 와 같은 식. 빈 경로를 자리표시자가 부르면 인쇄물에 '그림 없음' 이 찍힌다
-- 표준 꼴 자리표시자의 번호들(위 판정의 '표준 꼴')
CREATE OR REPLACE FUNCTION exam.mini_mock_figure_numbers(p_html TEXT)
RETURNS SETOF INT LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT m[1]::int
    FROM regexp_matches(COALESCE(p_html, ''),
           '<figure(?:[ \t\n\f\r]+(?!data-figure\y)[a-z][a-z0-9-]*="[^"<>&]*")*[ \t\n\f\r]+data-figure="([1-9])"(?:[ \t\n\f\r]+(?!data-figure\y)[a-z][a-z0-9-]*="[^"<>&]*")*[ \t\n\f\r]*>', 'gi') m;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_figure_numbers(text) FROM PUBLIC, anon, authenticated, service_role;

-- 개발 중 판의 동결 보조 함수(그림 자리·태그 뼈대) — 확정한 문제지는 이제 스냅샷을 통째로 굳혀 쓰지 않는다(코덱스 26R)
DROP FUNCTION IF EXISTS exam.mini_mock_layout_marks(text);
DROP FUNCTION IF EXISTS exam.mini_mock_tag_skeleton(text);
-- 첫 판의 이름(운영 미적용이라 남은 것이 없어야 하지만, 개발 중 돌려 본 DB 를 위해 지운다)
DROP FUNCTION IF EXISTS exam.mini_mock_figure_marks(text);

-- 발문·지문 HTML 이 단순한 꼴인가 — 단순한 태그(이름 + 값이 큰따옴표이고 그 안에 " < > 가 없는 속성들)를 다 지운 나머지에
--   < > 가 없고, 원문 글 요소(script·textarea·template …)·HTML 이 아닌 요소(svg·math)가 없어야 한다. 주석 속 그림 태그
--   (`<!-- <figure …> -->` — 인쇄 정화기는 지우는데 지문 끝 그림 붙이기는 원본 글자를 보고 '이미 놓였다' 로 읽는다)·작은따옴표·
--   따옴표 없는 값·속성값 속 태그처럼 원본 글자와 브라우저가 갈릴 수 있는 꼴을 통째로 받지 않는다. 태그 이름도 모두 문항 정화기
--   허용 목록(src/lib/sanitize-problem.ts PROBLEM_ALLOWED_TAGS) 안이어야 한다 — `<audio><figure …></audio>` 는 정화기가 안의
--   그림째 버린다. ⚠️ 그림이 없어도 본다 — `<script>지문</script>` 은 보이는 글 판정(mini_mock_html_visible)이 태그만 벗겨
--   안의 글을 세는데 정화기는 안의 글째 버려, 인쇄하면 발문·지문이 빈다(코덱스 13R). 이 판정을 지나면 남은 태그는 모두
--   정화기가 남기는 단순한 태그라 보이는 글 판정이 인쇄와 같다.
--   앱 mini-mock/figure-gaps.ts isPlainMarkup 과 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_markup_plain(p_html TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT regexp_replace(COALESCE(p_html, ''),
           '<\/?[a-z][a-z0-9]*(?:[ \t\n\f\r]+[a-z][a-z0-9-]*(?:="[^"<>&]*")?)*[ \t\n\f\r]*\/?>', '', 'gi') !~ '[<>]'
     AND COALESCE(p_html, '') !~* '<(?:script|style|template|textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext|svg|math|object|select|option)\y'
     AND NOT EXISTS (SELECT 1 FROM regexp_matches(COALESCE(p_html, ''), '<\/?([a-z][a-z0-9]*)', 'gi') m
                      WHERE lower(m[1]) <> ALL (ARRAY['h3', 'h4', 'p', 'br', 'hr', 'strong', 'em', 'u', 's', 'code',
                        'ul', 'ol', 'li', 'blockquote', 'figure', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span']));
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_markup_plain(text) FROM PUBLIC, anon, authenticated, service_role;

-- 빈 그림 경로 판정 — 앱(figure-gaps.ts)·학원 시스템(miniMockFigureCheck.ts)의 `.trim()` 과 같은 공백 집합.
--   btrim 은 띄어쓰기만 걷어 탭·줄바꿈만 든 경로가 '있음' 으로 남았다(코덱스 r33). [:space:] 는 로캘마다 달라
--   (U+0085 등) 글자를 직접 적는다
CREATE OR REPLACE FUNCTION exam.mini_mock_blank_path(p_path TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT COALESCE(p_path, '') !~ '[^ \t\n\v\f\r   -     　﻿]';
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_blank_path(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION exam.mini_mock_figures_ok(p_html TEXT, p_paths TEXT[])
RETURNS BOOLEAN LANGUAGE sql STABLE
SET search_path = exam, pg_temp
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p_paths, '{}')) f(path)
                      WHERE exam.mini_mock_blank_path(f.path)
                         -- 학교 프린트 경로는 선생님이 지울 수 있다(아래 ⑧ 정책 밖) — 확정 문제지의 그림이 커밋 뒤 사라지지 않게
                         --   정책이 지키는 경로만 받는다(코덱스 28R). 정책식과 같은 LIKE
                         OR f.path LIKE 'print-scans/%'
                         -- 그림 파일이어야 한다 — 버킷은 PDF 도 받아(sql/115) 그림 자리에 PDF 경로가 있으면 인쇄할 수 없다(코덱스 29R)
                         OR NOT EXISTS (SELECT 1 FROM storage.objects o
                                         WHERE o.bucket_id = 'exam-problem-bank' AND o.name = f.path
                                           AND lower(COALESCE(o.metadata ->> 'mimetype', '')) LIKE 'image/%'))
     AND (SELECT count(*) FROM regexp_matches(COALESCE(p_html, ''), '<figure\y', 'gi'))
       = (SELECT count(*) FROM exam.mini_mock_figure_numbers(p_html))
     -- 'data-figure' 글자도 표준 꼴 자리표시자 수만큼만 — 속성값 속(`title="data-figure=2"`)이나 다른 태그에 있으면 지문 끝에
     --   붙일 그림을 세는 옛 파서(passage-blocks·figure-placeholders)가 원본 글자에서 그 번호를 읽어 그림이 겹치고 빠진다(코덱스 13R)
     AND (SELECT count(*) FROM regexp_matches(COALESCE(p_html, ''), 'data-figure', 'gi'))
       = (SELECT count(*) FROM exam.mini_mock_figure_numbers(p_html))
     AND NOT EXISTS (SELECT 1 FROM exam.mini_mock_figure_numbers(p_html) n(no)
                      WHERE n.no > cardinality(COALESCE(p_paths, '{}')))
     -- 같은 번호가 두 번 놓이면(편집기에서 그림 칩을 복사) 한 그림이 두 자리에 찍히고 다른 그림은 본문 끝으로 밀린다(코덱스 r111)
     AND NOT EXISTS (SELECT 1 FROM exam.mini_mock_figure_numbers(p_html) n(no) GROUP BY n.no HAVING count(*) > 1)
     AND exam.mini_mock_markup_plain(p_html);
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_figures_ok(text, text[]) FROM PUBLIC, anon, authenticated, service_role;

-- 문항이 인쇄하는 HTML(발문 + 선지) — 그림 자리표시자를 찾는 데 쓴다
CREATE OR REPLACE FUNCTION exam.mini_mock_problem_html(p_stem TEXT, p_choices JSONB)
RETURNS TEXT LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT COALESCE(p_stem, '') || ' ' || COALESCE(
    (SELECT string_agg(e #>> '{}', ' ') FROM jsonb_array_elements(
       CASE WHEN jsonb_typeof(p_choices) = 'array' THEN p_choices ELSE '[]'::jsonb END) e), '');
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_problem_html(text, jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- 칸에 내용이 있는가 — 제 열의 이름(표지)과 그 괄호·쌍점을 떼고도 글이 남아야 한다(`㉮ 설명 — ㉯`·`가<br>[B]:` 의 뒤 칸은 빈 칸, 코덱스 r114).
--   앱 mini-mock/choice-table.ts cellHasText 와 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_cell_has_text(p_cell TEXT, p_name TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT CASE WHEN p_name <> '' AND starts_with(x.t, p_name)
              THEN regexp_replace(substr(x.t, length(p_name) + 1), '^[\])）］:：.]+', '') ELSE x.t END <> ''
    FROM (SELECT regexp_replace(exam.mini_mock_bare_text(p_cell), '^[[(（［]+', '') AS t) x;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_cell_has_text(text, text) FROM PUBLIC, anon, authenticated, service_role;

-- 나뉜 칸이 열 수와 꼭 같고 모두 찼는가 — 줄바꿈 칸과 줄표 칸이 함께 쓴다. 앱 mini-mock/choice-table.ts cellsFilled 와 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_split_cells_ok(p_cells TEXT[], p_names TEXT[])
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT cardinality(p_cells) = cardinality(p_names)
     AND (SELECT bool_and(exam.mini_mock_cell_has_text(u.cell, u.name)) FROM unnest(p_cells, p_names) AS u(cell, name));
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_split_cells_ok(text[], text[]) FROM PUBLIC, anon, authenticated, service_role;

-- 글이 열 기호를 부르는가 — A~D 는 영문 낱말 속 글자(`ABO식`)가 아니라 홀로 선 글자여야 한다(`[A]`·`A는`, 코덱스 r115).
--   앱 mini-mock/choice-table.ts mentions 와 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_mentions(p_text TEXT, p_mark TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT CASE WHEN p_mark ~ '[A-D]' THEN p_text ~ ('(?:^|[^A-Za-z0-9_])' || p_mark || '(?:$|[^A-Za-z0-9_])')
              ELSE position(p_mark IN p_text) > 0 END;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_mentions(text, text) FROM PUBLIC, anon, authenticated, service_role;

-- 표 선지의 칸이 열 머리글과 맞는가 — 머리글 표면 선지마다 줄바꿈이나 ` — ` 로, 머리글 문단(mini_mock_stem_body 가 보는 것)이면 `<br>` 로 나뉜
--   선지가 하나라도 있을 때 다섯 모두 줄바꿈으로 열 수만큼 나뉘고 칸마다 내용이 있어야 한다. 한 선지에 칸이 통째로 빠지면 인쇄기가 표를
--   포기하고 빠진 채 줄 선지로 찍는다(코덱스 r113). 문단 머리글에 나뉜 선지가 없으면 칸을 ` — ` 로 이었거나 줄글이 머리글
--   기호를 불러야 한다(은행의 실제 8문항이 모두 그렇다) — 아니면 다섯 선지에서 같은 열이 빠진 것이다. 질문 분석·답변 전략 머리글은 앞에 '구간' 열이 하나 더 있다. ㉮ ㉯ 는 칸마다 표지까지 짝 선지 꼴이어야 한다.
--   앱 mini-mock/choice-table.ts choiceCellsMatchHeader 와 같은 식
CREATE OR REPLACE FUNCTION exam.mini_mock_choice_cells_ok(p_stem TEXT, p_choices JSONB)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  WITH k AS (
    SELECT exam.mini_mock_header_names(p_stem) AS tnames,
           exam.mini_mock_header_marks(exam.mini_mock_trim_stem(p_stem)) AS tok
  ), h AS (
    SELECT k.tok, cardinality(k.tnames) > 0 AS is_table,
           CASE WHEN cardinality(k.tnames) > 0 THEN k.tnames
                WHEN k.tok = '질문분석답변전략' THEN ARRAY['구간', '질문분석', '답변전략'] -- 열 이름만 남은 칸(`답변 전략:`)은 빈 칸이다(코덱스 r158)
                ELSE regexp_split_to_array(k.tok, '') END AS names FROM k
  ), c AS (
    SELECT x.html, x.txt, x.html ~* '<br[^>]*>' AS broken,
           exam.mini_mock_split_cells_ok(regexp_split_to_array(x.html, '<br[^>]*>', 'i'), h.names) AS br_ok,
           exam.mini_mock_split_cells_ok(regexp_split_to_array(x.txt, '[—–]'), h.names) AS dash_ok
      FROM h, (SELECT e #>> '{}' AS html, regexp_replace(e #>> '{}', '<[^>]*>', '', 'g') AS txt
                 FROM jsonb_array_elements(p_choices) e) x
  )
  SELECT CASE
           WHEN h.is_table THEN (SELECT bool_and(c.br_ok OR c.dash_ok) FROM c) -- 칸 안에서 줄을 바꾼 줄표 선지가 실제로 있다(`가 — 나<br>또는<br>다 — 라`)
           WHEN h.tok IS NULL THEN true
           WHEN (SELECT bool_or(c.broken) FROM c)
             THEN (SELECT bool_and(c.br_ok AND (h.tok <> '㉮㉯' OR c.html ~* '^<u>㉮</u>.*<br[^>]*>\s*<u>㉯</u>')) FROM c)
           WHEN (SELECT bool_and(c.dash_ok) FROM c) THEN true
           -- 줄글 — 줄표로 나뉜 선지가 하나도 없고, 태그를 걷은 글(속성값의 `#ABC` 는 글이 아니다)이 기호를 부른다
           ELSE h.tok <> '질문분석답변전략'
            AND (SELECT bool_and(c.txt !~ '[—–]' AND EXISTS (SELECT 1 FROM unnest(h.names) AS n(mark) WHERE exam.mini_mock_mentions(c.txt, n.mark))) FROM c)
            AND NOT EXISTS (SELECT 1 FROM unnest(h.names) AS n(mark)
                             WHERE NOT EXISTS (SELECT 1 FROM c WHERE exam.mini_mock_mentions(c.txt, n.mark)))
         END FROM h;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_choice_cells_ok(text, jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- 번호를 찾을 글 — 덩이 태그(문단·줄바꿈·칸·상자…)는 p_break 로, 나머지 태그는 걷고, 이름 참조는 띄어쓰기로, 안 보이는 글자·띄어쓰기는
--   걷고 NFC 로 모은다. p_break 가 '' 이면 문단을 이어 붙인 글, chr(2) 면 문단 첫머리를 알 수 있는 글. p_space 를 주면 눈에 보이는 띄어쓰기는
--   걷지 않고 그 글자 하나로 남긴다(`17. 2문단` 과 `17.2배` 를 가르게, 코덱스 r87)
-- 인자 둘 판이 남으면 기본값 있는 이 판과 겹쳐 두 인자 호출이 모호해진다(코덱스 r89) — 지우고, 부를 때도 늘 세 인자를 준다
DROP FUNCTION IF EXISTS exam.mini_mock_cite_text(text, text);
CREATE OR REPLACE FUNCTION exam.mini_mock_cite_text(p_html TEXT, p_break TEXT, p_space TEXT DEFAULT '')
RETURNS TEXT LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT normalize(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(COALESCE(p_html, ''),
           '</?(?:p|h[1-6]|br|hr|ul|ol|li|blockquote|figure|table|thead|tbody|tr|th|td|div)\y[^>]*>', p_break, 'gi'),
           '<[^>]*>', '', 'g'), '&[a-zA-Z0-9]+;', ' ', 'g'),
           E'[\t\n\u000b\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+', p_space, 'g'),
           E'[\t\n\u000b\f\r \u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0]',
           '', 'g'), NFC);
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_cite_text(text, text, text) FROM PUBLIC, anon, authenticated, service_role;

-- 원래 문항 번호를 글로 부르는가 — `17번과 18번 물음에 답하시오`·`[17~20]` 같은 글은 학년판이 1..N 으로 번호를 다시 매겨도
--   스냅샷 글자 그대로 찍혀 다른 번호를 가리킨다(코덱스 r69). 번호를 글자 속에서 고쳐 쓰지 않고 그런 묶음을 후보에서 뺀다
--   (안전한 쪽 — `3번째`·`1번 국도` 처럼 번호가 아닌 글도 함께 빠지지만 후보 몇 개를 잃을 뿐이다).
--   태그를 걷고 정화기가 쓰는 이름 참조(&nbsp; &amp; &lt; &gt; &quot; &apos;)는 띄어쓰기로 본다. 숫자 참조(`&#49;` — 인쇄하면 숫자일
--   수 있다, 코덱스 r70)나 그 밖의 이름 참조(`&ndash;`·`&lsqb;` — 인쇄하면 범위 줄표·괄호일 수 있다, 코덱스 r71)가 하나라도 있으면
--   풀지 않고 부르는 것으로 친다(정화기는 그런 참조를 쓰지 않아 잃는 후보는 사실상 없다). 세미콜론 없는 참조(`17&nbsp번` — 브라우저는
--   띄어쓰기로 찍는다, 코덱스 r72)·대문자 참조도 같다 — `&` 바로 뒤가 영문·숫자·`#` 인데 허용한 여섯(소문자 + 세미콜론)이 아니면 친다.
--   번호를 찾기 전에 안 보이는 글자(띄어쓰기·폭 없는 글자 — mini_mock_html_visible 과 같은 목록)를 모두 걷는다 — `17​번`(U+200B)도
--   화면에는 `17번` 이다(코덱스 r73). 걷은 뒤 NFC 로 모은다 — 분해형 `번`(ᄇ+ᅥ+ᆫ)도 화면에는 `번` 이다. 범위 구분자는 앱
--   trim-mentions.ts RANGE_SEP 와 같은 무리(물결 〜 포함·줄표 ‐~―·빼기표 −·'에서·부터')다(코덱스 r74).
--   숫자(반각·전각) 뒤 띄어쓰기를 건너 '번', `제17문항`, 또는 대괄호(반각·전각 ［］·〔〕) 번호 범위 — 범위 전체를 한 괄호로
--   싼 `[17~20]` 도, 양 끝을 따로 싼 `[17]~[20]` 도(코덱스 r75). `문항 17`(문항이 앞), 괄호 없는 번호 범위 머리 — `17–19.`·`(17~19)`,
--   뒤에 `다음` 이 오는 `17~19 다음 글을` — 도 부르는 것으로 친다(코덱스 r76). 범위 머리는 **자리와 상관없이** 본다 — 태그를 걷으면
--   `<p>안내문</p><p>17–19. 글을</p>` 이 `안내문17–19.글을` 이 되어 글 첫머리 조건으로는 놓쳤다(코덱스 r77). `1990–1995.` 같은 글도
--   함께 빠지지만 위와 같이 안전한 쪽이다. 범위 뒤 마침표에는 앱 머리 안내문 판정이 문장 끝으로 보는 `。`·`｡` 도 든다(코덱스 r78).
--   번호 하나만 대괄호로 싼 `[17] 다음 글을 읽고` 도 부르는 것으로 친다 — 앱은 그 번호를 머리 안내문 번호로 보지만 구역 이름 없는
--   안내문은 인쇄에 남아 1번부터 다시 매긴 확정본에 `[17]` 이 찍힌다(코덱스 r79). `[1]` 주석이 든 글도 빠지지만 안전한 쪽이다.
--   `문제 17의 답`·`제17문제` 처럼 '문제' 로 부르는 것도 '문항' 과 같이 본다(코덱스 r80). 그 뒤 번호를 괄호로 싼 `문제 (17)`·`문항［17］` 도(코덱스 r81).
--   번호 하나를 소괄호로 싸거나 마침표를 찍고 바로 지시어(다음·물음·아래·윗글·위의)가 오는 `(17) 다음 글을`·`17. 다음 글을` 도(코덱스 r82).
--   번호가 남은 줄 첫머리(`17. 글을 읽고 …`)는 여기서 낱말로 어림하지 않고 아래 mini_mock_line_number 가 그 묶음의 실제 번호로 본다.
--   띄어쓰기는 위에서 걷었다
CREATE OR REPLACE FUNCTION exam.mini_mock_cites_number(p_html TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT COALESCE(p_html, '') ~ '&(?!(nbsp|amp|lt|gt|quot|apos);)[a-zA-Z0-9#]'
      OR exam.mini_mock_cite_text(p_html, '', '')
         ~ ('[0-9０-９]+[[:space:]' || chr(160) || chr(12288) || ']*번'
            || '|제[[:space:]]*[0-9０-９]+[[:space:]]*(?:문항|문제)'
            || '|[[［〔][[:space:]]*[0-9０-９]+[[:space:]]*[]］〕]'
            || '|[[［〔][[:space:]]*[0-9０-９]+[[:space:]]*(?:[]］〕][[:space:]]*)?(?:[~∼〜～－‐‑‒–—―−-]|에서부터|부터|에서)'
            || '[[:space:]]*(?:[[［〔][[:space:]]*)?[0-9０-９]+[[:space:]]*[]］〕]'
            || '|(?:문항|문제)[[(（［〔]?[0-9０-９]'
            || '|[(（]?[0-9０-９]+[)）.．。｡](?:다음|물음|아래|윗글|위의)'
            || '|[0-9０-９]+(?:[~∼〜～－‐‑‒–—―−-]|에서부터|부터|에서)[0-9０-９]+(?:[)）.．:：。｡]|다음)');
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_cites_number(text) FROM PUBLIC, anon, authenticated, service_role;

-- 줄(문단·`<br>`) 첫머리에 **그 묶음의 원래 문항 번호**가 남았는가 — `17. 글을 읽고 …`(코덱스 r83)·`17: …`(r84)·`17.<br>글을 …`(r85)·
--   `17. ㉠에 대한 설명으로 적절한 것은?`(r86). 확정본은 1번부터 다시 매기므로 새 번호와 원래 번호가 함께 찍힌다.
--   번호 앞의 기호(`※ 17`·`<17>`)는 건너뛴다. 번호 뒤가 줄 끝·기호면 친다 — 다만 기호 뒤에 숫자가 이어지면(`3.5배`·`6·25`·`3~5세`) 번호가 아니다.
--   띄어쓰기는 남겨 본다 — `17. 2문단에 …` 은 번호다(코덱스 r87). 번호 뒤에 글이 바로(또는 띄어서) 오면 지시어일 때만 친다 — `3문단에서`·`13행`·`2연` 은 해설에 흔하다. 낱말로 어림하던 r86 까지의
--   갈래는 은행(고1 학평 지문 668개)에서 그런 글 때문에 멀쩡한 묶음을 열 넘게 뺐다(2026-12-16 실측)
CREATE OR REPLACE FUNCTION exam.mini_mock_line_number(p_html TEXT, p_numbers INT[])
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM unnest(p_numbers) AS n(no)
     WHERE translate(exam.mini_mock_cite_text(p_html, chr(2), chr(3)), '０１２３４５６７８９', '0123456789')
           ~ ('(?:^|' || chr(2) || ')[^0-9가-힣A-Za-z' || chr(2) || ']*' || n.no
              || chr(3) || '*(?:$|' || chr(2) || '|[^0-9가-힣A-Za-z%％' || chr(3) || '](?![0-9])|다음|글을|물음|아래|윗글|위의|보기|밑줄)'));
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_line_number(text, int[]) FROM PUBLIC, anon, authenticated, service_role;

-- 작품 구역 안의 〈보기〉·〈자료〉·〈조건〉 상자를 걷은 HTML — 원문이 빠지고 감상 상자만 남은 구역을 본문이 있다고 읽지 않게(코덱스 r128).
--   **이름 없는 상자는 남긴다** — 화작·매체 지문은 (가) 전체가 이름 없는 상자(단체 대화·학교 신문·방송 화면)인 것이 실제로 있다
--   (2026-12-16 운영 확인). 앱의 구역 빼기(trim-works.ts hasPrintableBody)는 그것까지 걷어 더 엄하지만, 거기서는 지문 전체를 찍을 뿐이다.
--   닫는 태그가 모자라면 그 뒤를 모두 걷는다(더 엄격한 쪽)
CREATE OR REPLACE FUNCTION exam.mini_mock_without_aux(p_html TEXT)
RETURNS TEXT LANGUAGE plpgsql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_tok   TEXT;
  v_out   TEXT := '';
  v_depth INT := 0;
BEGIN
  IF COALESCE(p_html, '') !~* '<blockquote[^>]*[ \t\n\f\r]data-box="[^"]*(?:보기|자료|조건)' THEN
    RETURN COALESCE(p_html, '');
  END IF;
  FOR v_tok IN SELECT m[1] FROM regexp_matches(p_html, '(</?blockquote[^>]*>|[^<]+|<)', 'gi') WITH ORDINALITY AS t(m, no) ORDER BY t.no LOOP
    IF v_depth > 0 THEN
      v_depth := v_depth + CASE WHEN v_tok ~* '^<blockquote' THEN 1 WHEN v_tok ~* '^</blockquote' THEN -1 ELSE 0 END;
    ELSIF v_tok ~* '^<blockquote'
          AND v_tok ~* '[ \t\n\f\r]data-box="[^"]*(?:보기|자료|조건)' THEN
      v_depth := 1;
    ELSE
      v_out := v_out || v_tok;
    END IF;
  END LOOP;
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_without_aux(text) FROM PUBLIC, anon, authenticated, service_role;

-- 본문 글자 수(내부) — 〈보기〉 갈래 상자와 태그·띄어쓰기를 걷고 센다. NFC 로 맞춰 분해형 한글을 세 배로 세지 않는다
CREATE OR REPLACE FUNCTION exam.mini_mock_body_length(p_html TEXT)
RETURNS INT LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT char_length(exam.mini_mock_bare_text(exam.mini_mock_without_aux(p_html)));
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_body_length(text) FROM PUBLIC, anon, authenticated, service_role;

-- 그림이 지문 본문을 대신하는가(내부) — 딸린 상자 밖에 자리표시자가 있는 그림만. 자리표시자가 없어 끝에 붙는 그림은 딸린 상자가
--   하나도 없을 때만 센다 — 〈보기〉의 그림 칩을 지우면 그 그림이 끝에 붙어 원래 어디 것인지 알 수 없다(코덱스 r146)
CREATE OR REPLACE FUNCTION exam.mini_mock_has_body_figure(p_html TEXT, p_paths TEXT[])
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM unnest(p_paths) WITH ORDINALITY AS f(path, no)
     WHERE NULLIF(btrim(f.path), '') IS NOT NULL
       AND (f.no IN (SELECT n FROM exam.mini_mock_figure_numbers(b.html) n)
            OR (b.html = COALESCE(p_html, '') AND f.no NOT IN (SELECT n FROM exam.mini_mock_figure_numbers(p_html) n))))
    FROM (SELECT exam.mini_mock_without_aux(p_html) AS html) b;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_has_body_figure(text, text[]) FROM PUBLIC, anon, authenticated, service_role;

-- 물음이 있는가(내부) — **상자와 표 밖의 글에 `…은?`·`…는?` 으로 끝나는 문단이 있어야 한다**(물음표 뒤에
--   글·닫는 기호가 남거나 앞에 안 닫힌 괄호·따옴표가 있으면 인용한 예문이다, 코덱스 r153~r157). 발문이 지워지고 〈보기〉·열 머리글·그림만 남은 문항은 무엇을
--   고르라는지 모른다. 남은 것의 모양을 하나씩 가리면 끝이 없어(코덱스 r146~r150) 있어야 할 것을 본다 — 후보 문항 1,275개가 모두
--   상자·표 밖에 이 꼴의 발문을 가진다(2026-12-17 실측). 잘못 걸려도 후보에서 빠질 뿐이다.
--   닫는 태그가 모자라면 그 뒤를 모두 걷고, 짝이 안 맞는 닫는 태그가 있으면 어디까지가 상자인지 몰라 거짓이다(코덱스 r151)
CREATE OR REPLACE FUNCTION exam.mini_mock_asks(p_stem TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_tok  TEXT;
  v_name TEXT;
  v_para TEXT;
  v_out  TEXT := '';
  v_open TEXT[] := '{}';
  -- 여는 기호와 그 자리의 닫는 기호(곧은 따옴표는 제 짝이 저 자신)
  c_openers CONSTANT TEXT := '＜‘“「『｢〈《≪«⟨【〔(（[［{"''';
  c_closers CONSTANT TEXT := '＞’”」』｣〉》≫»⟩】〕)）]］}"''';
BEGIN
  FOR v_tok IN SELECT m[1] FROM regexp_matches(COALESCE(p_stem, ''), '(</?(?:blockquote|table)(?![a-z0-9-])[^>]*>|[^<]+|<)', 'gi') WITH ORDINALITY AS t(m, no) ORDER BY t.no LOOP
    v_name := lower((regexp_match(v_tok, '^</?(blockquote|table)(?![a-z0-9-])', 'i'))[1]);
    IF v_name IS NULL THEN
      IF cardinality(v_open) = 0 THEN v_out := v_out || v_tok; END IF;
    ELSIF v_tok !~ '^</' THEN
      v_open := v_open || v_name;
    ELSIF cardinality(v_open) > 0 AND v_open[cardinality(v_open)] = v_name THEN
      v_open := v_open[1:cardinality(v_open) - 1];
    ELSE
      RETURN FALSE;
    END IF;
  END LOOP;
  -- 문단과 꾸밈 태그·그림뿐이어야 한다 — 목록·제목 속 물음은 예문이다(은행의 후보 문항이 모두 그렇다, 코덱스 r160)
  IF v_out ~* '</?(?!(?:p|br|strong|em|u|s|code|span|figure)(?![a-z0-9-]))[a-z]' THEN RETURN FALSE; END IF;
  -- 문단 첫머리는 chr(4), 끝은 chr(1), 여닫는 기호 엔티티는 그 기호로, 빈칸 말고 남은 엔티티는 chr(2)(모르는 글자) — bare_text 는 엔티티와 태그를 지운다
  v_out := translate(v_out, chr(1) || chr(2) || chr(3) || chr(4), '');
  v_out := regexp_replace(v_out, '&(?:amp|#38);', chr(3), 'gi'); -- 보이는 여느 글자다(코덱스 r157)
  v_out := regexp_replace(regexp_replace(v_out, '</p[ \t\n\f\r]*>', chr(1), 'gi'), '<p(?![a-z0-9-])[^>]*>', chr(4), 'gi');
  v_out := regexp_replace(regexp_replace(v_out, '&(?:lt|#60);', '＜', 'gi'), '&(?:gt|#62);', '＞', 'gi');
  v_out := regexp_replace(regexp_replace(v_out, '&(?:quot|#34);', '"', 'gi'), '&(?:apos|#39);', '''', 'gi');
  v_out := regexp_replace(regexp_replace(v_out, '&(?:ldquo|#8220);', '“', 'gi'), '&(?:rdquo|#8221);', '”', 'gi');
  v_out := regexp_replace(regexp_replace(v_out, '&(?:lsquo|#8216);', '‘', 'gi'), '&(?:rsquo|#8217);', '’', 'gi');
  v_out := exam.mini_mock_bare_text(regexp_replace(v_out, '&(?!(?:nbsp|ensp|emsp|thinsp|#160|#12288);)', chr(2), 'gi'));
  -- 문단마다 왼쪽부터 읽는다 — 여닫는 기호는 문단을 넘어 이어지고, 물음으로 끝난 문단에서 열린 것이 없어야 한다(아니면 물음이 인용
  --   안이다, 코덱스 r159). 닫는 기호는 맨 위와 짝일 때만 꺼내고 짝 없는 것은 건너뛴다(r157). 문단 끝이 없는 마지막 조각은 보지 않는다
  v_open := '{}';
  FOREACH v_para IN ARRAY trim_array(string_to_array(chr(1) || v_out, chr(1)), 1) LOOP
    IF position(chr(2) IN v_para) > 0 THEN RETURN FALSE; END IF;
    FOREACH v_tok IN ARRAY string_to_array(v_para, NULL) LOOP -- 글자 하나씩(빈 문단이면 돌지 않는다)
      IF cardinality(v_open) > 0 AND v_open[cardinality(v_open)] = v_tok THEN
        v_open := v_open[1:cardinality(v_open) - 1];
      ELSIF strpos(c_openers, v_tok) > 0 THEN
        v_open := v_open || substr(c_closers, strpos(c_openers, v_tok), 1);
      END IF;
    END LOOP;
    IF cardinality(v_open) = 0 AND v_para ~ (chr(4) || '[^' || chr(4) || ']*[은는][?？]$') THEN RETURN TRUE; END IF;
  END LOOP;
  RETURN FALSE;
END;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_asks(text) FROM PUBLIC, anon, authenticated, service_role;

-- 지문에 인쇄할 본문이 있는가(내부) — 원문이 지워지고 안내문(`다음 글을 읽고 물음에 답하시오.`)·출처 줄·〈보기〉만 남은 지문을 **길이로**
--   가린다. 남은 글의 모양을 하나씩 읽으면 끝이 없다(코덱스 r143~r145). 은행의 고1 학평 지문은 가장 짧은 시가 163자라 100자면
--   넉넉하고(2026-12-17 실측), 잘못 걸려도 후보에서 빠질 뿐이다. 그림이 본문인 지문은 mini_mock_has_body_figure 가 본다
CREATE OR REPLACE FUNCTION exam.mini_mock_passage_filled(p_html TEXT, p_paths TEXT[])
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT exam.mini_mock_body_length(p_html) >= 100 OR exam.mini_mock_has_body_figure(p_html, p_paths);
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_passage_filled(text, text[]) FROM PUBLIC, anon, authenticated, service_role;

-- 복합 지문의 작품 구역마다 인쇄할 본문이 있는가 — 문항이 묻는 (가) 상자가 비고 (나)에만 글이 있으면 지문 전체 판정은 통과하지만
--   학생이 풀 글이 없다. 인쇄의 구역 빼기(trim-works.ts)도 이때는 지문 전체로 물러설 뿐 빈 (가) 는 그대로다(코덱스 r39).
--   묻는 작품을 이름으로 맞추는 대신 **작품으로 등록된 구역을 모두** 본다 — 빈 구역이 하나라도 있으면 그 묶음을 뺀다(더 엄격한 쪽).
--   같은 표시의 상자가 여럿이면 모두, 안쪽 상자([A] 등)는 그 구역의 일부로 세되 〈보기〉 갈래는 걷고 본다(mini_mock_without_aux). 닫는 태그를 못 찾으면 뺀다.
--   작품 상자끼리 겹치거나 한 태그에 data-box 가 둘이면 뺀다(코덱스 r41).
--   본문 = 보이는 글(mini_mock_html_visible) 또는 경로가 있는 그림 자리표시자 — 앱 trim-works.ts hasPrintableBody 와 같은 갈래.
--   **작품으로 등록된** 구역의 글은 40자 이상이어야 한다 — 원문이 지워지고 출처 줄만 남은 구역을 길이로 가린다(평시조 한 수가
--   마흔 자 남짓, 은행의 가장 짧은 작품 구역은 55자. 코덱스 r143~r145). 등록 안 된 구역은 문법 예문처럼 열 자짜리도 있어 보이기만 하면 된다.
--   이 판정 앞에서 mini_mock_figures_ok 가 HTML 을 단순한 꼴(큰따옴표 속성만)로 묶어 둔다
CREATE OR REPLACE FUNCTION exam.mini_mock_work_boxes_ok(p_html TEXT, p_works JSONB, p_paths TEXT[])
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_label TEXT;
  v_rest  TEXT;
  v_open  TEXT;
  v_after TEXT;
  v_inner TEXT;
  v_depth INT;
  v_off   INT;
  i_open  INT;
  i_close INT;
  v_found INT;
  v_registered BOOLEAN;
BEGIN
  IF jsonb_typeof(p_works) IS DISTINCT FROM 'array' THEN
    RETURN TRUE;
  END IF;
  -- 한 태그에 data-box 가 둘이면 어느 표시의 상자인지 갈린다 — 뺀다(코덱스 r41).
  --   값 없는 data-box 가 먼저 와도 브라우저는 첫 값(빈 값)을 쓴다 — 표준 값(="…")이 아닌 data-box 도 뺀다(코덱스 r43)
  IF COALESCE(p_html, '') ~* '<blockquote[^>]*[ \t\n\f\r]data-box(?![a-z0-9_-]|="[^"<>&]*")'
     OR COALESCE(p_html, '') ~* '<blockquote[^>]*[ \t\n\f\r]data-box(?![a-z0-9_-])[^>]*[ \t\n\f\r]data-box(?![a-z0-9_-])' THEN
    RETURN FALSE;
  END IF;
  -- 등록된 표시 + HTML 에 있는 작품 상자 표시 전부 — 바깥 상자가 works 에 없으면 중첩 검사를 건너뛰었다(코덱스 r42).
  --   상자 있음 검사는 등록된 표시만 보고, 본문 검사는 HTML 의 작품 상자 전부 — 등록에서 빠진 구역도 발문이 물을 수
  --   있는데 참조 여부를 알 수 없다, 빈 구역은 후보에서 뺀다(코덱스 r43)
  FOR v_label, v_registered IN
    SELECT x.l, bool_or(x.reg) FROM (
      SELECT w ->> 'label' AS l, TRUE AS reg FROM jsonb_array_elements(p_works) w
       WHERE (w ->> 'label') ~ '^[가나다라마바사아자차]$'
      UNION ALL
      SELECT m[1], FALSE FROM regexp_matches(COALESCE(p_html, ''), 'data-box="([가나다라마바사아자차])"', 'gi') m
    ) x GROUP BY x.l
  LOOP
    v_rest := COALESCE(p_html, '');
    v_found := 0;
    LOOP
      v_open := substring(v_rest FROM
        '(?i)<blockquote(?:[ \t\n\f\r]+[a-z][a-z0-9-]*="[^"<>&]*")*[ \t\n\f\r]+data-box="' || v_label
        || '"(?:[ \t\n\f\r]+[a-z][a-z0-9-]*="[^"<>&]*")*[ \t\n\f\r]*>');
      EXIT WHEN v_open IS NULL;
      v_found := v_found + 1;
      v_after := substr(v_rest, strpos(v_rest, v_open) + length(v_open));
      -- 짝이 맞는 닫는 태그까지 — 안쪽 blockquote 를 센다
      v_depth := 1;
      v_off := 0;
      WHILE v_depth > 0 LOOP
        i_open := strpos(translate(substr(v_after, v_off + 1), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), '<blockquote');
        i_close := strpos(translate(substr(v_after, v_off + 1), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), '</blockquote');
        IF i_close = 0 THEN
          RETURN FALSE;
        END IF;
        IF i_open > 0 AND i_open < i_close THEN
          v_depth := v_depth + 1;
          v_off := v_off + i_open + length('<blockquote') - 1;
        ELSE
          v_depth := v_depth - 1;
          v_off := v_off + i_close + length('</blockquote') - 1;
        END IF;
      END LOOP;
      v_inner := substr(v_after, 1, v_off - length('</blockquote'));
      -- 작품 상자 안에 다른 작품 상자가 있으면 안쪽 본문이 바깥 작품의 본문으로도 세진다 — (가) 안에 (나)만 있어도
      --   둘 다 통과했다(코덱스 r41). 안쪽에 둘 수 있는 것은 [A] 같은 하위 상자뿐이다
      IF v_inner ~* '<blockquote[^>]*[ \t\n\f\r]data-box="[가나다라마바사아자차]"' THEN
        RETURN FALSE;
      END IF;
      v_inner := exam.mini_mock_without_aux(v_inner);
      IF (NOT exam.mini_mock_html_visible(v_inner) OR (v_registered AND exam.mini_mock_body_length(v_inner) < 40))
         AND NOT EXISTS (SELECT 1 FROM exam.mini_mock_figure_numbers(v_inner) n
                          WHERE NULLIF(btrim(p_paths[n]), '') IS NOT NULL) THEN
        RETURN FALSE;
      END IF;
      v_rest := substr(v_after, v_off + 1);
    END LOOP;
    -- 작품으로 등록된 구역에 상자가 하나도 없으면 그 구역 본문이 없다 — 묻는 (가) 가 통째로 빠진 지문(코덱스 r40).
    --   지문 구역 말머리는 상자(data-box)로만 적는다(글자 말머리는 운영 0건 — CLAUDE.md 0.9.107).
    --   HTML 에서 찾은 표시인데 표준 꼴 여는 태그가 없으면(`<blockquote data-box="가"/>` — 브라우저는 / 를 무시하고 상자를
    --   연다) 그 상자의 본문을 못 본다 — 등록 여부와 상관없이 뺀다(코덱스 r44)
    IF v_found = 0 THEN
      RETURN FALSE;
    END IF;
  END LOOP;
  RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_work_boxes_ok(text, jsonb, text[]) FROM PUBLIC, anon, authenticated, service_role;

-- 모든 상자(blockquote — 〈보기〉·[A]·(가)·자료 …)에 인쇄할 본문이 있는가 — 발문이 '〈보기〉를 바탕으로' 묻는데 〈보기〉 상자가
--   비면 발문·선지·정답이 다 있어도 풀 수 없다(코덱스 r44). 어느 상자를 묻는지 발문 글로 맞추지 않고 **상자 전부**를 본다(더 엄격한 쪽).
--   여는 태그는 표준 꼴(큰따옴표 값 속성들 + `>`)만 받는다 — `/>`·값 없는 속성·작은따옴표는 상자를 어디서 여닫는지 원본 글자와
--   브라우저가 갈릴 수 있어 뺀다. 닫는 태그를 못 찾아도 뺀다. 본문 = 보이는 글 또는 경로가 있는 그림 자리표시자(작품 상자 판정과 같은 갈래).
--   이 판정 앞에서 mini_mock_figures_ok 가 HTML 을 단순한 꼴로 묶어 둔다
-- 태그 찾기는 ASCII 만 소문자로 바꾼다(translate) — lower() 는 'İ' 같은 글자의 길이를 바꿀 수 있어 원문과 자리가 어긋난다(코덱스 r46)
CREATE OR REPLACE FUNCTION exam.mini_mock_boxes_filled(p_html TEXT, p_paths TEXT[])
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_html  TEXT := COALESCE(p_html, '');
  v_seen  INT := 0;
  v_at    INT;
  v_rest  TEXT;
  v_open  TEXT;
  v_after TEXT;
  v_inner TEXT;
  v_depth INT;
  v_off   INT;
  i_open  INT;
  i_close INT;
BEGIN
  LOOP
    v_at := strpos(translate(substr(v_html, v_seen + 1), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), '<blockquote');
    EXIT WHEN v_at = 0;
    v_seen := v_seen + v_at;
    v_rest := substr(v_html, v_seen);
    v_open := substring(v_rest FROM
      '(?i)^<blockquote(?:[ \t\n\f\r]+[a-z][a-z0-9-]*="[^"<>&]*")*[ \t\n\f\r]*>');
    IF v_open IS NULL THEN
      RETURN FALSE;
    END IF;
    v_after := substr(v_rest, length(v_open) + 1);
    v_depth := 1;
    v_off := 0;
    WHILE v_depth > 0 LOOP
      i_open := strpos(translate(substr(v_after, v_off + 1), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), '<blockquote');
      i_close := strpos(translate(substr(v_after, v_off + 1), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), '</blockquote');
      IF i_close = 0 THEN
        RETURN FALSE;
      END IF;
      IF i_open > 0 AND i_open < i_close THEN
        v_depth := v_depth + 1;
        v_off := v_off + i_open + length('<blockquote') - 1;
      ELSE
        v_depth := v_depth - 1;
        v_off := v_off + i_close + length('</blockquote') - 1;
      END IF;
    END LOOP;
    v_inner := substr(v_after, 1, v_off - length('</blockquote'));
    IF NOT exam.mini_mock_html_visible(v_inner)
       AND NOT EXISTS (SELECT 1 FROM exam.mini_mock_figure_numbers(v_inner) n
                        WHERE NOT exam.mini_mock_blank_path(p_paths[n])) THEN
      RETURN FALSE;
    END IF;
  END LOOP;
  RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_boxes_filled(text, text[]) FROM PUBLIC, anon, authenticated, service_role;

-- 묶음 후보의 뼈대(내부) — 출처·영역·문항 수·번호·정답처럼 값싼 조건만 본다. 본문 검사는 mini_mock_unit_ok 가 한다.
--   둘을 나눈 까닭: 본문 검사(선지·상자·번호 부르기)를 고1 학평 2,520문항에 다 하면 운영에서 26초가 걸려, 자리마다 부르는
--   뽑기가 API 시한(8초)을 넘겼다(2026-12-16 실측). 고르는 쪽은 차례대로 하나씩 본문을 보고, 묶음 판정은 그 벌의 다섯
--   묶음만 본다. 두 함수를 함께 통과한 것이 후보다(mini_mock_candidates)
CREATE OR REPLACE FUNCTION exam.mini_mock_units()
RETURNS TABLE (slot TEXT, unit_key TEXT, source_id UUID, passage_id UUID, problem_ids UUID[], item_keys TEXT[])
LANGUAGE sql STABLE
SET search_path = exam, pg_temp
AS $$
  WITH src AS (
    SELECT s.id
      FROM exam.problem_sources s
     WHERE s.source_type = '모의고사' AND s.publisher = '교육청' AND s.grade = '고1'
       -- 학력평가 회차만 — 교육청 고1 모의고사 자리엔 '예시문항'·회차 미지정('')도 들어갈 수 있다(sql/55). 적재기는
       --   학평마다 'N월 학평' 을 적는다(2013~2026 전부)
       AND s.exam_type ~ '^[0-9]{1,2}월 학평$'
       AND NOT EXISTS (SELECT 1 FROM exam.ingest_publish_holds h
                        WHERE h.source_id = s.id AND h.released_at IS NULL)
       -- 실행 영수증은 있는데 스토리지 대조가 안 끝난(storage_receipt 없음) 적재 — DB 는 새 문항인데 그림이 아직 안 맞을 수 있다
       AND NOT EXISTS (SELECT 1 FROM exam.ingest_receipts r
                        WHERE r.source_id = s.id AND r.storage_receipt IS NULL)
  ), q AS (
    SELECT p.id, p.source_id, p.passage_id, p.number, p.area_path[2] AS area,
           -- 비어 있는 칸(NULL)은 거짓으로 — 묶음을 모으는 bool_and 는 NULL 을 건너뛴다
           COALESCE(p.number IS NOT NULL
            AND p.question_type = '객관식'
            AND p.render_mode = 'text'
            AND jsonb_typeof(p.choices) = 'array' AND jsonb_array_length(p.choices) = 5
            AND p.answer ~ '^[1-5]$', false) AS ok
      FROM exam.problems p
      JOIN src ON src.id = p.source_id
  ), grp AS (
    SELECT ps.id AS passage_id, q.source_id, ps.area_path[2] AS parea,
           (ps.render_mode = 'text') AS ptext,
           count(*) AS n,
           count(DISTINCT q.number) AS nums,
           bool_and(q.ok) AS ok,
           array_agg(DISTINCT q.area) AS areas,
           array_agg(q.id ORDER BY q.number, q.id) AS ids,
           array_agg(q.source_id::text || ':' || q.number ORDER BY q.number, q.id) AS keys,
           min(q.number) AS lo, max(q.number) AS hi,
           max(q.number) - min(q.number) + 1 AS span
      FROM q
      -- 지문은 문항과 같은 출처여야 한다 — 보류 검사·확정의 적재 잠금이 문항 출처만 본다
      JOIN exam.passages ps ON ps.id = q.passage_id AND ps.source_id = q.source_id
     GROUP BY ps.id, q.source_id, ps.area_path[2], ps.render_mode
  ), slotted AS (
    SELECT CASE
             WHEN parea IN ('화법', '작문') AND n = 3
                  AND areas <@ ARRAY['화법', '작문', '언어'] THEN '화작'
             WHEN parea = '언어' AND n = 2
                  AND areas <@ ARRAY['언어'] THEN '문법'
             WHEN parea = '독서' AND n = 4
                  AND areas <@ ARRAY['독서', '언어'] THEN '독서'
             WHEN parea = '독서' AND n = 3
                  AND areas <@ ARRAY['독서', '언어'] THEN '독서2'
             WHEN parea IN ('산문 문학', '운문 문학', '극·수필', '복합 갈래') AND n = 3
                  AND areas <@ ARRAY['산문 문학', '운문 문학', '극·수필', '복합 갈래', '언어'] THEN '문학'
           END AS slot,
           source_id, passage_id, ids, keys, lo, hi
      FROM grp
     WHERE ok AND ptext AND span = n AND nums = n
       -- 지문에 다른 출처(또는 보류·다른 종류 출처)의 문항이 하나라도 붙어 있으면 뺀다 — 위 조인은 그 문항을 세기 전에
       --   버려서, 4문항 지문을 3문항 묶음으로 잘못 볼 수 있다
       AND NOT EXISTS (SELECT 1 FROM exam.problems x
                        WHERE x.passage_id = grp.passage_id
                          AND x.source_id IS DISTINCT FROM grp.source_id)
       -- 그 번호가 시험 안에 묶음 밖으로 또 있으면 뺀다(A·B형 같은 겹친 번호 — 단독 문법과 같은 규칙)
       AND NOT EXISTS (SELECT 1 FROM q d
                        WHERE d.source_id = grp.source_id AND d.number BETWEEN grp.lo AND grp.hi
                          AND NOT (d.id = ANY (grp.ids)))
  )
  SELECT slotted.slot, 'p:' || slotted.source_id::text || ':' || slotted.lo || '-' || slotted.hi,
         slotted.source_id, slotted.passage_id, slotted.ids, slotted.keys
    FROM slotted
   WHERE slotted.slot IS NOT NULL
  UNION ALL
  -- 단독 문법 두 문항 — 같은 시험의 이웃한 번호(그 번호가 그 시험에 하나뿐일 때만)
  SELECT '문법', 'q:' || a.source_id::text || ':' || a.number || ',' || b.number, a.source_id, NULL::uuid, ARRAY[a.id, b.id],
         ARRAY[a.source_id::text || ':' || a.number, b.source_id::text || ':' || b.number]
    FROM q a
    JOIN q b ON b.source_id = a.source_id AND b.number::bigint = a.number::bigint + 1  -- INT 끝 번호도 넘치지 않게(코덱스 r35)
   WHERE a.passage_id IS NULL AND b.passage_id IS NULL
     AND a.area = '언어' AND b.area = '언어'
     AND a.ok AND b.ok
     AND NOT EXISTS (SELECT 1 FROM q d
                      WHERE d.source_id = a.source_id AND d.number IN (a.number, b.number)
                        AND d.id NOT IN (a.id, b.id));
$$;

-- 지문 없는 문항의 발문이 **없는 지문을 가리키는가** — 이 파일 적용 **전에** 지문이 지워진 문항을 거르는 보조 판정이다(코덱스 r105 —
--   그 뒤로는 mini_mock_detached 가 사실을 적어 두므로 말투를 더 풀어 읽지 않는다). `윗글`·`위 발표` 처럼 부르거나, 첫 문단이
--   묻는 표시(㉠·ⓐ·[A])가 그 발문 안 다른 곳에 없으면 친다.
--   표 선지의 열 머리글([A]·[B])은 설명이 아니라 떼고 본다. 표시가 그림 속에만 있는 멀쩡한 문항(은행에
--   2개)도 빠지지만 안전한 쪽이다 — 지운 지문의 표시와 구별할 수 없다(코덱스 r106). 은행(고1 학평)의 문법 지문 33개는 모두 걸리고 단독 문법 209문항은
--   위 2개만 걸린다(2026-12-16 실측) — `위 자료`·선지는 제 문항 안을 가리키는 일이 있어 안 본다
CREATE OR REPLACE FUNCTION exam.mini_mock_needs_passage(p_stem TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE
SET search_path = exam, pg_temp
AS $$
  SELECT exam.mini_mock_cite_text(p_stem, chr(2), chr(3))
           ~ ('윗' || chr(3) || '*(?:글|지문)|(?:^|[^가-힣])위' || chr(3) || '*(?:의' || chr(3) || '*)?(?:글(?!자)|지문|담화|대화|발표)')
      OR (position('</p>' IN COALESCE(p_stem, '')) > 0
          AND EXISTS (
            SELECT 1
              FROM regexp_matches(exam.mini_mock_cite_text(split_part(p_stem, '</p>', 1), '', ''), '[㉠-㉻ⓐ-ⓩ]|\[[A-E]\]', 'g') AS m(hit),
                   regexp_replace(exam.mini_mock_stem_body(p_stem), '<table[^>]*>(?:(?!<td|</table>).)*</table>\s*$', '', 'i') AS b(body)
             WHERE position(m.hit[1] IN exam.mini_mock_cite_text(substr(b.body, position('</p>' IN b.body)), '', '')) = 0));
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_needs_passage(text) FROM PUBLIC, anon, authenticated, service_role;

-- 묶음 하나의 본문이 그대로 찍어도 되는가(내부) — 문항마다 선지·발문·그림·상자·번호 부르기, 지문이 있으면 지문도.
--   문항이 지워졌거나 지문이 바뀌었으면(p_passage 와 다름) 거짓
CREATE OR REPLACE FUNCTION exam.mini_mock_unit_ok(p_ids UUID[], p_passage UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE
SET search_path = exam, pg_temp
AS $$
  SELECT COALESCE((
    SELECT count(*) = cardinality(p_ids) AND COALESCE(bool_and(COALESCE(
            p.passage_id IS NOT DISTINCT FROM p_passage
            AND (p_passage IS NOT NULL OR NOT exam.mini_mock_needs_passage(p.stem_html))
            -- 지문에서 떨어져 나간 문항은 단독 문항이 아니다(코덱스 r137)
            AND (p_passage IS NOT NULL OR NOT EXISTS (SELECT 1 FROM exam.mini_mock_detached d WHERE d.problem_id = p.id))
            -- 다섯 자리가 모두 채워져야 한다 — 검수 화면은 번호가 밀리지 않게 가운데 빈 선지를 그대로 저장할 수 있다
            AND exam.mini_mock_choices_filled(p.choices)
            AND exam.mini_mock_choice_cells_ok(p.stem_html, p.choices)
            -- 발문이 지워졌으면 번호와 〈보기〉·표·선지만 찍힌다 — 상자·표 밖에 물음이 있어야 한다(코덱스 r146~r150)
            AND exam.mini_mock_asks(p.stem_html)
            -- 그림 경로에 빈 자리가 없고 자리표시자가 부르는 그림이 다 있어야 한다
            AND exam.mini_mock_figures_ok(exam.mini_mock_problem_html(p.stem_html, p.choices), p.figure_paths)
            -- 발문 속 상자(〈보기〉·자료 …)마다 인쇄할 본문이 있어야 한다(코덱스 r44) — 표 선지 머리글을 뗀 뒤로 본다
            --   (〈보기〉 안 글이 머리글뿐이면 인쇄기가 떼어 빈 상자가 찍힌다, 코덱스 r45)
            AND exam.mini_mock_boxes_filled(exam.mini_mock_stem_body(p.stem_html), p.figure_paths)
            -- 원래 번호를 글로 부르면 학년판의 새 번호와 어긋난다(코덱스 r69)
            --   해설도 교사용·답지에 찍힌다(코덱스 r70)
            AND NOT exam.mini_mock_cites_number(exam.mini_mock_problem_html(p.stem_html, p.choices))
            AND NOT exam.mini_mock_cites_number(p.explanation_html)
            AND NOT exam.mini_mock_line_number(exam.mini_mock_problem_html(p.stem_html, p.choices), ARRAY[p.number::int])
            AND NOT exam.mini_mock_line_number(p.explanation_html, ARRAY[p.number::int])
           , false)), false)
      FROM exam.problems p
     WHERE p.id = ANY (p_ids)), false)
  AND (p_passage IS NULL OR COALESCE((
    SELECT
           -- 지문도 인쇄할 본문(보이는 글 또는 그림)이 있어야 하고 그림이 다 있어야 한다 — 빈 지문이면 문항만 찍힌다
           (exam.mini_mock_passage_filled(ps.html, ps.figure_paths)
            AND exam.mini_mock_figures_ok(ps.html, ps.figure_paths)
            -- 복합 지문은 작품 구역마다 본문이 있어야 한다 — 묻는 (가) 가 비면 풀 글이 없다(코덱스 r39)
            AND exam.mini_mock_work_boxes_ok(ps.html, ps.works, ps.figure_paths)
            -- 지문 속 상자([A]·〈보기〉 …)도 모두 본문이 있어야 한다(코덱스 r44)
            AND exam.mini_mock_boxes_filled(ps.html, ps.figure_paths)
            -- 지문 글이 원래 번호를 부르면(`17번과 18번 물음에 답하시오`) 학년판 번호와 어긋난다(코덱스 r69)
            AND NOT exam.mini_mock_cites_number(ps.html)
            AND NOT exam.mini_mock_line_number(ps.html, ARRAY(SELECT n.number::int FROM exam.problems n WHERE n.id = ANY (p_ids))))
      FROM exam.passages ps
     WHERE ps.id = p_passage), false));
$$;

-- 후보 전부(내부) — 뼈대와 본문 검사를 모두 통과한 묶음. 본문 검사를 전부 해서 느리니 관리 조회에서만 쓴다(뽑기·판정은
--   mini_mock_units 에서 필요한 묶음만 본문 검사를 한다)
CREATE OR REPLACE FUNCTION exam.mini_mock_candidates()
RETURNS TABLE (slot TEXT, unit_key TEXT, source_id UUID, problem_ids UUID[], item_keys TEXT[])
LANGUAGE sql STABLE
SET search_path = exam, pg_temp
AS $$
  SELECT u.slot, u.unit_key, u.source_id, u.problem_ids, u.item_keys
    FROM exam.mini_mock_units() u
   WHERE exam.mini_mock_unit_ok(u.problem_ids, u.passage_id);
$$;

-- 한 자리에 넣을 묶음 하나를 고른다(내부) — 벌의 다른 자리와 겹치지 않게, 버린 묶음은 빼고. 없으면 0행.
--   고를 차례대로 하나씩 본문을 보고 처음 통과한 묶음에서 멈춘다 — 전부 본문까지 보면 시한을 넘긴다(mini_mock_units 머리).
--   ⚠️ STABLE 이어야 한다 — 뼈대와 본문 검사가 부른 문장(아래 INSERT)의 스냅샷 하나를 본다. VOLATILE 이면 루프 안 검사가
--   제 스냅샷을 잡아, 그 사이 한 번에 고친 문항(발문을 채우고 정답을 비움)이 어느 때도 후보가 아니었는데 뽑혔다(코덱스 r95)
CREATE OR REPLACE FUNCTION exam.mini_mock_pick_slot(p_set_id UUID, p_slot TEXT, p_rejected TEXT[])
RETURNS TABLE (o_unit_key TEXT, o_source_id UUID, o_problem_ids UUID[], o_item_keys TEXT[])
LANGUAGE plpgsql STABLE
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_revision INT;
  v_avoid_keys    TEXT[];
  v_avoid_sources UUID[];
  c RECORD;
BEGIN
  SELECT s.revision INTO v_revision FROM exam.mini_mock_sets s WHERE s.id = p_set_id;

  SELECT COALESCE(array_agg(DISTINCT x), '{}'), COALESCE(array_agg(DISTINCT g.source_id), '{}')
    INTO v_avoid_keys, v_avoid_sources
    FROM exam.mini_mock_set_groups g, unnest(g.item_keys) x
   WHERE g.set_id = p_set_id AND g.slot <> p_slot;

  FOR c IN
    SELECT x.unit_key, x.source_id, x.passage_id, x.problem_ids, x.item_keys
      FROM exam.mini_mock_units() x
      LEFT JOIN LATERAL (
        SELECT max(s.year * 100 + s.round) AS last_used
          FROM exam.mini_mock_set_groups g
          JOIN exam.mini_mock_sets s ON s.id = g.set_id
         WHERE g.set_id <> p_set_id AND g.item_keys && x.item_keys
      ) u ON true
     WHERE x.slot = p_slot
       -- 버린 묶음의 문항은 번호로도 뺀다 — 지문이 지워지면 열쇠 머리(p: → q:)가 바뀌고, 옆 단독 문항과 새로 짝지어지기도 한다(코덱스 r105)
       AND NOT (x.unit_key = ANY (COALESCE(p_rejected, '{}')))
       AND NOT EXISTS (
         SELECT 1
           FROM unnest(COALESCE(p_rejected, '{}')) AS r(k)
          CROSS JOIN LATERAL regexp_match(r.k, '^[pq]:(.+):([0-9]+)[-,]([0-9]+)$') AS b(m)
          CROSS JOIN unnest(x.item_keys) AS i(k)
          WHERE split_part(i.k, ':', 1) = b.m[1]
            AND split_part(i.k, ':', 2)::bigint BETWEEN b.m[2]::bigint AND b.m[3]::bigint)
       AND NOT (x.item_keys && v_avoid_keys)
     ORDER BY u.last_used NULLS FIRST,
              (x.source_id = ANY (v_avoid_sources)),
              md5(x.unit_key || ':' || p_set_id::text || ':' || v_revision::text)
  LOOP
    CONTINUE WHEN NOT exam.mini_mock_unit_ok(c.problem_ids, c.passage_id);
    o_unit_key := c.unit_key;
    o_source_id := c.source_id;
    o_problem_ids := c.problem_ids;
    o_item_keys := c.item_keys;
    RETURN NEXT;
    RETURN;
  END LOOP;
END;
$$;

-- 한 자리를 채운다(내부) — 고르기와 저장이 한 문장이다. p_avoid 는 고르지 않되 이 자리의 버린 목록에는 적지 않을 묶음(다른
--   자리에서 버린 것 — 문항을 더해 자리가 바뀐 지문이 돌아오지 않게, 코덱스 r106)
DROP FUNCTION IF EXISTS exam.mini_mock_fill_slot(uuid, text, text[]);
CREATE OR REPLACE FUNCTION exam.mini_mock_fill_slot(p_set_id UUID, p_slot TEXT, p_rejected TEXT[], p_avoid TEXT[] DEFAULT '{}')
RETURNS VOID LANGUAGE plpgsql VOLATILE
SET search_path = exam, pg_temp
AS $$
BEGIN
  INSERT INTO exam.mini_mock_set_groups (set_id, slot, unit_key, source_id, problem_ids, item_keys, rejected)
  SELECT p_set_id, p_slot, k.o_unit_key, k.o_source_id, k.o_problem_ids, k.o_item_keys, COALESCE(p_rejected, '{}')
    FROM exam.mini_mock_pick_slot(p_set_id, p_slot, COALESCE(p_rejected, '{}') || COALESCE(p_avoid, '{}')) k
  ON CONFLICT (set_id, slot) DO UPDATE
    SET unit_key = EXCLUDED.unit_key, source_id = EXCLUDED.source_id, problem_ids = EXCLUDED.problem_ids,
        item_keys = EXCLUDED.item_keys, rejected = EXCLUDED.rejected;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MINI_MOCK_NO_CANDIDATE: % 자리에 넣을 지문이 더 없어요.', p_slot
      USING ERRCODE = 'P0001', HINT = 'no_candidate';
  END IF;
END;
$$;

-- 첫 판의 묶음별 판정 함수 — 아래 mini_mock_group_status 가 대신한다(후보를 한 번만 센다)
DROP FUNCTION IF EXISTS exam.mini_mock_group_fresh(text, text, uuid[]);

-- 자리마다 그 묶음이 지금도 후보인가 — 뽑은 뒤 문항이 지워졌거나 고쳐져 조건을 벗어나면 false(내부).
--   다섯 자리 전부를 돌려준다 — 묶음이 없는 자리(빈 자리)도 false 로. 그래야 미리보기·확정·자동 확정이 그 자리 이름으로
--   바꿔 뽑기(only_stale)에 닿는다(코덱스 r43)
CREATE OR REPLACE FUNCTION exam.mini_mock_group_status(p_set_id UUID)
RETURNS TABLE (slot TEXT, fresh BOOLEAN)
LANGUAGE sql STABLE
SET search_path = exam, pg_temp
AS $$
  -- 뼈대는 한 번만 세고 본문은 이 벌의 묶음만 본다 — CASE 로 뼈대가 맞은 묶음에만 본문 검사를 부른다
  WITH c AS MATERIALIZED (SELECT c0.slot, c0.unit_key, c0.passage_id, c0.problem_ids FROM exam.mini_mock_units() c0)
  SELECT s.slot,
         g.set_id IS NOT NULL AND EXISTS (SELECT 1 FROM c
                  WHERE CASE WHEN c.slot = g.slot AND c.unit_key = g.unit_key AND c.problem_ids = g.problem_ids
                             THEN exam.mini_mock_unit_ok(c.problem_ids, c.passage_id) ELSE false END)
    FROM unnest(exam.mini_mock_slots()) AS s(slot)
    LEFT JOIN exam.mini_mock_set_groups g ON g.set_id = p_set_id AND g.slot = s.slot;
$$;

-- 벌의 문항을 지금 원본으로 굳힌 스냅샷(내부) — 미리보기·지문(token)·확정이 같은 줄을 쓴다
CREATE OR REPLACE FUNCTION exam.mini_mock_set_items(p_set_id UUID)
RETURNS TABLE (slot TEXT, slot_ord INT, ord INT, problem_id UUID, passage_id UUID,
               answer TEXT, area_path TEXT[], snapshot JSONB)
LANGUAGE sql STABLE
SET search_path = exam, pg_temp
AS $$
  SELECT g.slot, array_position(exam.mini_mock_slots(), g.slot), t.ord::int,
         p.id, p.passage_id, p.answer, p.area_path,
         exam.paper_item_snapshot(p, ps, src)
    FROM exam.mini_mock_set_groups g
   CROSS JOIN LATERAL unnest(g.problem_ids) WITH ORDINALITY AS t(pid, ord)
    JOIN exam.problems p        ON p.id = t.pid
    JOIN exam.problem_sources src ON src.id = p.source_id
    LEFT JOIN exam.passages ps  ON ps.id = p.passage_id
   WHERE g.set_id = p_set_id;
$$;

-- 벌이 쓰는 출처의 적재 세대(내부) — 그림은 문항·지문 id 가 그대로면 같은 Storage 경로에 다시 써서 스냅샷 JSON 이 안 바뀐다.
--   그래서 출처 행의 만든 시각(적재기는 다시 올릴 때 출처를 지우고 다시 넣는다 — 매번 새 값) · 공개 보류(held_at·released_at·attempt —
--   --put-storage 복구가 파일을 다시 쓰고 푼다) · 실행 영수증(storage_receipt·verified_at)을 내용 지문(token)에 섞는다. 미리보기를 연 뒤
--   그 시험을 다시 올리거나 그림을 고쳐 쓰면 선생님 확인이 changed 로 거절된다
--   때는 초 수(epoch)로 적는다 — timestamptz::text 는 세션의 시간대·날짜 꼴을 따라가 같은 시각도 다른 토큰이 된다(코덱스 r142)
CREATE OR REPLACE FUNCTION exam.mini_mock_ingest_stamp(p_set_id UUID)
RETURNS TEXT LANGUAGE sql STABLE
SET search_path = exam, pg_temp
AS $$
  SELECT COALESCE(string_agg(
           s.id::text || '@' || extract(epoch FROM s.created_at)::text
           || '#' || COALESCE(extract(epoch FROM h.held_at)::text, '') || '/' || COALESCE(extract(epoch FROM h.released_at)::text, '') || '/' || COALESCE(h.attempt, '')
           || '#' || COALESCE(r.storage_receipt, '') || '/' || COALESCE(extract(epoch FROM r.verified_at)::text, ''),
           ',' ORDER BY s.id), '')
    FROM exam.problem_sources s
    LEFT JOIN exam.ingest_publish_holds h ON h.source_id = s.id
    LEFT JOIN exam.ingest_receipts r      ON r.source_id = s.id
   WHERE s.id IN (
     SELECT g.source_id FROM exam.mini_mock_set_groups g WHERE g.set_id = p_set_id
     UNION
     SELECT p.source_id FROM exam.problems p
      WHERE p.id IN (SELECT unnest(g.problem_ids) FROM exam.mini_mock_set_groups g WHERE g.set_id = p_set_id));
$$;

-- 벌이 쓰는 그림 파일의 판(내부) — 같은 Storage 경로에 파일을 지웠다 다시 올리거나 덮어쓰면 스냅샷 JSON(경로)도 출처 행도
--   그대로라 위 적재 세대로는 안 잡힌다. 경로마다 storage.objects 의 행 id(지웠다 다시 올리면 새 id) · updated_at(덮어쓰기) ·
--   eTag(내용 해시)를 내용 지문(token)에 섞어, 미리보기를 연 뒤 그림이 바뀌면 선생님 확인이 changed 로 거절된다.
--   같은 경로를 지우거나 덮어쓰는 것은 ⑧ 저장소 정책이 선생님 롤에게서 늘 막고(쓰임을 묻지 않고 경로로, 코덱스 26·27R),
--   확정하는 **동안**은 mini_mock_confirm 이 그 경로들의 storage.objects 행을 FOR SHARE 로 잡는다.
--   받아들인 한계: service_role(적재기)은 정책을 건너뛴다 — 적재기는 그림을 새 열쇠(-r…·-c…)에 올리고 옛 파일을 지우지 않으며,
--   덮기 전에 문제지 스냅샷이 같은 열쇠를 쓰는지 본다(sql/133)
CREATE OR REPLACE FUNCTION exam.mini_mock_figure_paths(p_set_id UUID)
RETURNS SETOF TEXT LANGUAGE sql STABLE
SET search_path = exam, pg_temp
AS $$
  SELECT DISTINCT f.path
    FROM exam.mini_mock_set_groups g
   CROSS JOIN LATERAL unnest(g.problem_ids) AS t(pid)
    JOIN exam.problems p       ON p.id = t.pid
    LEFT JOIN exam.passages ps ON ps.id = p.passage_id
   CROSS JOIN LATERAL unnest(COALESCE(p.figure_paths, '{}') || COALESCE(ps.figure_paths, '{}')) AS f(path)
   -- 빈 경로는 받을 파일이 없다 — 미리보기 'figures' 에서 빼고(학원 시스템이 그 하나로 미리보기 전체를 거부해 stale → 바꿔 뽑기에
   --   닿지 못했다, 코덱스 r32), 그 자리는 mini_mock_figures_ok 가 여전히 후보 탈락(fresh 거짓)으로 본다
   WHERE g.set_id = p_set_id AND NOT exam.mini_mock_blank_path(f.path);
$$;

CREATE OR REPLACE FUNCTION exam.mini_mock_figure_stamp(p_set_id UUID)
RETURNS TEXT LANGUAGE sql STABLE
SET search_path = exam, pg_temp
AS $$
  SELECT COALESCE(string_agg(
           x.path || '@' || COALESCE(o.id::text, '-') || '/' || COALESCE(extract(epoch FROM o.updated_at)::text, '')
           || '/' || COALESCE(o.metadata ->> 'eTag', ''),
           ',' ORDER BY x.path), '')
    FROM exam.mini_mock_figure_paths(p_set_id) AS x(path)
    LEFT JOIN storage.objects o ON o.bucket_id = 'exam-problem-bank' AND o.name = x.path;
$$;

-- 확정한 벌의 자리별 문항 — 확정 때 굳힌 문제지 항목에서(내부).
--   독서2 는 중1 판, 나머지 자리는 중3 판에서 학년판 자리 차례로 잘라 낸다(두 판에 같은 묶음이 실린다)
CREATE OR REPLACE FUNCTION exam.mini_mock_saved_items(p_set_id UUID)
RETURNS TABLE (slot TEXT, ord INT, snapshot JSONB)
LANGUAGE sql STABLE
SET search_path = exam, pg_temp
AS $$
  WITH ed AS (
    SELECT '중3'::text AS grade, e.slot, e.ord
      FROM unnest(exam.mini_mock_edition_slots('중3')) WITH ORDINALITY AS e(slot, ord)
    UNION ALL
    SELECT '중1', e.slot, e.ord
      FROM unnest(exam.mini_mock_edition_slots('중1')) WITH ORDINALITY AS e(slot, ord)
  ), spans AS (
    SELECT ed.grade, ed.slot,
           (sum(cardinality(g.problem_ids)) OVER (PARTITION BY ed.grade ORDER BY ed.ord)
              - cardinality(g.problem_ids))::int AS lo,
           cardinality(g.problem_ids) AS n
      FROM ed
      JOIN exam.mini_mock_set_groups g ON g.set_id = p_set_id AND g.slot = ed.slot
  ), items AS (
    SELECT m.grade, t.rn::int AS rn, i.snapshot
      FROM exam.mini_mock_papers m
     CROSS JOIN LATERAL unnest(m.item_ids) WITH ORDINALITY AS t(item_id, rn)
      JOIN exam.problem_paper_items i ON i.id = t.item_id
     WHERE m.set_id = p_set_id AND m.grade IN ('중1', '중3')
  )
  SELECT sp.slot, it.rn - sp.lo, it.snapshot
    FROM spans sp
    JOIN items it ON it.grade = sp.grade AND it.rn > sp.lo AND it.rn <= sp.lo + sp.n
   WHERE (sp.slot = '독서2') = (sp.grade = '중1');
$$;

-- ---------------------------------------------
-- 4. 공개 함수 (service_role)
-- ---------------------------------------------
-- 거절은 메시지 머리 토큰(MINI_MOCK_…)과 HINT 로 가른다(앱 src/lib/mini-mock/errors.ts):
--   invalid · not_found · confirmed · conflict · no_candidate · stale · changed · busy

-- 지금부터의 표·행 잠금 대기 한도 — 3초와 '이 호출이 시작된 뒤 7초까지 남은 시간' 중 짧은 쪽(내부, 이 트랜잭션에만).
--   lock_timeout 은 잠금 하나마다 새로 세어, 여러 잠금에 조금씩 기다리면 개별 한도 안에서도 API 문장 시한(8초)을 넘겨
--   busy 안내 대신 취소됐다(코덱스 r96). 남은 시간이 없으면 곧바로 busy
CREATE OR REPLACE FUNCTION exam.mini_mock_lock_budget()
RETURNS VOID LANGUAGE plpgsql
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_left INT := 7000 - (extract(epoch FROM clock_timestamp() - statement_timestamp()) * 1000)::int;
BEGIN
  IF v_left < 100 THEN
    RAISE EXCEPTION 'MINI_MOCK_BUSY: 다른 작업을 기다리다 시간이 다 됐어요. 잠시 뒤 다시 눌러 주세요.' USING ERRCODE = '55P03', HINT = 'busy';
  END IF;
  PERFORM set_config('lock_timeout', LEAST(v_left, 3000)::text || 'ms', true);
END;
$$;

-- 전체 회차 공용 자문 잠금 — p_wait_ms(100~5,000ms, NULL 이면 3초)까지만 기다리고 못 잡으면 lock_not_available(→ 부른 함수가 busy).
--   잡은 뒤의 표 잠금은 3초까지(모든 회차의 뽑기·확정이 이 잠금 뒤에 줄을 선다). 둘 다 이 트랜잭션에만(코덱스 r34·r35).
--   학원 시스템 아침 브리핑은 요청 하나에 10초 시한을 걸어 짧게(2초) 넘긴다 — 10초를 기다리면 busy 를 받기 전에 끊겨
--   남은 시간을 시한 초과로 다 쓰고 다음 날로 미뤘다(코덱스 r36). 선생님 화면(앱 라우트)은 넘기지 않아 3초 —
--   API 문장 시한이 8초(authenticator statement_timeout)라 10초를 기다리면 busy 안내 대신 시한 초과 오류가 났다(코덱스 r95)
CREATE OR REPLACE FUNCTION exam.mini_mock_take_lock(p_wait_ms INT)
RETURNS VOID LANGUAGE plpgsql
SET search_path = exam, pg_temp
AS $$
BEGIN
  PERFORM set_config('lock_timeout', LEAST(GREATEST(COALESCE(p_wait_ms, 3000), 100), 5000)::text || 'ms', true);
  PERFORM pg_advisory_xact_lock(hashtext('exam.mini_mock_sets'));
  PERFORM exam.mini_mock_lock_budget();
END;
$$;

-- 뽑기 — 멱등. `{id, created}` — 이미 있으면 그 벌 id 와 created 거짓(같은 잠금 안에서 정한다 — 화면이 '새로 뽑았어요' 와
--   '이미 뽑아 둔 회차를 열었어요' 를 가른다, 코덱스 27R). 반환 모양이 예전 판(UUID)과 달라 있으면 지우고 다시 만든다
DO $gen$
DECLARE
  v_fn REGPROCEDURE;
BEGIN
  -- 글자 '…'::regprocedure 는 파싱 때 풀려 첫 적용(함수 없음)에서 오류가 난다 — 찾은 OID 를 변수로 쓴다(코덱스 28R)
  -- 인자 둘 판은 늘 지운다 — 잠금 대기 인자(p_lock_wait_ms, 코덱스 r36)를 더한 판과 오버로드로 남으면 PostgREST 가 못 고른다
  DROP FUNCTION IF EXISTS exam.mini_mock_generate(integer, integer);
  v_fn := to_regprocedure('exam.mini_mock_generate(integer,integer,integer)');
  IF v_fn IS NOT NULL AND (SELECT prorettype FROM pg_proc WHERE oid = v_fn) <> 'jsonb'::regtype THEN
    DROP FUNCTION exam.mini_mock_generate(integer, integer, integer);
  END IF;
END
$gen$;
CREATE OR REPLACE FUNCTION exam.mini_mock_generate(p_year INT, p_round INT, p_lock_wait_ms INT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_id   UUID;
  v_slot TEXT;
  v_hdr  JSONB;
  v_cal  BIGINT;
BEGIN
  IF p_year IS NULL OR p_year NOT BETWEEN 2027 AND 2099 OR p_round IS NULL OR p_round NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'MINI_MOCK_INVALID: 연도·회차가 잘못되었어요(%-%).', p_year, p_round
      USING ERRCODE = 'check_violation', HINT = 'invalid';
  END IF;
  -- 벌끼리 줄을 세운다 — 고르기가 다른 벌의 사용 이력을 본다(못 잡으면 busy — mini_mock_take_lock)
  PERFORM exam.mini_mock_take_lock(p_lock_wait_ms);

  SELECT s.id INTO v_id FROM exam.mini_mock_sets s WHERE s.year = p_year AND s.round = p_round;
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('id', v_id, 'created', false);
  END IF;

  -- 자동 뽑기(학원 시스템 아침 브리핑)는 회차를 센 달력 판을 헤더로 싣는다 — 다시 뽑기·확정과 같이 새 한 벌을 만들기 전에
  --   판 행을 FOR SHARE 로 잡고 견준다. 회차를 센 뒤 쉬는 주가 더해져 달력에서 빠진 회차를 뽑지 않는다(코덱스 a41).
  --   선생님 화면의 뽑기는 헤더를 싣지 않아 건너뛴다
  BEGIN
    v_hdr := current_setting('request.headers', true)::jsonb;
  EXCEPTION WHEN others THEN
    v_hdr := NULL;
  END;
  IF v_hdr IS NOT NULL AND jsonb_typeof(v_hdr) = 'object' AND v_hdr ? 'x-ara-mini-mock-rev' THEN
    PERFORM exam.mini_mock_lock_budget();
    SELECT r.rev INTO v_cal FROM public.mini_mock_calendar_rev r WHERE r.id = 1 FOR SHARE;
    IF v_cal IS NULL OR (v_hdr ->> 'x-ara-mini-mock-rev') IS DISTINCT FROM v_cal::text THEN
      RAISE EXCEPTION 'MINI_MOCK_CALENDAR_CHANGED: 쉬는 주·내신 기간·방학이 그 사이 바뀌었어요. 다음 실행에서 기한을 다시 세요.'
        USING ERRCODE = 'P0001', HINT = 'calendar';
    END IF;
  END IF;

  INSERT INTO exam.mini_mock_sets (year, round) VALUES (p_year, p_round) RETURNING id INTO v_id;
  FOREACH v_slot IN ARRAY exam.mini_mock_slots() LOOP
    PERFORM exam.mini_mock_fill_slot(v_id, v_slot, '{}');
  END LOOP;
  RETURN jsonb_build_object('id', v_id, 'created', true);
EXCEPTION WHEN lock_not_available THEN
  RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 누가 회차를 뽑거나 확정하는 중이에요. 잠시 뒤 다시 눌러 주세요.' USING ERRCODE = '55P03', HINT = 'busy';
END;
$$;

-- 원본 잠금 — 확정과 토큰을 실은 바꿔 뽑기가 같이 쓴다(코덱스 r38). 적재기와 줄 서기(출처 'ingest-src:' 트랜잭션 잠금) →
--   출처 → 지문 → 문항 행 FOR SHARE NOWAIT(부모부터 id 차례) → 옮겨진 부모 확인 → 그림 파일 행 FOR SHARE NOWAIT.
--   잡은 그림 행 id 를 돌려준다(확정이 '잠근 뒤 새로 올라온 그림' 을 같은 문장에서 찾는다). 못 잡으면 busy(55P03, HINT busy).
--   잠금은 트랜잭션 끝까지 남는다 — 이 함수의 예외 블록(부분 트랜잭션)이 정상으로 끝나면 그 안에서 잡은 잠금도 이어진다
CREATE OR REPLACE FUNCTION exam.mini_mock_hold_sources(p_set_id UUID)
RETURNS UUID[] LANGUAGE plpgsql SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_src    UUID;
  v_lk_src UUID[];
  v_lk_ps  UUID[];
  v_lk_fig UUID[];
BEGIN
  -- 적재기(~/.claude/tools/ingest-exam.js)는 출처마다 'ingest-src:{id}' 세션 잠금을 쥔 채 지우고 넣고 공개 보류를 건다.
  --   같은 열쇠의 트랜잭션 잠금을 **행을 잡기 전에** 잡는다. 적재는 몇 분 걸리므로 기다리지 않고 busy
  FOR v_src IN
    SELECT g.source_id FROM exam.mini_mock_set_groups g WHERE g.set_id = p_set_id
    UNION
    SELECT p.source_id FROM exam.problems p
     WHERE p.id IN (SELECT unnest(g.problem_ids) FROM exam.mini_mock_set_groups g WHERE g.set_id = p_set_id)
     ORDER BY 1
  LOOP
    IF NOT pg_try_advisory_xact_lock(hashtext('ingest-src:' || v_src::text)) THEN
      RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 그 시험을 문제 은행에 다시 올리는 중이에요.' USING ERRCODE = '55P03', HINT = 'busy';
    END IF;
  END LOOP;

  -- 부모부터(출처 → 지문 → 문항, 지우기 연쇄·지문 합치기와 같은 차례) id 차례로, 기다리지 않는다 — 선생님 저장이
  --   문항 → 지문 차례로 잡는 길이 있어도 서로 기다리다 교착하지 않게
  BEGIN
    SELECT COALESCE(array_agg(z.id), '{}') INTO v_lk_src FROM (
      SELECT s.id FROM exam.problem_sources s
       WHERE s.id IN (SELECT p.source_id FROM exam.problems p
                       WHERE p.id IN (SELECT unnest(g.problem_ids) FROM exam.mini_mock_set_groups g WHERE g.set_id = p_set_id))
       ORDER BY s.id FOR SHARE NOWAIT) z;
    SELECT COALESCE(array_agg(z.id), '{}') INTO v_lk_ps FROM (
      SELECT ps.id FROM exam.passages ps
       WHERE ps.id IN (SELECT p.passage_id FROM exam.problems p
                        WHERE p.id IN (SELECT unnest(g.problem_ids) FROM exam.mini_mock_set_groups g WHERE g.set_id = p_set_id))
       ORDER BY ps.id FOR SHARE NOWAIT) z;
    -- 문항은 묶음 문항만이 아니라 그 출처·지문의 문항 전부 — 후보 판정이 묶음 밖 문항(같은 번호의 겹친 문항, 지문에 붙은
    --   다른 출처 문항)도 보므로, 그 행을 지우거나 고쳐 묶음이 되살아나는 쓰기가 잠금 아래 판정과 교체 사이에 끼지 않게(코덱스 r40)
    PERFORM 1 FROM exam.problems p
     WHERE p.id IN (SELECT unnest(g.problem_ids) FROM exam.mini_mock_set_groups g WHERE g.set_id = p_set_id)
        OR p.source_id = ANY (v_lk_src)
        OR p.passage_id = ANY (v_lk_ps)
     ORDER BY p.id FOR SHARE NOWAIT;
    -- 공개 보류·스토리지 대조 전 영수증도 후보 판정에 든다 — 풀리거나 채워지면 묶음이 되살아난다
    PERFORM 1 FROM exam.ingest_publish_holds h
     WHERE h.source_id = ANY (v_lk_src) AND h.released_at IS NULL
     FOR SHARE NOWAIT;
    PERFORM 1 FROM exam.ingest_receipts r
     WHERE r.source_id = ANY (v_lk_src) AND r.storage_receipt IS NULL
     FOR SHARE NOWAIT;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 누가 그 지문을 고치는 중이에요.' USING ERRCODE = '55P03', HINT = 'busy';
  END;
  -- 문항을 잡기 전에 문항이 다른 지문·출처로 옮겨졌으면 그 새 부모는 안 잠겼다 — 문항 INSERT 가 그 부모의 FK 를
  --   기다리다 지우기와 교착할 수 있다. 문항을 잡은 지금(더는 못 옮긴다) 부모가 잠근 집합 안인지 보고, 아니면 다시 누르게 한다
  IF EXISTS (SELECT 1 FROM exam.problems p
              WHERE p.id IN (SELECT unnest(g.problem_ids) FROM exam.mini_mock_set_groups g WHERE g.set_id = p_set_id)
                AND ((p.passage_id IS NOT NULL AND NOT (p.passage_id = ANY (v_lk_ps)))
                     OR (p.source_id IS NOT NULL AND NOT (p.source_id = ANY (v_lk_src))))) THEN
    RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 누가 그 지문을 옮기는 중이에요.' USING ERRCODE = '55P03', HINT = 'busy';
  END IF;

  -- 그림 파일 잠금 — 지문(token)을 세고 쓰기를 커밋할 때까지 같은 경로의 파일을 지우거나 덮어쓰지 못하게
  --   (Storage API 의 행 삭제·갱신이 이 잠금을 기다린다). NOWAIT — 호출부가 전체 회차 공용 자문 잠금을 쥔 채라,
  --   기다리면 모든 회차의 뽑기·확정이 함께 멈춘다(코덱스 r30)
  BEGIN
    SELECT COALESCE(array_agg(z.id), '{}') INTO v_lk_fig FROM (
      SELECT o.id FROM storage.objects o
       WHERE o.bucket_id = 'exam-problem-bank'
         AND o.name IN (SELECT x.path FROM exam.mini_mock_figure_paths(p_set_id) AS x(path))
       ORDER BY o.id
         FOR SHARE NOWAIT) z;
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 누가 그 그림 파일을 바꾸는 중이에요.' USING ERRCODE = '55P03', HINT = 'busy';
  END;
  RETURN v_lk_fig;
END;
$$;

-- 바꿔 뽑기 — 자리 하나(p_slot) 또는 전체(NULL). 지금 묶음은 버린 목록에 남는다. 새 판 번호를 돌려준다
-- 잠금 대기 인자(p_lock_wait_ms)·내용 지문(p_expected_token)을 더하며 옛 판을 지운다(오버로드 금지, 코덱스 r36·r37)
--   p_expected_token — 자동 확정(학원 시스템)이 깨진 그림을 본 미리보기의 token. 판(revision)은 원본 지문·그림을 고쳐도 그대로라,
--   그 사이 그림을 고쳤으면 판만 보고는 고친 묶음을 버린다 — 잠금 아래 지금 내용 지문(미리보기·확정과 같은 식)이 다르면
--   changed 로 돌려 미리보기부터 다시 하게 한다. 화면(선생님 바꿔 뽑기)도 보던 미리보기의 token 을 싣는다 — 다른 선생님이
--   그림을 고친 뒤 옛 화면에서 누르면 고친 묶음을 버렸다(코덱스 r41). token 이 없는 옛 화면만 NULL(판만 본다).
--   token 에는 자리별 후보 판정(fresh)도 든다 — 중복 번호를 지워 자리가 되살아나도 스냅샷은 그대로라(코덱스 r42)
--   p_only_stale — 자동 확정이 '바뀐 자리'(확정의 stale 거절)를 다시 뽑을 때 TRUE. 원본을 잠근 뒤 그 자리가 아직도
--   후보 밖인지 다시 보고, 그 사이 되살아났으면(원본을 고쳐 다시 조건에 맞음) changed 로 돌려 버리지 않는다(코덱스 r39)
DROP FUNCTION IF EXISTS exam.mini_mock_redraw(uuid, text, integer);
DROP FUNCTION IF EXISTS exam.mini_mock_redraw(uuid, text, integer, integer);
DROP FUNCTION IF EXISTS exam.mini_mock_redraw(uuid, text, integer, integer, text);
CREATE OR REPLACE FUNCTION exam.mini_mock_redraw(
  p_set_id UUID, p_slot TEXT, p_expected_revision INT, p_lock_wait_ms INT DEFAULT NULL, p_expected_token TEXT DEFAULT NULL,
  p_only_stale BOOLEAN DEFAULT FALSE)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_set  exam.mini_mock_sets%ROWTYPE;
  g      RECORD;
  v_rej  JSONB;
  v_avoid TEXT[];
  v_slot TEXT;
  v_busy_msg  TEXT;
  v_busy_hint TEXT;
  v_fill_hint TEXT;
  v_old_key TEXT;
  v_old_ids UUID[];
  v_old_rows JSONB;
  v_new_rows JSONB;
  v_hdr  JSONB;
  v_cal  BIGINT;
BEGIN
  IF p_slot IS NOT NULL AND NOT (p_slot = ANY (exam.mini_mock_slots())) THEN
    RAISE EXCEPTION 'MINI_MOCK_INVALID: 자리 이름이 잘못되었어요(%).', p_slot
      USING ERRCODE = 'check_violation', HINT = 'invalid';
  END IF;
  IF p_only_stale AND p_slot IS NULL THEN
    RAISE EXCEPTION 'MINI_MOCK_INVALID: 바뀐 자리만 다시 뽑을 때는 자리 이름이 있어야 해요.'
      USING ERRCODE = 'check_violation', HINT = 'invalid';
  END IF;
  -- 전체 회차 공용 자문 잠금(못 잡으면 busy — mini_mock_take_lock)
  PERFORM exam.mini_mock_take_lock(p_lock_wait_ms);

  SELECT * INTO v_set FROM exam.mini_mock_sets s WHERE s.id = p_set_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MINI_MOCK_NOT_FOUND: 회차를 찾지 못했어요.' USING ERRCODE = 'P0002', HINT = 'not_found';
  END IF;
  IF v_set.status = 'confirmed' THEN
    RAISE EXCEPTION 'MINI_MOCK_CONFIRMED: 이미 확정한 회차예요.' USING ERRCODE = '55000', HINT = 'confirmed';
  END IF;
  -- 자동 확정(학원 시스템 아침 브리핑)이 다시 뽑을 때는 기한을 센 달력 판을 헤더 `x-ara-mini-mock-rev` 로 싣는다 — 확정과 같이
  --   판 행을 FOR SHARE 로 잡고 견줘, 그 사이 쉬는 주·내신 기간·방학이 바뀌었으면 초안을 바꾸지 않는다(코덱스 a26). 선생님
  --   화면(시험관리시스템 라우트)은 헤더를 싣지 않아 이 검사를 건너뛴다 — 선생님이 직접 고르는 다시 뽑기는 기한과 무관하다
  BEGIN
    v_hdr := current_setting('request.headers', true)::jsonb;
  EXCEPTION WHEN others THEN
    v_hdr := NULL;
  END;
  IF v_hdr IS NOT NULL AND jsonb_typeof(v_hdr) = 'object' AND v_hdr ? 'x-ara-mini-mock-rev' THEN
    PERFORM exam.mini_mock_lock_budget();
    SELECT r.rev INTO v_cal FROM public.mini_mock_calendar_rev r WHERE r.id = 1 FOR SHARE;
    IF v_cal IS NULL OR (v_hdr ->> 'x-ara-mini-mock-rev') IS DISTINCT FROM v_cal::text THEN
      RAISE EXCEPTION 'MINI_MOCK_CALENDAR_CHANGED: 쉬는 주·내신 기간·방학이 그 사이 바뀌었어요. 다음 실행에서 기한을 다시 세요.'
        USING ERRCODE = 'P0001', HINT = 'calendar';
    END IF;
  END IF;
  IF p_expected_revision IS DISTINCT FROM v_set.revision THEN
    RAISE EXCEPTION 'MINI_MOCK_CONFLICT: 그 사이 다른 선생님이 바꿨어요.' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  -- 토큰을 실었으면 원본·그림을 잠근 뒤 센다 — 안 잠그면 지문을 센 뒤 그 그림이 복구돼도(판은 그대로) 고친 묶음을
  --   버린다(코덱스 r38). 잠금은 이 트랜잭션 끝까지(바꿔 뽑기 커밋까지) 남는다
  IF p_expected_token IS NOT NULL OR p_only_stale THEN
    PERFORM exam.mini_mock_hold_sources(p_set_id);
  END IF;
  -- 바뀐 자리만 — 잠근 뒤에도 그 자리 묶음이 모두 후보면(되살아남) 버리지 않는다. 묶음이 없으면 채우러 간다
  IF p_only_stale AND (SELECT bool_and(x.fresh) FROM exam.mini_mock_group_status(p_set_id) x WHERE x.slot = p_slot) IS TRUE THEN
    RAISE EXCEPTION 'MINI_MOCK_CHANGED: 그 자리는 다시 쓸 수 있게 되었어요.' USING ERRCODE = 'P0001', HINT = 'changed';
  END IF;
  IF p_expected_token IS NOT NULL AND p_expected_token IS DISTINCT FROM (
       SELECT md5(COALESCE(jsonb_agg(it.snapshot ORDER BY it.slot_ord, it.ord), '[]'::jsonb)::text || '|' || exam.mini_mock_ingest_stamp(p_set_id)
                  || '|' || exam.mini_mock_figure_stamp(p_set_id)
                  || '|' || COALESCE((SELECT string_agg(x.slot || ':' || x.fresh::text, ',' ORDER BY x.slot)
                                        FROM exam.mini_mock_group_status(p_set_id) x), ''))
         FROM exam.mini_mock_set_items(p_set_id) it) THEN
    RAISE EXCEPTION 'MINI_MOCK_CHANGED: 보던 사이 지문 내용이 바뀌었어요.' USING ERRCODE = 'P0001', HINT = 'changed';
  END IF;

  -- 토큰을 실었으면 교체 전 묶음을 적어 둔다 — 새 묶음을 고른 뒤 그 묶음으로 토큰을 다시 센다(아래, 코덱스 r45)
  IF p_expected_token IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(to_jsonb(gg)), '[]'::jsonb) INTO v_old_rows
      FROM exam.mini_mock_set_groups gg WHERE gg.set_id = p_set_id;
  END IF;

  -- 판을 먼저 올린다 — 섞는 차례(md5)가 판에 달려 같은 버린 목록이라도 새 차례로 뽑는다
  UPDATE exam.mini_mock_sets SET revision = revision + 1, updated_at = now() WHERE id = p_set_id;
  -- 바뀐 자리만 다시 뽑을 때 버릴 묶음 — 아래에서 새 묶음을 고른 뒤 다시 본다
  IF p_only_stale THEN
    SELECT gg.unit_key, gg.problem_ids INTO v_old_key, v_old_ids
      FROM exam.mini_mock_set_groups gg WHERE gg.set_id = p_set_id AND gg.slot = p_slot;
  END IF;

  -- 이 회차의 어느 자리에서든 버린 묶음(전체를 바꿀 때는 지금 묶음도)
  v_avoid := ARRAY(SELECT DISTINCT u.k FROM exam.mini_mock_set_groups gg,
                          unnest(gg.rejected || CASE WHEN p_slot IS NULL THEN ARRAY[gg.unit_key] ELSE '{}'::text[] END) AS u(k)
                    WHERE gg.set_id = p_set_id);

  IF p_slot IS NOT NULL THEN
    -- 자리 행이 없으면(빈 자리) 빈 버린 목록으로 채운다 — 판만 올리고 아무것도 안 채우면 확정이 계속 빈 자리로
    --   거절된다(코덱스 r42). 채우지 못하면 mini_mock_fill_slot 이 NO_CANDIDATE 로 통째로 되돌린다
    --   채운 자리를 곧바로 다시 버리지 않게 둘 중 하나만 한다(코덱스 r43)
    IF NOT EXISTS (SELECT 1 FROM exam.mini_mock_set_groups gg WHERE gg.set_id = p_set_id AND gg.slot = p_slot) THEN
      PERFORM exam.mini_mock_fill_slot(p_set_id, p_slot, '{}'::text[], v_avoid);
    ELSE
      BEGIN
        FOR g IN
          SELECT gg.slot, gg.unit_key, gg.rejected
            FROM exam.mini_mock_set_groups gg
           WHERE gg.set_id = p_set_id AND gg.slot = p_slot
        LOOP
          PERFORM exam.mini_mock_fill_slot(p_set_id, g.slot,
            CASE WHEN g.unit_key = ANY (g.rejected) THEN g.rejected ELSE g.rejected || g.unit_key END, v_avoid);
        END LOOP;
      EXCEPTION WHEN raise_exception THEN
        -- 대신 넣을 지문이 없어도, 바뀐 자리만 다시 뽑는 중이고 그 사이 옛 묶음이 되살아났으면 changed — 자동 확정이
        --   그날 실패로 끝내지 않고 미리보기부터 다시 본다(코덱스 r103). 옛 묶음은 이 블록이 되돌려 그대로 있다
        GET STACKED DIAGNOSTICS v_fill_hint = PG_EXCEPTION_HINT;
        IF p_only_stale AND v_fill_hint = 'no_candidate'
           AND EXISTS (SELECT 1 FROM exam.mini_mock_group_status(p_set_id) st WHERE st.slot = p_slot AND st.fresh) THEN
          RAISE EXCEPTION 'MINI_MOCK_CHANGED: 그 자리는 다시 쓸 수 있게 되었어요.' USING ERRCODE = 'P0001', HINT = 'changed';
        END IF;
        RAISE;
      END;
    END IF;
  ELSE
    -- 전체 — 버린 목록을 먼저 적어 두고 묶음을 모두 걷은 뒤 자리 차례로 다시 채운다. 걷지 않고 하나씩 바꾸면 자리마다
    --   아직 안 바꾼 다른 자리의 옛 묶음과 겹치는 후보를 피해, 바뀔 옛 묶음 때문에 맞는 조합을 놓친다(코덱스 29R).
    --   다시 채우는 자리는 앞서 새로 고른 자리하고만 겹침을 본다. 한 함수 안이라 실패하면 통째로 되돌아간다
    SELECT jsonb_object_agg(gg.slot,
             to_jsonb(CASE WHEN gg.unit_key = ANY (gg.rejected) THEN gg.rejected ELSE gg.rejected || gg.unit_key END))
      INTO v_rej
      FROM exam.mini_mock_set_groups gg
     WHERE gg.set_id = p_set_id;
    DELETE FROM exam.mini_mock_set_groups gg WHERE gg.set_id = p_set_id;
    FOREACH v_slot IN ARRAY exam.mini_mock_slots() LOOP
      PERFORM exam.mini_mock_fill_slot(p_set_id, v_slot,
        ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_rej -> v_slot, '[]'::jsonb))), v_avoid);
    END LOOP;
  END IF;
  -- 버린 묶음이 새 묶음을 고른 지금(같은 문장 차례 — 새 묶음을 고른 질의보다 뒤의 스냅샷)도 후보 밖인지 다시 본다.
  --   그림 잠금(mini_mock_hold_sources)은 이미 있는 파일 행만 잠가, 없던 파일의 올리기는 위 '아직 후보 밖' 판정 뒤에
  --   커밋될 수 있다 — 그러면 새로 고르는 질의는 되살아난 파일을 보는데 옛 묶음은 버린 목록에 들어갔다(코덱스 r44).
  --   이 판정 뒤에 커밋되는 올리기는 이 바꿔 뽑기의 어느 질의도 못 봤으니 '뽑은 뒤 복구' 로 차례가 맞는다
  IF p_only_stale AND v_old_key IS NOT NULL
     AND EXISTS (SELECT 1 FROM exam.mini_mock_units() c
                  WHERE CASE WHEN c.slot = p_slot AND c.unit_key = v_old_key AND c.problem_ids = v_old_ids
                             THEN exam.mini_mock_unit_ok(c.problem_ids, c.passage_id) ELSE false END) THEN
    RAISE EXCEPTION 'MINI_MOCK_CHANGED: 그 자리는 다시 쓸 수 있게 되었어요.' USING ERRCODE = 'P0001', HINT = 'changed';
  END IF;
  -- 토큰을 실은 단일·전체 바꿔 뽑기 — 새 묶음을 고른 뒤(그 질의보다 뒤의 스냅샷) 교체 전 묶음을 잠시 되돌려 토큰을 다시
  --   센다. 위의 토큰 대조는 새로 고르기 전 스냅샷이라, 없던 그림 파일의 올리기가 그 사이 커밋되면 새로 고르는 질의는
  --   되살아난 파일을 보는데 버린 묶음은 고친 묶음이었다(코덱스 r45). 다르면 changed 로 통째로 되돌린다.
  --   토큰 식은 판(revision)·벌 표를 보지 않아 위에서 올린 판이 대조를 흔들지 않는다
  IF p_expected_token IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(to_jsonb(gg)), '[]'::jsonb) INTO v_new_rows
      FROM exam.mini_mock_set_groups gg WHERE gg.set_id = p_set_id;
    DELETE FROM exam.mini_mock_set_groups gg WHERE gg.set_id = p_set_id;
    INSERT INTO exam.mini_mock_set_groups
      SELECT * FROM jsonb_populate_recordset(NULL::exam.mini_mock_set_groups, v_old_rows);
    IF p_expected_token IS DISTINCT FROM (
         SELECT md5(COALESCE(jsonb_agg(it.snapshot ORDER BY it.slot_ord, it.ord), '[]'::jsonb)::text || '|' || exam.mini_mock_ingest_stamp(p_set_id)
                    || '|' || exam.mini_mock_figure_stamp(p_set_id)
                    || '|' || COALESCE((SELECT string_agg(x.slot || ':' || x.fresh::text, ',' ORDER BY x.slot)
                                          FROM exam.mini_mock_group_status(p_set_id) x), ''))
           FROM exam.mini_mock_set_items(p_set_id) it) THEN
      RAISE EXCEPTION 'MINI_MOCK_CHANGED: 보던 사이 지문 내용이 바뀌었어요.' USING ERRCODE = 'P0001', HINT = 'changed';
    END IF;
    DELETE FROM exam.mini_mock_set_groups gg WHERE gg.set_id = p_set_id;
    INSERT INTO exam.mini_mock_set_groups
      SELECT * FROM jsonb_populate_recordset(NULL::exam.mini_mock_set_groups, v_new_rows);
  END IF;

  RETURN v_set.revision + 1;
EXCEPTION WHEN lock_not_available THEN
  -- 원본 잠금(mini_mock_hold_sources)이 고른 busy 안내는 그대로, 그 밖의 잠금 시간 초과는 일반 busy 로
  GET STACKED DIAGNOSTICS v_busy_msg = MESSAGE_TEXT, v_busy_hint = PG_EXCEPTION_HINT;
  IF v_busy_hint = 'busy' THEN
    RAISE EXCEPTION '%', v_busy_msg USING ERRCODE = '55P03', HINT = 'busy';
  END IF;
  RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 누가 회차를 뽑거나 확정하는 중이에요. 잠시 뒤 다시 눌러 주세요.' USING ERRCODE = '55P03', HINT = 'busy';
END;
$$;

-- 미리보기 — 벌·자리별 묶음·학년판 자리 차례·확정한 문제지·내용 지문(token).
--   초안은 지금 원본으로 굳힌 스냅샷이고 token 은 확인 완료가 실어 보낼 값이다(확정 때 같은 식으로 다시 센다).
--   확정한 벌은 자리별 출처 줄만 쓴다(확정 때 굳힌 문제지 항목에서) — 학년판은 화면이 그 문제지를 열어 보인다
--   (인쇄물은 그 항목이다 — 자리에서 다시 짜 맞추면 원본이 그새 고쳐진 만큼 어긋난다). token 은 NULL
CREATE OR REPLACE FUNCTION exam.mini_mock_preview(p_set_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_set    exam.mini_mock_sets%ROWTYPE;
  v_groups JSONB;
  v_token  TEXT;
  v_figs   TEXT[];
  v_fslots JSONB;
BEGIN
  SELECT * INTO v_set FROM exam.mini_mock_sets s WHERE s.id = p_set_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_set.status = 'confirmed' THEN
    WITH si AS MATERIALIZED (SELECT x.slot, x.ord, x.snapshot FROM exam.mini_mock_saved_items(p_set_id) x)
    SELECT jsonb_agg(jsonb_build_object(
             'slot', g.slot, 'fresh', true, 'rejectedCount', cardinality(g.rejected),
             'items', COALESCE((SELECT jsonb_agg(si.snapshot ORDER BY si.ord) FROM si WHERE si.slot = g.slot), '[]'::jsonb))
             ORDER BY array_position(exam.mini_mock_slots(), g.slot))
      INTO v_groups
      FROM exam.mini_mock_set_groups g
     WHERE g.set_id = p_set_id;
  ELSE
    -- 한 문장 — 묶음 판정·스냅샷·지문이 같은 스냅샷을 본다
    WITH it AS MATERIALIZED (SELECT x.slot, x.slot_ord, x.ord, x.snapshot FROM exam.mini_mock_set_items(p_set_id) x),
         st AS MATERIALIZED (SELECT x.slot, x.fresh FROM exam.mini_mock_group_status(p_set_id) x)
    --   초안은 다섯 자리 전부 — 빈 자리도 빈 항목·fresh=false 로 보여 그 자리 바꿔 뽑기 단추가 나온다(코덱스 r43)
    SELECT (SELECT jsonb_agg(jsonb_build_object(
                     'slot', s.slot, 'fresh', COALESCE(st.fresh, false),
                     'rejectedCount', COALESCE(cardinality(g.rejected), 0),
                     'items', COALESCE((SELECT jsonb_agg(it.snapshot ORDER BY it.ord) FROM it WHERE it.slot = s.slot),
                                       '[]'::jsonb))
                     ORDER BY s.n)
              FROM unnest(exam.mini_mock_slots()) WITH ORDINALITY AS s(slot, n)
              LEFT JOIN exam.mini_mock_set_groups g ON g.set_id = p_set_id AND g.slot = s.slot
              LEFT JOIN st ON st.slot = s.slot),
           (SELECT md5(COALESCE(jsonb_agg(it.snapshot ORDER BY it.slot_ord, it.ord), '[]'::jsonb)::text || '|' || exam.mini_mock_ingest_stamp(p_set_id)
                    || '|' || exam.mini_mock_figure_stamp(p_set_id)
                    || '|' || COALESCE((SELECT string_agg(st.slot || ':' || st.fresh::text, ',' ORDER BY st.slot) FROM st), ''))
              FROM it),
           (SELECT array_agg(x.path ORDER BY x.path) FROM exam.mini_mock_figure_paths(p_set_id) AS x(path)),
           -- 그림 → 그 그림을 쓰는 자리 — 자동 확정이 깨진 그림을 만나면 그 자리만 다시 뽑는다(코덱스 r36).
           --   mini_mock_figure_paths 와 같은 경로 규칙(빈 경로 뺌)
           (SELECT jsonb_object_agg(fs.path, fs.slots)
              FROM (SELECT f.path, jsonb_agg(DISTINCT g.slot) AS slots
                      FROM exam.mini_mock_set_groups g
                     CROSS JOIN LATERAL unnest(g.problem_ids) AS t(pid)
                      JOIN exam.problems p       ON p.id = t.pid
                      LEFT JOIN exam.passages ps ON ps.id = p.passage_id
                     CROSS JOIN LATERAL unnest(COALESCE(p.figure_paths, '{}') || COALESCE(ps.figure_paths, '{}')) AS f(path)
                     WHERE g.set_id = p_set_id AND NOT exam.mini_mock_blank_path(f.path)
                     GROUP BY f.path) fs)
      INTO v_groups, v_token, v_figs, v_fslots;
  END IF;

  RETURN jsonb_build_object(
    'id', v_set.id, 'year', v_set.year, 'round', v_set.round, 'status', v_set.status, 'revision', v_set.revision,
    'confirmedBy', v_set.confirmed_by, 'confirmedAt', v_set.confirmed_at, 'autoConfirmed', v_set.auto_confirmed,
    'token', v_token,
    -- 확인 전 벌의 그림 경로 — 자동 확정(학원 시스템)이 그림을 실제로 열어 본 뒤 이 token 을 실어 확정한다(코덱스 r30)
    'figures', to_jsonb(COALESCE(v_figs, '{}')),
    'figureSlots', COALESCE(v_fslots, '{}'::jsonb),
    'groups', COALESCE(v_groups, '[]'::jsonb),
    'editions', jsonb_build_object(
      '중1', to_jsonb(exam.mini_mock_edition_slots('중1')),
      '중2', to_jsonb(exam.mini_mock_edition_slots('중2')),
      '중3', to_jsonb(exam.mini_mock_edition_slots('중3'))),
    'papers', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('grade', m.grade, 'paperId', m.paper_id, 'subtypeId', m.subtype_id)
                       ORDER BY m.grade)
        FROM exam.mini_mock_papers m WHERE m.set_id = p_set_id), '[]'::jsonb));
END;
$$;

-- 확정 — 학년판 문제지 세 장 + 학원 시스템 등록 × 3, 한 트랜잭션. p_user 가 NULL 이면 자동 확정(주인 = 원장)
--   선생님 확인(p_user 있음)은 미리보기의 token 을 실어야 한다 — 그사이 원본이 고쳐졌으면 거절(changed)
--   이미 확정했으면 판과 무관하게 그 결과를 그대로 돌려준다(멱등 — 자동 확정과 선생님 확인이 겹쳐도 한 번만)
--   p_lock_wait_ms: 공용 잠금을 기다릴 시간(NULL = 3초 — mini_mock_take_lock). 인자를 더하며 옛 판을 지운다(오버로드 금지)
DROP FUNCTION IF EXISTS exam.mini_mock_confirm(uuid, uuid, integer);
DROP FUNCTION IF EXISTS exam.mini_mock_confirm(uuid, uuid, integer, text);
CREATE OR REPLACE FUNCTION exam.mini_mock_confirm(
  p_set_id UUID, p_user UUID, p_expected_revision INT, p_expected_token TEXT DEFAULT NULL, p_lock_wait_ms INT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
DECLARE
  v_set    exam.mini_mock_sets%ROWTYPE;
  v_owner  UUID;
  v_stale  TEXT;
  v_slots  INT;
  v_items  JSONB;
  v_token  TEXT;
  v_grade  TEXT;
  v_ed     JSONB;
  v_paper  UUID;
  v_item_ids UUID[];
  v_sub    UUID;
  v_key    JSONB;
  v_areas  JSONB;
  v_total  INT;
  v_title  TEXT;
  v_lk_fig UUID[];
  v_fig_new BOOLEAN;
  v_busy_msg  TEXT;
  v_busy_hint TEXT;
  v_hdr    JSONB;
  v_cal    BIGINT;
BEGIN
  -- 공용 자문 잠금(p_lock_wait_ms 까지, 코덱스 r35·r36), 쥔 뒤의 표 잠금(회차 FOR UPDATE · 문항 쓰기 · 문제지 INSERT …)은
  --   3초까지 — 기다리면 모든 회차의 뽑기·확정이 함께 멈춘다(코덱스 r34). 넘으면 busy 로 돌려준다(이 트랜잭션에만)
  --   공용 잠금을 못 잡은 것도 busy 로 — 바깥 처리기는 아래 BEGIN 안만 받는다(코덱스 r38). 작은 블록이 정상으로 끝나면
  --   그 안에서 잡은 자문 잠금은 트랜잭션 끝까지 남는다
  BEGIN
    PERFORM exam.mini_mock_take_lock(p_lock_wait_ms);
  EXCEPTION WHEN lock_not_available THEN
    RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 누가 회차를 뽑거나 확정하는 중이에요. 잠시 뒤 다시 눌러 주세요.' USING ERRCODE = '55P03', HINT = 'busy';
  END;
  BEGIN

  SELECT * INTO v_set FROM exam.mini_mock_sets s WHERE s.id = p_set_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MINI_MOCK_NOT_FOUND: 회차를 찾지 못했어요.' USING ERRCODE = 'P0002', HINT = 'not_found';
  END IF;
  IF v_set.status = 'confirmed' THEN
    RETURN jsonb_build_object('already', true, 'revision', v_set.revision);
  END IF;
  IF p_expected_revision IS DISTINCT FROM v_set.revision THEN
    RAISE EXCEPTION 'MINI_MOCK_CONFLICT: 그 사이 다른 선생님이 바꿨어요.' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;

  IF p_user IS NULL THEN
    -- ⚠️ 리터럴은 src/lib/constants.ts ADMIN_EMAIL 과 같아야 한다(mini-mock/sql-mirror.test 가 대조한다)
    SELECT u.id INTO v_owner FROM auth.users u WHERE u.email = 'ara0723@araeducation.co.kr';
  ELSE
    SELECT u.id INTO v_owner FROM auth.users u WHERE u.id = p_user;
  END IF;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'MINI_MOCK_INVALID: 확인한 사람을 찾지 못했어요.' USING ERRCODE = 'check_violation', HINT = 'invalid';
  END IF;

  -- 자동 확정(p_user NULL — 학원 시스템 아침 브리핑)은 기한(시험 주 5일 전)을 셀 때 **먼저** 읽은 달력 판을 헤더
  --   `x-ara-mini-mock-rev` 로 싣는다. 판 행(학원 시스템 mig649)을 FOR SHARE 로 잡고 견준다 — 쉬는 주·내신 기간·방학을 바꾸는
  --   트랜잭션은 그 행을 UPDATE 하므로, 확정이 끝날 때까지 달력이 못 바뀌고 이미 바뀌었으면 옛 기한으로 확정하지 않는다
  --   (코덱스 a25 — 크론이 기한을 센 직후 그 주를 쉬는 주로 바꾸면 한 주 밀린 시험을 미리 확정했다). 헤더가 없거나 못 읽으면 거절
  IF p_user IS NULL THEN
    BEGIN
      v_hdr := current_setting('request.headers', true)::jsonb;
    EXCEPTION WHEN others THEN
      v_hdr := NULL;
    END;
    PERFORM exam.mini_mock_lock_budget();
    SELECT r.rev INTO v_cal FROM public.mini_mock_calendar_rev r WHERE r.id = 1 FOR SHARE;
    IF v_cal IS NULL OR v_hdr IS NULL OR jsonb_typeof(v_hdr) <> 'object'
       OR (v_hdr ->> 'x-ara-mini-mock-rev') IS DISTINCT FROM v_cal::text THEN
      RAISE EXCEPTION 'MINI_MOCK_CALENDAR_CHANGED: 쉬는 주·내신 기간·방학이 그 사이 바뀌었어요. 다음 실행에서 기한을 다시 세요.'
        USING ERRCODE = 'P0001', HINT = 'calendar';
    END IF;
  END IF;

  -- 원본·그림을 잠근 뒤 본다 — 검사·스냅샷·지문이 같은 상태를 봐야 한다(sql/68 의 까닭). 적재기와 줄 서기·행 잠금·
  --   옮겨진 부모·그림 파일 잠금은 mini_mock_hold_sources 한 곳(바꿔 뽑기와 같이 쓴다, 코덱스 r38). 보류 여부는 아래
  --   묶음 판정(후보 함수가 보류를 뺀다)이 잠금 뒤에 다시 본다
  v_lk_fig := exam.mini_mock_hold_sources(p_set_id);

  -- 한 문장 — 묶음 판정·자리 수·스냅샷·지문, 그리고 그때 보이는 그림 행이 잠근 행인지가 같은 스냅샷을 본다(뒤의 쓰기는
  --   이 결과만 쓴다). 잠글 때 없던 경로에 파일이 막 올라왔으면(커밋됨) 이 문장의 묶음 판정은 그 파일을 '있음' 으로 보지만
  --   잠그지 못했다 — 그 뒤 지워질 수 있으니 같은 문장에서 잠근 집합 밖의 행을 찾아 다시 누르게 한다. 따로 된 문장으로
  --   다시 보면 그 사이 지워진 행은 안 보여 그림이 빠진 문제지가 확정됐다. 잠근 행은 못 지우고 (버킷, 이름)은 하나뿐이다
  WITH st AS MATERIALIZED (SELECT x.slot, x.fresh FROM exam.mini_mock_group_status(p_set_id) x),
       it AS MATERIALIZED (SELECT x.* FROM exam.mini_mock_set_items(p_set_id) x)
  SELECT (SELECT string_agg(st.slot, ', ' ORDER BY array_position(exam.mini_mock_slots(), st.slot))
            FROM st WHERE NOT st.fresh),
         (SELECT count(*)::int FROM exam.mini_mock_set_groups gg WHERE gg.set_id = p_set_id),
         (SELECT jsonb_agg(jsonb_build_object(
                   'slot', it.slot, 'ord', it.ord, 'problem_id', it.problem_id, 'passage_id', it.passage_id,
                   'answer', it.answer, 'area_path', to_jsonb(it.area_path), 'snapshot', it.snapshot)
                   ORDER BY it.slot_ord, it.ord)
            FROM it),
         (SELECT md5(COALESCE(jsonb_agg(it.snapshot ORDER BY it.slot_ord, it.ord), '[]'::jsonb)::text || '|' || exam.mini_mock_ingest_stamp(p_set_id)
                    || '|' || exam.mini_mock_figure_stamp(p_set_id)
                    || '|' || COALESCE((SELECT string_agg(st.slot || ':' || st.fresh::text, ',' ORDER BY st.slot) FROM st), ''))
              FROM it),
         EXISTS (SELECT 1 FROM storage.objects o
                  WHERE o.bucket_id = 'exam-problem-bank'
                    AND o.name IN (SELECT x.path FROM exam.mini_mock_figure_paths(p_set_id) AS x(path))
                    AND NOT (o.id = ANY (v_lk_fig)))
    INTO v_stale, v_slots, v_items, v_token, v_fig_new;

  IF v_fig_new THEN
    RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 그 그림을 올리는 중이에요.' USING ERRCODE = '55P03', HINT = 'busy';
  END IF;

  IF v_stale IS NOT NULL THEN
    RAISE EXCEPTION 'MINI_MOCK_STALE: 뽑은 뒤 바뀐 지문이 있어요(%) — 그 자리를 바꿔 뽑아 주세요.', v_stale
      USING ERRCODE = 'P0001', HINT = 'stale', DETAIL = v_stale;
  END IF;
  IF v_slots <> cardinality(exam.mini_mock_slots()) THEN
    RAISE EXCEPTION 'MINI_MOCK_INVALID: 비어 있는 자리가 있어요.' USING ERRCODE = 'check_violation', HINT = 'invalid';
  END IF;
  -- 그림이 든 벌은 자동 확정도 token 을 실어야 한다 — DB 는 파일이 '있다' 만 알고 열리는지는 모른다. 학원 시스템이 미리보기의
  --   그림을 실제로 열어 본 뒤 그 token 으로 확정하고, 그 사이 그림이 바뀌었으면 아래 대조가 거절한다(코덱스 r30)
  IF p_user IS NULL AND p_expected_token IS NULL
     AND EXISTS (SELECT 1 FROM exam.mini_mock_figure_paths(p_set_id)) THEN
    RAISE EXCEPTION 'MINI_MOCK_UNCHECKED: 그림을 열어 보지 않고는 자동 확정하지 않아요.' USING ERRCODE = 'P0001', HINT = 'unchecked';
  END IF;
  IF (p_user IS NOT NULL OR p_expected_token IS NOT NULL) AND p_expected_token IS DISTINCT FROM v_token THEN
    RAISE EXCEPTION 'MINI_MOCK_CHANGED: 보던 사이 지문 내용이 바뀌었어요.' USING ERRCODE = 'P0001', HINT = 'changed';
  END IF;

  -- 이미 등록된 세 학년 회차 행의 성적 잠금을 회차 id 차례로 먼저 잡는다 — 등록 RPC 는 학년 차례(중1→중3)로 잡는데
  --   클리닉 여러 회차 저장(mig645 save_mini_mock_wrong_sets)은 id 차례로 잡아, 둘이 엇갈리면 교착한다(코덱스 18R).
  --   등록 RPC 가 다시 잡는 것은 같은 트랜잭션이라 그대로 지나간다. 아직 없는 회차는 아무도 성적을 못 넣으니 상관없다
  --   ⚠️ 그 앞에 세 학년의 학년·연도 폴더 잠금(등록 RPC 와 같은 열쇠·같은 학년 차례)을 먼저 잡는다 — 등록 RPC 는 폴더 잠금 →
  --   회차 성적 잠금 차례라, 회차 잠금을 먼저 쥐면 따로 들어온 등록 호출과 엇갈려 교착한다(코덱스 19R)
  --   ⚠️ 기다리지 않는다 — 위의 전체 회차 공용 잠금을 쥔 채 학원 쪽 잠금(클리닉 일괄 성적 저장 등)을 기다리면 다른 회차의
  --   뽑기·바꿔 뽑기·확정까지 멈춘다(코덱스 r33). 못 잡으면 busy 로 되돌리고 다시 누르게 한다. 같은 트랜잭션의 자문 잠금은
  --   다시 잡아도 바로 지나가므로 등록 RPC(mig646)의 같은 열쇠 잠금은 기다리지 않는다
  FOREACH v_grade IN ARRAY ARRAY['중1', '중2', '중3'] LOOP
    IF NOT pg_try_advisory_xact_lock(hashtext('mini_mock_year_folder'), hashtext(v_grade || ':' || v_set.year::text)) THEN
      RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 학원 시스템이 그 학년 회차를 고치는 중이에요.' USING ERRCODE = '55P03', HINT = 'busy';
    END IF;
  END LOOP;
  FOR v_sub IN
    SELECT r.id
      FROM public.exam_subtype f
      JOIN public.exam_subtype r ON r.parent_id = f.id
     WHERE f.is_mini_mock AND f.mini_mock_year = v_set.year AND f.exam_type IS NULL
       AND f.mini_mock_grade IN ('중1', '중2', '중3')
       AND r.round_number = v_set.round AND r.exam_type IS NOT NULL
     ORDER BY r.id::text
  LOOP
    IF NOT pg_try_advisory_xact_lock(public.vocab_format_lock_key(v_sub)) THEN
      RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 누가 그 회차 성적을 저장하는 중이에요.' USING ERRCODE = '55P03', HINT = 'busy';
    END IF;
  END LOOP;

  -- 등록 RPC 안의 행 잠금(폴더·회차 행·성적 행)도 오래 기다리지 않는다 — 쓰기마다 바로 앞에서 남은 시간으로 한도를 다시 건다(코덱스 r97).
  --   등록 RPC 한 번 안에서 잠금을 여럿 기다리면 7초를 넘을 수 있다 — 그때는 DB 문장 시한(57014)이 끊고 통째로 되돌아간다
  BEGIN
  FOREACH v_grade IN ARRAY ARRAY['중1', '중2', '중3'] LOOP
    PERFORM exam.mini_mock_lock_budget();
    -- 학년판 — 자리 차례 → 묶음 안 번호 차례로 1..N
    SELECT jsonb_agg(to_jsonb(n) ORDER BY n.no) INTO v_ed
      FROM (
        SELECT row_number() OVER (ORDER BY e.ord, x.ord)::int AS no,
               x.slot, x.problem_id, x.passage_id, x.answer, x.area_path, x.snapshot
          FROM jsonb_to_recordset(v_items)
               AS x(slot text, ord int, problem_id uuid, passage_id uuid, answer text, area_path jsonb, snapshot jsonb)
          JOIN unnest(exam.mini_mock_edition_slots(v_grade)) WITH ORDINALITY AS e(slot, ord) ON e.slot = x.slot
      ) n;
    v_total := jsonb_array_length(v_ed);
    v_title := format('미니 모의고사 %s-%s회 · %s',
                      lpad((v_set.year % 100)::text, 2, '0'), lpad(v_set.round::text, 2, '0'), v_grade);

    -- created_at: 시험지 머리글의 'N학년도'(앱 coverYearOf — 브라우저 지역 시각의 연도)가 만든 날짜의 연도다 —
    --   지금 시각을 그 학원연도 안(1월 1일 12:00 UTC ~ 12월 31일 00:00 UTC — UTC−12 ~ UTC+14 어디서 읽어도 그해)으로
    --   조인다. 그해 안에 확정하면 실제 시각 그대로라 문제지 목록의 최근순이 맞고, 12월에 다음 해 1회를 확정하면 1월 1일,
    --   해를 넘겨 확정하면 12월 31일. 앱 miniMockPaperCreatedAt 과 같은 식
    INSERT INTO exam.problem_papers (title, settings, total_questions, source_labels, user_id, created_at)
    SELECT v_title,
           exam.paper_settings_normalized(
             '{"columns": 2, "showScore": false, "showSource": false, "omr": false}'::jsonb),
           v_total,
           COALESCE(ARRAY(
             SELECT DISTINCT exam.paper_source_label(r.snapshot -> 'source')
               FROM jsonb_to_recordset(v_ed) AS r(snapshot jsonb)
              ORDER BY 1), '{}'),
           v_owner,
           LEAST(GREATEST(now(), make_timestamptz(v_set.year, 1, 1, 12, 0, 0, 'UTC')),
                 make_timestamptz(v_set.year, 12, 31, 0, 0, 0, 'UTC'))
    RETURNING id INTO v_paper;

    PERFORM exam.mini_mock_lock_budget();
    WITH ins AS (
      INSERT INTO exam.problem_paper_items (paper_id, order_index, problem_id, passage_id, snapshot)
      SELECT v_paper, r.no - 1, r.problem_id, r.passage_id, r.snapshot
        FROM jsonb_to_recordset(v_ed) AS r(no int, problem_id uuid, passage_id uuid, snapshot jsonb)
      RETURNING id, order_index
    )
    SELECT array_agg(ins.id ORDER BY ins.order_index) INTO v_item_ids FROM ins;

    -- 정답표·영역 — 번호는 학년판 안의 자리(1..N). 영역 4단: 대영역(자리) > 영역 > 상세 > 더 상세
    SELECT jsonb_agg(jsonb_build_object('no', r.no, 'answer', r.answer, 'score', 0, 'type', '객관식') ORDER BY r.no),
           jsonb_object_agg(r.no::text, jsonb_strip_nulls(jsonb_build_object(
             'area',   exam.mini_mock_slot_area(r.slot),
             'sub',    NULLIF(r.area_path ->> 1, ''),
             'detail', NULLIF(r.area_path ->> 2, ''),
             'extra',  NULLIF(r.area_path ->> 3, ''))))
      INTO v_key, v_areas
      FROM jsonb_to_recordset(v_ed) AS r(no int, slot text, answer text, area_path jsonb);

    PERFORM exam.mini_mock_lock_budget();
    SELECT rr.subtype_id INTO v_sub
      FROM public.register_mini_mock_exam(
        v_grade, v_set.year, v_set.round, v_paper,
        format('%s 미니 모의고사 %s회', v_grade, v_set.round),
        v_key, v_total, v_areas, v_owner) rr;

    PERFORM exam.mini_mock_lock_budget();
    INSERT INTO exam.mini_mock_papers (set_id, grade, paper_id, subtype_id, item_ids)
    VALUES (p_set_id, v_grade, v_paper, v_sub, v_item_ids);
  END LOOP;
  -- 교착(40P01)도 다시 할 수 있는 busy 로 — 학원 쪽 잠금과 엇갈려 한쪽이 끊긴 것이다(코덱스 r36)
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
    RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 학원 시스템에서 그 회차를 쓰는 중이에요.' USING ERRCODE = '55P03', HINT = 'busy';
  END;

  UPDATE exam.mini_mock_sets
     SET status = 'confirmed', confirmed_by = p_user, confirmed_at = now(),
         auto_confirmed = (p_user IS NULL), revision = revision + 1, updated_at = now()
   WHERE id = p_set_id;

  RETURN jsonb_build_object('already', false, 'revision', v_set.revision + 1);
  EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
    -- 안쪽에서 이미 고른 busy 안내는 그대로, 그 밖의 잠금 시간 초과·교착(코덱스 r36)은 일반 busy 로
    GET STACKED DIAGNOSTICS v_busy_msg = MESSAGE_TEXT, v_busy_hint = PG_EXCEPTION_HINT;
    IF v_busy_hint = 'busy' THEN
      RAISE EXCEPTION '%', v_busy_msg USING ERRCODE = '55P03', HINT = 'busy';
    END IF;
    RAISE EXCEPTION 'MINI_MOCK_BUSY: 지금 누가 그 회차를 쓰는 중이에요. 잠시 뒤 다시 눌러 주세요.' USING ERRCODE = '55P03', HINT = 'busy';
  END;
END;
$$;

-- 확정한 미니 모의고사 문제지인가 — 문제지 보기 화면이 인쇄 처음 값(수능형 + 묻는 작품만)을 정할 때 묻는다.
-- 제목으로 가르면 제목을 고친 문제지는 여는 길(회차 화면 링크 / 문제지 목록)에 따라 다르게 인쇄됐다(코덱스 r38).
-- 표와 같이 서비스 롤 전용이다 — 화면은 세션을 확인하는 앱 라우트(/api/mini-mock/paper/[id])를 거쳐 묻는다. 브라우저 롤에
-- 열면 학원 밖 주소 검사(is_allowed_domain)만 남아 세션 검증·감사를 다른 함수들과 다르게 비켜 간다(코덱스 r41).
CREATE OR REPLACE FUNCTION exam.is_mini_mock_paper(p_paper_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
BEGIN
  IF p_paper_id IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM exam.mini_mock_papers m WHERE m.paper_id = p_paper_id);
END;
$$;
REVOKE ALL ON FUNCTION exam.is_mini_mock_paper(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION exam.is_mini_mock_paper(uuid) TO service_role;

DO $revoke$
DECLARE
  f TEXT;
BEGIN
  -- 내부 함수 — 아무 롤에도 열지 않는다
  FOREACH f IN ARRAY ARRAY[
    'exam.mini_mock_slots()',
    'exam.mini_mock_edition_slots(text)',
    'exam.mini_mock_slot_area(text)',
    'exam.mini_mock_units()',
    'exam.mini_mock_unit_ok(uuid[], uuid)',
    'exam.mini_mock_candidates()',
    'exam.mini_mock_pick_slot(uuid, text, text[])',
    'exam.mini_mock_fill_slot(uuid, text, text[], text[])',
    'exam.mini_mock_group_status(uuid)',
    'exam.mini_mock_set_items(uuid)',
    'exam.mini_mock_saved_items(uuid)',
    'exam.mini_mock_ingest_stamp(uuid)',
    'exam.mini_mock_figure_paths(uuid)',
    'exam.mini_mock_figure_stamp(uuid)',
    'exam.mini_mock_lock_budget()',
    'exam.mini_mock_take_lock(integer)',
    'exam.mini_mock_hold_sources(uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f);
  END LOOP;
  -- 공개 함수 — service_role 만(앱 라우트 requireSession → supabaseAdmin, 학원 시스템 아침 브리핑)
  FOREACH f IN ARRAY ARRAY[
    'exam.mini_mock_generate(integer, integer, integer)',
    'exam.mini_mock_redraw(uuid, text, integer, integer, text, boolean)',
    'exam.mini_mock_preview(uuid)',
    'exam.mini_mock_confirm(uuid, uuid, integer, text, integer)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$revoke$;

-- ---------------------------------------------
-- 5. 확정한 문제지의 문항 — 빼기·더하기·스냅샷 바꾸기·차례 바꾸기를 막는다(인쇄물과 학원 정답표가 어긋난다)
--    된다: 원본이 지워져 problem_id·passage_id 가 NULL 이 되는 것, sql/142 고치기 RPC 의 order_index 옮겼다
--          되돌리기(끝에서 차례가 같으면 — ⑥)
--    ⚠️ 스냅샷은 **통째로** 굳힌다. 18~26R 동안 '글 오타 고치기는 열고 인쇄가 바뀌는 고치기만 막기'(그림 자리·태그 뼈대·
--    빈 본문·JSON 모양 …)를 칸마다 더했지만, 〈보기〉 상자 안 글만 비우기처럼 인쇄되는 문항을 바꾸는 고치기가 라운드마다
--    새로 나왔다. 확정한 회차는 학원 정답표가 붙은 인쇄물이라, 오타 정정은 선지·그림과 같이 이 트리거를 잠깐 끄고 그 자리만
--    고친다(일괄 오타 SQL 은 미니 모의고사 문제지에서 이 오류로 멈춘다 — 그 행만 빼고 다시 돌린다)
-- ---------------------------------------------
-- 개발 중 판의 보조 함수(그림 목록 길이)
DROP FUNCTION IF EXISTS exam.mini_mock_json_count(jsonb);

CREATE OR REPLACE FUNCTION exam.mini_mock_papers_freeze_items()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM exam.mini_mock_papers m WHERE m.paper_id = NEW.paper_id) THEN
      RAISE EXCEPTION '미니 모의고사 문제지는 문항을 더할 수 없어요 — 학원 성적 정답표와 어긋나요.'
        USING ERRCODE = '55000', HINT = 'mini_mock';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM exam.mini_mock_papers m WHERE m.paper_id = OLD.paper_id) THEN
      RAISE EXCEPTION '미니 모의고사 문제지는 문항을 뺄 수 없어요 — 학원 성적 정답표와 어긋나요.'
        USING ERRCODE = '55000', HINT = 'mini_mock';
    END IF;
    RETURN OLD;
  END IF;

  IF EXISTS (SELECT 1 FROM exam.mini_mock_papers m WHERE m.paper_id IN (OLD.paper_id, NEW.paper_id))
     AND (NEW.id IS DISTINCT FROM OLD.id
          OR NEW.paper_id IS DISTINCT FROM OLD.paper_id
          OR (NEW.problem_id IS NOT NULL AND NEW.problem_id IS DISTINCT FROM OLD.problem_id)
          OR (NEW.passage_id IS NOT NULL AND NEW.passage_id IS DISTINCT FROM OLD.passage_id)
          OR NEW.snapshot IS DISTINCT FROM OLD.snapshot) THEN
    RAISE EXCEPTION '미니 모의고사 문제지는 확정한 뒤 문항을 바꿀 수 없어요 — 학원 성적 정답표와 어긋나요.'
      USING ERRCODE = '55000', HINT = 'mini_mock';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_papers_freeze_items() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE TRIGGER mini_mock_papers_freeze_items
  BEFORE INSERT OR UPDATE OR DELETE ON exam.problem_paper_items
  FOR EACH ROW EXECUTE FUNCTION exam.mini_mock_papers_freeze_items();

-- ---------------------------------------------
-- 6. 차례는 트랜잭션 끝에서 본다 — 고치기 RPC 가 order_index 를 잠깐 옮겼다 되돌려도 되게
-- ---------------------------------------------
CREATE OR REPLACE FUNCTION exam.mini_mock_papers_check_order()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = exam, pg_temp
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM exam.mini_mock_papers m
              WHERE m.paper_id = NEW.paper_id
                AND m.item_ids IS DISTINCT FROM (SELECT array_agg(i.id ORDER BY i.order_index)
                                                  FROM exam.problem_paper_items i
                                                 WHERE i.paper_id = m.paper_id)) THEN
    RAISE EXCEPTION '미니 모의고사 문제지는 문항 차례를 바꿀 수 없어요 — 학원 성적 정답표와 어긋나요.'
      USING ERRCODE = '55000', HINT = 'mini_mock';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION exam.mini_mock_papers_check_order() FROM PUBLIC, anon, authenticated, service_role;

-- 이미 있으면 그대로 둔다(함수 본문은 위 CREATE OR REPLACE 가 바꾼다) — 지우고 다시 만들면 ACCESS EXCLUSIVE 로
--   올라가, 고치기 RPC(sql/142)가 항목을 읽고 쓰려는 사이에 교착할 수 있다. 제약 트리거는 OR REPLACE 를 못 쓴다
DO $order$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'exam.problem_paper_items'::regclass
                    AND tgname = 'mini_mock_papers_check_order' AND NOT tgisinternal) THEN
    CREATE CONSTRAINT TRIGGER mini_mock_papers_check_order
      AFTER UPDATE ON exam.problem_paper_items
      DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION exam.mini_mock_papers_check_order();
  END IF;
END
$order$;

-- ---------------------------------------------
-- 7. 적용 확인 — 정의·판정 함수가 기대대로인가
--    자리별 후보 수는 여기서 세지 않는다. 본문을 모두 보느라 몇 초가 걸려, 커밋 앞이면 그동안 문제지 저장이 표 잠금을
--    기다리고(코덱스 r95), 커밋 뒤면 세다 실패했을 때 실행기가 이미 적용된 파일을 실패로 알린다. 적용 뒤 따로 본다(읽기 전용):
--      SELECT slot, count(*) FROM exam.mini_mock_candidates() GROUP BY slot;
-- ---------------------------------------------
DO $check$
DECLARE
  v_body TEXT := repeat('본문이다', 12); -- 작품 구역의 길이 하한(40자)을 넘는 글
  r RECORD;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'exam.mini_mock_papers'::regclass AND conname = 'mini_mock_papers_subtype_id_fkey'
                    AND contype = 'f' AND confrelid = 'public.exam_subtype'::regclass AND confdeltype = 'r') THEN
    RAISE EXCEPTION 'mini_mock_papers.subtype_id 외래 키(지우기 막음)가 없어요';
  END IF;
  -- 그림 판정 — 표준 꼴만 읽고, 못 읽는 자리표시자·없는 파일은 통과시키지 않는다
  IF exam.mini_mock_figures_ok('<figure data-figure="&#49;"></figure>', '{}')
     OR exam.mini_mock_figures_ok('<p>가</p><figure class="x" data-figure=''1''></figure>', '{}') IS NOT FALSE
     OR exam.mini_mock_figures_ok('', ARRAY['__mini_mock_check__/없는-파일.jpg'])
     OR NOT exam.mini_mock_figures_ok('<p>그림 없음</p>', '{}')
     -- 속성값 속·다른 태그의 'data-figure' 글자(옛 파서가 원본에서 읽는다)
     OR exam.mini_mock_figures_ok('<figure data-figure="1" title="data-figure=2"></figure>', '{}')
     OR exam.mini_mock_figures_ok('<p data-figure="1">가</p>', '{}')
     -- 학교 프린트 경로는 파일이 있어도 받지 않는다(선생님이 지울 수 있다)
     OR exam.mini_mock_figures_ok('', ARRAY['print-scans/__mini_mock_check__.jpg'])
     -- 속성값의 엔티티는 정화기가 풀어 원본 글자와 갈린다(코덱스 29R)
     OR exam.mini_mock_figures_ok('<figure title="&lt;" data-figure="1"></figure>', '{}')
     OR exam.mini_mock_markup_plain('<p title="&quot;">가</p>')
     OR NOT exam.mini_mock_markup_plain('<p>A &amp; B</p>')
     -- 그림 파일인지(mimetype) 본다 — PDF 경로를 그림으로 굳히지 않게(코덱스 29R)
     OR pg_get_functiondef('exam.mini_mock_figures_ok(text,text[])'::regprocedure) NOT LIKE '%''mimetype''%image/%' THEN
    RAISE EXCEPTION 'mini_mock_figures_ok 판정이 기대와 달라요';
  END IF;
  -- 복합 지문 — 작품 구역이 비면 뺀다(안쪽 [A] 상자의 글·경로 있는 그림은 본문), 닫는 태그가 없어도 뺀다(코덱스 r39)
  IF NOT exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="가"><blockquote data-box="A"><p>@</p></blockquote></blockquote><blockquote data-box="나"><p>@</p></blockquote>', '@', v_body),
       '[{"label":"가","title":"x"},{"label":"나","title":"y"}]', '{}')
     OR NOT exam.mini_mock_work_boxes_ok('<blockquote data-box="가"><figure data-figure="1"></figure></blockquote>',
       '[{"label":"가","title":"x"}]', ARRAY['a.png'])
     OR exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="가"><p> </p></blockquote><blockquote data-box="나"><p>@</p></blockquote>', '@', v_body),
       '[{"label":"가","title":"x"},{"label":"나","title":"y"}]', '{}')
     OR exam.mini_mock_work_boxes_ok('<blockquote data-box="가"><figure data-figure="1"></figure></blockquote>',
       '[{"label":"가","title":"x"}]', ARRAY[''])
     OR exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="가"><p>@</p>', '@', v_body), '[{"label":"가","title":"x"}]', '{}')
     -- 등록된 (가) 의 상자가 아예 없으면(나만 있음) 뺀다(코덱스 r40)
     OR exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="나"><p>@</p></blockquote>', '@', v_body),
       '[{"label":"가","title":"x"},{"label":"나","title":"y"}]', '{}')
     OR exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="가"><blockquote data-box="보기"><p>@</p></blockquote></blockquote>', '@', v_body),
                                     '[{"label":"가","title":"x"}]', '{}')
     OR NOT exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="가"><blockquote><p>@</p></blockquote></blockquote>', '@', v_body),
                                         '[{"label":"가","title":"x"}]', '{}')
     OR NOT exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="가"><blockquote data-box="A"><p>@</p></blockquote></blockquote>', '@', v_body),
                                         '[{"label":"가","title":"x"}]', '{}')
     -- 원문이 지워지고 출처 줄만 남은 구역은 빈 구역이다(코덱스 r143~r145)
     OR exam.mini_mock_work_boxes_ok('<blockquote data-box="가"><p>- 작자 미상, 「춘향전」 중에서</p></blockquote>',
                                     '[{"label":"가","title":"x"}]', '{}')
     OR NOT exam.mini_mock_work_boxes_ok(replace('<p>@</p>', '@', v_body), '[]', '{}')
     -- 등록 안 된 바깥 (가) 안에 등록된 (나) 가 있으면 뺀다(코덱스 r42)
     OR exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="가"><blockquote data-box="나"><p>@</p></blockquote></blockquote>', '@', v_body),
       '[{"label":"나","title":"y"}]', '{}')
     -- 등록 안 된 빈 상자도 발문이 물을 수 있다 — 뺀다 / 등록 안 된 상자도 본문이 있으면 통과(코덱스 r43)
     OR exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="가"><p> </p></blockquote><blockquote data-box="나"><p>@</p></blockquote>', '@', v_body),
       '[{"label":"나","title":"y"}]', '{}')
     OR NOT exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="가"><p>@</p></blockquote><blockquote data-box="나"><p>@</p></blockquote>', '@', v_body),
       '[{"label":"나","title":"y"}]', '{}')
     -- 값 없는 data-box 가 앞에 오거나 data-box 가 둘이면 뺀다(코덱스 r41·r43)
     OR exam.mini_mock_work_boxes_ok(replace('<blockquote data-box data-box="가"><p>@</p></blockquote>', '@', v_body), '[{"label":"가","title":"x"}]', '{}')
     OR exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="가" data-box="나"><p>@</p></blockquote>', '@', v_body), '[{"label":"가","title":"x"}]', '{}')
     OR exam.mini_mock_work_boxes_ok(replace('<blockquote data-box=가><p>@</p></blockquote>', '@', v_body), '[{"label":"가","title":"x"}]', '{}')
     OR NOT exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="A" data-boxed="x"><p>@</p></blockquote>', '@', v_body), '[]', '{}')
     -- 표준 꼴이 아닌 여는 태그(/>)의 상자는 등록과 상관없이 뺀다(코덱스 r44)
     OR exam.mini_mock_work_boxes_ok(replace('<blockquote data-box="가"/><p></p></blockquote><blockquote data-box="나"><p>@</p></blockquote>', '@', v_body),
       '[{"label":"나","title":"y"}]', '{}') THEN
    RAISE EXCEPTION 'mini_mock_work_boxes_ok 판정이 기대와 달라요';
  END IF;
  -- 지문 전체 — 안내문·출처 줄·딸린 상자의 글과 그림은 빠진 본문을 대신하지 못한다(코덱스 r143~r145)
  IF exam.mini_mock_passage_filled('<p>다음 글을 읽고 물음에 답하시오.</p><p>- 윤동주, 「서시」 -</p><blockquote data-box="보기"><p>'
                                   || repeat('감상이다', 50) || '</p></blockquote>', '{}')
     OR exam.mini_mock_passage_filled('<p>윤동주, 「서시」</p><blockquote data-box="보기"><figure data-figure="1"></figure></blockquote>', '{a.png}')
     -- 〈보기〉에서 떨어져 끝에 붙는 그림도 본문이 아니다(코덱스 r146)
     OR exam.mini_mock_passage_filled('<p>윤동주, 「서시」</p><blockquote data-box="보기"><p>감상</p></blockquote>', '{a.png}')
     OR NOT exam.mini_mock_passage_filled('<p>윤동주, 「서시」</p>', '{a.png}')
     OR NOT exam.mini_mock_passage_filled('<figure data-figure="1"></figure>', '{a.png}')
     OR NOT exam.mini_mock_passage_filled('<p>' || repeat('본문이다', 25) || '</p>', '{}') THEN
    RAISE EXCEPTION 'mini_mock_passage_filled 판정이 기대와 달라요';
  END IF;
  -- 물음은 상자·표 밖에 있어야 한다(코덱스 r146~r150)
  IF exam.mini_mock_asks('<p> </p><blockquote data-box="보기"><p>왜 그런가?</p></blockquote>')
     OR exam.mini_mock_asks('<blockquote><p>왜 그런가?</p></blockquote>')
     OR exam.mini_mock_asks('<table><tr><th>㉠</th><th>㉡</th></tr><tr><td></td><td>?</td></tr></table>')
     OR exam.mini_mock_asks('<figure data-figure="1"></figure>')
     OR exam.mini_mock_asks('')
     OR exam.mini_mock_asks('<blockquote data-box="보기"><p>예문</p></table><p>어디 가니?</p></blockquote>')
     OR exam.mini_mock_asks('<p>적절한 것은?</p></table>')
     OR exam.mini_mock_asks('<p>㉠ ‘어디 가니?’</p>')
     OR exam.mini_mock_asks('<p>㉠ &quot;어디 가니?&quot; ''밥은?'' &lsquo;왜?&rsquo;</p>')
     OR exam.mini_mock_asks('<p>「어디 가니?」 ‘Don’t you agree?’ ‘밥은?’ &lsquo;너는?&rsquo; &lt;다음 차례는?&gt;</p>')
     OR exam.mini_mock_asks('<p>&lt;다음 차례는? 글쎄.&gt;</p>')
     OR exam.mini_mock_asks('<p>＜다음 차례는?＞</p>')
     OR exam.mini_mock_asks('<p>&lang;다음 차례는?&rang;</p>')
     OR exam.mini_mock_asks('<p>(다음 차례는?)</p>')
     OR exam.mini_mock_asks('<p>&lt;다음 차례는?</p><p>글쎄.&gt;</p>')
     OR exam.mini_mock_asks('<p>1) 대화 예문</p><p>(다음 차례는?</p><p>글쎄.)</p>')
     OR NOT exam.mini_mock_asks('<p>1) (가)의 R&amp;D에 대한 "설명"으로 적절한 것은?</p>')
     OR NOT exam.mini_mock_asks('<p>&lt;보기&gt;에서 설명하는 ‘이곳’<strong>은?</strong>&nbsp;</p>')
     OR NOT exam.mini_mock_asks('<p>‘어디 가니?’에 대한 설명으로 적절한 것은?</p>')
     OR NOT exam.mini_mock_asks('<p>“다음 차례는?</p><p>글쎄.”라는 대화를 참고할 때, 적절한 것은?</p>')
     OR exam.mini_mock_asks('<p>대화 예문</p>적절한 것은?')
     OR exam.mini_mock_asks('<ul><li>학생: 다음 차례는?</li></ul><p><br></p>')
     OR exam.mini_mock_asks('<ul><li><p>학생: 다음 차례는?</p></li></ul>')
     OR exam.mini_mock_asks('<p>예문</p>다음 차례는?<p><br></p>')
     OR exam.mini_mock_asks(NULL)
     OR NOT exam.mini_mock_asks('<p>㉠의 이유로 적절한 것은?</p><blockquote><p>감상</p></blockquote>')
     OR NOT exam.mini_mock_asks('<blockquote><p>감상</p></blockquote><p>적절하지 <strong>않은</strong> 것은？</p><table><tr><th>㉠</th></tr></table>') THEN
    RAISE EXCEPTION 'mini_mock_asks 판정이 기대와 달라요';
  END IF;
  -- 모든 상자에 본문 — 빈 〈보기〉·빈 안쪽 [A]·표준 꼴 아닌 여는 태그·안 닫힌 상자는 뺀다(코덱스 r44)
  IF NOT exam.mini_mock_boxes_filled('<p>〈보기〉를 바탕으로</p><blockquote data-box="보기"><p>글</p></blockquote>', '{}')
     OR NOT exam.mini_mock_boxes_filled('<p>상자 없음</p>', '{}')
     OR NOT exam.mini_mock_boxes_filled('<blockquote data-box="보기"><figure data-figure="1"></figure></blockquote>', ARRAY['a.png'])
     OR exam.mini_mock_boxes_filled('<blockquote data-box="보기"><p></p></blockquote>', '{}')
     OR exam.mini_mock_boxes_filled('<blockquote data-box="보기"><figure data-figure="1"></figure></blockquote>', ARRAY[' '])
     OR exam.mini_mock_boxes_filled('<blockquote data-box="가"><p>가</p><blockquote data-box="A"><p>&nbsp;</p></blockquote></blockquote>', '{}')
     OR exam.mini_mock_boxes_filled('<blockquote data-box="보기"/><p></p></blockquote>', '{}')
     OR exam.mini_mock_boxes_filled('<blockquote data-box><p>글</p></blockquote>', '{}')
     OR exam.mini_mock_boxes_filled('<blockquote data-box="보기"><p>글</p>', '{}') THEN
    RAISE EXCEPTION 'mini_mock_boxes_filled 판정이 기대와 달라요';
  END IF;
  -- 그림이 든 벌의 자동 확정은 token 이 있어야 하고, 그림 잠금은 기다리지 않는다(코덱스 r30)
  IF pg_get_functiondef('exam.mini_mock_confirm(uuid,uuid,integer,text,integer)'::regprocedure) NOT LIKE '%MINI_MOCK_UNCHECKED%'
     OR pg_get_functiondef('exam.mini_mock_confirm(uuid,uuid,integer,text,integer)'::regprocedure) NOT LIKE '%MINI_MOCK_CALENDAR_CHANGED%'
     OR pg_get_functiondef('exam.mini_mock_confirm(uuid,uuid,integer,text,integer)'::regprocedure) NOT LIKE '%mini_mock_hold_sources(p_set_id)%'
     OR pg_get_functiondef('exam.mini_mock_hold_sources(uuid)'::regprocedure) ~ 'storage\.objects[^;]*FOR SHARE\) z'
     OR pg_get_functiondef('exam.mini_mock_hold_sources(uuid)'::regprocedure) NOT LIKE '%FOR SHARE NOWAIT) z%'
     -- 토큰을 실은 바꿔 뽑기도 원본을 잠근 뒤 센다(코덱스 r38)
     OR pg_get_functiondef('exam.mini_mock_redraw(uuid,text,integer,integer,text,boolean)'::regprocedure) NOT LIKE '%mini_mock_hold_sources(p_set_id)%'
     OR pg_get_functiondef('exam.mini_mock_preview(uuid)'::regprocedure) NOT LIKE '%''figures''%'
     OR pg_get_functiondef('exam.mini_mock_preview(uuid)'::regprocedure) NOT LIKE '%''figureSlots''%'
     -- 자동 다시 뽑기는 깨진 그림을 본 미리보기의 내용 지문을 대조한다(코덱스 r37)
     OR pg_get_functiondef('exam.mini_mock_redraw(uuid,text,integer,integer,text,boolean)'::regprocedure) NOT LIKE '%MINI_MOCK_CHANGED%'
     OR pg_get_functiondef('exam.mini_mock_redraw(uuid,text,integer,integer,text,boolean)'::regprocedure) NOT LIKE '%MINI_MOCK_CALENDAR_CHANGED%'
     -- 바뀐 자리 다시 뽑기는 잠근 뒤 그 자리가 아직 바뀐 채인지 본다(코덱스 r39)
     OR pg_get_functiondef('exam.mini_mock_redraw(uuid,text,integer,integer,text,boolean)'::regprocedure) NOT LIKE '%p_only_stale AND (SELECT bool_and(x.fresh)%'
     -- 새 묶음을 고른 뒤 버린 묶음이 되살아났는지 한 번 더 본다(없던 그림 파일의 올리기 경쟁, 코덱스 r44)
     OR pg_get_functiondef('exam.mini_mock_redraw(uuid,text,integer,integer,text,boolean)'::regprocedure) NOT LIKE '%c.unit_key = v_old_key AND c.problem_ids = v_old_ids%'
     -- 토큰을 실은 바꿔 뽑기는 새 묶음을 고른 뒤 교체 전 묶음으로 토큰을 다시 센다(코덱스 r45)
     OR pg_get_functiondef('exam.mini_mock_redraw(uuid,text,integer,integer,text,boolean)'::regprocedure) NOT LIKE '%jsonb_populate_recordset(NULL::exam.mini_mock_set_groups, v_old_rows)%'
     -- 빈 자리: 판정은 다섯 자리 전부, 빈 자리 바꿔 뽑기는 채우기만, 토큰은 빈 초안에도 NULL 이 아니다(코덱스 r43)
     OR pg_get_functiondef('exam.mini_mock_group_status(uuid)'::regprocedure) NOT LIKE '%unnest(exam.mini_mock_slots())%'
     OR pg_get_functiondef('exam.mini_mock_redraw(uuid,text,integer,integer,text,boolean)'::regprocedure)
          NOT LIKE '%mini_mock_fill_slot(p_set_id, p_slot, ''{}''::text[], v_avoid);%ELSE%FOR g IN%END LOOP;%END IF;%'
     OR pg_get_functiondef('exam.mini_mock_redraw(uuid,text,integer,integer,text,boolean)'::regprocedure) NOT LIKE '%COALESCE(jsonb_agg(it.snapshot%'
     OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'exam' AND p.proname IN ('mini_mock_redraw', 'mini_mock_preview', 'mini_mock_confirm')
            AND pg_get_functiondef(p.oid) LIKE '%COALESCE(jsonb_agg(it.snapshot ORDER BY it.slot_ord, it.ord), ''[]''::jsonb)%') <> 3
     OR pg_get_functiondef('exam.mini_mock_preview(uuid)'::regprocedure) NOT LIKE '%FROM unnest(exam.mini_mock_slots()) WITH ORDINALITY AS s(slot, n)%'
     -- 인쇄 처음 값은 문제지 id 로 묻는다(코덱스 r38) — 서버 라우트(service_role)만, 브라우저 롤은 못 부른다(코덱스 r41)
     OR NOT has_function_privilege('service_role', 'exam.is_mini_mock_paper(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'exam.is_mini_mock_paper(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'exam.is_mini_mock_paper(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'mini_mock_confirm·preview 의 그림 확인 장치가 빠졌어요';
  END IF;
  -- 표준 꼴은 읽고(대문자·다른 큰따옴표 속성 앞뒤 포함), 브라우저와 갈릴 수 있는 꼴은 하나도 안 읽는다
  IF (SELECT array_agg(n ORDER BY n) FROM exam.mini_mock_figure_numbers(
        '<figure data-figure="1"></figure><FIGURE style="a" DATA-FIGURE="2" data-layout="b"></FIGURE>') n)
       IS DISTINCT FROM ARRAY[1, 2]
     OR EXISTS (SELECT 1 FROM unnest(ARRAY[
          '<figure data-figure=1/>', '<figure data-figure=1>', '<figure data-figure=''1''>',
          '<figure data-figure="1" data-figure="2">', '<figure title="a>b" data-figure="1">',
          '<figure/data-figure="1">', '<figure data-figure="1"/>', '<figure data-figure="&#49;">']) x(html)
                 WHERE EXISTS (SELECT 1 FROM exam.mini_mock_figure_numbers(x.html))) THEN
    RAISE EXCEPTION 'mini_mock_figure_numbers 판정이 기대와 달라요';
  END IF;
  -- 발문·지문 HTML 은 단순한 꼴만 — 주석·원문 글 요소·속성값 속 태그·날 꺾쇠·허용 밖 태그는 그림이 없어도 받지 않는다
  IF NOT exam.mini_mock_markup_plain('<p style="text-align: center"><strong>가</strong><br></p><figure data-figure="1"></figure>')
     OR NOT exam.mini_mock_markup_plain('<p>A &gt; B</p>')
     OR NOT exam.mini_mock_markup_plain(NULL)
     OR EXISTS (SELECT 1 FROM unnest(ARRAY[
          '<!-- 주석 --><p>A</p>',
          '<p>A > B</p>',
          '<p><script>지문</script></p>',
          '<style>가</style>',
          '<audio>가</audio>',
          '<video>가</video>',
          '<!-- <figure data-figure="1"></figure> --><figure data-figure="1"></figure>',
          '<textarea><figure data-figure="1"></figure></textarea>',
          '<p style=''<figure data-figure="1">''>가</p>',
          '<span title=<figure data-figure="1">가</span>',
          '<p>A > B</p><figure data-figure="1"></figure>',
          '<audio><figure data-figure="1"></figure></audio>',
          '<b>가</b><figure data-figure="1"></figure>']) x(html)
                 WHERE exam.mini_mock_markup_plain(x.html)) THEN
    RAISE EXCEPTION 'mini_mock_markup_plain 판정이 기대와 달라요';
  END IF;
  -- 그림이 든 선지는 빈 선지로 본다(인쇄기의 인라인 정화기가 그림을 버린다)
  IF exam.mini_mock_choices_filled('["가 <figure data-figure=\"1\"></figure>", "2", "3", "4", "5"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<script>정답</script>", "2", "3", "4", "5"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<p>1</p>", "2", "3", "4", "5"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<u>㉮</u><br><u>㉯</u>", "2", "3", "4", "5"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<u>㉮</u> 가<br> <u>㉯</u> <span> </span>", "2", "3", "4", "5"]'::jsonb)
     OR NOT exam.mini_mock_choices_filled('["<u>㉮</u> 가<br><u>㉯</u> 나", "<u>㉮</u>가<br>다<br/><u>㉯</u>나", "3", "4", "5"]'::jsonb)
     OR exam.mini_mock_choices_filled('["가<br>&nbsp;", "2", "3", "4", "5"]'::jsonb)
     OR exam.mini_mock_choices_filled('["3<br>", "2", "3", "4", "5"]'::jsonb)
     OR exam.mini_mock_choices_filled(jsonb_build_array(E'가<br>\ufeff', '2', '3', '4', '5'))
     OR NOT exam.mini_mock_choices_filled('["<strong>1</strong>", "<u>2</u>", "3<br/>삼", "4", "5"]'::jsonb)
     OR exam.mini_mock_choices_filled('["①", "②", "③", "④", "⑤"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<u>③</u> ", "2", "3", "4", "5"]'::jsonb)
     OR exam.mini_mock_choices_filled('["①&#160;", "2", "3", "4", "5"]'::jsonb)
     OR exam.mini_mock_choices_filled(jsonb_build_array(E'\u2460\u200b', '2', '3', '4', '5'))
     OR NOT exam.mini_mock_choices_filled('["① 가", "2", "3", "4", "5"]'::jsonb)
     -- 원본 번호가 다섯 선지에 다 남은 것(코덱스 r133)
     OR exam.mini_mock_choices_filled('["① 가", "② 가", "③ 나", "④ 다", "⑤ 라"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<u>①</u> 가", " ② 나", "&nbsp;③ 다", "④라", "⑤ 마"]'::jsonb)
     OR NOT exam.mini_mock_choices_filled('["② 가", "① 나", "③ 다", "④ 라", "⑤ 마"]'::jsonb)
     OR NOT exam.mini_mock_choices_filled('["1", "2", "3", "4", "5"]'::jsonb)
     -- 같은 글로 찍히는 선지 둘(span·띄어쓰기 수·줄바꿈·태그 속성만 다름) — 받지 않는다(코덱스 r47)
     OR exam.mini_mock_choices_filled('["가", "가", "나", "다", "라"]'::jsonb)
     OR exam.mini_mock_choices_filled('["가  나", "<span>가</span>\u00a0나 ", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<u class=\"x\">가</u>", "<u>가</u>", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["가&nbsp;나", "가 나", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["가 <br> 나", "가<br/>나", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["&quot;가&quot;", "<span>\"</span>가\"", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["가&middot;나", "가·나", "다", "라", "마"]'::jsonb)
     OR NOT exam.mini_mock_choices_filled('["가<br>나 다", "가 나<br>다", "가<br>나", "가 나", "마"]'::jsonb)
     OR NOT exam.mini_mock_choices_filled('["가&amp;lt;", "가&lt;", "다", "라", "마"]'::jsonb)
     -- 꾸밈은 글자마다 집합으로 — 대소문자·빈 태그·겹친 차례·쪼갠 태그는 같은 모양이다(코덱스 r49)
     OR exam.mini_mock_choices_filled('["<U>가</U>", "<u>가</u>", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["가<u></u>나", "가나", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<u><s>가</s></u>", "<S><u>가</u></S>", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<u>가</u><u>나</u>", "<u>가나</u>", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["가 <u> </u>나", "가 나", "다", "라", "마"]'::jsonb)
     -- 조합형·완성형만 다른 같은 글자는 같은 선지다 · 네모는 요소마다 테두리라 둘로 쪼갠 네모는 다르다 · 빈 네모·겹친 네모는
     --   견줄 수 없다(코덱스 r52)
     OR exam.mini_mock_choices_filled(jsonb_build_array(E'caf\u00e9', E'cafe\u0301', '다', '라', '마'))
     OR exam.mini_mock_choices_filled(jsonb_build_array(E'<u>caf\u00e9</u>', E'<u>cafe\u0301</u>', '다', '라', '마'))
     OR NOT exam.mini_mock_choices_filled('["<code>가</code><code>나</code>", "<code>가나</code>", "다", "라", "마"]'::jsonb)
     OR NOT exam.mini_mock_choices_filled('["<code><u>가</u></code><code>나</code>", "<code><u>가</u>나</code>", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["가<code></code>", "나", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<code><code>가</code></code>", "나", "다", "라", "마"]'::jsonb)
     -- 여닫는 차례가 어긋난 태그·짝 없는 닫는 태그·띄어쓰기뿐인 네모는 견줄 수 없다(코덱스 r53)
     OR exam.mini_mock_choices_filled('["<span><code>가</span>나</code>", "나", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["가</u>나", "나", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["가<code> </code>", "나", "다", "라", "마"]'::jsonb)
     OR NOT exam.mini_mock_choices_filled('["<span><code>가</code></span>나", "나", "다", "라", "마"]'::jsonb)
     -- 끝까지 열린 태그도 견줄 수 없다(코덱스 r54)
     OR exam.mini_mock_choices_filled('["가<code> ", "나", "다", "라", "마"]'::jsonb)
     -- 실제 줄바꿈과 엔티티로 적은 `<br>` 글자는 다르다(코덱스 r49)
     OR NOT exam.mini_mock_choices_filled('["가&lt;br&gt;나", "가<br>나", "다", "라", "마"]'::jsonb)
     OR NOT exam.mini_mock_choices_filled('["가<u> </u>나", "가 나", "다", "라", "마"]'::jsonb)
     -- 띄어쓰기만 다른 선지 · 밑줄 자리만 다른 선지는 다른 선지다
     OR NOT exam.mini_mock_choices_filled('["할 수 있다", "할수 있다", "할 수있다", "할수있다", "할 수  없다"]'::jsonb)
     OR NOT exam.mini_mock_choices_filled('["<u>먹</u>었다", "먹<u>었다</u>", "먹었다", "다", "라"]'::jsonb)
     -- 견줄 수 없는 선지(폭 없는 글자 · nbsp · 스스로 닫는 꾸밈 · 줄바꿈을 넘는 꾸밈)는 받지 않는다(코덱스 r50)
     OR exam.mini_mock_choices_filled(jsonb_build_array(E'가\u200b나', '나', '다', '라', '마'))
     OR exam.mini_mock_choices_filled('["가&nbsp;&nbsp;나", "나", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<u/>가", "나", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<u>가<br>나</u>", "나", "다", "라", "마"]'::jsonb)
     OR NOT exam.mini_mock_choices_filled('["<u>가</u><br>나", "<u>가</u>", "다", "라", "마"]'::jsonb)
     -- 닫는 </br>·br 문법 밖 태그는 견줄 수 없다 · <br/>·<BR class> 는 줄바꿈이다(코덱스 r51)
     OR exam.mini_mock_choices_filled('["가</br>나", "나", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<br한/>가", "나", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choice_key('<br한/>가') IS NOT NULL
     OR exam.mini_mock_choice_key('가<BR class="x">나') IS DISTINCT FROM '{}가{br}{}나'
     OR exam.mini_mock_choice_key('가<br/>나') IS DISTINCT FROM '{}가{br}{}나'
     -- 배경색만 다른 선지는 다른 선지다 · 색만 다르면 같다 · 흰색·모르는 꼴·줄바꿈을 넘는 배경은 견줄 수 없다(코덱스 r55)
     OR NOT exam.mini_mock_choices_filled('["가", "<span style=\"background-color: #ff0\">가</span>", "다", "라", "마"]'::jsonb)
     OR exam.mini_mock_choice_key('<u style="background-color: rgb(255, 200, 0)">가</u>') IS DISTINCT FROM '{u,bg}가'
     OR exam.mini_mock_choice_key('<span style="background-color: #ff0">가</span>')
          IS DISTINCT FROM exam.mini_mock_choice_key('<span style="background-color: #0f0">가</span>')
     OR exam.mini_mock_choice_key('<span style="background-color: #fff">가</span>') IS NOT NULL
     OR exam.mini_mock_choice_key('<span style="background-color: #111">가</span>') IS NOT NULL
     OR exam.mini_mock_choice_key('<span style="background-color: rgb(127, 127, 127)">가</span>') IS NOT NULL
     OR exam.mini_mock_choice_key('<span style="background-color: #808080">가</span>') IS DISTINCT FROM '{bg}가'
     OR exam.mini_mock_choice_key('<span style="background-color: #FFF">가</span>') IS NOT NULL
     OR exam.mini_mock_choice_key('<span style="background: red">가</span>') IS NOT NULL
     OR exam.mini_mock_choice_key('<span style="background-color: #ff0">가<br>나</span>') IS NOT NULL
     OR exam.mini_mock_choice_key('<span style="text-align: left">가</span>') IS DISTINCT FROM '{}가'
     OR exam.mini_mock_choice_key(E'<span style="background-color: rgb(255,\n200, 0)">가</span>') IS DISTINCT FROM '{bg}가'
     OR exam.mini_mock_choice_key(E'<span style="background-color\n:\n#ff0\n">가</span>') IS DISTINCT FROM '{bg}가'
     OR exam.mini_mock_choice_key(E'<span style="background-color: #ff0\u00a0">가</span>') IS NOT NULL
     -- 짝 선지 표로 찍히면 표지 뒤 띄어쓰기는 안 보인다 — 칸끼리 같으면 받지 않는다(코덱스 r51)
     OR exam.mini_mock_choices_filled('["<u>㉮</u> 가<br><u>㉯</u> 나", "<u>㉮</u>가<br><u>㉯</u>나", "<u>㉮</u>다<br><u>㉯</u>라", "<u>㉮</u>마<br><u>㉯</u>바", "<u>㉮</u>사<br><u>㉯</u>아"]'::jsonb)
     OR NOT exam.mini_mock_choices_filled('["<u>㉮</u> 가<br><u>㉯</u> 나", "<u>㉮</u>가<br><u>㉯</u>다", "<u>㉮</u>다<br><u>㉯</u>라", "<u>㉮</u>마<br><u>㉯</u>바", "<u>㉮</u>사<br><u>㉯</u>아"]'::jsonb)
     OR exam.mini_mock_choices_filled('["<u>㉮</u>가<br><u>㉯</u>나<br><u>㉯</u>다", "<u>㉮</u>가<br><u>㉯</u>다", "<u>㉮</u>다<br><u>㉯</u>라", "<u>㉮</u>마<br><u>㉯</u>바", "<u>㉮</u>사<br><u>㉯</u>아"]'::jsonb)
     OR exam.mini_mock_row_key('<U>㉮</U> 가 <BR /> <U>㉯</U> 나') IS DISTINCT FROM '{}가{cell}{}나'
     OR exam.mini_mock_row_key('가<br>나') IS NOT NULL THEN
    RAISE EXCEPTION 'mini_mock_choices_filled 판정이 기대와 달라요';
  END IF;
  -- 표 선지 열 머리글만 남은 발문은 비었다(인쇄기가 머리글을 뗀다) — 머리글 뒤 공백·엔티티·</blockquote> 도 같다
  IF exam.mini_mock_html_visible(exam.mini_mock_stem_body('<p>A B</p>'))
     OR exam.mini_mock_html_visible(exam.mini_mock_stem_body(E'<p>㉮\u3000㉯</p>\n'))
     OR exam.mini_mock_html_visible(exam.mini_mock_stem_body('<blockquote><p> ㉠ ㉡ ㉢</p></blockquote>'))
     OR exam.mini_mock_html_visible(exam.mini_mock_stem_body(E'<p>질문 분석\ufeff답변 전략</p>'))
     OR NOT exam.mini_mock_html_visible(exam.mini_mock_stem_body('<p>적절한 것은?</p><p>A B</p>'))
     OR exam.mini_mock_stem_body('<p>적절한 것은?</p><p>A B</p>') <> '<p>적절한 것은?</p>'
     OR exam.mini_mock_stem_body('<p>적절한 것은?</p>') <> '<p>적절한 것은?</p>'
     OR exam.mini_mock_stem_body('<p>답은 A</p>') <> '<p>답은 A</p>'
     -- 머리글을 떼도 상자 닫는 태그는 남는다 — 〈보기〉 안 글이 머리글뿐이면 빈 상자다(코덱스 r45)
     OR exam.mini_mock_stem_body('<p>물음</p><blockquote data-box="보기"><p>글</p><p>A B</p></blockquote>')
          <> '<p>물음</p><blockquote data-box="보기"><p>글</p></blockquote>'
     OR exam.mini_mock_boxes_filled(exam.mini_mock_stem_body(
          '<p>〈보기〉를 바탕으로 답하시오</p><blockquote data-box="보기"><p>A B</p></blockquote>'), '{}')
     OR NOT exam.mini_mock_boxes_filled(exam.mini_mock_stem_body(
          '<p>물음</p><blockquote data-box="보기"><p>글</p><p>A B</p></blockquote>'), '{}') THEN
    RAISE EXCEPTION 'mini_mock_stem_body 판정이 기대와 달라요';
  END IF;
  -- 지문에서 떨어지는 순간을 적고 문항과 함께 지우는 트리거 둘이 걸려 있어야 한다(코덱스 r137·r138)
  IF (SELECT count(*) FROM pg_trigger t
       WHERE t.tgrelid = 'exam.problems'::regclass AND t.tgenabled = 'O'
         AND t.tgname IN ('mini_mock_note_detached', 'mini_mock_forget_detached')
         AND t.tgfoid = 'exam.mini_mock_note_detached()'::regprocedure) <> 2 THEN
    RAISE EXCEPTION 'sql/138: 지문에서 떨어진 문항을 적는 트리거가 없다';
  END IF;
  -- 학평 회차가 아니어서 빠진 교육청 고1 모의고사 출처 — 0 이 아니면 회차 값을 확인한다
  FOR r IN SELECT s.exam_type AS slot, count(*) AS n FROM exam.problem_sources s
            WHERE s.source_type = '모의고사' AND s.publisher = '교육청' AND s.grade = '고1'
              AND s.exam_type !~ '^[0-9]{1,2}월 학평$'
            GROUP BY s.exam_type LOOP
    RAISE NOTICE 'mini_mock 학평 아님으로 뺀 출처 [%] : %', r.slot, r.n;
  END LOOP;
END
$check$;

-- ---------------------------------------------
-- 8. 그림 파일 지키기 — 문제 은행 버킷은 선생님 롤이 **학교 프린트(print-scans/)** 밖을 지우거나 덮어쓸 수 없다
--    (코덱스 26·27R — 확정 트랜잭션의 FOR SHARE 는 커밋까지만 살고, '이 그림을 회차·문제지가 쓰는가' 를 정책에서 물으면
--    지우기가 스냅샷을 잡은 뒤에 바꿔 뽑기가 새 그림을 가리키는 경우를 놓친다. 그래서 쓰임을 묻지 않고 경로로 막는다).
--    앱에서 선생님이 이 버킷을 지우는 길은 학교 프린트 PDF 하나뿐이고(print-scan/save.ts), 올리기는 늘 새 열쇠·upsert 거짓
--    (INSERT)이라 막히지 않는다. 적재기·관리 도구는 service_role 이라 정책을 건너뛴다(sql/115 와 같다).
--    정책은 표를 읽지 않는 글자 비교라 저장소 쓰기가 이 파일의 표를 기다릴 일이 없다. 다시 돌릴 때 정의가 같으면
--    storage.objects 를 잠그지 않고, 다르면 기다리지 않고(NOWAIT) 잠근 뒤 바꾼다(코덱스 27R — 저장소가 바쁘면 바로 실패).
--    ⚠️ COMMIT 바로 앞에 둔다 — 앞에 두면 첫 적용에서 잡은 ACCESS EXCLUSIVE 가 뒤의 정의·검증이 끝날 때까지 저장소
--    전체(그림 보기·올리기)를 막는다(코덱스 29R)
-- ---------------------------------------------
DO $keep$
DECLARE
  v_qual CONSTANT TEXT := $q$((bucket_id <> 'exam-problem-bank'::text) OR (name ~~ 'print-scans/%'::text))$q$;
  v_ok   INT;
BEGIN
  SELECT count(*) INTO v_ok FROM pg_policies
   WHERE schemaname = 'storage' AND tablename = 'objects' AND permissive = 'RESTRICTIVE'
     AND roles @> '{anon,authenticated}'::name[] AND roles <@ '{anon,authenticated}'::name[]
     AND ((policyname = 'exam_problem_bank_keep_delete' AND cmd = 'DELETE' AND qual = v_qual AND with_check IS NULL)
       OR (policyname = 'exam_problem_bank_keep_update' AND cmd = 'UPDATE' AND qual = v_qual AND with_check = v_qual));
  IF v_ok = 2 AND NOT EXISTS (SELECT 1 FROM pg_policies
                               WHERE schemaname = 'storage' AND tablename = 'objects'
                                 AND policyname IN ('exam_mini_mock_figure_keep_delete', 'exam_mini_mock_figure_keep_update')) THEN
    RETURN;
  END IF;
  LOCK TABLE storage.objects IN ACCESS EXCLUSIVE MODE NOWAIT;
  DROP POLICY IF EXISTS exam_mini_mock_figure_keep_delete ON storage.objects;
  DROP POLICY IF EXISTS exam_mini_mock_figure_keep_update ON storage.objects;
  DROP POLICY IF EXISTS exam_problem_bank_keep_delete ON storage.objects;
  CREATE POLICY exam_problem_bank_keep_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated, anon
    USING (bucket_id <> 'exam-problem-bank' OR name LIKE 'print-scans/%');
  DROP POLICY IF EXISTS exam_problem_bank_keep_update ON storage.objects;
  CREATE POLICY exam_problem_bank_keep_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated, anon
    USING (bucket_id <> 'exam-problem-bank' OR name LIKE 'print-scans/%')
    WITH CHECK (bucket_id <> 'exam-problem-bank' OR name LIKE 'print-scans/%');
END
$keep$;

-- 옛 판 정책 함수 — 그 함수를 쓰던 정책(exam_mini_mock_figure_keep_*)을 위에서 걷은 **뒤에** 지운다(코덱스 28R — 먼저 지우면
--   정책이 의존해 실패한다)
DROP FUNCTION IF EXISTS exam.mini_mock_figure_kept(text);

DO $keepcheck$
BEGIN
  IF (SELECT count(*) FROM pg_policies
       WHERE schemaname = 'storage' AND tablename = 'objects' AND permissive = 'RESTRICTIVE'
         AND policyname IN ('exam_problem_bank_keep_delete', 'exam_problem_bank_keep_update')
         AND roles @> '{anon,authenticated}'::name[] AND roles <@ '{anon,authenticated}'::name[]
         AND qual LIKE '%print-scans/%') <> 2 THEN
    RAISE EXCEPTION 'sql/138: 문제 은행 그림 지키기 정책 둘이 걸리지 않았다';
  END IF;
  IF to_regprocedure('exam.mini_mock_figure_kept(text)') IS NOT NULL THEN
    RAISE EXCEPTION 'sql/138: 옛 정책 함수 mini_mock_figure_kept 가 남았다';
  END IF;
  RAISE NOTICE 'sql/138: 그림 지키기 정책 확인 — print-scans/ 밖 지우기·덮어쓰기는 선생님 롤에서 막힘';
END
$keepcheck$;

COMMIT;
