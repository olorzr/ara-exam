-- =============================================
-- 115. 문제 은행 그림 버킷이 SVG 도 받는다 — 다시 그린 도표·흐름도 (2026-11-26)
-- 실행: node /Users/ara/Projects/Ara-system/scripts/run-sql.js /Users/ara/Projects/ara-exam/sql/115_figure_svg_mime.sql
-- =============================================
-- 배경 (원장님 "도형으로 이루어진 표? 도표.. 같은 것들이 종종 있는데 … 너가 그려서 깔끔하게 올릴 수 없을까?")
--   · 스캔을 잘라 낸 그림(JPG) 가운데 도형+글자로 된 것(흐름도·도표·그래프·격자)을 벡터(SVG)로 다시 그려 바꾼다.
--     도구는 ~/.claude/tools/exam-specs/figure-redraw/ 이다 — 서비스 역할로 **새 열쇠**(`…/figure-N-r{해시}.svg`)에
--     올리고 그 행의 `figure_paths` 를 배열 통째 비교(CAS)로 바꾼다. 옛 JPG 는 지우지 않는다(만들어 둔 문제지·신고 스냅샷이 쓴다).
--   · 앱 코드는 그대로다. 그림은 지금처럼 `<img class="pb-figure-img" src=서명 URL>` 로 그려지고, SVG 는 제 크기(px)를
--     스스로 가져 2단·1단·화면 어디서나 설계한 크기로, 인쇄는 글자처럼 또렷하다. 정화기는 손대지 않는다(HTML 에 SVG 를 넣지 않는다).
--
-- 안전
--   · `<img>` 로 그린 SVG 는 스크립트가 돌지 않는다. 서명 주소를 바로 열어도 저장소가 SVG 를
--     `Content-Security-Policy: default-src 'none'; sandbox` + `Content-Disposition: attachment` + `nosniff` 로 내준다
--     (2026-11-26 실측) — 스크립트가 돌 곳이 없다. 그래서 도메인 계정의 올리기 정책(sql/76)은 그대로 둔다.
--   · 다만 다시 그린 그림의 열쇠(`…-r{16진 10자}.svg`)는 **도구(서비스 역할)만** 만들고 지운다 — 내용이 이름에 묶여 있고
--     만든 문제지가 그 파일을 계속 쓰므로, 계정으로 지웠다 다시 올려 바꿔치기할 수 없게 제한(RESTRICTIVE) 정책을 건다.
--     앱은 그림을 늘 새 이름(.jpg)으로 올리고 지우지 않으므로 하던 일은 그대로다. 되돌리며 원본을 다시 올리는 열쇠
--     (`…-o{16진 10자}.jpg`)도 같이 지킨다.
--   · 도구가 올리는 SVG 는 글자를 윤곽선으로 바꾼 것이고 <script>·<foreignObject>·<image>·이벤트 속성·바깥 링크가 없다(render.mjs 가 막는다).
--   · 기출 공유(exam-share)도 같은 날 `exam-files` 버킷과 동기화의 형식 표에 SVG 를 더했다.
--
-- ⚠️ 이제 이 버킷 허용 형식의 정식 정의는 이 파일이다. sql/17 의 저장소 블록도 같은 목록으로 맞췄다(다시 돌려도 SVG 가 빠지지 않게).
-- 멱등.

UPDATE storage.buckets
   SET allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/svg+xml']
 WHERE id = 'exam-problem-bank';

DROP POLICY IF EXISTS exam_figure_svg_reserved_insert ON storage.objects;
CREATE POLICY exam_figure_svg_reserved_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated, anon
  WITH CHECK (bucket_id <> 'exam-problem-bank' OR name !~* '-(r[0-9a-f]{10}\.svg|o[0-9a-f]{10}\.jpg)$');
DROP POLICY IF EXISTS exam_figure_svg_reserved_update ON storage.objects;
CREATE POLICY exam_figure_svg_reserved_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated, anon
  USING (bucket_id <> 'exam-problem-bank' OR name !~* '-(r[0-9a-f]{10}\.svg|o[0-9a-f]{10}\.jpg)$')
  WITH CHECK (bucket_id <> 'exam-problem-bank' OR name !~* '-(r[0-9a-f]{10}\.svg|o[0-9a-f]{10}\.jpg)$');
DROP POLICY IF EXISTS exam_figure_svg_reserved_delete ON storage.objects;
CREATE POLICY exam_figure_svg_reserved_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated, anon
  USING (bucket_id <> 'exam-problem-bank' OR name !~* '-(r[0-9a-f]{10}\.svg|o[0-9a-f]{10}\.jpg)$');

DO $verify$
DECLARE
  v_types text[];
  v_public boolean;
BEGIN
  SELECT allowed_mime_types, public INTO v_types, v_public FROM storage.buckets WHERE id = 'exam-problem-bank';
  IF v_types IS NULL THEN
    RAISE EXCEPTION '버킷 exam-problem-bank 가 없다';
  END IF;
  IF NOT (v_types @> ARRAY['application/pdf', 'image/jpeg', 'image/svg+xml'] AND cardinality(v_types) = 3) THEN
    RAISE EXCEPTION '허용 형식이 예상과 다르다: %', v_types;
  END IF;
  IF v_public THEN
    RAISE EXCEPTION '버킷이 공개로 바뀌었다 — 비공개여야 한다';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
        AND policyname LIKE 'exam_figure_svg_reserved_%' AND permissive = 'RESTRICTIVE') <> 3 THEN
    RAISE EXCEPTION '다시 그린 그림 열쇠 보호 정책 셋이 없다';
  END IF;
  RAISE NOTICE '✓ exam-problem-bank 허용 형식: % · 다시 그린 그림 열쇠 보호', v_types;
END
$verify$;
