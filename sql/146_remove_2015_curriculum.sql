-- 2015 개정 교과서 네 권의 단어·개념지·단원 구분·단어시험지 지우기 (2026-12-26 원장님)
--   "문제은행에서 2015 개정 관련은 다 삭제 … 문제들은 냅둬 … 단어라던가 나누는 거"
-- 지우는 것: 교과서 4(대단원 17·소단원 37) · 단어 폴더 28(단어 543) · 개념지 24 · 그 단어로만 만든 단어시험지 40(문항 1,902)
-- 비우는 것: 대원국제중 기출 22건의 교과서 칸, 그 문항 169·지문 42의 단원 칸
-- 남기는 것: 문제·지문·출처 행 전부(끝에서 다른 칸이 그대로인지 해시로 확인), 다른 단원이 섞인 시험지 1장(6f12a3c7…)
-- 지우기 전 내용: ~/Backups/ara-exam/curriculum-2015-removal-2026-12-26/ (JSON)
-- 건수가 하나라도 다르면 통째로 되돌린다. 이미 지운 뒤 다시 돌리면 아무 일도 하지 않는다.
BEGIN;

DO $$
DECLARE
  names  constant text[] := ARRAY['미래엔(2015개정)', '비상(김진수)(2015개정)', '천재(노미숙)(2015개정)', '천재(박영목)(2015개정)'];
  pubs   uuid[];
  cats   uuid[];
  srcs   uuid[];
  tests  uuid[];
  n      bigint;
  total_before text;
  total_after  text;
  hash_before  text;
  hash_after   text;
BEGIN
  -- 읽기까지 잠깐(약 1초) 막는다 — 시험지 만들기 RPC 가 지우기 전 단어를 읽어 두고 뒤에 빈 시험지를 넣는 일을 막는다.
  -- NOWAIT: 누가 쓰는 중이면 줄 서지 않고 바로 실패한다(교착 없음). 그때는 잠시 뒤 다시 돌린다.
  LOCK TABLE exam.categories, exam.words, exam.exams, exam.exam_words, exam.concept_sheets,
             exam.publishers, exam.major_chapters, exam.sub_chapters,
             exam.problems, exam.passages, exam.problem_sources IN ACCESS EXCLUSIVE MODE NOWAIT;

  SELECT coalesce(array_agg(id), '{}') INTO pubs  FROM exam.publishers WHERE level = '중등' AND name = ANY (names);
  SELECT coalesce(array_agg(id), '{}') INTO cats  FROM exam.categories WHERE level = '중등' AND publisher = ANY (names);
  SELECT coalesce(array_agg(id), '{}') INTO srcs  FROM exam.problem_sources WHERE textbook = ANY (names);
  SELECT coalesce(array_agg(id), '{}') INTO tests FROM exam.exams
    WHERE cardinality(category_ids) > 0 AND category_ids <@ cats;
  SELECT count(*) INTO n FROM exam.concept_sheets WHERE level = '중등' AND publisher = ANY (names);

  IF cardinality(pubs) = 0 AND cardinality(cats) = 0 AND cardinality(srcs) = 0 AND n = 0 THEN
    RAISE NOTICE '이미 지워져 있다 — 할 일 없음';
    RETURN;
  END IF;

  IF cardinality(pubs) <> 4 OR cardinality(cats) <> 28 OR cardinality(srcs) <> 22 OR cardinality(tests) <> 40 OR n <> 24 THEN
    RAISE EXCEPTION '건수가 다르다: 교과서 %, 폴더 %, 출처 %, 시험지 %, 개념지 %',
      cardinality(pubs), cardinality(cats), cardinality(srcs), cardinality(tests), n;
  END IF;
  IF (SELECT count(*) FROM exam.major_chapters WHERE publisher_id = ANY (pubs)) <> 17
     OR (SELECT count(*) FROM exam.sub_chapters s JOIN exam.major_chapters m ON m.id = s.major_chapter_id WHERE m.publisher_id = ANY (pubs)) <> 37
     OR (SELECT count(*) FROM exam.words WHERE category_id = ANY (cats)) <> 543
     OR (SELECT count(*) FROM exam.exam_words WHERE exam_id = ANY (tests)) <> 1902 THEN
    RAISE EXCEPTION '단원·단어·시험 문항 건수가 보관본과 다르다';
  END IF;
  IF EXISTS (SELECT 1 FROM exam.exams WHERE parent_exam_id = ANY (tests) AND NOT id = ANY (tests)) THEN
    RAISE EXCEPTION '지울 시험지에 남길 재시험이 달려 있다';
  END IF;

  SELECT format('%s/%s/%s', (SELECT count(*) FROM exam.problems), (SELECT count(*) FROM exam.passages), (SELECT count(*) FROM exam.problem_sources))
    INTO total_before;
  -- 비우는 칸과 수정 시각 말고는 그대로인지 앞뒤로 견준다
  SELECT md5(string_agg(h, '' ORDER BY h)) INTO hash_before FROM (
    SELECT md5((to_jsonb(t) - '{unit_path,updated_at,updated_by}'::text[])::text) h FROM exam.problems t WHERE source_id = ANY (srcs)
    UNION ALL SELECT md5((to_jsonb(t) - '{unit_path,updated_at,updated_by}'::text[])::text) FROM exam.passages t WHERE source_id = ANY (srcs)
    UNION ALL SELECT md5((to_jsonb(t) - '{textbook,updated_at,updated_by}'::text[])::text) FROM exam.problem_sources t WHERE id = ANY (srcs)
  ) x;

  UPDATE exam.problems SET unit_path = '{}' WHERE source_id = ANY (srcs) AND cardinality(unit_path) > 0;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 169 THEN RAISE EXCEPTION '문항 단원 % (169 이어야 함)', n; END IF;

  UPDATE exam.passages SET unit_path = '{}' WHERE source_id = ANY (srcs) AND cardinality(unit_path) > 0;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 42 THEN RAISE EXCEPTION '지문 단원 % (42 이어야 함)', n; END IF;

  UPDATE exam.problem_sources SET textbook = '' WHERE id = ANY (srcs);
  DELETE FROM exam.exams WHERE id = ANY (tests);                -- exam_words 는 CASCADE
  DELETE FROM exam.concept_sheets WHERE level = '중등' AND publisher = ANY (names);
  DELETE FROM exam.words WHERE category_id = ANY (cats);
  DELETE FROM exam.categories WHERE id = ANY (cats);
  DELETE FROM exam.publishers WHERE id = ANY (pubs);            -- 대단원·소단원은 CASCADE

  SELECT format('%s/%s/%s', (SELECT count(*) FROM exam.problems), (SELECT count(*) FROM exam.passages), (SELECT count(*) FROM exam.problem_sources))
    INTO total_after;
  SELECT md5(string_agg(h, '' ORDER BY h)) INTO hash_after FROM (
    SELECT md5((to_jsonb(t) - '{unit_path,updated_at,updated_by}'::text[])::text) h FROM exam.problems t WHERE source_id = ANY (srcs)
    UNION ALL SELECT md5((to_jsonb(t) - '{unit_path,updated_at,updated_by}'::text[])::text) FROM exam.passages t WHERE source_id = ANY (srcs)
    UNION ALL SELECT md5((to_jsonb(t) - '{textbook,updated_at,updated_by}'::text[])::text) FROM exam.problem_sources t WHERE id = ANY (srcs)
  ) x;
  IF total_before <> total_after THEN RAISE EXCEPTION '문항/지문/출처 총수가 바뀌었다: % → %', total_before, total_after; END IF;
  IF hash_before IS DISTINCT FROM hash_after THEN RAISE EXCEPTION '문항·지문의 다른 칸이 바뀌었다'; END IF;

  RAISE NOTICE '지움 끝 — 문항/지문/출처 % 그대로', total_after;
END $$;

COMMIT;
