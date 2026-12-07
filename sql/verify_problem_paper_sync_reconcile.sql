-- ---------------------------------------------------------------
-- 검증: 고치기 상태의 '얼어붙은 수정' 과 남은 반영 대기 표시 거두기(sql/122) — 재실행 안전, 전부 되돌림
-- ---------------------------------------------------------------
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/verify_problem_paper_sync_reconcile.sql
-- verify_problem_paper_edit.sql 의 ⑦ 에서 300줄 상한으로 뗐다(코덱스 28R). 운영 행을 고치거나 잠그지 않는다 — 검증용 출처·
-- 문항·OMR 문제지를 이 블록 안에서 만들고(문제지 만들기는 담는 문항을 FOR UPDATE 로 잡는다 — 운영 문항을 쓰면 그 문항을 고치는
-- 선생님이 검증이 끝날 때까지 기다렸다, 코덱스 29R. 실제 계정 id 하나만 빌린다 — sql/122 검증과 같은 수법), 관리자센터 계약 함수(problem_paper_exam_state · problem_paper_exam_revision)를 하위
-- 트랜잭션 안에서만 갈아 끼운다. 끝에서 통째로 되돌리고 되돌아갔는지를 **검사한다**(검증 행·그 행들의 감사 로그·역할·계약 함수 본문).
-- 호출은 `SET LOCAL ROLE authenticated` + JWT 흉내(선생님 A 는 가짜 uuid — 문제지 user_id 는 FK 가 없다).
DO $verify$
DECLARE
  v_a        UUID := gen_random_uuid();
  v_jwt_a    TEXT;
  v_os UUID[]; v_oids UUID[]; v_cpids UUID[];
  v_uid UUID; v_src UUID; v_omr UUID; v_t UUID; v_cp UUID; v_tb UUID; v_pid UUID;
  v_exp TIMESTAMPTZ; v_edat TIMESTAMPTZ; v_cexp TIMESTAMPTZ; v_pat TIMESTAMPTZ;
  v_json JSONB; v_got TEXT; v_row RECORD; v_n INT; v_left BIGINT;
  v_state0 TEXT; v_rev0 TEXT; v_tpl0 TEXT;
  -- 카드 문제지용 검증 양식 좌표 — sql/122 검증과 같다(쓸 수 있는 좌표여야 카드 트리거를 지난다)
  v_lay      JSONB := '{"page_size":{"width":297,"height":210},
                        "alignment_markers":[{"id":"tl","x":6.75,"y":8.75,"size":2.5},{"id":"tr","x":287.75,"y":8.75,"size":2.5},
                                             {"id":"br","x":287.6,"y":198.6,"size":2.8},{"id":"bl","x":6.6,"y":198.6,"size":2.8}],
                        "student_number_grid":{"digits":4,"options":10,"bubble_radius":1,"first_bubble":{"x":19.6,"y":114.5},"col_step":7.2,"row_step":8.8},
                        "answer_grid":{"questions":30,"options":5,"bubble_radius":1,
                                       "groups":[{"from":1,"to":15,"first_bubble":{"x":105,"y":27.13},"col_step":6.6,"row_step":8.75},
                                                 {"from":16,"to":30,"first_bubble":{"x":160,"y":27.13},"col_step":6.6,"row_step":8.75}]}}';
BEGIN
  SELECT s.user_id INTO v_uid FROM exam.problem_sources s LIMIT 1;   -- 읽기만(출처 user_id 는 auth.users FK)
  IF v_uid IS NULL OR to_regprocedure('public.problem_paper_exam_revision(uuid)') IS NULL
     OR to_regprocedure('public.problem_paper_exam_template(uuid)') IS NULL THEN
    RAISE NOTICE '빌릴 계정이나 관리자센터 계약 함수(mig639)가 없어 건너뛴다';
    RETURN;
  END IF;
  v_jwt_a  := json_build_object('sub', v_a, 'role', 'authenticated', 'email', 'verify-a@araeducation.co.kr')::text;
  v_state0 := md5(pg_get_functiondef('public.problem_paper_exam_state(uuid,boolean)'::regprocedure));
  v_rev0   := md5(pg_get_functiondef('public.problem_paper_exam_revision(uuid)'::regprocedure));
  v_tpl0   := md5(pg_get_functiondef('public.problem_paper_exam_template(uuid)'::regprocedure));
  BEGIN
    INSERT INTO exam.problem_sources (source_type, title, user_id, school_name, year, grade, semester, exam_type)
    VALUES ('내신기출', '반영 대기 검증용', v_uid, '검증중', '2026', '중2', '1학기', '중간') RETURNING id INTO v_src;
    WITH ins AS (
      INSERT INTO exam.problems (source_id, user_id, number, question_type, stem_html, answer)
      VALUES (v_src, v_uid, 1, '객관식', '<p>반영 대기 검증 문항 1</p>', '1'),
             (v_src, v_uid, 2, '객관식', '<p>반영 대기 검증 문항 2</p>', '3') RETURNING id, number
    )
    SELECT array_agg(id ORDER BY number) INTO v_os FROM ins;
    -- 카드 문제지(코덱스 35R) — 표시는 받은 판에 더해 시험에 붙은 양식이 그 카드일 때만 거둔다
    INSERT INTO public.omr_templates (name, file_url, file_path, sort_order, layout, layout_version, generated_spec)
    VALUES ('반영 대기 검증 30', 'https://verify.invalid/omr/sync.pdf', 'verify/sync.pdf', 9999, v_lay, 1,
            '{"kind":"omr-card","version":"sync-verify","mc":30,"subjective":0,"options":5,"studentNumber":true}')
    RETURNING id INTO v_t;
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM set_config('request.jwt.claims', v_jwt_a, true);
    v_omr := exam.create_problem_paper('검증용 임시 문제지 반영 대기', v_os, '{"omr":true}'::jsonb);
    SELECT array_agg(id ORDER BY order_index) INTO v_oids FROM exam.problem_paper_items WHERE paper_id = v_omr;
    SELECT updated_at INTO v_exp FROM exam.problem_papers WHERE id = v_omr;
    -- 진짜 계약 함수 — 등록 전(unregistered)이라 고쳐지고 반영 대기 표시가 남는다
    PERFORM exam.update_problem_paper(v_omr, v_exp, NULL,
      jsonb_build_array(jsonb_build_object('item', v_oids[2]), jsonb_build_object('item', v_oids[1])), NULL);
    v_cp := exam.create_problem_paper('검증용 임시 문제지 카드 반영 대기', v_os, jsonb_build_object('omr', true,
      'omrCard', jsonb_build_object('id', v_t::text, 'name', '반영 대기 검증 30', 'perSheet', 30)));
    SELECT array_agg(id ORDER BY order_index) INTO v_cpids FROM exam.problem_paper_items WHERE paper_id = v_cp;
    SELECT updated_at INTO v_cexp FROM exam.problem_papers WHERE id = v_cp;
    PERFORM exam.update_problem_paper(v_cp, v_cexp, NULL,
      jsonb_build_array(jsonb_build_object('item', v_cpids[2]), jsonb_build_object('item', v_cpids[1])), NULL);
    v_json := exam.problem_paper_edit_states(ARRAY[v_omr, v_cp]);
    IF (v_json -> v_omr::text ->> 'pending')::boolean IS NOT TRUE OR (v_json -> v_cp::text ->> 'pending')::boolean IS NOT TRUE THEN
      RAISE EXCEPTION '고친 OMR 문제지에 반영 대기가 없다: %', v_json;
    END IF;
    -- 얼어붙은 수정(코덱스 23R) — 채점 전이면 false, 반영 대기가 남은 채 채점되면 true
    IF (v_json -> v_omr::text ->> 'frozen')::boolean IS NOT FALSE THEN
      RAISE EXCEPTION '채점 전인데 frozen 이 거짓이 아니다: %', v_json;
    END IF;
    BEGIN
      EXECUTE 'RESET ROLE';
      EXECUTE $b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_state(p_source_exam_id uuid, p_lock boolean DEFAULT false)
                 RETURNS text LANGUAGE sql AS $s$ SELECT 'graded'::text $s$$b$;
      EXECUTE 'SET LOCAL ROLE authenticated';
      v_got := exam.problem_paper_edit_states(ARRAY[v_omr]) -> v_omr::text ->> 'frozen';
      RAISE EXCEPTION 'SWAP_DONE';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'SWAP_DONE' THEN RAISE; END IF;
    END;
    IF v_got IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION '반영 대기가 남은 채 채점됐는데 frozen 이 참이 아니다: %', v_got;
    END IF;
    -- 남은 표시 거두기(코덱스 24R) — 성적이 그 판(이상)을 받았으면 채점됐어도 frozen 이 아니고 표시도 지운다. 받은 판이 옛것·못 물음(함수 없음)이면 frozen.
    -- 카드 문제지는 붙은 양식이 그 카드일 때만 거둔다(다른 양식이면 판이 같아도 그대로, 35R). 카드 없는 문제지는 양식과 상관없다. 하위 트랜잭션 안에서 본다
    FOR v_row IN
      SELECT * FROM (VALUES
        ('받은 판 같음', 'plain', '0 seconds', 'other', 'false|false'),
        ('받은 판 옛것', 'plain', '-1 microsecond', 'other', 'true|true'),
        ('카드 붙음', 'card', '0 seconds', 'card', 'false|false'),
        ('카드 안 붙음', 'card', '0 seconds', 'other', 'true|true'),
        -- 양식 계약 함수가 실패해도 카드 없는 문제지는 판만으로 거둔다(코덱스 37R), 카드 문제지는 못 확인해 그대로
        ('카드 없음·양식 함수 실패', 'plain', '0 seconds', 'raise', 'false|false'),
        ('카드 있음·양식 함수 실패', 'card', '0 seconds', 'raise', 'true|true')
      ) AS t(label, which, delta, tpl, expected)
    LOOP
      v_pid := CASE WHEN v_row.which = 'card' THEN v_cp ELSE v_omr END;   -- 판정할 문제지
      BEGIN
        EXECUTE 'RESET ROLE';
        SELECT edited_at INTO v_edat FROM exam.problem_paper_sync_pending WHERE paper_id = v_pid;
        EXECUTE $b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_state(p_source_exam_id uuid, p_lock boolean DEFAULT false)
                   RETURNS text LANGUAGE sql AS $s$ SELECT 'graded'::text $s$$b$;
        EXECUTE format($b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_revision(p_source_exam_id uuid)
                   RETURNS timestamptz LANGUAGE sql AS $s$ SELECT %L::timestamptz $s$$b$, v_edat + v_row.delta::interval);
        IF v_row.tpl = 'raise' THEN
          EXECUTE $b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_template(p_source_exam_id uuid)
                     RETURNS uuid LANGUAGE plpgsql AS $s$ BEGIN RAISE EXCEPTION 'template lookup failed'; END $s$$b$;
        ELSE
          EXECUTE format($b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_template(p_source_exam_id uuid)
                     RETURNS uuid LANGUAGE sql AS $s$ SELECT %L::uuid $s$$b$,
                     CASE WHEN v_row.tpl = 'card' THEN v_t ELSE gen_random_uuid() END);
        END IF;
        EXECUTE 'SET LOCAL ROLE authenticated';
        v_json := exam.problem_paper_edit_states(ARRAY[v_pid]);
        EXECUTE 'RESET ROLE';
        v_got := (v_json -> v_pid::text ->> 'frozen') || '|' || (v_json -> v_pid::text ->> 'pending')
              || '|' || EXISTS (SELECT 1 FROM exam.problem_paper_sync_pending WHERE paper_id = v_pid)::text;
        EXECUTE 'SET LOCAL ROLE authenticated';
        RAISE EXCEPTION 'SWAP_DONE';
      EXCEPTION WHEN OTHERS THEN
        IF SQLERRM <> 'SWAP_DONE' THEN RAISE; END IF;
      END;
      IF v_got IS DISTINCT FROM v_row.expected || '|' || split_part(v_row.expected, '|', 2) THEN
        RAISE EXCEPTION '%: 기대 frozen|pending|표시 = %|%, 결과 %', v_row.label, v_row.expected,
          split_part(v_row.expected, '|', 2), v_got;
      END IF;
    END LOOP;
    -- 표시가 지워진 뒤 받는 시험이 없어지거나 다른 양식이 붙거나(60R) 받은 판이 지금 판보다 옛것이면(61R) 카드 문제지는 다시 반영 대기다.
    -- 못 물으면 card_unverified(61R). 카드 없는 문제지는 표시가 없으면 묻지 않는다. 확인되면 같은 질의의 카드 PDF 주소·판을 돌려준다(63R) —
    -- 주소는 https 만(65R — 아니면 주소만 NULL), 대문자 호스트·포트는 받는다(66R). 결과는 pending|card_unverified|url·porturl·nourl·urlnull,
    -- absent(답에서 빠짐 — 79R, 표시가 남은 채여도 80R). 표시가 남은 채 그사이 고쳐지면 paper_revision 이 새 판이다(81R)
    FOR v_row IN
      SELECT * FROM (VALUES
        ('표시 없음·시험 지워짐', 'card', 'gone', 'true|false|nourl'),
        ('표시 없음·다른 양식', 'card', 'other', 'true|false|nourl'),
        ('표시 없음·카드 붙음(다시 보냄)', 'card', 'card', 'false|false|url'),
        ('표시 없음·카드 붙음·옛 판', 'card', 'old', 'true|false|nourl'),
        ('표시 없음·카드 붙음·주소가 https 아님', 'card', 'badurl', 'false|false|urlnull'),
        ('표시 없음·카드 붙음·대문자 호스트·포트 주소', 'card', 'porturl', 'false|false|porturl'),
        ('표시 없음·못 물음', 'card', 'raise', 'false|true|nourl'),
        ('표시 없음·카드 없음·시험 지워짐', 'plain', 'gone', 'false|false|nourl'),
        ('표시 없음·두 읽기 사이 문제지 지워짐', 'card', 'deleted', 'absent'),
        ('표시 남음·두 읽기 사이 문제지 지워짐', 'card', 'delpend', 'absent'),
        ('표시 남음·두 읽기 사이 문제지 고쳐짐', 'card', 'editpend', 'true|false|nourl')
      ) AS t(label, which, tpl, expected)
    LOOP
      v_pid := CASE WHEN v_row.which = 'card' THEN v_cp ELSE v_omr END;
      BEGIN
        EXECUTE 'RESET ROLE';
        -- 등록이 닿아 표시가 지워진 뒤 — 지우기 트리거(④-3)가 허락하게 '그 카드가 붙고 그 판을 받음' 으로 갈아 끼우고 지운다(표 트리거는 끄지 않는다)
        EXECUTE format($b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_revision(p_source_exam_id uuid)
                   RETURNS timestamptz LANGUAGE sql AS $s$ SELECT %L::timestamptz $s$$b$, now() + interval '1 day');
        EXECUTE format($b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_template(p_source_exam_id uuid)
                   RETURNS uuid LANGUAGE sql AS $s$ SELECT %L::uuid $s$$b$, v_t);
        IF v_row.tpl NOT IN ('delpend', 'editpend') THEN DELETE FROM exam.problem_paper_sync_pending WHERE paper_id = v_pid; END IF;
        IF v_row.tpl NOT IN ('delpend', 'editpend') AND EXISTS (SELECT 1 FROM exam.problem_paper_sync_pending WHERE paper_id = v_pid) THEN
          RAISE EXCEPTION '%: 검증용 표시를 지우지 못했다', v_row.label;
        END IF;
        EXECUTE $b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_state(p_source_exam_id uuid, p_lock boolean DEFAULT false)
                   RETURNS text LANGUAGE sql AS $s$ SELECT 'unregistered'::text $s$$b$;
        -- 다른 주소 — 생성 카드의 주소는 잠겨(mig601) 고칠 수 없어 같은 좌표의 검증 카드를 하나 더 만들어 갈아 끼운다(되돌림)
        IF v_row.tpl IN ('badurl', 'porturl') THEN
          INSERT INTO public.omr_templates (name, file_url, file_path, sort_order, layout, layout_version, generated_spec)
          VALUES ('반영 대기 검증 30 주소', CASE v_row.tpl WHEN 'badurl' THEN 'http://verify.invalid/omr/sync.pdf'
                    ELSE 'https://Verify.Invalid:8443/omr/sync.pdf' END, 'verify/sync-bad.pdf', 9999, v_lay, 1,
                  '{"kind":"omr-card","version":"sync-verify-badurl","mc":30,"subjective":0,"options":5,"studentNumber":true}')
          RETURNING id INTO v_tb;
          UPDATE exam.problem_papers SET settings = jsonb_set(settings, '{omrCard}',
            jsonb_build_object('id', v_tb::text, 'name', '반영 대기 검증 30 주소', 'perSheet', 30)) WHERE id = v_pid;
        END IF;
        -- 받은 판은 그 문제지의 지금 판 그대로(옛 판은 1초 앞) — 시각 함수에 기대지 않는다
        SELECT p.updated_at INTO v_pat FROM exam.problem_papers p WHERE p.id = v_pid;
        EXECUTE format($b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_revision(p_source_exam_id uuid)
                   RETURNS timestamptz LANGUAGE sql AS $s$ SELECT %L::timestamptz $s$$b$,
                   CASE v_row.tpl WHEN 'gone' THEN NULL WHEN 'old' THEN v_pat - interval '1 second' ELSE v_pat END);
        IF v_row.tpl = 'raise' THEN
          EXECUTE $b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_template(p_source_exam_id uuid)
                     RETURNS uuid LANGUAGE plpgsql AS $s$ BEGIN RAISE EXCEPTION 'template lookup failed'; END $s$$b$;
        ELSE
          EXECUTE format($b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_template(p_source_exam_id uuid)
                     RETURNS uuid LANGUAGE sql AS $s$ SELECT %L::uuid $s$$b$,
                     CASE v_row.tpl WHEN 'card' THEN v_t::text WHEN 'old' THEN v_t::text WHEN 'badurl' THEN v_tb::text WHEN 'porturl' THEN v_tb::text
                                    WHEN 'other' THEN gen_random_uuid()::text END);
        END IF;
        IF v_row.tpl IN ('deleted', 'delpend') THEN  -- 첫 읽기 뒤 · 마지막 읽기 전에 지워짐(코덱스 79R) — 채점 여부 물음 안에서 지운다
          EXECUTE $b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_state(p_source_exam_id uuid, p_lock boolean DEFAULT false) RETURNS text
                     LANGUAGE sql SECURITY DEFINER AS $s$ DELETE FROM exam.problem_papers WHERE id = p_source_exam_id; SELECT 'open'::text $s$$b$;
        ELSIF v_row.tpl = 'editpend' THEN  -- 그사이 고쳐짐(81R) — 판 트리거가 now() 로 덮어 지우고 판을 1시간 올려 다시 넣는다
          EXECUTE $b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_state(p_source_exam_id uuid, p_lock boolean DEFAULT false) RETURNS text
                     LANGUAGE plpgsql SECURITY DEFINER AS $s$ DECLARE v jsonb; BEGIN SELECT to_jsonb(p) INTO v FROM exam.problem_papers p WHERE p.id = p_source_exam_id;
                     DELETE FROM exam.problem_papers WHERE id = p_source_exam_id; INSERT INTO exam.problem_papers SELECT (jsonb_populate_record(NULL::exam.problem_papers,
                     v || jsonb_build_object('updated_at', (v ->> 'updated_at')::timestamptz + interval '1 hour'))).*; RETURN 'open'; END $s$$b$;
        END IF;
        EXECUTE 'SET LOCAL ROLE authenticated';
        v_json := exam.problem_paper_edit_states(ARRAY[v_pid]) -> v_pid::text;
        v_got := (v_json ->> 'pending') || '|' || (v_json ->> 'card_unverified') || '|'
          || CASE WHEN v_json ->> 'card_file_url' = 'https://verify.invalid/omr/sync.pdf' AND (v_json ->> 'revision')::timestamptz = v_pat THEN 'url'
                  WHEN v_json ->> 'card_file_url' = 'https://Verify.Invalid:8443/omr/sync.pdf' AND (v_json ->> 'revision')::timestamptz = v_pat THEN 'porturl'
                  WHEN v_json ->> 'card_file_url' IS NULL AND v_json ->> 'revision' IS NULL THEN 'nourl'
                  WHEN v_json ->> 'card_file_url' IS NULL AND (v_json ->> 'revision')::timestamptz = v_pat THEN 'urlnull'
                  ELSE 'odd:' || COALESCE(v_json ->> 'card_file_url', '-') || '@' || COALESCE(v_json ->> 'revision', '-') END;
        -- 문제지 판은 반영 대기·못 물음이어도 늘 실린다(코덱스 78R — 판 감시가 반영 대기인 새 판을 알게)
        IF (v_json ->> 'paper_revision')::timestamptz IS DISTINCT FROM v_pat + (CASE WHEN v_row.tpl = 'editpend' THEN interval '1 hour' ELSE interval '0' END) THEN
          v_got := v_got || '|paper_revision:' || COALESCE(v_json ->> 'paper_revision', '-');
        END IF;
        IF v_json IS NULL THEN v_got := 'absent'; END IF;  -- 답에서 빠짐(지워짐)
        RAISE EXCEPTION 'SWAP_DONE';
      EXCEPTION WHEN OTHERS THEN
        IF SQLERRM <> 'SWAP_DONE' THEN RAISE; END IF;
      END;
      IF v_got IS DISTINCT FROM v_row.expected THEN
        RAISE EXCEPTION '%: 기대 pending|card_unverified|주소 = %, 결과 %', v_row.label, v_row.expected, v_got;
      END IF;
    END LOOP;
    -- 표를 직접 지우는 길(옛 발신 라우트 — 카드 없이 등록하고 판만 보고 지운다)도 카드 문제지는 그 카드가 붙고 그 판 이상을
    -- 받았을 때만 지워진다(sql/122 ④-3, 코덱스 38R). 카드 없는 문제지는 예전 그대로 지워진다. 결과는 표시가 남았는가
    FOR v_row IN
      SELECT * FROM (VALUES
        ('직접 지우기·카드 붙음', 'card', '0 seconds', 'card', 'false'),
        ('직접 지우기·카드 안 붙음', 'card', '0 seconds', 'other', 'true'),
        ('직접 지우기·받은 판 옛것', 'card', '-1 microsecond', 'card', 'true'),
        ('직접 지우기·양식 함수 실패', 'card', '0 seconds', 'raise', 'true'),
        ('직접 지우기·카드 없음', 'plain', '0 seconds', 'other', 'false')
      ) AS t(label, which, delta, tpl, expected)
    LOOP
      v_pid := CASE WHEN v_row.which = 'card' THEN v_cp ELSE v_omr END;
      BEGIN
        EXECUTE 'RESET ROLE';
        SELECT edited_at INTO v_edat FROM exam.problem_paper_sync_pending WHERE paper_id = v_pid;
        EXECUTE format($b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_revision(p_source_exam_id uuid)
                   RETURNS timestamptz LANGUAGE sql AS $s$ SELECT %L::timestamptz $s$$b$, v_edat + v_row.delta::interval);
        IF v_row.tpl = 'raise' THEN
          EXECUTE $b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_template(p_source_exam_id uuid)
                     RETURNS uuid LANGUAGE plpgsql AS $s$ BEGIN RAISE EXCEPTION 'template lookup failed'; END $s$$b$;
        ELSE
          EXECUTE format($b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_template(p_source_exam_id uuid)
                     RETURNS uuid LANGUAGE sql AS $s$ SELECT %L::uuid $s$$b$,
                     CASE WHEN v_row.tpl = 'card' THEN v_t ELSE gen_random_uuid() END);
        END IF;
        DELETE FROM exam.problem_paper_sync_pending WHERE paper_id = v_pid AND edited_at <= v_edat;
        v_got := EXISTS (SELECT 1 FROM exam.problem_paper_sync_pending WHERE paper_id = v_pid)::text;
        EXECUTE 'SET LOCAL ROLE authenticated';
        RAISE EXCEPTION 'SWAP_DONE';
      EXCEPTION WHEN OTHERS THEN
        IF SQLERRM <> 'SWAP_DONE' THEN RAISE; END IF;
      END;
      IF v_got IS DISTINCT FROM v_row.expected THEN
        RAISE EXCEPTION '%: 기대 표시 남음 = %, 결과 %', v_row.label, v_row.expected, v_got;
      END IF;
    END LOOP;
    BEGIN
      EXECUTE 'RESET ROLE';
      EXECUTE $b$CREATE OR REPLACE FUNCTION public.problem_paper_exam_state(p_source_exam_id uuid, p_lock boolean DEFAULT false)
                 RETURNS text LANGUAGE sql AS $s$ SELECT 'graded'::text $s$$b$;
      EXECUTE $b$DROP FUNCTION public.problem_paper_exam_revision(uuid)$b$;
      EXECUTE 'SET LOCAL ROLE authenticated';
      v_got := exam.problem_paper_edit_states(ARRAY[v_omr]) -> v_omr::text ->> 'frozen';
      RAISE EXCEPTION 'SWAP_DONE';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'SWAP_DONE' THEN RAISE; END IF;
    END;
    IF v_got IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION '받은 판을 못 물을 때(함수 없음) frozen 이 참이 아니다: %', v_got;
    END IF;
    IF current_user <> 'authenticated' THEN
      RAISE EXCEPTION '받은 판 갈아 끼우기 뒤 역할이 authenticated 가 아니다 (%)', current_user;
    END IF;

    RAISE EXCEPTION 'ROLLBACK_VERIFY';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ROLLBACK_VERIFY' THEN RAISE; END IF;
  END;

  -- 되돌아갔는지는 말로 하지 않고 검사한다
  IF current_user <> session_user THEN
    RAISE EXCEPTION '검증 뒤 역할이 되돌아가지 않았다 (%)', current_user;
  END IF;
  -- 감사 로그·남은 검증 행은 표 전체 개수·제목이 아니라 검증 행 id·가짜 계정으로 본다(코덱스 30·34R — 그 사이 선생님 저장·같은 제목이면 헛실패)
  SELECT count(*) INTO v_n FROM exam.problem_papers WHERE id = ANY (ARRAY[v_omr, v_cp]);
  SELECT count(*) INTO v_left FROM exam.audit_log
   WHERE actor_id = v_a OR record_id = ANY (ARRAY[v_omr, v_cp, v_src] || COALESCE(v_os, '{}') || COALESCE(v_oids, '{}')
                                            || COALESCE(v_cpids, '{}'));
  IF v_n <> 0 OR v_left <> 0 OR EXISTS (SELECT 1 FROM exam.problem_sources WHERE id = v_src)
     OR EXISTS (SELECT 1 FROM public.omr_templates WHERE id = v_t) THEN
    RAISE EXCEPTION '뒷정리가 안 됐다 — 검증 문제지 %장, 검증 행의 감사 로그 %건 (직접 살펴볼 것)', v_n, v_left;
  END IF;
  IF to_regprocedure('public.problem_paper_exam_revision(uuid)') IS NULL
     OR md5(pg_get_functiondef('public.problem_paper_exam_state(uuid,boolean)'::regprocedure)) <> v_state0
     OR md5(pg_get_functiondef('public.problem_paper_exam_revision(uuid)'::regprocedure)) <> v_rev0
     OR to_regprocedure('public.problem_paper_exam_template(uuid)') IS NULL
     OR md5(pg_get_functiondef('public.problem_paper_exam_template(uuid)'::regprocedure)) <> v_tpl0 THEN
    RAISE EXCEPTION '계약 함수가 시험용으로 바뀐 채 남았다 — Ara-system mig598·mig639 를 다시 돌릴 것';
  END IF;

  RAISE NOTICE '반영 대기 거두기 검증 통과: 채점 전 frozen 거짓 · 채점 뒤 참 / 받은 판 같음 → 표시 지움 · 옛것 → 그대로 · 카드 붙음 → 지움 · 카드 안 붙음 → 그대로 · 양식 함수 실패 → 카드 없음만 지움 · 직접 지우기도 카드가 붙었을 때만 · 표시 없는 카드 문제지도 시험이 없거나 다른 양식·옛 판이면 반영 대기 · 못 물으면 card_unverified · 함수 없음 → 그대로 — 전부 되돌림';
END
$verify$;
