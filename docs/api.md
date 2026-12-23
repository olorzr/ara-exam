# API 엔드포인트

이 프로젝트는 별도의 API 라우트 없이 Supabase 클라이언트를 직접 사용합니다.
모든 데이터 접근은 RLS(Row Level Security) 정책으로 보호됩니다.

## GET /api/version
- 설명: 지금 배포본의 빌드 값. 열어 둔 탭이 자기가 옛 코드인지 묻는다(`useBuildWatch`)
- 인증: 없음(비밀이 아니다)
- Response: `{ build: string }`, `Cache-Control: no-store`. 배포본이 아니면 `'dev'`

## Supabase 테이블 CRUD

### categories
- SELECT: 로그인 사용자의 카테고리 목록 조회
- INSERT: 새 카테고리 생성 (단어 입력 시 함께 생성)
- DELETE: 카테고리 삭제 (CASCADE로 하위 단어도 삭제)

### words
- SELECT: 특정 카테고리의 단어 목록 조회
- INSERT: 새 단어 등록 (개별 또는 CSV 대량)
- UPDATE: 단어/뜻 수정
- DELETE: 개별 단어 삭제

### print_scans / print_bundles (학교 프린트 시험지, sql/26)
- SELECT/INSERT/UPDATE/DELETE: 공유(도메인 로그인 전원). `user_id` 는 트리거가 채운다
- `print_scans` 업로드한 스캔 PDF 1건 · `print_bundles` 그 안의 프린트 한 장(쪽 집합 + 학교/년도/학년/프린트명 + 손글씨 여부 + 상태)
- 시험지는 `concept_sheets.print_bundle_id` 로 이어지고 **묶음당 하나**다(부분 유니크 인덱스).
  묶음을 지우면 그 시험지도 CASCADE 로 함께 지워진다 — 확인창이 그 수를 반드시 밝힌다

### reference_texts (작품 전문 · 개념, sql/30)
- SELECT/INSERT/UPDATE/DELETE: **원장만**(원장 JWT 이메일 — 쓰기 sql/84 2026-10-28, 읽기 sql/142 2026-12-16). 선생님은 0행이다. `user_id` 와 `char_count` 는 **트리거가 채운다**
  — 앱이 보내는 값은 무시된다
- UPDATE 는 `.eq('updated_at', 불러올 때의 값)` 으로 **낙관적 동시성**을 건다(0행이면 남이 먼저 고친 것)
- 목록은 `REFERENCE_TEXT_LIST_COLUMNS`(본문 제외)로만 읽는다 — 전문 한 편이 수만 자다
- 검색은 칸마다 `ilike` 를 따로 돌려 합친다(`.or()` 금지 — 이스케이프가 인용을 통과하며 풀린다)
- 분류 칸(sql/60): `units JSONB`(실린 교과서 단원 여럿, `[{grade, textbook, semester, unit_path}]` 최대 8) ·
  `grammar_paths TEXT[]`(최대 5, problems 와 같은 모양) · `note TEXT`(판본 메모, 200자). 모양은 CHECK
  (`exam.reference_units_valid`)가 막고 **다듬지는 않는다** — 앱이 `normalizeReferenceUnits` 로 다듬어 보낸다
- 왼쪽 패널의 축은 목록·검색 조회에 `applyReferenceQuery` 한 곳에서 건다(검색어와 함께 걸린다):
  - 단원: `units=cs.[{…}]` — ⚠️ **JSON 문자열**로 넘긴다(배열을 넘기면 postgrest-js 가 따옴표 없이 이어
    쉼표 든 단원 이름이 쪼개진다). 준 칸만 맞춰 보므로(jsonb 포함) `{grade, textbook}` 만 주면 그 교과서 전부,
    대단원만 든 원소로 찾으면 그 아래 소단원 단원까지 걸린다
  - 작품: `title=eq.…` · 문법: `grammar_paths=ov.{…}`(`pgArrayLiteral`, 고른 마디와 그 아래 경로)
  - 분류 없음: `units=eq.[]` · `grammar_paths=eq.{}`
- 트리 재료는 `fetchReferenceTextFacets` 가 `id,title,author,units,grammar_paths` 를 1,000줄씩 끝까지 읽는다
  (첫 쪽부터 실패하면 던져 훅이 이전 트리를 남긴다)

### 참고자료 조회 (문제 만들기 화면)
- 후보 찾기는 `concept_sheets`·`passages`·`reference_texts` 를 **신호마다 한 쿼리씩** 병렬로 돌린다.
  `reference_texts` 는 **원장일 때만** 묻는다(`includeTexts`, 2026-12-16 — 선생님은 RLS 로 0행이라 헛걸음이다)
  본문은 안 읽는다(개념지 본문은 `ilike('editor_html', …)` 로 서버에서만 훑는다)
- 붙인 자료의 본문만 id 로 따로 읽는다 — `concept_sheets(id, editor_html)` ·
  `fetchPassagesByIds` · `reference_texts(id, body)`

### exams
- SELECT: 시험지 목록 및 상세 조회
- INSERT: 새 시험지 생성
- DELETE: 시험지 삭제

### exam_words
- SELECT: 시험지에 포함된 단어 스냅샷 조회
- INSERT: 시험지 생성 시 단어 스냅샷 저장

## 인증
- 방식: Supabase Auth (이메일/비밀번호)
- signInWithPassword: 로그인
- signUp: 회원가입
- signOut: 로그아웃

## GET /api/ai/status
- 설명: AI 기능 활성 여부 조회. 화면이 AI UI 를 그릴지 판단하는 데 쓴다
- 인증: `Authorization: Bearer <supabase access_token>` (도메인 검사 포함)
- Response: `{ enabled: boolean, features: { problem_ocr: boolean, print_ocr: boolean, concept_pick: boolean, passage_quiz: boolean } }`
  - `problem_ocr` 기출 PDF 읽기 · `print_ocr` 학교 프린트 스캔 읽기 · `concept_pick` 개념지 빈칸 추천 ·
    `passage_quiz` 지문으로 O,X·단답형 만들기
  - 넷 다 같은 서버 env `AI_OCR_BETA` 를 본다. ⚠️ 기능을 추가하면 **다섯 곳을 함께** 고칠 것
    (`AiFeature` 타입 · `isFeatureEnabled` · 이 라우트의 OFF·응답 · `useAiEnabled` 의 타입과 OFF ·
    `ocrStillEnabled` 호출부). 하나라도 빠지면 그 키가 undefined 가 되어 '꺼짐'과 '아직 모름'이 섞인다
- 에러: 401 `{ ok: false, reason: 'unauthorized' }`
- 비고: AI 를 시작할 때마다 불리므로 가볍게 둔다 — 사용량은 `GET /api/ai/usage`.

## POST /api/ai/draft
- 설명: AI 한 턴. 서버가 학원 키로 OpenAI·Anthropic 을 부르고 JSON 글을 돌려준다(2026-12-18 — 예전엔 선생님 PC 의 코덱스 브릿지)
- 인증: `Authorization: Bearer <supabase access_token>` (도메인 검사 포함)
- Body: `{ task: AiTask, prompt: string, images?: string[] }`
  - `task`: `print_ocr` · `passage_continue` · `page_orientation` · `print_qa_split` · `print_words` ·
    `print_qa_answers` · `passage_quiz` · `concept_pick` — 모델·노력·출력 스키마·시간 상한은 서버 표(`src/lib/ai/server/tasks.ts`)가 정한다(브라우저는 고르지 못한다)
  - `images`: 그림 작업만. `data:image/(jpeg|png|webp);base64,…` 최대 8장, 장당 170만 자, 본문 전체 440만 자(Vercel 4.5MB)
- 흐름: 기능 스위치(`AI_TASK_GATE`) → 관리자센터 한도 확인(`check` — 기능 이름·모델을 싣는다, 비상 스위치면 `feature_disabled`) → 호출 → 응답 앞에서 사용량 기록(`record` — 기다린 뒤에 응답한다, 다음 `check` 가 바로 보게. 취소로 응답이 끊겨도 돌도록 호출 전에 `after` 에도 건다 — 멱등이 아니라 503 `provider_unavailable` 일 때만 한 번 다시 보낸다. 200 + `recorded: true` 일 때만 적힌 것, `check` 가 준 `counted` 를 그대로 싣는다). `check` 는 `blocked: false` 일 때만 허락. OpenAI 호출은 `longFetch`(300초 머리 시한 없음), 라우트는 Vercel `supportsCancellation`
- Response: `{ raw: string, model: string }` (`model` 은 실제로 답한 모델)
- 에러: `{ error: AiErrorCode, message?: string }` — 403 `feature_disabled`/`access_denied` · 400 `request_rejected`(본문이 틀림 · 제공사가 요청을 거절) ·
  413 `context_exceeded` · 429 `usage_limit_exceeded`(message = 다음 충전 안내) · 402 `academy_credit_exhausted` · 504 `timeout` ·
  499 `cancelled` · 502 `invalid_output` · 424 `unauthorized`(학원 키 문제) · 422 `sensitive_input_rejected` · 425 `provider_rate_limited`(제공사 429 — 크레딧 소진 아님·까닭 모름) · 503 `provider_unavailable`(관리자센터 못 닿음 포함).
  멈춰야 하는 까닭(402·403·422·424·425·429)은 상태가 저마다 달라 본문이 끊겨도 화면이 상태로 되살린다(`draftClient`).
  로그인이 없거나 만료되면 401 `{ ok: false, reason: 'unauthorized' }`(`requireSession` 공통 — `error` 칸이 없다. `draftClient` 는 상태로 `login_expired` 를 고른다)
- 비고: 키·제공사 원문 오류는 브라우저에 안 나간다(코드로 좁힌다). 함수 상한 `maxDuration` 800초(Vercel Pro + Fluid, `vercel.json`) — 프린트 읽기·문답 나누기는 450초까지 기다린다. 출력 상한(생각 몫 포함)에 잘리면 413 `context_exceeded`

## GET /api/ai/usage
- 설명: 이 선생님의 이번 달 AI 사용량(관리자센터 `status` 를 그대로 옮김) — '학원 AI' 화면용
- 인증: 위와 같다
- Response: `{ counted: boolean, providers: { provider: 'openai' | 'claude', percent: number, blocked: boolean, resetsOn: string | null }[] }`
  (관리자센터 `status` 를 좁힌 것 — 원장은 `counted: false`)
- 에러: 403 `access_denied`(관리자센터가 재직 직원으로 확인하지 못한 계정 — 다시 해도 안 된다) · 404 기능 꺼짐 · 503 관리자센터 못 닿음

## POST /api/sync-to-grades
- 설명: 만들어진 단어 시험지를 ara-system(학원 관리 시스템) 성적에 **회차로 자동 등록**한다.
  서버가 `exams` + `exam_words` 스냅샷을 읽어 ara-system `/api/integrations/vocab-exam` 으로 전달한다
- 인증: `Authorization: Bearer <supabase access_token>` (도메인 검사 포함)
- Body: `{ examId: string }` (UUID)
- Response: `{ ok: true, result }` — 원본이면 result 에 `subtypeId`·`roundNumber`·`created`,
  **재시험이면 `{ retake: true, subtypeId: <원본 회차>, paperId, retakeNumber }`**
- 에러: 401 `unauthorized` · 400 `bad_body`/`bad_examId` · 404 `exam_not_found` ·
  500 `words_read_failed`/`category_read_failed`/`exception` · 502 `intake_failed`(+`status`·`detail`) ·
  **503 `not_configured`**(연동 env 미설정)
- ⚠️ **재시험은 회차를 만들지 않는다**(ara-system mig477). 원본 회차에 딸린 재시험지
  (`exam_retake_papers`)로 붙고, 학생별 차수는 채점할 때 오른다. 그래서 **원본이 아직 등록 전이면
  수신부가 409 `parent_not_registered`** 를 돌려주고 여기서는 502 `intake_failed`(status 409)로 올라간다.
  화면에는 '원본 시험지가 학원 성적에 아직 등록되지 않았어요' 토스트가 뜬다
- 비고: 호출은 시험 생성·재시험 직후 **fire-and-forget**(`keepalive`)이고 실패해도 생성 UX 를 막지
  않지만, 클라이언트가 응답을 읽어 **경고 토스트**를 띄운다([grade-sync-client.ts](../src/lib/grade-sync-client.ts)).
  ara-system 쪽이 멱등이라 재호출·재시험도 안전하다. 학교급은 시험 카테고리의 level/grade 로
  도출하며(단일 학교급일 때만) 미상이면 필드를 빼 ara-system 기본값(중등부)에 맡긴다

## POST /api/sync-concept-to-grades
- 설명: 저장된 개념지를 ara-system 성적에 **개념지당 1회차**로 자동 등록한다.
  개념 단어(`marks`)가 정답이자 문항 수다
- 인증: `Authorization: Bearer <supabase access_token>`
- Body: `{ conceptSheetId: string }` (UUID)
- Response: `{ ok: true, result }` — result 에 `subtypeId`·`roundNumber`·`created`
- 에러: 위와 같고, 추가로 200 `{ skipped: true, reason: 'no_marks' }`(마킹된 개념 단어 없음 — 정상)
- 비고: 폴더는 ara-system 이 만든다(`개념 시험 > 교과서 그룹 > 학년+학기`, 고등 선택과목은 `선택과목` — 학년이 빈 개념지는 `grade: '선택과목'` 으로 보낸다). 외부지문은 출판사가
  비어 있어 **publisher 슬롯에 학교명**을 보낸다 — 안 보내면 전부 '기타' 한 폴더에 뭉친다.
  ⚠️ 채점이 끝난 회차는 ara-system 이 분모·정답을 동결하므로 이름·날짜만 갱신된다
  (**합격 기준만은 갱신된다** — 잘못 넣은 기준을 고치면 지난 합격 판정도 함께 고쳐져야 한다)
- 합격 기준: 개념지의 `pass_percentage`(기본 80)와 그로 계산한 `passCount` 를 함께 보낸다.
  계산식(CEIL)은 [pass-count.ts](../src/lib/pass-count.ts) 단일 출처 — RPC·마이그레이션·백필과 미러

## POST /api/sync-paper-to-grades
- 설명: **OMR 채점을 켠 문제지**(`settings.omr`)를 ara-system 성적에 시험으로 등록한다(2026-09-29).
  서버가 `problem_papers` + `problem_paper_items` 스냅샷을 읽어 정답표를 만들고 ara-system
  `/api/integrations/problem-paper` 로 보낸다. 자리는 그쪽이 정한다 — 학교급별 **'문제은행 시험지'**(최상위,
  주간 알림톡 제외) > **만든 선생님** 폴더 > 문제지 하나 = 시험 하나(**회차 번호 없음**)
- 인증: `Authorization: Bearer <supabase access_token>` (도메인 검사 포함)
- Body: `{ paperId: string, revision?: string }` (UUID / 보낸 화면이 보고 있는 문제지 `updated_at` — 있으면 지금 판과 같을 때만 보낸다, 다르면 409 `paper_changed`)
- 보내는 것: `{ sourceExamId, title, totalQuestions, items: [{ no, answer, type }], division?, examDate, createdBy: { id, email } }` —
  `no` 는 문제지 안의 자리(`order_index + 1`), 객관식 `answer` 는 보기 번호 `'1'`~`'5'`(복수 정답 `'1,4'`),
  주관식·서술형은 `type: '주관식'`(스캔 뒤 검수 화면에서 O/X). 조립은 [omr-payload.ts](../src/lib/problem-paper/omr-payload.ts) —
  조합 화면과 **같은 함수**다
- Response: `{ ok: true, result }` — result 에 `subtypeId`·`groupId`·`created`·`teacher`,
  채점이 시작된 시험이면 `answerKeyFrozen`, 정답표가 OMR 로 못 채점하는 모양이면 `omrTemplateDetached`
- 에러: 401 `unauthorized` · 400 `bad_body`/`bad_paperId`/**`omr_not_enabled`**/**`omr_blocked`**(+`blockers`·`message`)/**`omr_no_objective`** ·
  404 `paper_not_found` · 500 `items_read_failed`/**`items_mismatch`**/`exception` ·
  502 `intake_failed`(+`status`·`detail`·**`intakeCode`**) · 503 `not_configured`
- ⚠️ 수신부 409 는 **`intakeCode: 'total_questions_locked'`** 다 — 이미 OMR 로 채점한 시험의 문항 수를 바꿀 수 없다.
  단어 재시험의 409(원본 미등록)와 화면 문구를 가르려고 코드를 실어 보낸다
- 비고: 조합 화면이 저장 직후 **fire-and-forget** 으로 한 번 쏘고, 상세 화면의 '학원 성적에 등록' 단추가
  기다려서 결과를 보여 준다(수신부 멱등). 등록 상태는 이 앱에 저장하지 않는다(진실은 ara-system `source_exam_id`).
  학교급은 출처 학년으로 가르고 섞이면 빼서 수신부 기본(중등부)에 맡긴다
- 문제지 판(2026-11-12): 보내는 것에 `sourceRevision`(문제지 `updated_at`, 글자 그대로)이 더해졌다 — ara-system 이 저장된 판보다
  옛 판이면 정답표를 덮지 않고 result 에 **`stale: true`** 를 준다(겹친 전송, 그쪽 mig599). 항목을 읽은 뒤 문제지 판이 바뀌었으면
  보내지 않고 **409 `paper_changed`** 로 끝난다(판과 정답표가 어긋난 채 실리지 않게). 카드·만든 사람 조회 뒤 보내기 바로 앞에서도
  한 번 더 본다(2026-12-05, 조회를 기다리는 사이 고쳐진 경우)
- 고친 문제지(2026-11-12): 고치기 화면이 저장 뒤 **기다려서** 한 번 보낸다. 등록이 성공하고 정답표가 얼지도(`answerKeyFrozen`) 더 새 판에 밀리지도(`stale`) 않았으면
  `exam.problem_paper_sync_pending` 의 표시를 지운다 — 조건은 `edited_at <= 항목을 읽기 전에 읽은 문제지 updated_at`
  (보내는 사이 또 고쳤으면 남는다). 등록 상태 저장의 **유일한 예외**다
- OMR 카드(2026-12-06 · 0.9.110): 문제지 설정에 카드(`settings.omrCard`)가 있으면 보내는 것에 **`omrTemplateId`**(카드 id)와 **`omrTemplatePerSheet`**(굳힌 칸 수)가 더해진다 —
  수신부가 템플릿 행을 잠근 채 지금 칸 수와 견줘 다르면 409 `omr_template_changed`(이쪽 대조와 등록 사이에 다시 보정된 경우 — 화면은 `omr_card_changed` 와 같은 문구) —
  ara-system 이 채점 전이면 시험의 양식을 그 카드로 바꾼다(그쪽 mig639). 카드가 없으면 싣지 않고 예전처럼 비어 있을 때만 90A 다.
  Response 에 **`omrTemplateMismatch: boolean`** — 수신부가 돌려준 양식이 보낸 카드와 다르면 true(채점이 이미 시작돼 바꾸지 못함 등, 화면이 경고한다).
  카드를 실어 보냈는데 수신부가 양식을 안 돌려주면(배포 전 수신부 — 카드를 무시하고 판만 올린다) **502 `intake_template_unconfirmed`** 로
  반영 대기 표시를 남긴다(코덱스 35R) — 칸이 있어도 UUID 글자가 아니면(`false` 등) 같은 502 다(36R). 돌려준 양식이 카드와 다르면(null · 다른 UUID) 성공이지만 표시를 남긴다. 카드를 고른 새 문제지는 만들 때부터 반영 대기라(sql/122) 만들기 화면이 이 응답을 기다린다. 502 `intake_failed` 의 `intakeCode` 두 개가 더해졌다(수신부 422): `omr_template_missing`(카드가 관리자센터에서 지워짐) ·
  `omr_template_unusable`(출결번호·표식·5지선다를 못 읽는 양식). 보내기 전에 굳힌 카드의 칸 수(`perSheet`)를 지금 양식과 견줘
  다르면(같은 id 로 다시 보정됨) 보내지 않고 **409 `omr_card_changed`**, 같은 id 의 양식이 스캔에 못 쓰게 됐으면 **409 `omr_card_unusable`**(둘 다 '반영 대기' 표시를 남긴다) — 양식을 못 읽거나 없으면 견주지 않는다(없는 양식은 수신부 422 `omr_template_missing` 이 맡는다)

## RPC exam.archive_facets
- 설명: 기출 아카이브의 트리·선택지 재료(출처 조합·영역·단원·문법 묶음·작품 묶음·지문 작품 표) jsonb 하나
- 인자: 없음. **POST 로 부른다**(postgrest-js `.rpc()` 기본) — GET 은 PostgREST 가 읽기 전용 트랜잭션으로 돌려 캐시를 다시 지을 수 없다
- Response: `{sources, area_paths, unit_paths, grammar_paths, work_titles, passage_works}` + 평가문제집 몫
  `{area_paths_workbook, unit_paths_workbook, grammar_paths_workbook, work_titles_workbook}` (`facets-payload.ts` 와 1:1,
  앞의 네 묶음은 평가문제집을 뺀 값이다 — sql/85)
- 에러: 학원 도메인 선생님·service_role 이 아니면 `insufficient_privilege`(sql/71 부터 — 예전엔 빈 패싯)
- 비고: SECURITY DEFINER · VOLATILE, **호출 함수의 정식 정의 sql/71, 짓는 함수 `archive_facets_refresh` 의 정식 정의 sql/85**. 결과를 `exam.archive_facets_cache` 한 행에 두고,
  패싯이 읽는 칸을 바꾼 트랜잭션이 남긴 xid(`exam.archive_facets_dirty`)가 그 캐시의 스냅샷에 안 보이면 다시 짓는다

## RPC exam.archive_facets_refresh
- 설명: 위 캐시를 신선하면 돌려주고 아니면 다시 지어 돌려준다 — **호출자 검사 없음, 소유자·service_role 전용**
- 인자: `p_force boolean` (기본 false) — true 면 신선 여부와 무관하게 다시 짓는다
- 비고: 적재 스크립트 끝에 `SELECT exam.archive_facets_refresh();` 한 줄을 붙이면 첫 선생님이 다시 짓는 시간(최대 수 초)을
  내지 않는다. ⚠️ `DISABLE TRIGGER ALL/USER` 로 돌린 백필은 쓰기 표시가 안 남으므로 **`archive_facets_refresh(true)`** 로 끝낸다

## RPC exam.problems_for_archive
- 설명: 아카이브 목록의 **작품·문법 축 출발점** — GIN 인덱스를 타는 `SETOF exam.problems`. 앱(`queries.ts`)은
  작품·문법이 걸렸을 때만 부르고, 나머지 조건(영역·단원·지문 대영역·유형·검색·정렬·쪽·`count=exact`)은
  PostgREST 가 함수 결과에 건다
- 인자(**POST 본문**): `p_work_title text`, `p_only_work boolean`(그 작품만 — 배열 같음), `p_grammar_paths text[]`(겹침),
  `p_source jsonb`(출처 칸 — `source_type`·`school_name`·`year`·`grade`·`semester`·`exam_type`·`textbook`·`title`·`grades`·
  `exclude_source_type`, 키가 있으면 같음/`grades` 는 in/`exclude_source_type` 은 다름, `''` 은 미지정만),
  `p_exclude_papers uuid[]`(이 문제지들에 담긴 문항은 뺀다, 없거나 비면 조건 아님),
  `p_composite_min_works int`(작품이 이 수 이상인 지문의 문항은 뺀다 — '복합 지문 빼기', 앱은 켜졌을 때 2, 꺼지면 null)
- 에러: 작품·문법이 둘 다 비면·모르는 출처 키면·복합 기준이 2 미만이면 `invalid_parameter_value`, 바깥 도메인이면 `insufficient_privilege`
- 비고: SECURITY DEFINER(sql/72, **정식 정의 sql/119** — sql/97 은 그 판이 있는 DB 에서 멈춘다) — RLS 아래에선 배열 연산자가 leakproof 가 아니라 GIN 을 못 탄다. 운영 PostgREST 14.5 는
  함수 결과의 **임베드에 필터를 못 걸고**(그래서 출처 칸·문제지 빼기·복합 지문 빼기가 인자다 — 표에서 출발하면 셋 다 임베드 반조인) **select 에 없는 칸으로 정렬하지 못한다**(앱이 정렬 칸을 보탠다).
  GET 은 배열 인자를 따옴표 없이 실어 쉼표 든 작품명이 갈리므로 POST 만 쓴다

## RPC exam.set_source_textbook
- 설명: 기출 출처의 교과서를 바꾸고, 원하면 그 출처의 단원 태그를 **같은 트랜잭션에서** 지운다
- 인자: `p_source_id uuid`, `p_textbook text`, `p_clear_units boolean` (기본 true)
- Response: 저장된 교과서 이름(정규화됨)
- 에러: 출처를 못 찾으면 `no_data_found`
- 비고: 앱에서 UPDATE 세 번(문항·지문·출처)으로 나누면 중간 실패 때 태그만 사라진다.
  앱은 `p_clear_units` 를 **늘 true** 로 보낸다 — 미리 센 개수로 정하면 그 사이 다른 탭이
  붙인 태그가 새 교과서 아래 남는다(태그가 없으면 그 UPDATE 는 0행으로 지나간다)

## RPC exam.merge_passages
- 설명: 갈라져 저장된 지문 둘을 하나로. 본문·그림·**작품 목록** 이어 붙이기 + 딸린 문항 이관
  + 뒤 지문 삭제를 **한 트랜잭션**으로 한다
- 인자: `p_target uuid`(남는 앞 지문), `p_source uuid`(사라지는 뒤 지문)
- Response: 앞 지문의 새 `updated_at`
- 에러: 못 찾으면 `no_data_found`, 같은 지문끼리·다른 출처면 `invalid_parameter_value`
- 비고: 뒤 지문의 **그림 경로도 이어 붙이고** 그 본문의 `<figure data-figure="n">` 번호를
  앞 지문의 그림 수만큼 민다(sql/24) — 안 밀면 뒤 지문의 '1번' 이 앞 지문 그림을 가리킨다.
  두 지문의 그림이 상한(9)을 넘으면 **아무것도 건드리지 않고** `check_violation` 으로 멈춘다 —
  넘치는 그림만 버리고 성공했다고 알리면 지문이 지워진 뒤라 되돌릴 길이 없다.
  두 행을 `FOR UPDATE` 로 **잠그고** 읽는다(그 사이 남이 고친 본문을 덮어쓰지 않게).
  합친 뒤 `render_mode` 는 **글로 되돌린다** — 잘라 둔 이미지는 한쪽 쪽만 담고 있어
  이미지 출제로 두면 이어 붙인 부분이 인쇄물에서 사라진다.
  작품은 **빈 칸 채우기가 아니라 이어 붙이기**다(sql/33) — 쪽을 넘어가는 (가)(나) 지문이 둘로
  갈라지면 각자 한 편씩만 들고 있어서, 빈 칸만 채우면 뒤 편을 잃는다. 다만 **딸린 문항이 묻는
  작품은 늘지 않는다** — 쪽이 갈려 따로 읽힌 것뿐인데 앞 지문의 문항이 뒤 지문의 작품까지 묻게
  되면 없는 사실을 지어내는 셈이다 — 합치는 동안에는 전파 트리거를 트랜잭션 지역 표시
  (`exam.skip_work_sync`)로 끄고, 작품이 **아예 없던** 문항만 합쳐진 목록을 받는다.
  합친 작품이 상한(6편)을 넘으면 **아무것도 건드리지 않고** `check_violation` 으로 멈춘다
  (그림 상한과 같은 규약).
  나눠 보내면 '본문은 합쳐졌는데 문항은 옛 지문에 남은' 상태가 되어 인쇄에서 같은
  지문이 두 번 나온다

## RPC exam.create_problem_paper
- 설명: 문제지 생성. `problem_papers` 의 쓰기 경로는 이것과 `update_problem_paper` **둘뿐**이다(직접 INSERT·UPDATE 는 RLS 에 쓰기 정책이 없어 막힌다)
- 인자: `p_title text`, `p_problem_ids uuid[]`, `p_settings jsonb`
- Response: 만들어진 문제지 `uuid`
- 검증: 도메인 · 제목 비지 않음 · 1~200개 · 중복 없음 · 전부 실재 ·
  **같은 지문의 문항이 붙어 있을 것**(흩어지면 인쇄에서 지문이 여러 번 나온다)
- 비고: 본문을 `problem_paper_items.snapshot` 에 굳힌다. 설정은 화이트리스트로 재조립한다
  (`columns`·`showScore`·`showSource`·**`omr`** — `omr` 은 불리언 true 일 때만 켜진다, sql/54. **정식 정의는 sql/103** —
  굳히는 식은 헬퍼 `paper_item_snapshot`·`paper_source_label`·`paper_settings_normalized` 로 고치기와 함께 쓴다).
  지문 스냅샷에 `figure_paths` 가 있다(sql/23) — 안 실으면 아카이브 화면은 멀쩡한데
  **인쇄물에서만** 그림이 사라진다. sql/23 이전 문제지에는 이 키가 없으므로 앱이 `?? []` 로 받는다

## RPC exam.update_problem_paper
- 설명: 저장된 문제지 고치기(2026-11-12, sql/103 — 지금 정본은 sql/142) — 순서 바꾸기·빼기·넣기 + 제목·단 수·출처 숨기기
- 인자(**POST**): `p_paper_id uuid`, `p_expect_updated_at timestamptz`(읽어 둔 판 — **글자 그대로**, 낙관적 잠금),
  `p_title text`(null 이면 그대로), `p_entries jsonb`(고친 뒤 차례대로 `[{"item": 기존 항목 id} | {"problem": 문항 id}]`),
  `p_settings jsonb`(null 이면 그대로, `columns`·`showSource` 만 받는다 — `omr`·`showScore` 는 저장값 유지)
- Response: `{ updated_at, total_questions, passage_changed: [번호…] }` — `passage_changed` 는 같은 묶음의 기존 지문 판을 물려받았는데 지금 원본과 다른 자리
- 권한: 만든 선생님 또는 원장(JWT 이메일). OMR 문제지는 채점 전까지만(ara-system `problem_paper_exam_state(id, true)` — OMR 저장과 같은 잠금을 잡고 판정, 실패하면 닫힌다)
- 에러(SQLSTATE + **HINT**): 42501 `not_owner`(바깥 도메인은 HINT 없음 — `in_book` 은 책 만들기와 함께 걷었다, sql/142) · 55000 `graded`/`grade_check_failed` · P0001 `conflict` · P0002 `missing` ·
  23514 내용 검사(1~200, 중복, 남의 항목, 모양, 묶음 연속성, OMR 정답 모양·객관식 0 — 문구는 만들기와 같다) · 23503 없는 문항
- 비고: 남긴 항목은 id·`problem_id`·스냅샷 그대로(sql/97 빼기 조건이 `problem_id` 를 본다), 자리는 `+10000` 두 단계로 다시 매긴다.
  `total_questions`·`source_labels`(**스냅샷 기준**)를 다시 만들고, OMR 이면
  반영 대기 표시를 남긴다. 뺀 항목의 스냅샷은 감사 로그(`problem_paper_items` / UPDATE `old_data.removed`)에만 남는다

## POST /api/notify-problem-report
- 설명: **문제 은행 오류 신고**(sql/113)를 원장에게 웍스 DM 으로 알린다(2026-11-22). 신고는 브라우저가 RPC `exam.report_problem` 으로
  **먼저 저장**하고, 그 뒤 이 라우트가 신고를 다시 읽어 ara-system `/api/integrations/problem-report` 로 보낸다(성적 등록과 같은 공유 비밀)
- 인증: `Authorization: Bearer <supabase access_token>` (도메인 검사 포함) — **신고한 본인만**(남의 신고는 403)
- Body: `{ reportId: string }` (UUID)
- 보내는 것: `{ reportId, reporterId, paperTitle?, printedNo?, sourceLabel?, category(이름표 '정답 오류' 등), note? }` — `sourceLabel` 은 신고 스냅샷의 출처(`snapshot->source`)로 카드·교사용과 같은 규칙(모의고사는 제목, sql/114)으로 만들고 원래 번호를 붙인다. 못 읽으면 저장된 `source_label`
- Response: `{ ok: true, reached: boolean }` — 보내기 **전에** `notified_at` 을 비어 있을 때만 잡는다(겹친 두 요청이 DM 을 두 번 보내지 않게).
  못 닿았거나(`reached: false`) 인테이크가 거절하면 **내가 잡은 값일 때만** 되돌린다. 이미 잡혔거나 닿은 신고는 `already: true` 로 다시 보내지 않는다
- 에러: 401 `unauthorized` · 400 `bad_body`/`bad_reportId` · 403 `forbidden` · 404 `not_found` · 502 `intake_failed`(+`status`) · 500 `exception` · 503 `not_configured`
- 비고: 실패해도 신고는 남아 있다 — 화면이 '알림은 못 보냈어요' 로 알리고 목록에 '알림 안 감' 이 붙는다

## RPC exam.report_problem / exam.resolve_problem_report
- 설명: 오류 신고(도메인 전원) · 처리(원장 JWT 이메일만) — 신고는 **sql/118**(정식 정의 — 종류 CHECK 도 sql/118 이 다시 건다. sql/114 는 sql/118 적용 DB 에서 가드로 멈춘다), 처리는 sql/113. 표에는 브라우저 쓰기 권한이 없다
- `report_problem(p_category, p_note, p_problem_id, p_paper_item_id, p_paper_revision timestamptz, p_state_token text, p_seen jsonb, p_request_id uuid, p_expected_user uuid) → uuid`(sql/118 — 옛 서명은 지웠다): 둘 중 하나만. `p_request_id` 는 신고 창 하나의 번호 — 같은 사람·같은 번호면 새로 저장하지 않고 처음 신고 id 를 돌려준다(응답을 잃고 다시 보내도 한 건). `p_expected_user` 는 창이 보낸 계정 — `auth.uid()` 와 다르면 42501. 문항 신고에 `p_seen`(`{ problem, source?, passage? }` — 화면이 본 각 표의 `updated_at`, passage 가 null 이면 지문 없던 문항)을 실으면 스냅샷과 같은 SELECT 에서 견줘 다르면 40001. 문제지 항목이면 그 스냅샷·문제지 제목·문제지 안 번호를,
  문항이면 `exam.paper_item_snapshot` 으로 지금 원본을 굳혀 남긴다. 종류 `answer·text·passage·figure·tag·source·other`('기타' 만 내용 필수 — `tag` 태그 오류 · `source` 출처·번호 오류는 sql/114), 내용 1,000자.
  원본 문항이 남아 있으면 그 작품·단원·영역·문법 태그를 `tags`(jsonb `{work_titles, unit_path, area_path, grammar_paths}`)로 함께 굳힌다(sql/114 — 태그 신고는 내용 없이도 되므로)
- 문제지 항목이면 `p_paper_revision`(화면이 본 문제지 `updated_at`, PostgREST 글자 그대로)이 **필수**이고 지금 판과 다르면 `40001`
  '문제지가 다른 곳에서 바뀌었어요…' 로 거절한다(다른 탭이 순서를 바꾼 뒤면 화면의 번호와 다른 문항이 신고된다). 문제지 행을 `FOR SHARE` 로 잡는다
- 태그·출처 신고면 `p_state_token`(창이 `problem_report_state` 로 읽어 보여 준 상태의 지문)을 싣고, 굳힐 값(같은 SELECT 의 태그·굳힐 출처·원래 번호)의 지문과 다르면 `40001` '이 문항의 태그나 출처가 방금 다른 곳에서 바뀌었어요…' 로 거절한다. 안 실으면 대조하지 않는다

## RPC exam.problem_report_state
- 설명: 문항 하나의 지금 상태 — 태그·출처 신고 창이 보여 주고 지문을 실어 보낸다(sql/114, 도메인 전원, DEFINER)
- `problem_report_state(p_problem_id uuid, p_paper_item_id uuid) → jsonb`(둘 중 하나): `{ tags: {work_titles, unit_path, area_path, grammar_paths} | null, source: <굳힐 출처 스냅샷>, number: <원래 번호>, token: md5 }`. 문제 은행 문항이면 출처·번호가 지금 원본, 문제지 항목이면 항목 스냅샷(신고가 굳히는 값)이고 태그는 지금 원본(지워졌으면 null). 없으면 `no_data_found`, 바깥 도메인은 `insufficient_privilege`
- `resolve_problem_report(p_id, p_status, p_note)`: `open·fixed·rejected`, open 으로 되돌리면 처리 기록을 비운다

## RPC exam.problem_paper_edit_states
- 설명: 문제지들을 지금 사람이 고칠 수 있는지 — 보기 화면의 '수정' 단추·목록의 연필이 쓴다
- 인자(**POST**, VOLATILE): `p_paper_ids uuid[]` (200장까지)
- Response: `{ "<문제지 id>": { reason: null | 'not_owner' | 'graded' | 'grade_check_failed', in_book: false, pending: bool, card_unverified: bool, card_file_url?: string | null, revision?: string | null, paper_revision?: string, frozen: bool, workbook: false } }` (없는 id 는 빠진다, `in_book`·`workbook` 은 배포 전에 열어 둔 탭을 위해 늘 false 로 남긴 키다 — 앱은 읽지 않는다, sql/142, `frozen` = OMR 문제지에 반영 대기가 남은 채 성적 시험이 채점됐다 — 고칠 권한과 상관없이 센다, sql/122. 보기 화면은 `pending` 이면 채점 여부와 상관없이 문제지·교사용 인쇄와 '카드 PDF' 를 막고 `frozen` 은 안내 글만 가른다. 성적 시스템이 그 판 이상의 정답표를 이미 받았으면(관리자센터 `problem_paper_exam_revision`) — 카드를 고른 문제지는 **시험에 붙은 양식이 그 카드일 때만**(관리자센터 `problem_paper_exam_template`, sql/122 — 옛 인테이크가 판만 받고 90A 를 붙였으면 표시를 남긴다) — 반영 대기 표시를 지우고 `pending`·`frozen` 이 거짓 — 이 RPC 는 그 표시를 지우는 쓰기도 한다)
- 비고: DEFINER — 남의 문제지의 고칠 권한·반영 대기 표시를 보고, 표시를 지우는 쓰기도 한다(sql/122 · 지금 정본 sql/142). `pending` 은 **둘 중 하나**다 — ① 위 반영 대기 표시(`exam.problem_paper_sync_pending` 행이 있다) ② 표시 행 없이 계산한 카드 등록 상태: 카드를 고른 OMR 문제지인데 받는 시험이 없거나(받은 판 NULL — 관리자센터에서 지워짐), 받은 판이 지금 문제지 판(`updated_at`)보다 옛것이거나, 붙은 양식이 그 카드가 아니다(sql/122 ⑤, 코덱스 60·61R — '다시 보내 주세요', 다시 보내 붙으면 풀린다). 그래서 인쇄가 막혔는데 표시 행이 없으면 ② 다 — 관리자센터 시험의 `source_revision`·`omr_template_id` 를 볼 것. `card_unverified` 는 ② 를 성적 쪽에 묻지 못했다는 뜻이다(계약 함수 예외) — 인쇄는 막지 않고 '카드 PDF' 만 열지 않는다. `card_file_url`·`revision` 은 표시 없는 카드 문제지에서 ② 를 확인할 때 **받는 시험과 같은 질의**로 읽은 카드 PDF 주소(좌표 문항 수 = 굳힌 칸 수 · 스캔 가능한 양식일 때만)와 문제지 판이다 — 반영 대기·못 확인함이면 둘 다 null. 보기 화면의 '카드 PDF' 는 이 판이 화면의 판과 마이크로초까지 같을 때만 이 주소를 연다(코덱스 63R — 카드를 읽은 뒤 PDF 가 바뀌면 옛 주소가 나갔다). 키가 없으면(sql/122 전) 카드 읽기의 주소로 연다. `paper_revision` 은 반영 대기·못 확인함과 **상관없이 늘** 실리는 문제지 판이다 — 그 문제지 행의 `updated_at` 을 세 번(첫 읽기 · 카드 시험 읽기 · 답에 싣기 바로 앞의 마지막 읽기) 읽은 것 중 가장 새것(`GREATEST`, 코덱스 78·81R — 반영 대기 표시의 판은 쓰지 않는다. 채점 여부를 묻는 사이 고친 판도 마지막 읽기가 잡는다). `revision` 은 반영 대기면 null 이라 판이 바뀐 것을 알려면 이 칸을 볼 것(보기 화면의 판 감시가 이 칸으로 새 판을 붙든다). 읽는 사이 문제지가 지워졌으면 그 id 는 답에서 빠진다(코덱스 79·80R — 마지막 읽기가 본다). 앱은 응답 겉모양(객체 · 값마다 객체)이 어긋나면 '지워짐' 이 아니라 조회 실패로 친다(코덱스 82R)


## GET /api/mini-mock · POST /api/mini-mock · GET /api/mini-mock/[id] · GET /api/mini-mock/paper/[id]
- 설명: **미니 모의고사**(sql/138, 2026-12-15) — 회차 목록 · 뽑기 · 바꿔 뽑기 · 확인 완료 · 한 회차 미리보기. 표·함수가 service_role 전용이라 브라우저는 회차를 읽고 바꿀 때 이 라우트로만 닿는다
- 인증: `Authorization: Bearer <supabase access_token>` (도메인 검사 포함) — 학원 선생님이면 누구든
- GET `/api/mini-mock` → `{ ok, sets: [{ id, year, round, status: 'draft'|'confirmed', revision, confirmedBy, confirmedAt, autoConfirmed }] }` (최근 120회)
- POST Body (`parseMiniMockAction`):
  - `{ action: 'generate', year: 2027~2099, round: 1~60 }` → RPC `mini_mock_generate` → `{ ok, data: { id, created } }` (멱등 — 이미 있으면 그 회차, created 거짓)
  - `{ action: 'redraw', setId, slot: '화작'|'문법'|'독서'|'문학'|'독서2'|null, revision, token? }` → `mini_mock_redraw(p_expected_token = token)` → `{ ok, data: <새 판> }` (null = 전체. 화면은 보던 미리보기의 `token` 을 싣는다 — 다른 선생님이 그림을 고친 뒤 옛 화면에서 누르면 `changed`, 코덱스 r41. 없으면 null = 판만 견준다)
  - `{ action: 'confirm', setId, revision, token }` → `mini_mock_confirm(p_user = 세션 사용자, p_expected_token = token)` → `{ ok, data: { already, revision } }` — `token` 은 미리보기가 준 내용 지문(md5 16진 32자, 없으면 400)
- GET `/api/mini-mock/[id]` → `{ ok, preview }` — `mini_mock_preview` 그대로(`{ id, year, round, status, revision, confirmedBy, confirmedAt, autoConfirmed, token, figures: [경로], figureSlots: { 경로: [자리] }, groups: [{ slot, fresh, rejectedCount, items: [스냅샷] }], editions, papers: [{ grade, paperId, subtypeId }] }`) — `token` 은 초안이면 자리·문항 차례로 늘어놓은 스냅샷 + 출처의 적재 세대(만든 때·공개 보류·실행 영수증) + 그림 파일 도장 + 자리별 `fresh` 의 md5, 확정이면 null(그래서 글과 그림이 그대로여도 공개 보류가 풀리거나 겹친 문항이 정리되면 바뀐다). `figures` 는 확인 전 벌의 **모든** 그림 경로(세 학년판 스냅샷 전부, '묻는 작품만' 과 무관, 빈 경로는 뺀다 — 확정이면 빈 배열). `figureSlots` 는 그 그림을 쓰는 자리 목록(같은 경로 규칙 — 확정이면 빈 객체): 학원 시스템 자동 확정이 열리지 않는 그림을 만나면 그 자리만 다시 뽑는다. `groups[].fresh` 는 그 자리 묶음이 **지금도 후보로 쓸 수 있는가**(지문·문항이 그대로인지가 아니다 — 겹친 문항·공개 보류·빈 그림 경로 등 후보 조건을 하나라도 어기면 거짓, 그 조건이 풀리면 다시 참이 된다. 거짓이면 확정이 `stale` 로 거절한다 — 그 자리를 바꿔 뽑을 것). 내용이 미리보기 뒤에 바뀌었는지는 `fresh` 가 아니라 `token` 이 답한다. 초안의 groups 는 다섯 자리 전부다 — 묶음이 없는 자리(빈 자리)도 `items: []` · `fresh: false` · `rejectedCount: 0` 으로 나와 그 자리 바꿔 뽑기로 채운다(확정은 그 자리 이름으로 `stale` 거절). 확정 회차의 groups 는 확정 때 굳힌 문제지 항목이다
- 확인 흐름: 화면은 `figures` 전부를 실제로 받아 열어 본 뒤에야 [확인 완료]를 열고, 그 미리보기의 `token` 을 그대로 실어 확정한다(그 사이 그림·지문이 바뀌면 `changed`). 학원 시스템 자동 확정도 같다 — 미리보기 → `figures` 를 받아 그림으로 풀어 본 뒤 같은 token 으로 `mini_mock_confirm(…, NULL, …, token)`. 바뀐 자리(`fresh` 거짓)가 있으면 그림을 받지 않고 **token 없이** 확정을 불러 `stale` 거절로 그 자리부터 다시 뽑는다 — 그 사이 자리가 되살아났으면 그림이 든 벌은 `unchecked` 로 거절되고, 미리보기부터 다시 해 그림을 연 뒤 확정한다
- 에러: 401 `unauthorized` · 400 `invalid` · 404 `not_found` · 409 `confirmed`/`conflict`/`no_candidate`/`stale`/`changed`/`busy`/`unchecked`(+`message`) · 409 `registered`(확정 때 학원 시스템 등록 함수가 `MINI_MOCK_ALREADY_REGISTERED`·`MINI_MOCK_LOCKED` 로 거절 — 확정이 통째로 되돌아가 회차는 초안 그대로) · 500 `failed` — `busy` 는 그 시험을 문제 은행에 다시 올리는 중이거나 누가 그 지문·문항을 고치는 중, 또는 확정 때 학원 시스템이 그 학년 회차·성적을 쓰는 중, 또는 공용 잠금 대기 시간(선생님 화면은 3초) 안에 잠금을 얻지 못함, 또는 DB 문장 시한(8초, `57014`)을 넘겨 통째로 되돌아감(잠시 뒤 다시). 화면은 응답을 20초까지 기다리고, 넘기거나 응답이 중간에 끊기거나 이 라우트의 응답 모양(`ok`)이 아니면 결과를 모른다고 알린 뒤 목록·미리보기를 다시 읽는다

## RPC exam.mini_mock_* (sql/138, service_role 전용)
- 공용 잠금: 뽑기·바꿔 뽑기·확정은 전체 회차 공용 자문 잠금 하나로 줄을 선다. 선택 인자 `p_lock_wait_ms`(NULL = 3000, 100~5000 으로 자름 — API 문장 시한이 8초라 그보다 짧게)만큼 기다리고, 넘기면 `busy`. 잠금을 쥔 뒤의 표·행 잠금은 기다리지 않거나(NOWAIT) 3초까지만 기다리고, 달력 판 잠금과 확정의 쓰기마다 바로 앞에서 호출 시작부터 7초까지 남은 시간으로 다시 줄인다(`mini_mock_lock_budget` — 남은 시간이 없으면 `busy`). 7초는 잠금에 들어갈 때 다시 세는 기준이지 호출 전체의 상한이 아니다 — 등록 RPC 한 번 안에서 잠금을 여럿 기다리면 문장 시한(8초)까지 이어질 수 있고, 그때는 `57014` 로 끊겨 통째로 되돌아간다 — 학원 시스템 아침 브리핑은 최대 2000(남은 시한에 맞춰 줄인다)을 넘기고, 선생님 화면(앱 라우트)은 넘기지 않는다
- `mini_mock_generate(p_year, p_round, p_lock_wait_ms DEFAULT NULL) → jsonb {id, created}` — 없으면 다섯 자리를 다 뽑아 만든다. 학원 시스템 아침 브리핑도 부른다 — **자동 호출은 회차를 세기 전에 읽은 달력 판을 헤더 `x-ara-mini-mock-rev` 로 반드시 싣는다**: 새로 만들기 전에 지금 판과 견줘 다르면 `calendar` 로 거절한다(헤더가 없으면 이 검사를 건너뛰므로, 그 사이 쉬는 주가 생겨 달력에서 빠진 회차를 뽑을 수 있다). 이미 있는 회차는 판과 관계없이 `created: false` 로 그대로 돌려준다. 선생님 화면 라우트는 헤더를 싣지 않는다
- `mini_mock_redraw(p_set_id, p_slot, p_expected_revision, p_lock_wait_ms DEFAULT NULL, p_expected_token DEFAULT NULL, p_only_stale DEFAULT false) → int`(새 판 = 요청 판 + 1) — 지금 묶음을 버린 목록에 넣고 새로 뽑는다. `p_expected_token` 을 실으면 원본을 잠근 뒤 지금 내용 지문과 같아야 한다(다르면 `changed` — 자동 확정이 그림을 열어 본 그 내용일 때만 그 자리를 바꾼다). `p_only_stale` 참(자리 이름 필수, 없으면 `invalid`)이면 원본을 잠근 뒤 그 자리 묶음이 **아직도 후보 밖일 때만** 바꾸고, 그사이 다시 쓸 수 있게 됐으면(대신 넣을 지문이 없을 때도) `changed` — 학원 시스템 자동 확정이 확정의 `stale` 거절을 받아 한 자리씩 부른다. 자동 다시 뽑기도 같은 헤더 `x-ara-mini-mock-rev` 를 실으면 같은 판 대조를 해 다르면 `calendar`(선생님 화면 라우트는 헤더를 싣지 않아 이 검사가 없다). 화면은 `p_expected_token`(보고 있는 미리보기의 token)을 싣고 `p_only_stale` 은 싣지 않는다 — 다른 탭이 바꾼 내용·그림을 모른 채 버리지 않게. token 에는 자리별 후보 판정(`fresh`)도 들어 있어, 중복 번호를 지워 자리가 되살아나도 `changed` 다. 빈 자리 하나를 다시 뽑으면 빈 버린 목록으로 채우기만 한다(채운 묶음을 곧바로 다시 버리지 않는다, 못 채우면 `no_candidate`, 판은 안 오른다)
- `mini_mock_preview(p_set_id) → jsonb` — 위 미리보기
- `mini_mock_confirm(p_set_id, p_user, p_expected_revision, p_expected_token DEFAULT NULL, p_lock_wait_ms DEFAULT NULL) → jsonb {already, revision}` — 사람이 확정(`p_user` 있음)하면 `p_expected_token` 이 지금 내용 지문과 같아야 한다(다르면 `changed`). 학년판 문제지 세 장 + `public.register_mini_mock_exam` × 3 을 한 트랜잭션에서. `p_user` NULL = 자동 확정(문제지 주인 = 원장) — **초안을 자동 확정할 때 요청 헤더 `x-ara-mini-mock-rev` 필수**: 학원 시스템이 기한을 세기 **전에** 읽은 달력 판(`public.mini_mock_calendar_rev`, 학원 시스템 mig649)을 싣고, 함수가 그 행을 FOR SHARE 로 잡아 견준다 — 헤더가 없거나 다르면 `calendar` 로 거절(쉬는 주·내신 기간·방학이 그 사이 바뀜 → 학원 시스템이 달력을 다시 읽고 다음 실행 날짜를 다시 센다). 그림이 든 벌은 자동 확정도 token 이 있어야 한다(없으면 `unchecked`: DB 는 파일이 있다는 것만 알고 열리는지는 모른다). 돌려주는 값은 `{ already: boolean, revision: int }` — 이번에 확정했으면 `already: false` 와 요청 판 + 1, 이미 확정돼 있었으면 요청 판·달력 헤더를 검사하기 전에 `already: true` 와 저장된 확정 판(아무것도 안 바꾼다)
- 거절: 메시지 머리 `MINI_MOCK_…` + HINT `invalid · not_found · confirmed · conflict · no_candidate · stale · changed · busy · unchecked` + 자동 호출(뽑기·다시 뽑기·확정) 전용 `calendar`(앱 라우트는 받지 않는다 — `MINI_MOCK_AUTO_ONLY_HINTS`)(stale 은 DETAIL 에 자리 이름, busy 는 55P03 — 공용 잠금을 `p_lock_wait_ms` 안에 못 잡았거나, 적재기의 `ingest-src:` 자문 잠금을 못 잡았거나 출처 → 지문 → 문항 `FOR SHARE NOWAIT` 가 막힘, 확정이 학년·연도 폴더·회차 성적 자문 잠금을 못 잡았거나 등록 RPC 의 행 잠금이 3초를 넘김)
- 확정한 문제지의 항목은 트리거가 막는다(HINT `mini_mock`, 55000), 문제지 지우기는 FK `mini_mock_papers_paper_id_fkey`(23503)
- 표 선지는 발문 끝 열 머리글(머리글뿐인 표 또는 ㉠ ㉡ 문단)의 열 수와 선지 칸 수가 꼭 같고 칸마다 내용이 있어야 한다(표지만 남은 칸은 빈 칸, `mini_mock_choice_cells_ok`, 앱 `choice-table.ts`) — 칸이 빠진 선지를 확정하지 않는다
- 지문 없는 문법 묶음은 발문이 없는 지문을 가리키면(`윗글`, 또는 그 발문 안에 없는 ㉠·ⓐ·[A]를 물음) 후보가 아니다(`mini_mock_needs_passage`) — 검수 화면에서 지문을 지우면 딸린 문항이 지문 없이 남는다. 그래서 지문에서 떨어진 기록이 `exam.mini_mock_detached` 에 있는 문항은 발문과 상관없이 단독 문법 묶음에서 뺀다(트리거가 적고, 문항을 지우면 기록도 지운다). 발문 판정은 sql/138 적용 전에 떨어진 문항을 거르는 보조다. 버린 묶음은 지문이 지워지거나 붙어도 그 번호의 문항이 **하나라도 든 묶음은** 그 회차의 어느 자리에도 다시 안 뽑힌다(버린 묶음 수는 자리별)
- 문항마다 상자(〈보기〉 …)·표 **밖에** `…은?`·`…는?` 으로 묻는 발문이 있어야 한다(`mini_mock_asks`) — 발문이 지워지고 〈보기〉·열 머리글·그림만 남은 문항을 거른다. 앱 미리보기는 이것을 따로 세지 않고 `fresh` 거짓으로 안다
- 후보 조건에 더해: 복합 지문은 작품으로 등록된 (가)~(차) 구역마다 인쇄할 본문(글 40자 이상 또는 경로 있는 그림)이 있어야 한다(`mini_mock_work_boxes_ok`) — 묻는 작품만 찍을 때 빈 구역이 남으면 풀 글이 없다. 지문 전체는 〈보기〉 갈래 상자를 빼고 100자 이상이거나 본문 그림이 있어야 한다(`mini_mock_passage_filled`) — 원문이 지워지고 안내문·출처 줄만 남은 지문을 길이로 가린다(은행의 실제 지문은 최소 163자, 작품 구역은 55자)

## RPC exam.is_mini_mock_paper(p_paper_id uuid) → boolean (sql/138, service_role 전용)
- 설명: 이 문제지가 확정한 미니 모의고사 문제지인가 — 문제지 보기 화면이 인쇄 처음 값(수능형 + 묻는 작품만)을 정할 때 **문제지 id 로** 묻는다(`src/lib/mini-mock/paper-identity.ts`, 제목으로 가르지 않는다)
- 권한: `service_role` 만(브라우저 롤 없음, 코덱스 r41). 화면은 `GET /api/mini-mock/paper/[id]`(세션 확인 뒤 `{ ok, miniMock }`)로 묻는다. id 가 NULL 이면 false
- 반환: `exam.mini_mock_papers` 에 그 문제지가 있으면 true. 라우트는 RPC 오류이거나 답이 참·거짓이 아니면 500 `{ ok: false, reason: 'failed' }`. 앱은 오류·8초 기한이면 null(모름)로 보고, 보기 화면은 인쇄를 잠근 채 [다시 확인]·[이대로 인쇄] 를 낸다 — 주소가 디자인·묻는 작품만을 둘 다 정해 주면 잠그지 않는다(코덱스 r66·r67)

## 문제은행 자동 적재(사진 전사) — `/api/auto-ingest/*` · `/api/cron/auto-ingest` (sql/145, 2026-12-23 · 0.9.117)
- 공통: 확인 라우트는 `Authorization: Bearer <supabase access_token>`(도메인 검사 포함) + **작업을 올린 선생님 또는 원장**(`isAdminEmail`)만. 작업 id 는 소문자 UUID.
  표·함수는 service_role 전용이라 라우트가 `supabaseAdmin` 으로 부른다. 응답 머리 `Cache-Control: private, no-store`.
- 실패 본문: `{ ok: false, code, part?, suspects? }` — 코드 → 상태는 `REVIEW_HTTP_STATUS`(src/lib/auto-ingest/review-view.ts) 한 표:
  401 `unauthorized` · 400 `bad_id`·`bad_body`·`bad_page`·`invalid_argument` · 403 `forbidden`·`denied` · 404 `not_found`·`missing_row` ·
  409 `not_ready`·`stale_rev`·`blocked`·`busy`(DB 교착·직렬화 실패 40P01·40001 도 이것)·`already_in_bank`·`similar_title`·`lease_lost`·`analysis_changed`·`confirm_lost`·`assets_publishing`(같은 시험의 다른 작업이 아직 그림을 올리는 중 — '잠시 뒤 다시', 코덱스 5R) ·
  410 `expired`·`photos_unavailable`·`analysis_gone`(분석이 지워짐 — 코덱스 11R, 이미 닫힌 작업을 열어 둔 화면의 확인·고치기도 — 29R)·`photo_changed`(분석의 사진 칸이 비거나 바뀌어 작업을 닫음 — 코덱스 26R, 이미 닫힌 작업을 열어 둔 화면의 확인·고치기도 — 27R) · 422 `bad_draft`(+`part`)·`bad_edit`·`duplicate_work`·`split_work`(작품명 하나가 은행 규칙 `·•・` 로 여러 작품 — '작품명 하나에 여러 작품을 넣을 수 없어요', 코덱스 5R) · 500 `failed`·`db_error` · 502 `bad_response`·`commit_unknown` · 503 `missing_function`

## GET /api/auto-ingest/mine
- 설명: 살아 있는 작업(대기·진행중·확인대기) 목록, 만든 순서 거꾸로 100개. 선생님은 자기 것, 원장은 모두
- Response: `{ ok: true, jobs: [{ id, mine, schoolName, year, grade, semester, examType, subject, status, expiresAt, createdAt }], isAdmin }` — 표가 아직 없으면(sql/145 전) `{ ok: true, jobs: [], unavailable: true }`
- 에러: 401 · 500 `db_error`

## GET · PATCH /api/auto-ingest/[jobId]
- GET → `{ ok: true, job: { id, mine, schoolName, year, grade, semester, examType, subject, status, skipReason, draftRev, draftInvalid, assets, expiresAt, createdAt }, draft }`(`assets` — 넣은 뒤 쪽 사진·그림 올리기: `'pending'` 곧 채워짐 · `'stuck'` 다섯 번(`ASSETS_MAX_ATTEMPTS`) 다 쓰고 **올리기 임대(`assets_after`)도 끝나** 멈춤(다섯째 시도 중엔 아직 `'pending'`, 코덱스 5R) · `'abandoned'` 원장이 포기함(`auto_ingest_assets_abandon`) · `null` 끝남·해당 없음) — 임대 토큰·묶음 결과는 싣지 않는다. `draft` 는 상태가 '확인대기' 일 때만 싣고 닫힌 작업(완료·버림·취소·만료·건너뜀)은 `null`(sql/145 `close` 도 취소·만료·버림이면 draft·묶음 결과를 지운다).
  문항 `DraftProblem` 에는 `workTitles`(그 문항이 묻는 작품 — 지문 작품의 부분집합, 최대 8)가 있고, 문항 자리는 (구역, 번호) — 서술형과 서답형 구역 문항(선택 칸 `essaySection: true`, 있으면 참·거짓만 — 유형과 따로 든 인쇄된 구역)은 `'서술형 N'` 열쇠로 본 문항 번호와 겹쳐도 된다(같은 자리 둘이면 뒤 문항에 새 번호를 주고 확인 경고 `number_duplicate`)
- PATCH Body: `{ rev: number, edits: DraftEdit[] }`(1~500개) — **초안 전체가 아니라 고친 것만** 받는다(막는 경고를 지운 초안으로 잠금을 건너뛰지 못하게).
  본문 쪽 고치기(0.9.119, `ContentEdit`): `{op:'html', id, html}`(지문·문항 본문, 서버가 정화한다) · `{op:'choices', problemId, choices}`(2~5개 — 객관식이 되고, 안 맞는 정답은 비우고, 정답 선지와 다른 선지가 함께 바뀌어도 비운다) · `{op:'number', problemId, number}`(1~999, 표식에서 온 정답은 비운다) · `{op:'section', problemId, essay}`(번호를 따로 세는 서답형 구역인가, 정답은 번호와 같다) · `{op:'passage', problemId, passageKey|null}`(묻는 작품을 비운다) · `{op:'label', id, label}`(지문 머리글, 60자까지) · `{op:'remove', id}`(지문·문항 빼기 — 마지막 문항은 `bad_edit`). 못 읽은 자리를 고치면 그 막는 경고가 저장되는 초안에서 빠진다.
  `DraftEdit` = `{op:'answer', problemId, answer: string|null}` · `{op:'points', problemId, points: 0~100|null}` · `{op:'type', problemId, type:'객관식'|'서술형'|'주관식'}` · `{op:'work', passageId, index, title, author}`.
  라우트가 지금 초안에 적용(`applyDraftEdits` — 정답을 바꾸면 근거 '선생님 입력', 비우면 '비움', 유형을 바꾸면 정답을 비우고(근거 '비움') 객관식이 아니면 선지 지움 — 화면의 편집 합치기는 유형이 한 번이라도 바뀐 문항에 '정답 비우기' 를 명시적으로 싣는다(그 뒤 입력한 정답만 남는다, 코덱스 3R), 작품명을 바꾸면 그 지문 문항들의 `workTitles` 도 같이 바꾼다 — 연결은 편집 전 초안의 작품 차례로 들고 끝에 제목으로 푼다)한 뒤 `auto_ingest_update_draft(…, rev, draft)`
- Response: `{ ok: true, rev: <새 판>, draft }`
- 분석이 지워진 확인 전 작업(대기·진행중·확인대기인데 `analysis_id` 가 NULL)이면 GET·PATCH 둘 다 **410 `analysis_gone`**(코덱스 11R — sql/145 트리거가 분석 삭제와 같은 트랜잭션에서 '취소'로 닫으므로 보통은 트리거 전 옛 행뿐. `auto_ingest_update_draft`·넣기도 같은 코드로 거절)
- 에러: 400 `bad_body` · 422 `bad_edit`(모양·규칙 어긋남) · 422 `too_many_edits`(한 번에 `MAX_DRAFT_EDITS` 500개 넘게 — 화면은 그 앞에서 더 받지 않고 먼저 저장하게 한다, 코덱스 13R) · 422 `duplicate_number`(적용한 초안의 같은 구역에 같은 번호가 둘, 0.9.119) · 422 `duplicate_work`(적용한 초안의 한 지문에 같은 작품명이 둘 — 한 번에 둘 다 바꾸는 저장은 된다. 코덱스 3R. 은행 열쇠로 견준다(코덱스 4R): 라우트는 `workTitleKey`(띄어쓰기·NFC·한자 괄호·옛 글자)로 미리 거르고, 정본인 SQL `draft_error` 의 `work_dupes` 는 `work_title_key(canonical_work_title(…))`(동의어 대장까지) — SQL 이 `bad_draft`+`work_dupes` 로 거절해도 같은 422 `duplicate_work`) · 409 `not_ready`·`stale_rev`(다른 곳에서 먼저 고침 — 화면은 다시 불러오라고 알린다) · 그 밖 RPC 코드 · 422 `split_work`(작품명 하나가 은행 규칙(`splitWorkTitles` · sql/33 `split_work_titles`)으로 여러 작품 — 미리 거르고, SQL `draft_error` 의 `work_split` 도 같은 코드, 코덱스 5R)

## GET /api/auto-ingest/[jobId]/pages/[n]
- 설명: n쪽(1~30) 사진 — 학생 이름 칸을 가리고 긴 변 2000px 로 줄인 JPEG(`image/jpeg`, `private, no-store`). 사진은 작업에 묶인 분석의 올림 묶음에서 한 쪽씩 읽는다
- 에러: 400 `bad_page`(숫자 아님·쪽 수 넘음) · 410 `photos_unavailable`(묶음이 정리됐거나 다른 분석에 묶임)

## GET /api/auto-ingest/[jobId]/figure?page=&x=&y=&w=&h=
- 설명: 초안 그림 미리보기 — 그 쪽에서 비율 좌표(0~1)로 잘라 이름 칸을 가린 JPEG(넣을 때와 같은 `cropFigure`)
- 에러: 400 `bad_page`(칸이 없거나 범위 밖) · 410 `photos_unavailable`

## POST /api/auto-ingest/[jobId]/confirm  (`maxDuration` 300)
- Body: `{ rev: number }` — 화면이 본 판
- 차례(코덱스 3R — **먼저 커밋, 그다음 올리기**): 미리 거르기(상태 '확인대기'·판·기한·막는 경고) → **넣기 임대 잡기**(`auto_ingest_begin_confirm(job, rev)` → `{ok, token}` — 6분(`CONFIRM_LEASE_MINUTES`)) → **아무것도 올리지 않고** `auto_ingest_commit(…, p_token)`(임대 토큰이 맞을 때만 — 아니면 `confirm_lost`; 분석의 학교·시험이 작업 때와 다르면 `analysis_changed`). 성공하면 작업은 '완료' + `assets_pending = true`(올리기 묶음은 아직 쥔다, 출처는 '검수중') → 같은 요청 안에서 **은행 버킷 `exam-problem-bank` 에 올림**(`storage-paths.sourcePagePath` = `sources/{sourceId}/pages/{n}.jpg` 이름 가림·긴 변 2400px, `passages|problems/{id}/figure-{n}.jpg` n=1부터 — sql/145 write_bank 와 같은 열쇠, 덮어쓰기 허용: 이 작업이 커밋한 출처의 열쇠이고 같은 시험은 다시 커밋되지 않는다) → 다 되면 `auto_ingest_assets_done(job, token)`(assets_pending 끔 + 사진 정리 미루기 되돌림 + `release_exam_paper_upload`). commit 은 확인 임대 토큰을 올리기 토큰(`assets_token`)으로 옮겨 두고, 사진 묶음의 `purge_retry_after` 를 지금 + 7일로 미룬다(분석 삭제·다시 묶기로 묶음이 풀려도 관리자센터 하루 정리가 안 지운다). `assets_done` 은 지금 올리기 토큰을 쥔 쪽만(토큰 없으면 22023, 다르면 false) — 크론이 집으면 토큰이 바뀌어 늦게 끝난 라우트는 끝내지 못한다(코덱스 4R).
  **같은 작업이나 같은 시험의 다른 작업**(정체 열쇠 — 학교 이름 띄어쓰기를 걷은 학교·학년도·학년·학기·시험 — 또는 초안 `sourceId` 가 같음)에 살아 있는 넣기 임대가 있으면 임대 잡기가 409 `busy`(동시 넣기를 줄 세운다). 확인 전에는 버킷에 파일이 생기는 길이 없다.
  commit 이 확정 실패면 `auto_ingest_end_confirm(job, token)` 으로 임대를 놓는다. `confirm_lost` 면 아무것도 하지 않는다. 결과를 모르는 실패(연결·응답 모양)면 작업을 다시 읽어 '완료' 면 성공(올리기가 남았으면 올린다), 아니면 502 `commit_unknown`(임대는 6분 뒤 풀린다)
- 같은 출처 id·정체의 **다른** 작업에 `assets_pending` 이 남아 있으면(은행에서 그 출처를 지운 뒤라도, 그 작업이 멈췄어도) commit 이 409 `assets_publishing` 으로 거절한다 — 같은 쪽 열쇠를 두 작업이 덮지 않게. 멈춘 올리기는 `auto_ingest_assets_abandon(job)`(service_role · 올리기 임대 `assets_after`·`confirm_until` 이 끝난 뒤에만 · `{ok}` | `not_found`·`not_pending`·`busy`)으로만 푼다 — 사진 정리 미루기 되돌림·묶음 풀기 + `assets_abandoned_at`(화면 `assets` = `'abandoned'`). 코덱스 5R
- commit 의 거절 차례(코덱스 6R): `assets_publishing` 검사가 `already_in_bank` 보다 **먼저**다 — 같은 시험의 앞 작업이 아직 올리는 중이면 은행에 출처가 있어도 다시 시도할 수 있는 409 `assets_publishing` 을 받는다(앞 작업이 끝난 뒤 다시 누르면 `already_in_bank` 로 작업을 닫는다).
- 출처 `page_count` 는 commit 때 **0** 으로 들어가고 `assets_done` 이 실제 쪽 수(초안 `pages` 길이)로 올린다(코덱스 6R). 은행 화면(원본 탭 `sourcePagePaths`·신고 원본 쪽 `fetchProblemOrigin`·검수 화면 `loadReviewData` 의 `sourcePagesPublished`)은 그때까지 쪽 사진을 서명하지 않는다 — 같은 열쇠에 남은 앞 시도의 옛 쪽 사진이 보이지 않게. 포기한 작업(`assets_abandon`)은 0 그대로라 원본 칸이 비어 보인다(받아들인 한계 — '올리는 중' 안내는 하지 않는다). 그림(`figure_paths`)은 새 행 id 열쇠라 해당 없다.
- 작품명 검사(코덱스 6R): 선생님 저장·commit 은 작품명에 은행 구분자 글자(`·•・`)가 **하나라도** 있으면 갈린 개수와 상관없이 `work_split`('동백꽃 ·' 도), `work_dupes` 는 은행 나누기 결과의 정본 열쇠로 센다. 파이프라인 초안(finish_draft)은 지문마다 전사 후보 **16편**(`WORK_CANDIDATES_MAX`)까지 받고, SQL `canon_works` 가 동의어를 합친 **뒤에** 8편 상한·`work_overflow` 를 건다.
- Response: `{ ok: true, sourceId, assetsPending, warning? }` — 올리기를 못 다 했으면 `assetsPending: true` + `warning: '그림·쪽 사진은 곧 채워져요…'`(넣기는 성공 — 크론이 다시 올린다)
- 에러: 409 `similar_title`(+`suspects: [{title, similar, author, reason}]` — 은행의 작품명과 닮음, sql/145 P0001 DETAIL) · 409 `blocked`·`stale_rev`·`not_ready`·`busy`·`already_in_bank`·`analysis_changed`·`confirm_lost` · 410 `expired` · 502 `commit_unknown` · 500 `failed`

## POST /api/auto-ingest/[jobId]/discard
- 설명: 초안 버리기(`auto_ingest_discard` — '버림' + 사진 묶음 보관 풀기). 은행에는 아무것도 안 들어갔다
- Response: `{ ok: true, status }`

## GET /api/cron/auto-ingest  (Vercel 크론, 매분 · `maxDuration` 800)
- 인증: `Authorization: Bearer <CRON_SECRET>` — 비밀이 없으면 503 `not_configured`, 틀리면 401
- `AUTO_INGEST_ENABLED` 가 '1' 이 아니면 `{ ok: true, skipped: 'off' }`. 켜져 있으면 한 번에 작업 하나(`CRON_CLAIM_LIMIT`)를 임대해 700초 예산 안에서 읽고(묶음 전사 동시 3), 남은 몫은 진행을 저장하고 다음 실행에 넘긴다. 교정(클로드)은 8쪽씩 나눠 부르고(`PROOF_CHUNK_PAGES`, 진행 열쇠 `proof-<차례>-<첫 쪽>-<끝 쪽>`, 한 번 270초 — SDK 가 응답 머리를 300초까지만 기다린다), 빠진 조각이 있으면 경고 `proof_partial`. 조각 결과는 그 조각이 덮는 쪽에서 시작하는 문항·지문만 받고, 두 조각이 같은 자리에 다른 채점 표식을 내면 비우고 `proof_mark_conflict`. 겹쳐 읽은 쪽에서 같은 번호를 묶음마다 다른 구역(객관식·서술형)으로만 읽으면 확인 경고 `section_conflict`. 사용량 기록이 실패한 호출 뒤에는 결과를 쓰되 다시 보내지 않고 그 회차의 남은 호출을 다음 실행으로 미룬다(병렬 전사는 한도 확인 뒤·호출 직전에 한 번 더 본다).
  넣은 뒤 쪽 사진·그림을 못 다 올린 작업은 `auto_ingest_claim_assets(2)`(SKIP LOCKED, 집는 순간 시도 수 + 1 · 다음 시도 15분 뒤 — 넣기 라우트 창 6분이 지난 것만)로 집어 같은 올리기를 다시 한다(멱등, `assets`). 집을 때 새 올리기 토큰(`assets_token`)을 받아 그것으로 `assets_done` 을 부른다. 사진은 분석 묶임이 아니라 작업의 `upload_id` 로 읽는다(`openCommittedPhotos` — 사진 행이 없으면 실패로 남고 다섯 번 뒤 'stuck', 코덱스 4R). 다섯 번(`ASSETS_MAX_ATTEMPTS`) 못 올리면 더 집지 않고 남긴다(확인 화면 머리에 '원장님께 알려 주세요'). 출처가 다른 적재로 바뀌었으면 SQL 이 올리기를 끝난 것으로 치고 묶음을 놓는다.
  초안이 되면 관리자센터 `/api/integrations/bank-draft-ready` 로 알린다(`ARA_SYSTEM_URL` 또는 `ARA_SYSTEM_INTAKE_URL`) — 보낼 작업은 `auto_ingest_claim_notify`(SKIP LOCKED, 실패하면 시도 수 × 10분 뒤 다시, 5번(`NOTIFY_MAX_ATTEMPTS`)에서 멈춤 — `notify_attempts`·`notify_after` 칸). 알림 주소·비밀이 없으면 집지 않는다(시도 수가 그대로 남는다). 은행 표에는 쓰지 않는다(버킷에는 넣은 작업의 쪽 사진·그림만)
- Response: `{ ok: true, …요약 }` · 500 `{ ok: false, reason: 'failed' }`
