# 프로젝트 아키텍처

## 기술 스택
- **Frontend**: Next.js 16 (App Router), Tailwind CSS v4, Shadcn UI
- **Backend/DB**: Supabase (Auth, Database, RLS)
- **아이콘**: Lucide React
- **배포**: Vercel

## 디렉토리 구조

```
src/
├── app/                     # Next.js App Router 페이지
│   ├── (auth)/login/        # 인증 관련 페이지
│   └── (main)/              # 인증 필요 페이지 (레이아웃에서 가드)
│       ├── dashboard/       # 대시보드
│       ├── categories/      # 카테고리 관리 (최상위 메뉴 — 중등/고등 출판사·대단원·소단원 마스터)
│       ├── words/           # 단어 관리
│       │   └── new/         # 단어 입력 (직접/CSV)
│       ├── exam/            # 시험 관련
│       │   ├── create/      # 단어 시험지 생성 (메뉴 없음 — 단어 시험지 화면의 버튼으로 들어간다)
│       │   ├── history/     # 단어 시험지 (목록 + 새 시험지 버튼)
│       │   ├── builder/     # 개념지 (목록 + [id] 편집기)
│       │   └── view/        # 시험지/답안지/단어장 보기
│       ├── print-sheets/    # 학교 프린트 시험지 (목록 · upload 스캔 올리기 · new 직접 입력 · [bundleId] 편집)
│       ├── reference-texts/ # 작품 전문 · 개념 — 원장 전용(2026-12-16) (왼쪽 교과서·작품·문법 패널 + 목록 · [id] 편집, 'new' 면 새로 올리기)
│       └── problems/         # 문제 은행 (archive 아카이브 · sources 올라간 기출 ·
│                             #            papers 문제지 조합 · quiz O,X·단답형)
├── components/
│   ├── layout/              # 앱 셸 (AppShell·Sidebar·SidebarNav·nav-items — 좌측 사이드바 네비게이션)
│   ├── print-scan/          # 학교 프린트 스캔 (스캔 정보 폼·쪽 묶기·묶음 폼·목록 줄·원본 쪽 패널·쪽 크게 보기)
│   ├── reference-texts/     # 작품 전문 (목록 줄·편집 폼·파일 가져오기·분류 섹션·단원/작품 고르기·왼쪽 패널·붙은 글)
│   ├── words/               # 단어 입력 관련 분리 컴포넌트
│   └── ui/                  # Shadcn UI 컴포넌트
├── lib/                     # 유틸리티, 설정
│   ├── constants.ts         # 매직 넘버 상수화
│   ├── format.ts            # 포맷팅 유틸리티 함수
│   ├── supabase.ts          # Supabase 클라이언트
│   ├── auth-context.tsx     # 인증 Context Provider
│   └── utils.ts             # Tailwind 병합 유틸
└── types/                   # TypeScript 타입 정의
    └── index.ts
```

## 모듈 간 의존관계

### lib/supabase
- 역할: Supabase 클라이언트 인스턴스 생성
- 의존: 환경변수 (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY)
- 주요 파일: `src/lib/supabase.ts`

### lib/auth-context
- 역할: 인증 상태 관리 및 로그인/로그아웃 기능 제공
- 의존: `lib/supabase`
- 주요 파일: `src/lib/auth-context.tsx`

### lib/constants
- 역할: 앱 전체에서 사용하는 상수 (색상, 기본값 등) 중앙 관리
- 의존: 없음
- 주요 파일: `src/lib/constants.ts`

### lib/format
- 역할: 카테고리 라벨, 날짜 등 포맷팅 유틸리티
- 의존: `types`, `lib/constants`
- 주요 파일: `src/lib/format.ts`

### types
- 역할: 프로젝트 전체 TypeScript 타입 정의
- 의존: 없음
- 주요 파일: `src/types/index.ts`

### lib/category-master (카테고리 마스터 + 선택 가능 카테고리 집계)
- 역할: 출판사/대단원/소단원 마스터의 CRUD, 학교·프린트 마스터의 **조회(+프린트 생성)**, 그리고 **앱에서 선택 가능한 모든 카테고리**의 단일 출처(`getAllSelectableCategories`) 제공
- ⚠️ 전부가 CRUD 는 아니다(2026-09-14): **학교**는 관리자시스템 `public.schools` 가 원본이라 조회 + `ensureSchoolMirror` 뿐이고(sql/27), **프린트(`school_materials`)** 는 `학교 프린트 시험지` 업로드가 만든다(`ensureSchoolMaterial`) — 조회 + 생성뿐이고 앱에 수정·삭제 화면이 없다
- 의존: `lib/supabase`, `lib/constants`, `types`
- 주요 파일: `src/lib/category-master/{publishers,major-chapters,sub-chapters,schools,school-materials,aggregate}.ts`
- `getAllSelectableCategories`: **마스터 중등/고등 전개 ∪ 마스터 외부지문 전개 ∪ `categories` 테이블** 을 자연키로 dedupe(중복 시 `categories` 행 우선 — 실제 UUID 를 가진 쪽). 단어 등록 여부와 무관하게 빈 카테고리도 포함하므로 개념지 편집기가 그대로 쓴다. 소단원이 있는 대단원도 `sub_chapter: ''` 단독 행을 함께 만들어 "대단원 전체"를 고를 수 있다
- rename 동기화: 마스터 이름 수정은 DB 트리거(`sync_*_name`)가 `categories` + `concept_sheets` 를 갱신하고, 출판사·대단원·소단원 모듈은 앱 레벨에서도 **같은 두 테이블**을 갱신한다(트리거 누락 환경 안전장치). 한쪽만 고치면 단어지와 개념지 표기가 갈라진다. 학교·프린트는 앱에 rename 경로가 없어 트리거(`sync_school_name`/`sync_school_material_name`, sql/26)가 정본이다

### lib/print-words (학교 프린트 단어 등록)
- 역할: 읽어 둔 프린트 본문에서 **'단어 — 뜻' 으로 인쇄된 어휘**를 뽑아 그 프린트의 카테고리에 단어로 등록한다. 프린트 읽기와 **별개의 텍스트 한 턴**이다(목록의 '단어 등록' 버튼으로도 돌아야 하고, OCR 의 쪽 배치 병합을 건드리지 않는다)
- 의존: `lib/ai`(`requestDraft`), `lib/concept-pick`(`htmlToPlainText`), `lib/words-save`(`ensureCategoryId`·`insertWordsToCategory`), `lib/problem-ocr/batch-run`(`FATAL_CODES`)
- ⚠️ **`lib/print-scan` 을 값으로 import 하지 않는다.** 카테고리와 영수증 저장 함수를 호출자가 주입한다 — 안 그러면 `print-scan/index → run → print-words → print-scan/save` 순환이 되고 `__checks/import-cycles.test.ts` 가 잡는다(2026-09-11 장애와 같은 모양)
- ⚠️ `registerBundleWords` 는 **절대 던지지 않는다.** 시험지는 이미 저장돼 있어, 던지면 `runBundle` 의 catch 가 멀쩡한 묶음을 '실패' 로 되돌린다. 무슨 일이 있었는지는 `words_meta` 영수증과 `onWarnings` 로만 말한다
- 주요 파일: `src/lib/print-words/{constants,schema,prompt,parse,run,register,summary}.ts`, `src/hooks/usePrintWordsRegister.ts`

### lib/print-qa (학교 프린트 문답 시험지 + 모범답안)
- 역할: 읽어 둔 프린트 본문(`ocr_html`)을 **물음·답으로 가르고**(AI 한 턴), 답이 없거나 학생 필기뿐인 문항에 **모범답안**을 만든다(AI 또 한 턴). 결과로 **문제지 · 교사용(문제 밑에 답) · 답지** 세 인쇄물을 뽑는다
- 의존: `lib/ai`(`requestDraft`), `lib/concept-pick`(`htmlToPlainText`·`fold`), `lib/passage-quiz`(`QuizReferenceText`·`splitPassageBlocks`), `lib/quiz-references`(화면이 자료를 찾아 넘긴다)
- ⚠️ **`lib/print-scan` 을 값으로 import 하지 않는다**(타입만). 그 배럴이 `run.ts` 를 다시 내보내 순환이 된다 — 저장은 훅(`usePrintQa` → `usePrintQaPersist`)이 `print-scan/save` 의 `updateBundle` 로 한다(`print-words` 와 같은 규약)
- ⚠️ 문답 저장은 **읽어 온 `updated_at` 이 그대로일 때만** 고친다(`updateBundle(…, { expectUpdatedAt })`). 충돌·지워짐이면 화면 값을 그대로 두고 `saveFailure` 로 알린다 — 어느 쪽을 버릴지는 사람이 확인창으로 고른다(2026-10-16)
- ⚠️ 두 턴의 **성질이 다르다**: 나누기는 *옮겨 적기*라 프린트 읽기와 같은 모델·노력(`PRINT_OCR_*_PREFERENCE`)을 쓰고, 모범답안은 *글짓기*라 선생님이 고른 모델을 그대로 쓴다
- ⚠️ 손글씨 판정은 **모델에게 묻지 않는다** — OCR 이 남긴 `<em>` 자리로 기계가 가린다(`handwriting.ts`). 앞글(`lead`)도 묻지 않고 원문에서 잘라 온다(`lead.ts`)
- ⚠️ **모양을 정하는 곳은 하나다**: 번호 꼴은 `label.ts`, 답 표시 꼴은 `marks.ts` — 알아보는 쪽과 지켜 주는 쪽이 같은 글자 목록을 본다
- ⚠️ **답을 가리는 일은 두 파일이 나눠 맡는다**: `redact-scan.ts` 가 *어디에* 답이 있는지 찾고(인용·그림은 건드리지 않는다), `redact.ts` 가 *무엇을* 지울지 정한다. 가리지 못한 것은 지우지 않고 `RedactResult.uncertain` 으로 돌려주면 파서가 `dropped.answerInQuestion` 으로 세어 선생님에게 알린다
- 주요 파일: `src/lib/print-qa/{constants,schema,prompt-split,prompt-answers,parse-split,parse-place,parse-answers,place,label,marks,lead,redact,redact-cut,redact-scan,handwriting,items,print-format,summary,source-hash,notice,run-split,run-answers}.ts`, `src/hooks/usePrintQa.ts`, `src/components/print-qa/`, `src/app/(main)/print-sheets/[bundleId]/qa/page.tsx`, `sql/31_print_bundle_qa.sql`

### lib/external-category (외부지문 년도·학년)
- 역할: 년도/학년 Select 옵션 생성과 `'미지정'` ↔ `''` 변환을 한 곳에 모은다
- 의존: `lib/constants`, `lib/kst-year`
- 주요 파일: `src/lib/external-category.ts`, `src/lib/kst-year.ts`

### print (A4 낱장 인쇄 엔진 — 시험지·답안지·단어장·개념지 공용)
- 역할: 인쇄 문서를 **고정 크기 A4 낱장 여러 장**으로 나눠 그린다. 블록 높이를 실측해 페이지·컬럼에 배정하므로 헤더/푸터가 매 페이지 제자리에 오고, 화면 미리보기와 인쇄물이 1:1로 일치한다
- 의존: 없음(순수 계산 + DOM 측정). 문서 컴포넌트들이 이 엔진을 소비한다
- 주요 파일:
  - `src/lib/print/constants.ts` — A4 96dpi px 상수(210mm=793.7px), 여백, 컬럼 폭. **크기의 단일 출처**
  - `src/lib/print/paginate.ts` — 순수 그리디 배치(블록 순서 보존, 좌→우 컬럼 채움) + 분할 요청(`splitRequests`)·축소 대상(`oversized`) 산출
  - `src/lib/print/split-html-blocks.ts` — 개념지 HTML → 블록 분해, 긴 표의 행 단위 재분할(rowspan 경계 인식 · 제목 행 반복 · 조각 열 폭 고정)
  - `src/lib/print/table-row-plan.ts` — 순수 계산: 절단 가능 행 판정(`legalCutFlags`) + 조각 범위 배정(`planRowChunks`)
  - `src/lib/print/table-measure.ts` — 측정 컨테이너의 표에서 행 높이·기준 열 폭·열별 max-content 폭 실측
  - `src/lib/print/table-col-fit.ts` — 열 폭 배분(짧은 열 보호 + 긴 열 비례, 하한은 칸 폭의 1/5·최대 96px) → 퍼센트 colgroup 주입
  - `src/lib/print/table-grid.ts` — 순수 계산: rowspan/colspan 격자 걷기(셀 → 열 인덱스)
  - `src/lib/print/table-dom.ts` — 표 HTML 공용 DOM 헬퍼(루트 표·셀·span 파싱)
  - `src/lib/print/sheet-columns.ts` — 개념지 단 수 결정(글자 수 300자 초과 → 2단). 루트 표 열 수는 보지 않고(열 폭 맞춤이 칸에 맞춘다), 래퍼 안의 넓은 표만 1단 폴백
  - `src/hooks/useA4Pagination.ts` — 숨김 컨테이너 실측 + 재측정(fonts.ready / ResizeObserver / img load / beforeprint)
  - `src/hooks/useConceptSheetBlocks.ts` — 개념지 블록 상태 + 표 열 폭 맞춤(배치 전) + 남은 자리를 채우는 표 재분할(패스당 표 하나, 최대 32)
  - `src/hooks/usePaperSplit.ts` — 문제지의 긴 지문 문단과 문항을 남은 자리에 맞춰 쪼갠다(패스당 그 라운드 전부, 글꼴이 온 뒤에만). 블록 종류별 재기·자르기는 `lib/problem-paper/split-target.ts`, 문단은 `part-cuts.ts`·`part-measure.ts`, 문항은 `question-units.ts`, 언제 어디서 자를지는 `part-split-plan.ts`
  - `src/lib/print/fonts-ready.ts` — 웹폰트 로딩이 끝났는가(개념지·지문 쪼개기가 같이 쓴다)
  - `src/components/print/{A4Document,A4Sheet,CompactPageHeader}.tsx` — 측정 컨테이너 + 낱장 렌더
  - `src/components/print/A4CoverSheet.tsx` — 표지 한 장(여백·머리글·푸터 없음, 쪽 번호에 안 센다). `A4Document` 의 `coverPage` 가 그린다
  - `src/lib/print/booklet.ts` — 순수 계산: 중철 제본 면 배정(`bookletSheets` — 장마다 앞·뒷면의 [왼쪽, 오른쪽] 쪽), 빈 면 수(`bookletBlankCount`)
  - `src/components/print/BookletStack.tsx` — 중철 제본 렌더: A3 가로 한 면에 A4 두 쪽, `<style>` 로 `@page` 를 A3 가로로 덮는다. `A4Document booklet` 이 그린다(`breakAfterLast` 와 타입으로 배타)
  - `src/styles/print-a4.css` — 낱장·푸터·페이지 브레이크 CSS (globals.css 에서 @import)
  - `src/styles/print-booklet.css` — 중철 면·빈 면·화면 축소(zoom 0.5, 측정 무관)·면 안 쪽 넘김 억제·왼쪽 면 쪽 번호를 바깥쪽(왼쪽 아래)으로. 면 높이는 쪽보다 40px 낮다(`BOOKLET_SIDE_HEIGHT_PX`, 프린터 여백에도 면마다 빈 쪽이 안 붙게). 양면 '긴 쪽' 이면 뒷면(`.booklet-side--turned`)을 인쇄에서만 자리 맞바꿈 + 낱장마다 180° 로 돌린다
- 소비자: `components/exam/{ExamPaperView,MultipleChoiceView,MultipleChoiceAnswerView,WordBookView}.tsx`, `components/exam-builder/ExamSheetRenderer.tsx`, `components/problem-paper/{ProblemPaperView,ProblemAnswerKeyView}.tsx`(표지·중철을 쓰는 유일한 소비자)
- 블록 단위: 시험지=문항 1개, 객관식 답안지=5문항 1줄, 단어장=단어 1줄, 개념지=본문 HTML 최상위 요소 1개, 문제지 지문=문단 1개·문제지 문항=문항 1개(둘 다 자리가 모자라면 조각)
- 개념지 단 수: 본문 글자 수 300 초과면 2단이지만, **열 3개 이상인 표가 하나라도 있으면 1단**으로 되돌린다(2단 칸 ≈328px 에 넓은 표가 안 들어간다). 표 셀은 `overflow-wrap: anywhere` + 박스 묶음 줄바꿈 허용으로 칸을 넘지 않는다

### lib/naesin-scope (ara-system 내신 관리 연동, 읽기 전용)
- 역할: ara-system 수업 > 내신 관리가 저장한 내신 시험범위(`public.school_exam_scopes`)를 읽어, 시험지 생성 시 해당 범위의 단어 카테고리를 자동 선택
- 의존: `lib/supabase-public`(`publicDb()` — `supabase.schema('public')` 체이닝, **쓰기 금지**), `types`
- 주요 파일: `src/lib/naesin-scope/{types,fetch,match}.ts`, `src/lib/supabase-public.ts`, `src/components/exam/NaesinScopeLoader.tsx`
- 매칭 규칙: 단원 키("대단원" | "대단원 > 소단원") ↔ `exam.categories.chapter/sub_chapter` 텍스트 매칭(공백 정규화, 출판사는 공백 전제거 비교, 학기 필터). 미매칭 단원은 unmatchedUnits 로 반환해 UI 에 반드시 표면화
- `noExam`(ara-system `school_exam_scopes.no_exam`, mig379): 그 학교가 안 보는 시험. **true 여도 범위·교과서가 남아 있다**(ara-system 이 값 보존·잠금 방식) → 범위를 쓰기 전에 이 플래그를 먼저 판정하고 UI 는 안내만 표시
- `slotOptionsForGrade`: 중1 은 자유학기제라 1학기 시험 선택지를 뺀다. **ara-system `app/lib/examScope.ts` 의 `isSlotHiddenForGrade` 와 같은 규칙의 교차 저장소 복제** — 바꿀 땐 양쪽 함께(`src/lib/naesin-scope/types.test.ts` 가 규칙 고정)

## 데이터 흐름
1. 사용자 로그인 → Supabase Auth → AuthContext에 세션 저장
2. 단어 입력 → categories + words 테이블에 저장 (RLS로 사용자별 격리)
3. 시험지 생성 → 선택된 단어를 exam_words에 스냅샷 저장 → exams 테이블에 메타 저장
4. 시험지 보기 → exam_words에서 스냅샷 로드 → 문항 블록 실측 → A4 낱장 배치(`lib/print`) → 인쇄
5. 개념지 저장 → `api/sync-concept-to-grades` → ara-system 성적에 채점 회차 멱등 등록. 폴더 매핑은 **그룹 = 중등/고등이면 출판사 · 외부지문이면 학교명**, **시리즈 = 학년 + 학기**(외부지문은 학기가 없어 학년만, 학년·학기 구분 없는 고등 선택과목은 `'선택과목'`), 회차명 = 단원(외부지문은 프린트/작품명). 년도는 시리즈에 넣지 않는다(회차 라벨이 연도별로 리셋됨). **합격 기준(`pass_percentage`, 기본 80)도 함께 보낸다** — 그쪽이 합격/불합격을 판정한다
6. 재시험 생성 → `create_exam_with_words`(부모 단어 재조립·서버 셔플) → `api/sync-to-grades` → ara-system 이 **원본 회차에 딸린 재시험지**로 붙인다(회차를 새로 만들지 않는다, 그쪽 mig477). 학생별 차수는 채점할 때 `exam_results.attempt_no` 가 오른다. 원본이 미등록이면 409 → 경고 토스트
7. **OMR 채점 문제지** 저장(`settings.omr`) → `api/sync-paper-to-grades` → 스냅샷으로 정답표 조립(`omr-payload.ts`) → ara-system `integrations/problem-paper` 가 **'문제은행 시험지' > 만든 선생님 폴더 > 단발 시험**(회차 없음)으로 멱등 등록하고 90A 양식을 붙인다(그쪽 mig519). 채점은 그쪽 OMR 스캔 화면에서 — 복수 정답(`'1,4'`)도 마킹 그대로 채점된다
8. **문제지 고치기**(2026-11-12) → `exam.update_problem_paper`(sql/103, 지금 정본은 sql/142). OMR 문제지면 같은 트랜잭션에서 ara-system 계약 함수 `public.problem_paper_exam_state`(그쪽 mig598)로 채점 여부를 OMR 저장과 같은 잠금 아래서 보고, 고친 뒤 `exam.problem_paper_sync_pending` 에 표시를 남긴다 → 고치기 화면이 `api/sync-paper-to-grades` 를 기다려 보내고, 라우트가 새 정답표가 들어갔을 때만 표시를 지운다(남으면 보기 화면이 경고).

## concept_sheets HTML 파이프라인
- 입력이 둘이다: ① 선생님이 편집기에서 직접 친 것, ② **학교 프린트 읽기**가 만든 것
  (`finalizePrintHtml` → `sanitizeConceptHTML` 을 거쳐 저장된다). 그 뒤 경로는 완전히 같다
- 입력 (저장): TipTap `editor.getHTML()` → `sanitizeConceptHTML` → supabase insert/update (`src/hooks/useConceptSheetEditor.ts` 의 `handleSave`). 저장된 값·주소 옮기기·이탈 안내는 `src/hooks/useConceptSheetDraft.ts` — 새 개념지는 저장하는 사이 손댄 것이 없을 때만 `/new` → `/{id}` 로 옮긴다
- 출력 (렌더): supabase select → `src/lib/exam-transform.ts` 의 `transformHTML` / `stripTrailingEmpty` / `extractMarkedWords` 각 함수 entry 에서 `sanitizeConceptHTML` 호출 → `ExamSheetRenderer` 의 `dangerouslySetInnerHTML`
- 마킹(`<mark data-concept>` 붙이기·떼기)은 **마킹 모드가 켜져 있을 때만** 포인터로 바뀐다. 상태는 `useConceptSheetEditor.markingMode` 하나이고 편집기(`ExamEditor`)와 미리보기(`ExamPreview`)가 나눠 쓴다. 꺼진 미리보기는 `ExamSheetRenderer` 가 `interactive=false` 로 받아 `resolveTransformMode` 로 `concept` 모드(클릭 불가)로 그린다. 사이드바의 해제·AI 추천은 단추 조작이라 이 모드와 무관하다
- 화이트리스트 위치: `src/lib/sanitize-html.ts` (`ALLOWED_TAGS`, `ALLOWED_ATTR`). 새 TipTap 확장 추가 시 같이 갱신 필수
- 네트워크 계층 방어: `next.config.ts` 의 CSP — `object-src 'none'`, `frame-ancestors 'none'`, `connect-src` 화이트리스트(Supabase, NaverWorks)

---

## 문제 은행 (2026-09)

학교 기출·모의고사·문제집을 문항 단위로 쌓고, 골라서 새 문제지를 만든다.

### 데이터 흐름

```
[적재]    **앱 밖**이다(2026-09-30). 원장님이 쪽 이미지를 읽어 스펙 JSON 을 만들고
          `~/.claude/tools/ingest-exam.js` 가 Storage(원본·쪽·답지·그림) + problem_sources/
          passages/problems 를 한 트랜잭션으로 넣는다. 앱의 업로드 화면·OCR 파이프라인
          (problem-ocr 의 run·parse·merge·verify·answer-key)과 검수 절차는 걷었다 — git 이력에 있다
[올라간 기출] 표 목록(`/problems/sources`) — 위 드롭다운(유형·학교급·학교·학년도·학년·학기·
          시험·교과서) + 제목 검색 + 차례, 문항 수(0 이면 '문항 없음'), '더 보기'
          — 문항 수는 계산 열 `exam.problem_count`(sql/74)라 보이는 30건에만 센다
[시험지]  원본 페이지 이미지 + 영역 오버레이 ↔ TipTap 편집·정답·영역·교과서 단원 — 틀린 곳을 고친다
          + 따로 올린 답지 보기 + 그림 추가(끌어 잡기)·다시 자르기·빼기
          + 다음 쪽 이어 읽기 / 앞 지문에 붙이기
          + 지문의 **작품 목록**((가)(나) 줄마다 제목·지은이) / 문항이 **어느 편을 묻는지** 체크
[아카이브] 왼쪽 패널 탭 4개(교과서·단원 | 학교 기출 | 작품 | 문법)
          목록은 **늘 지문별로 묶어** 보여 준다(ArchiveList) — 작품 조건이면 같은 지문을
          하나로 모으고 본문까지 읽어 그 안에서 **다른 작품과 함께 묻는 문항**을 따로 세우고,
          그 밖에서는 같은 묶음을 **머리만** 읽어 가볍게 그린다(지문 없는 문항은 제자리에)
          카드 클릭 → 상세 창(지문+발문+선지+정답)
          + 필터(출처·학교·년도·학년·학기·시험·교과서·단원·영역·검색)
          + 페이지네이션 + 선택 삭제
[문제지]  골라 담기/폴더째 담기/**지문 묶음째 담기**·드래그 조합
          (상세 창에서도 바로 담는다 — 그 화면은 아카이브와 같은 목록 부품을 쓴다)
          → RPC create_problem_paper(스냅샷) → A4 인쇄 3종(문제지·교사용·답지)
          · 'OMR 채점' 을 켜면 → sync-paper-to-grades → 학원 성적 시험 등록(90A 스캔 채점)
          · **고치기**(2026-11-12) — 같은 조합 화면(`PaperComposeBody`)에 저장된 항목을 씨앗으로 →
            RPC update_problem_paper(남긴 항목은 스냅샷 그대로, 새 문항만 굳힘 · 낙관적 잠금 · 작성자/원장 ·
            OMR 은 ara-system `problem_paper_exam_state` 로 채점 전까지만) → OMR 이면 정답표 재등록을 기다림
[O,X·단답형] 지문 붙여넣기(또는 '지문 불러오기' — 작품 전문·개념(원장만) / 기출 지문) → 코덱스 turn 한 번
          → 근거·답을 지문과 대조해 거르기 → 화면에서 수정·삭제 → 문제지·정답표 인쇄
          · **저장하지 않는다**(DB 표 없음, 새로고침하면 사라진다)
```

### 모듈

## lib/ai (+ lib/ai/server)
- 역할: AI 한 턴. **이 앱 서버가 학원 키로** OpenAI·Anthropic 을 부른다(2026-12-18 — 그 전엔 선생님 PC 의
  코덱스 브릿지였다. 설치 프로그램·로컬 포트·모델 고르기는 전부 걷었다)
- 흐름: 화면 → `draftClient.requestDraft({ task, prompt, images })` → `POST /api/ai/draft` →
  `server/draftRequest`(입력 검사) → 기능 스위치 → `server/usageIntake.checkUsage`(관리자센터 한도 — 기능 이름·모델을 싣는다, 못 닿으면 거절) →
  `server/openai` 또는 `server/anthropic` → `after()` 로 `recordUsage`
- 주요 파일: tasks.ts(작업 이름·기능 스위치·시간 상한 — 브라우저도 쓴다), server/tasks.ts(작업마다 회사·모델·노력·
  출력 상한·스키마 — 서버 전용), server/openai.ts·anthropic.ts(호출·오류 코드 좁히기), server/usageIntake.ts,
  draftClient.ts, errors.ts(선생님 글), flags.ts
- **모델은 서버 표가 정한다** — 전사·옮겨 적기(읽기·이어 읽기·방향·문답 가르기·단어)는 GPT, 해설·문항 쓰기
  (모범답안·O,X·빈칸 추천)는 클로드. 관리자센터 `app/lib/ai/examFeatures.ts` 의 회사 표와 같아야 한다
  (server/tasks.test 가 그 파일을 읽어 대조한다 — 한쪽만 바꾸면 한도가 엉뚱한 회사로 깎인다)
- 한도·기록·단가·알림은 관리자센터가 맡는다(`/api/integrations/ai-usage`, 공유 비밀 `ARA_SYSTEM_INTAKE_SECRET`) —
  선생님 한도(50%)는 두 시스템이 함께 쓴다
- 사용량 화면: components/ai/AiUsageCard → `GET /api/ai/usage` (`/settings/ai` '학원 AI')
- 시한: 라우트 `maxDuration` 800초(Vercel Pro + Fluid compute — 루트 `vercel.json` 의 `fluid: true`), 작업별 시한은
  `tasks.ts` 의 `AI_TASK_TIMEOUT_MS`(프린트 3쪽 읽기 450초 — 예전 코덱스 예산과 같다). 브라우저는 `any-signal.ts` 로
  취소·시한 신호를 잇는다(AbortSignal.any 가 없는 사파리 16)

## lib/pdf
- 역할: PDF → 캔버스 → JPEG data URL. 썸네일. 글자 레이어 읽기
- 의존: pdfjs-dist (⚠️ `wasmUrl: '/pdfjs-wasm/'` 필수 — 없으면 스캔본이 백지로 렌더된다)
- 주요 파일: pdfRenderer.ts, pdfPages.ts, pdfColumns.ts, columnDetect.ts, rowDetect.ts, pdfRows.ts,
  pdfText.ts, imageToJpeg.ts(사진 답지 → JPEG, EXIF 회전 반영)
- **2단 쪽은 단별로 갈라 보낸다**(`OCR_SPLIT_COLUMNS`). 읽는 순서가 하나뿐이 되고 글자가
  커진다. 홈을 못 찾으면 **가르지 않는다** — 1단을 반으로 자르면 모든 줄이 두 동강 난다.
  **가로만** 자르므로 모델이 주는 `top`·`bottom` 은 쪽 기준 그대로다
- **1단 쪽은 빈 줄에서 위·아래로 가른다**(`splitRows`, rowDetect.ts). 비전 모델은 받은 이미지를
  자기 상한에 맞춰 도로 줄이므로 `maxSide` 를 올려도 글자는 안 커진다 — **한 장에 담는 글의 양**을
  줄이는 것만이 효과가 있다(A4 1단 10pt 기준 13px → 18px). 빈 줄을 못 찾으면 가르지 않고,
  조각이 예산에 안 들어가면 **통째로 되돌린다**(조각 예산 = 쪽 예산 ÷ 조각 수, `pieceBudget`)
- ⚠️ **기출은 세로를 자르지 않는다** — 그림 크롭이 쪽 기준 `top`·`bottom` 에 달려 있다.
  위아래 가르기는 프린트 읽기 전용이다
- **화질을 낮춰 보낸 쪽을 남긴다**(`encodeWithinBudgetStep` → `RenderedPages.degraded`,
  `{page, step}`). 노이즈가 많아 압축이 안 되는 스캔이 사다리를 내려가는데, 그런 쪽이 가장
  안 읽힌다. ⚠️ **기록은 한 칸부터, 경고는 두 칸부터**다 — 한 칸까지 알리면 큰 스캔마다
  '확인 필요' 가 붙어 경고 전체를 안 믿게 된다
- `RenderedPages.rendered` 는 `{page, part}[]` 다(쪽 번호 배열이 아니다) — 한 쪽이 두 장 넘게
  되므로 "이미지 순서 = 이 쪽" 약속을 쪽 번호만으로는 지킬 수 없다
- 글자 레이어(`pdfText`)는 **있으면 보너스**다. 기출은 대부분 스캔본이라 보통 비어 있고,
  복합기 자동 OCR 레이어는 `hasUsableText` 가 걸러낸다(없느니만 못하다)
- **한양 PUA(U+E0BC–F8F7)는 깨진 글자가 아니다**(pdfText). 아래아한글이 옛한글을 거기 저장하므로
  깨진 글자로 세면 중세국어 쪽의 글자 레이어가 통째로 버려진다. 대신 `〔옛〕` 으로 바꿔 자리만 알린다

## lib/print-scan (학교 프린트 스캔 → 묶음 → 시험지)
- 역할: 스캔 PDF 를 프린트(묶음)별로 나눠 읽고 그 결과로 **개념지**를 만든다
- 의존: lib/problem-ocr(batch-plan·batch-run·describe-images·normalize-html), lib/pdf, lib/ai,
  lib/sanitize-html, lib/concept-sheet-form, lib/problem-bank/storage
- 주요 파일: scan-meta.ts(스캔 단위 학교·학년·시험 + 제목·프린트 이름 규칙),
  bundles.ts(초안·쪽 배정), bundle-plan.ts(검증·읽기 횟수·저장 모양),
  page-preview.ts(크게 보기 이동 규칙),
  prompt.ts, schema.ts, parse.ts, read-bundle.ts(묶음 읽기), run-env.ts(실행 환경 타입),
  quality.ts(화질 경고), run.ts(묶음 하나의 상태 전이), run-scan.ts(스캔 전체·다시 읽기),
  save.ts, queries.ts, page-images.ts, storage-paths.ts, scan-delete.ts,
  typed.ts·typed-create.ts(직접 입력 시험지 — 파일 없는 스캔 + 쪽 없는 묶음 + 빈 시험지, sql/56)
- **직접 입력도 스캔·묶음 모양으로 저장한다**(`source='typed'`). 목록·지우기·카테고리 트리·편집 화면을
  그대로 쓰고, 화면은 `isTypedBundle` 로 원본 패널·'읽기'·쪽 수만 가른다
- 목록은 **내가 올린 것 / 다른 선생님이 올린 것** 탭으로 갈린다(`fetchScansWithBundles(scope, userId)`,
  스캔의 `user_id` 기준 — `lib/owner-scope.ts`). 문제지 조합 목록도 같은 탭을 쓴다(`lib/problem-paper/paper-list.ts`)
- **분류는 스캔마다 한 번 묻고 묶음마다 복사한다**(`scan-meta.ts` → `toBundleInsert`). DB 는
  묶음 단위 그대로다 — 카테고리 트리·rename 트리거·목록 줄이 전부 묶음 행을 본다
- 쪽 **크게 보기**는 화면마다 그림의 출처가 다르다: 업로드 화면은 PDF 를 1.5배로 다시 그리고
  (`pdfPagePreview` + `src/hooks/usePdfPagePreview.ts` — 문서를 한 번만 열고 들고 있는다),
  편집 화면은 이미 올려 둔 원본 이미지를 그대로 쓴다. 창(`PagePreviewDialog`)과 앞뒤 이동
  규칙(`page-preview.ts`)은 한 벌이다
- **시험지를 위한 표를 따로 만들지 않았다** — `concept_sheets` 에 `print_bundle_id` 만 더했다.
  편집기·빈칸 변환·인쇄·합격 기준·성적 연동이 전부 그대로 재사용된다
- 기출과 **다른 점**: 겹쳐 읽지 않는다(평문은 병합할 수 없다), 정답표·크롭이 없다,
  프롬프트가 `BODY_FORMAT_RULES` 를 쓰지 않는다(개념지 정화기가 figure·data-box 를 지운다),
  **1단 쪽을 위·아래로 가른다**(기출은 크롭 좌표 때문에 못 한다)
- **본문 읽기 턴만 높은 노력으로 부른다**(서버 표 `print_ocr` high). 쪽 방향 판정(`page_orientation`)은
  low, 단어 등록(`print_words`)은 medium — 하나는 각도만 묻고 하나는 이미 읽은 글자만 다룬다
- **PDF 글자 레이어가 있으면 참고 텍스트로 함께 보낸다**(`ocr_meta.textSource`). 스캔본은
  'none' 이 정상이고, 아래아한글로 만든 프린트에서만 값이 붙는다. ⚠️ 규칙은 기출 것과 **따로**다 —
  프린트에는 "줄 나눔은 참고 텍스트를 믿지 않는다" 가 더 필요하다(산문 줄바꿈이 그대로 들어온다)

## lib/concept-pick (AI 추천 빈칸)
- 역할: 개념지 본문에서 빈칸으로 낼 용어를 골라 온다. 개념지·프린트 시험지 **양쪽**의 편집기에서 쓴다
- 의존: lib/ai(requestDraft)
- 주요 파일: plain-text.ts(HTML→평문 — 표·제목·목록의 구조를 기호로 남긴다),
  chunk.ts(평문을 묶음으로 — **줄 경계로만** 자른다), prompt.ts,
  schema.ts, parse.ts, run.ts, fold.ts(대조용 접기),
  notice.ts(하나도 못 붙였을 때의 안내 — AI 가 일부러 안 고른 것과 다 걸러진 것을 가른다)
- 마킹할 **자리**는 `lib/concept-mark-target.ts` 가 고른다: 자리 힌트 → 표 칸 → 첫 자리 순.
  "처음 나오는 곳" 으로 되돌리면 작품 원문에 빈칸이 뚫린다
- 추천은 **띄어쓰기 없는 한 어절**만 통과시킨다 — `extractMarks` 가 공백으로 쪼개 세기 때문이다
- **양은 선생님 손 마킹의 밀도**다 — prompt.ts 가 `CONCEPT_PICK_DENSITY_PER_100`(100자당 5개)만
  주고 개수는 본문 길이가 정한다. 근거는 `docs/concept-pick-criteria.md`
- **묶음마다 한 번씩 부르고 받는 즉시 마킹한다** — run.ts 가 `onChunk` 로 올리고 훅이 그 자리에서
  붙인다. 취소해도 거기까지는 남는다. `CONCEPT_PICK_MAX_COUNT` 는 **묶음 하나의 상한**이고,
  schema.ts 의 `maxItems` 와 parse.ts 의 자름과 프롬프트 문구가 그 값 **하나**를 본다
  (셋이 갈라지면 스키마 위반으로 출력이 통째 실패)

## lib/passage-quiz (O,X·단답형)
- 역할: 지문(문학·비문학)과 **참고자료**를 받아 O,X 문항과 단답형 문항을 만든다.
  만든 것은 **저장하지 않는다**
- 의존: lib/ai(requestDraft·wrapUntrustedData), lib/concept-pick/fold(대조용 접기)
  ⚠️ `@/lib/concept-pick` **배럴을 쓰지 않는다** — 그쪽이 run.ts 를 재수출해 순환이 생긴다. 파일 경로로 가져온다
- 주요 파일: constants.ts, schema.ts, prompt.ts, parse.ts(근거·답 대조), notice.ts,
  items.ts(화면용 목록·번호 매기기), draft.ts(입력값 검사), reference.ts(참고자료 자르기·이름 유일화),
  print-blocks.ts(지문 쪼개기), run.ts
- 근거 구절과 단답형 답이 지문 **또는 참고자료 하나**에 글자 그대로 있는지 **`foldStrict` 로 대조**한다.
  `foldLoose` 로 접으면 공백이 사라져 '아버지가 방에'와 '아버지 가방에'가 같아진다 —
  지어낸 문장이 그대로 통과한다
- ⚠️ **근거의 출처는 파서가 정한다**(스키마에 출처 필드가 없다 — 모델에게 물으면 그 말을 믿게 된다).
  지문을 먼저 보므로 양쪽에 있는 구절은 지문(`''`)이고, 두 자료에 걸친 근거는 버려진다
- ⚠️ 참고자료가 **없으면 프롬프트는 예전과 글자 하나까지 같다** — 규칙 블록도 데이터 키도 넣지 않는다
- **개수는 비우면 AI 가 정한다** — prompt.ts 가 눈대중·상한만 주고, schema.ts 의 `maxItems` 와 parse.ts 의
  자름이 `PASSAGE_QUIZ_MAX_PER_TYPE` **하나**를 본다(셋이 갈라지면 스키마 위반으로 출력이 통째 실패)
- 번호는 `numberQuizItems` 한 곳에서 매긴다 — 문제지와 정답표가 따로 세면 문항을 뺐을 때 어긋난다
- 인쇄는 입력칸이 아니라 **만들 때 굳힌 지문**(`usePassageQuiz` 의 `source`)을 싣는다
- 저장하지 않는 화면이라 떠나기 전에 묻는다: `hooks/useUnsavedGuard.ts` + `lib/nav-guard.ts`
  (`beforeunload` 는 메뉴 이동에서 발화하지 않아 링크 누름을 잡아채는 단계에서 한 번 더 본다)

## lib/quiz-references (참고자료 찾기·붙이기)
- 역할: 지문과 함께 읽을 자료(개념지·학교 프린트·기출 지문·작품 전문)를 **찾아 점수를 매기고**
  붙인 것의 본문을 읽는다. 글자를 다루는 일은 `lib/passage-quiz/reference.ts` 가 맡는다
- 의존: lib/supabase, lib/problem-bank(passage-search·queries.escapeIlike·detail-queries·work-title),
  lib/reference-texts/queries, lib/concept-pick/plain-text
  ⚠️ 배럴 셋을 **값으로 쓰지 않는다** — `@/lib/passage-quiz`·`@/lib/concept-pick` 은 순환이 되고
  `@/lib/reference-texts` 는 pdf.js 를 이 화면 번들로 끌어온다. 전부 파일 경로로 가져온다
- 주요 파일: types.ts, constants.ts, signals.ts(찾기 신호), labels.ts(이름·부제),
  match.ts(합치기·점수·까닭·자기 자신 빼기), candidates.ts(자동 찾기), search.ts(직접 고르기), bodies.ts(본문 읽기),
  picked.ts(작품 전문·개념을 **지문으로** 불러올 때의 평문 — 작품은 원문만, 개념은 상자·표까지)
- ⚠️ `.or()` 를 쓰지 않는다 — 신호마다 쿼리를 하나씩 만들어 `allSettled` 로 돌리고 `key` 로 합친다.
  한 조회가 실패해도 본 기능을 막지 않는다(실패한 수만 알린다)
- ⚠️ 후보는 **본문을 읽지 않는다**(개념지 본문은 서버에서만 훑는다). 실제로 붙인 것만 `bodies.ts` 가 읽는다
- 점수: 신호 무게(`MATCH_WEIGHTS`) 합 + 종류 덤(`KIND_BONUS`), `MATCH_MIN_SCORE` 미만은 안 붙인다
- ⚠️ 작품 전문은 **원장만** 찾는다(2026-12-16, sql/142 — 읽기 RLS 가 원장만): 자동 찾기는 `fetchReferenceCandidates(signals, { includeTexts })`
  (`useQuizReferences` 가 `useOwnerAccess` 로 정함), 직접 고르기 창은 원장이 아니면 '전문' 종류를 안 그린다

## lib/reference-texts (작품 전문 · 개념)
- 역할: 작품 원문 · 개념 정리 CRUD 와 파일 가져오기(`.txt`·PDF 글자 레이어), 분류(교과서 단원 여럿·문법·판본 메모, sql/60)와
  왼쪽 패널 트리(교과서 · 단원 / 작품 / 문법). 본문은 문제집 서식 HTML(2026-10-28 — `lib/workbook-markup` ·
  `lib/sanitize-reference`)이고 화면은 `components/reference-texts/ReferenceBodyView` + `styles/reference-sheet.css` ·
  `styles/reference-phrase-marks.css`(구절 풀이 · 표식, 편집기 쪽은 `problem-editor/WorkbookMarks` · `PhraseNoteControls` · `phrase-mark-rules` · `phrase-run-keeper`)
- 의존: lib/supabase, lib/pg-array-literal, lib/problem-bank(queries.escapeIlike·unit-tree·grammar-tree·
  grammar-browse-tree·grammar-counts·work-tree·school-exam-tree 의 FacetTreeNode), lib/category-name,
  lib/category-tree(naturalCompare), lib/pdf(openPdfSource·readPageText)
- 주요 파일: constants.ts, form.ts(입력값·검사·정규화), queries.ts(`applyReferenceQuery` — 축 조건 한 곳),
  save.ts(낙관적 동시성), units.ts(단원 다듬기·열쇠·토글), filters.ts(축), facets.ts(트리 재료 조회),
  unit-browse-tree.ts(학년›교과서›학기›대단원›소단원), browse-trees.ts(작품·문법 트리 — 문제 은행 빌더 재사용),
  import-text.ts(순수: 잇기·판정), import.ts(브라우저: 파일 읽기)
- 훅: useReferenceTexts(목록 — 검색어·축 거울), useReferenceTextFacets(트리 재료, 실패 시 이전 트리 유지),
  useReferenceTextEditor(편집 — 배열 칸도 `settle` 이 칸마다 가린다), useLazyLoad(고르기 창 목록을 처음 열 때 한 번)
- workbook-plain.ts: `stripWorkbookNotes`·`referenceBodyPlainText` — 해설·상자·어휘를 걷고 구절 풀이·표식 속성을 벗긴 **원문**(참고자료·적재 도구의 같은 글 판정)
- underline-run.ts: 이어진 밑줄 줄 찾기(`underlineRun`) — 풀이 자리와 어휘 목록이 같은 눈으로 본다
- vocab-list.ts: `appendVocabList` — 낱말 뜻풀이를 글 끝 어휘 목록으로 모은다. 저장하지 않고 그릴 때 만든다(`ReferenceBodyView`, 각주 `markFootnotes` 다음). 배럴에 넣지 않고 경로로 가져온다
- ⚠️ 본문 형식은 둘이다 — 옛 평문(`text`, 텍스트 노드로만 그린다)과 문제집 서식(`html`, `sanitizeReferenceHTML`).
  저장 · 읽기 · 견주기(form.ts)와 편집기(`ProblemHtmlEditor profile="reference"`) · 보기 화면이 같은 정화기다
- ⚠️ **읽기·쓰기 모두 원장만**(2026-12-16 — 쓰기 sql/84, 읽기 sql/142 RLS). 화면은 `useDirectorGate`(목록·한 편 화면)와
  `useOwnerAccess`(문제 만들기의 '작품 전문·개념' 탭·전문 후보)로 가린다 — 권위는 DB 정책이다
- ⚠️ 배럴(`index.ts`)은 pdf.js 를 끌어온다. 조회만 필요한 쪽은 `./queries` 를 파일 경로로 가져갈 것

## lib/page-orientation (쪽 방향 판정)
- 역할: 스캔한 쪽이 뒤집혔는지 AI 에게 먼저 묻고, 바로 세울 각도를 돌려준다
- 의존: lib/ai(requestDraft), lib/pdf(renderPdfPage·encodeAt)
- 주요 파일: chunk.ts(8쪽씩 나누기), prompt.ts, schema.ts, parse.ts(fail-open), run.ts
- 쓰는 곳: lib/print-scan 뿐이다. 기출(problem-ocr)은 **아직 안 돌린다** — 모델이 준 좌표로
  그림·문항을 잘라내므로 이미지를 돌리면 크롭 좌표계까지 같이 돌려야 한다

## lib/yet-hangul (옛한글 — 감지 · 자모 조합 · 프롬프트 규칙)
- 역할: 옛한글(중세국어) 글자를 **알아보고**(글꼴 클래스), 대체 표기 `⟦ㅎㆍㄴ⟧` 를 **첫가끝 자모로
  합치고**, OCR 프롬프트에 실을 **규칙 문장과 경고 문구**를 한 곳에서 낸다
- 의존: lib/print/table-dom 의 `createHost` 하나뿐 — problem-ocr·print-scan·pdf 를 import 하지 않는다. 그쪽이 이쪽을 쓴다
- 주요 파일: detect.ts(`hasYetHangul`·`markHanyangPua`·`YET_HANGUL_UNICODE_RANGE`),
  mark.ts(`markYetHangul`·`yetHangulClass` — 옛 글자가 든 문단·선지에만 글꼴을 거는 렌더 시점 표시, 각주 표시와 같은 규약),
  jamo-tables.ts(호환 자모 → 첫가끝 표 셋), compose.ts(`composeSyllable`·`convertYetHangulNotation`),
  prompt-rules.ts(세 프롬프트가 공유), warn.ts(경고 문구), webfont.test.ts(글꼴 파일 고정)
- 쓰는 곳: 프롬프트 3(problem-ocr·print-scan·continue-passage) · 파서 2 · pdfText · verify-text ·
  렌더 6(지문·문항 뷰, 인쇄 블록·렌더, 개념지, 편집기) · 편집기 입력 창
- ⚠️ `YET_HANGUL_UNICODE_RANGE` 는 globals.css 의 `@font-face` 와 **글자 그대로** 같아야 한다
  (detect.test.ts 가 CSS 를 읽어 대조한다)

## lib/problem-ocr
- 역할: **남은 것은 공유 부품뿐이다**(2026-09-30). 기출 업로드의 OCR 파이프라인(run·run-images·
  parse·merge·merge-fill·verify-structure·verify-text·answer-key*·yet-hangul-pages)은 업로드 화면과
  함께 걷었다 — 기출은 원장님이 적재 스크립트로 넣는다. 아래 규약 기록은 git 이력(2026-09-29 까지)에 있다
- 남은 쓰임: 학교 프린트 읽기(`lib/print-scan` 이 batch-plan·batch-run·batch-attempt·constants·
  page-text·describe-images·normalize-html·warnings·crop-dom 을 쓴다), 시험지 화면의 '다음 쪽 이어 읽기'
  (continue-passage·prompt·schema·merge-keys), 그림 영역 좌표(crop)
- **【2026-12-23 · 0.9.117】 되살린 것**: 자동 적재(`lib/auto-ingest`)가 사진 전사 결과를 합치려고 parse·parse-values·merge·
  merge-fill·verify-structure·yet-hangul-pages 를 git 이력에서 되살렸다(지운 그 판 그대로 — merge·merge-fill·parse 는 300줄을 넘는
  원본 그대로 두었다). run·run-images·verify-text·answer-key* 와 업로드 화면은 되살리지 않았다. 적재 스크립트(`ingest-exam.js`)와는
  두 벌이 아니다 — 그쪽은 원장님 손 적재, 이쪽은 내신 분석 사진 → 초안(확인한 뒤에만 은행)이다
- 의존: lib/ai, lib/pdf, lib/sanitize-problem

## lib/problem-bank
- 역할: 아카이브 조회·쓰기, Storage 경로·서명, 영역·단원 마스터 읽기, 필터·패싯
- 의존: lib/supabase, lib/supabase-public(읽기 전용), lib/category-master(단원 마스터)
- 주요 파일: queries.ts(아카이브 목록 — `runProblemQuery` 가 출발점을 고르고 체인을 건다),
  query-chain.ts(필터 체인·정렬 **한 벌** — `applyProblemFilters`·`applyProblemOrder`·`withOrderColumns`),
  archive-rpc.ts(작품·문법 축이면 GIN 을 타는 함수 `exam.problems_for_archive`(정식 정의 sql/85)에서 출발 — 그 함수가 거른
  작품·문법·출처 칸을 뺀 나머지만 체인에 넘긴다), source-axes.ts(출처 칸 조건
  `applySourceAxes` — 올라간 기출 목록과 한 벌, 함수 인자 모양 `sourceAxisArgs` 도 같은 규칙), solo-filter.ts('그 작품만 · 그 문법만' — 작품 축은 `work_titles` 같음,
  문법 축은 지문 대영역 복제 칸 `passage_area`(sql/67) in), passage-shape.ts(지문 저장이 딸린 문항 행을 움직이는가),
  source-list.ts·source-list-filters.ts(올라간 기출 목록 — 칸 규칙은 `buildFilterAxes` 를 빌려 쓴다, 문항 수는 계산 열 `problem_count`(sql/74)),
  source-queries.ts(한 출처를 통째로 — 시험지 화면 · 읽기 전용 시험 보기),
  source-sets.ts·source-sets-payload.ts·source-set-link.ts·source-set-filters.ts·source-set-queries.ts(기출 세트 — 목록은
    `exam.source_sets()`(sql/107) 한 번, 세트 한 장은 `fetchSources` + 계산 열로 그 세트 출처만, 아카이브로 넘기는 주소는 교과서가
    있을 때만), exam-view-order.ts·exam-view-files.ts(읽기 전용 시험 보기 — 객관식·주관식 → 서술형 차례, 같은 지문이 이어지면
    한 덩어리, 다시 나온 지문은 본문 없이 가리킨다 / 서명할 그림·쪽 이미지 경로),
  facets.ts(트리·선택지 재료 — `exam.archive_facets()` RPC 한 번(POST), 서버 캐시 sql/71. 평가문제집 몫은 서버가 갈라 주고 `withWorkbook` 일 때만 합친다, sql/85)·facets-payload.ts(응답 검사)·
    facets-cache.ts(탭 안 캐시 5분 — 쓰기 함수가 무효화한다, 의존성 없음),
  mutations.ts, mutations-source.ts, review-data.ts,
  storage.ts, storage-paths.ts, bbox.ts, figure-placeholders.ts, figure-capture.ts,
  area-tree.ts, area-master.ts, unit-tree.ts, unit-master.ts, grammar-tree.ts,
  grammar-master.ts(문법 마스터 상수 + '혼합' 잎 규칙 — 함수는 grammar-tree.ts),
  passage-groups.ts(목록을 지문별로 — 떨어져 있어도 한 상자로 모은다. 작품 모드와는
    지문 없는 문항의 자리만 다르다),
  detail-queries.ts(상세·묶음 머리 조회 — 목록은 본문 없이 머리만 받는다),
  scope-resolve.ts, scope-pick.ts, source-form.ts, filters.ts, selection.ts, school-exam-tree.ts,
  passage-search.ts(O,X·단답형에서 지문을 골라 오는 조회 — 목록에 html 을 싣지 않고 `.or()` 를 쓰지 않는다)
- 분류의 세 축: **영역**(ara-system 마스터, 최대 4단), **교과서 단원**(이 앱의 카테고리 관리,
  2단), **문법**(코드 상수 마스터, 최대 3단). 셋 다 노드 id 가 아니라 **이름 경로 스냅샷**이다
- 문법 축만 **문항에 여러 개** 붙는다(`grammar_paths`, 원소 하나가 경로 하나). 그래서 저장 모양과
  조회 연산자가 다르다 — 상위 검색은 `grammarPathsUnder` 로 고른 마디와 그 아래 경로를
  (중간 마디까지) 펴서 `overlaps(&&)`,
  필터 선택지는 `expandGrammarAncestors` 로 패싯의 조상을 편다. 마스터가 상수라 트리를
  못 읽는 fail-soft 경로가 없는 유일한 축이다
- **기출 시험지**(2026-11-22 한 메뉴)는 트리가 아니라 시험지 단위로 훑는 진입로다 — 화면 위 링크 탭(`ExamSheetTabs`)으로
  **세트로 보기**(`/problems/sets`, 2026-11-13 — 학교만 다른 같은 시험을 카드 한 장으로 묶고(components/problem-sets), 학교를
  누르면 읽기 전용 시험 보기)와 **목록으로 보기**(`/problems/sources` — 표·필터·지우기, 제목을 누르면 원본 대조 고치기)를
  오간다. 보기 → 고치기 링크만 있다(학교 줄 '고치기'·시험 보기 머리). 답지 PDF 는 CSP 가 iframe 을 막아
  pdf.js(`hooks/usePdfUrlPages.ts`)로 그린다
- 훑는 축이 네 가지다: 교과서 단원 트리, **학교 기출 트리**(학교 › 학년도 › 학년 › 학기·시험),
  **작품 트리**(문학·비문학 › 지은이 › 작품, `work-tree.ts` — 작품명순으로 바꿀 수 있고
  그 선택은 localStorage 에 남는다), **문법 트리**(대분류 › 중분류 › 개념,
  `grammar-browse-tree.ts`). 한 트리에서 고르면 **나머지 세 트리의 축은 비운다** —
  남기면 교집합이 조용히 0건이 되는데 화면에 이유가 없다
- ⚠️ **문법 트리만 패싯이 아니라 마스터로 만든다.** 나머지 셋은 '문항이 실제로 있는 값만'
  보여 주지만 문법은 `GRAMMAR_TREE` 전체를 그리고 개념마다 문항 수를 얹는다(0건은 흐리게).
  까닭은 ① 마스터가 닫혀 있고 고정이라 다 펼쳐도 개수가 안 튀고, ② 문법 태그는 업로드가
  아니라 **나중에 손으로** 붙는 것이라 패싯만 쓰면 '태그 0건 → 선택지 0건 → 붙일 길 없음'
  이라는 닭-달걀이 되며, ③ `(0)` 자체가 "아직 아무도 안 붙였다"는 정보이기 때문이다
- 문법 건수는 **전역값**이다(다른 조건을 반영하지 않는다). 조상 건수는 자손 건수의 합이 아니라
  **문항 단위로 중복을 없앤** 값이다(`grammar-counts.ts`) — 한 문항이 같은 조상 아래 태그를
  둘 달 수 있고 조상 자신으로 태깅된 문항도 있어, 그냥 더하면 두 번 세어지고 그러면 `(n)` 이
  눌렀을 때의 목록 길이와 어긋난다
- 필터 줄의 칸 규칙('전체'·'미지정' 센티널, 조건이 걸린 칸을 남길지, 패싯에 없는 현재 값을
  끼워 넣을지)은 전부 `filter-axes.ts` 한 곳에 있다. 화면(`ProblemFilterBar`)은 그리기만 한다
- 작품 축의 값은 `problems.work_titles`(배열)이고 지문(`passages.works`)과의 동기화는 **DB 트리거**가
  한다(sql/33). 조회는 배열 포함(`contains`)이라 `(가)(나)` 를 함께 묻는 문항이 두 작품 어느 쪽으로
  훑어도 나오고, 작품을 골라 훑으면 지문 묶음 안에서 **'다른 작품과 함께 묻는 문항'** 이 갈린다
  (`splitByWorkSpan`). 옛 단수 컬럼(`work_title`·`passages.title`/`author`)은 **파생**으로 남아
  인쇄 스냅샷·검색 평문이 그대로 쓴다 — 앱은 보내지 않는다. 표기 정규화는 `work-title.ts` ↔
  `exam.normalize_works` 1:1
- 학교는 관리자시스템 `public.schools` 가 원본이다(`school_id` + 이름 스냅샷). 교과서는
  내신 관리에 등록된 시험범위에서 자동으로 찾아 준다 — **학교만 고르면** 그 학교의 슬롯을
  전부 읽어(`fetchSchoolScopeRows`) 폼 조건에 **가장 가까운** 슬롯의 교과서를 쓴다
  (줄 세우기 `scope-pick.ts`, 조립 `scope-resolve.ts`, 조회 훅 `src/hooks/useScopeHint.ts`).
  학년 → 학년도 거리 → 학기 → 시험 → 최근 해 → 중간 우선이고, **다른 학년에서 빌리는 것은
  중등만**(고등은 학년마다 책이 다르다). **범위(단원)는 정확한 슬롯의 것만** 쓴다 —
  다른 해의 단원을 이번 시험 범위라고 보여 주면 거짓말이 된다

## components/ui
- 역할: 화면 조각(shadcn/base-ui 래퍼)
- ⚠️ **선택 칸은 `OptionSelect`(`option-select.tsx`) 를 쓴다.** base-ui 의 `Select.Value` 는
  `Select.Root` 에 `items`(값→이름 지도)가 없으면 고른 **값을 그대로** 그린다 —
  `SelectItem` 의 children 은 팝업 안에서만 쓰이기 때문이다. `OptionSelect` 는 `items` 와
  `SelectItem` 을 **같은 배열**에서 만들어 둘이 어긋날 수 없게 한다
- 원시 래퍼 `Select`(`select.tsx`)는 `items` 를 **타입으로 강제**한다. 빠뜨리면 화면에서만
  드러나고 타입은 멀쩡했던 버그라, 컴파일에서 잡히게 해 두었다
- 주요 파일: `option-select.tsx`(+ 회귀 테스트), `select.tsx`
- `owner-scope-tabs.tsx` — '내가 만든 것 / 다른 선생님이 만든 것' 탭(문제지 조합·학교 프린트 시험지 목록). 패널은 탭마다 `TabsContent` 로 두고 목록은 고른 탭에만 그린다
- 모양(2026-11-12 연한 민트 잡지 테마): 알약 단추(주 단추 잉크, `accent` 짙은 청록), 흰 종이 입력칸·카드(가는 줄, 그림자 없음), 밑줄 탭, 위 잉크 줄 대화창, 상태 꼬리표(`ok`·`warn`·`danger`·`info`)
- **꼬리표(`badge.tsx`, 2026-11-13)**: 1px 테두리 알약 · 굵은 11px · 숫자·영문은 Jost(한글은 Pretendard — `font-tag` 토큰). 주 꼬리표(default)는 잉크, 그 밖은 갈래(`outline`·`secondary`·`muted`·`ok`·`warn`·`danger`·`info`). ⚠️ 쓰는 곳에서 색·크기를 덮을 수 없다 — `Badge` 가 className 에서 배치(`ml-*`·`align-*`·`max-w-*` 등, `badgeLayoutClass`)만 남기고 나머지는 버린다. `render`·`style` 은 받지 않는다. 길이가 정해지지 않은 글은 `wrap` 갈래(줄바꿈 — 말줄임 금지)

## 화면 테마 층 (styles/theme, components/magazine — 2026-11-12)
- 역할: 화면만 연한 민트 '종이 잡지' 로 그린다. 종이에 찍히는 모양은 예전 그대로 둔다
- 토큰: `globals.css` 의 `:root`(민트 책상 `--background`, 순백 종이 `--card`·`--popover`, 강조 `--primary` #0f766e, `--ink`·`--accent-soft`)와 `@theme { --color-gray-* }`(Tailwind 회색 계조를 민트 기운 잉크 계조로)
- 인쇄 가드: `styles/theme/print-guard.css` — 종이(`.a4-sheet`·`.a4-measure`) 안과 `@media print` 의 문서 뿌리에서 옛 토큰·회색을 되살린다(테스트가 옛 값과 대조)
- 화면 전용 덮기: `styles/theme/screen.css`(`@media screen` 만)
- 글꼴: `app/layout.tsx` 의 next/font(Jost · 고운바탕) → `font-label`·`font-display`. 기본·인쇄 글꼴(`--font-sans`)은 그대로
- 잡지 부품(`components/magazine`): `PageTitle`(화면 제목), `Masthead`(대시보드 머리띠), `SectionLabel`(구역 제목), `StatGrid`(숫자 격자)
- 의존: components/ui · lib/utils 만(기능 모듈을 import 하지 않는다)

- **트리 조각(`components/tree`, 2026-11-14)**: `TreeRow`(트리 한 줄 — 작은 화살표 · 이름 · 오른쪽 건수 숫자, 고른 줄은 연한 민트)·`TreeFrame`(트리 한 칸의 머리글·해제·스크롤 상자 — 테두리 상자 없음)·`TreeSearch`(이름 찾기 칸, 스크롤 상자 위에 붙는다)·`SIDE_PAPER_CLASS`(왼쪽 패널 종이 — 위 잉크 줄 + 흰 바탕). 기출 공유 사이트 문제 찾기 트리와 같은 결이다. `FacetTree`(문제 은행 네 트리·작품 전문 트리)와 `CategoryTree`(단어·시험·개념지·단원 고르기)가 같은 `TreeRow` 를 쓴다. 건수는 트리 노드의 `count` 칸이고 이름(`label`)에 붙이지 않는다 — 줄의 `aria-label` 은 `facetNodeText`(`이름 (n)`), 찾기는 `filterFacetTree`(`lib/problem-bank/facet-tree.ts`)
- **목록 조각(2026-11-14)**: `PaperList`(흰 종이 한 장 + 점선 줄 — 상자 안의 상자 금지)·`ItemNo`(`01` 줄 번호)·`TileHead`(`( SHEET )  #01` 꼭지 머리). 목록형(학교 프린트·문제지·작품 전문·개념·세트 한 장)은 PaperList, 카드형(개념지·단어 시험지·세트 카드·대시보드 빠른 실행)은 위아래 잉크 줄 꼭지다. 단추는 늘 보이게 두고(마우스를 올려야 보이는 단추 금지 — 태블릿), 좁은 화면에서는 아래 줄로 내린다
## (걷음) 책 만들기 — 2026-12-16 · 0.9.111
- 화면(`/books/*`)·`lib/book`·`components/book`·`useBook*` 훅·`styles/book*.css` 를 모두 걷었다. DB 는 sql/142(문제지 고치기 함수에서 책 갈래 빼기)·
  sql/143(`exam.books`·`exam.book_chapters` 지우기)이고 옛 sql/76~78 은 `sql/archive/` 로 옮겼다(다시 돌리지 않는다)
- 남긴 것: 인쇄 엔진 확장(lib/print/paginate.ts) `breakBefore`(장 시작·오른쪽 면)·`padPagesTo`(4의 배수 빈 쪽)·`PagePlan.blank`·
  `blockPagesOf`(블록마다 놓인 쪽, `onLayout` 의 `blockPages`) — 옵션이 없으면 배치가 그대로다. `lib/print/booklet.ts`(중철)는 책 만들기와 따로다

## lib/problem-paper
- 역할: 문제지 조합 규칙(지문 묶음 연속성)과 인쇄 블록 조립
- 의존: lib/print(splitHtmlBlocks), lib/shuffle
- 주요 파일: compose.ts, dnd.ts, blocks.ts, passage-blocks.ts(지문 묶음 블록), box-parts.ts,
  edit-items.ts·canvas-display.ts·paper-edit.ts·paper-validate.ts(고치기 — 저장된 항목↔캔버스↔RPC 인자, 카드 표시 모델, 두 RPC 호출, 저장 전 검사),
  part-cuts.ts·part-measure.ts·part-split-plan.ts·question-units.ts·split-target.ts(긴 문단·문항을 자리에 맞춰 쪼개기), answers.ts, bulk-add.ts,
  html-trim.ts, settings.ts, shuffle-groups.ts, cover.ts, cover-image.ts, cover-queries.ts, print-layout-pref.ts,
  trim-works.ts(복합 지문에서 묻지 않는 작품 구역 빼기), print-label.ts(인쇄 단추 글자), booklet-advice.ts(중철 뒷표지 안내 판단),
  cover-text.ts·cover-scale.ts·cover-copy.ts·cover-fonts.ts(디자인 표지의 글 나누기·크기 계산 도구·고정 문구·글꼴),
  cover-fit.ts·cover-fit-spines.ts·cover-fit-soft.ts·cover-fit-zine.ts(디자인마다 글이 들어갈 자리와 크기 결정)
- **표지**(2026-10-04): 곁표 `exam.problem_paper_covers`(sql/61, 문제지 1:1, 행이 없으면 표지 없음).
  간단 표지(제목·부제·이름 칸)와 그림 표지(올린 그림을 JPEG 로 다시 인코딩해 `papers/{id}/cover-{token}.jpg`)
  둘이다. `usePaperCover` 가 읽고 쓰고 `PaperCoverDialog` 가 고르며 `PaperCoverPage` 가 그린다.
  문제지·교사용·답지 셋에 같은 표지가 붙고 제목 꼬리만 다르다(`coverTitleFor`).
  문제지 본문 표는 RPC 로만 쓰므로 칸을 더하지 않고 곁표에 둔다(고치기가 생긴 뒤에도 표지는 학원 공유 곁표 그대로다)
- **표지 디자인**(2026-10-13 · 2026-10-25): 간단 표지 안에서 일곱 디자인을 고른다(`layout`, sql/70 · CHECK 정본 sql/75 —
  2026-10-25 에 F 라인드로잉 `zine` 이 더해졌다). 그리는 쪽은 `components/problem-paper/covers/`(디자인마다 컴포넌트 하나 +
  `COVER_LAYOUT_COMPONENTS` 등록부), CSS 는 `styles/paper-covers/`(globals.css 에서 @import), 글꼴은 jsdelivr @fontsource.
  창의 `CoverLayoutPicker` 는 실제 표지를 줄여 보여 준다. 디자인 표지는 글꼴을 받기 전에 인쇄 단추를 잠근다
  (`useCoverFontsReady`, fail-open). 디자인 표지의 '선생님' 줄은 표지 행의 `teacher`, 비면 문제지를 만든 선생님
  (`usePaperLoad` 가 `public.profiles` 에서 읽는다 — `coverTeacherName`)
- **뒷표지**(2026-10-25): 같은 표지 행의 `back_kind`(none · design · image)·`back_image_path`(sql/75). 디자인 뒷표지는
  간단 표지 디자인의 짝(`BackCover`, back.css)이다. 표지 자리 조립은 `renderCoverSlots`(앞·뒤 둘)이고 `A4Document` 의
  `backCoverPage` 가 본문 뒤 한 장을 그린다(쪽 번호에 세지 않는다, 문서의 마지막 낱장 표시 `a4-sheet--last` 가 뒷표지로
  옮겨 간다). 중철은 `bookletSheets(n, { frontCover, backCover })` 가 뒷표지를 책의 맨 뒤 자리(1장 앞면 왼쪽)에 두고 빈 면을 그 앞에
  두되, 빈 면이 생기면 첫 하나는 앞표지 바로 뒤에 둔다(2026-11-07). 앞·뒤 표지 그림은 `useCoverImages` 가 함께 서명·확인해 하나라도 안 왔거나 깨졌으면 인쇄를 막는다
- **묻는 작품만 인쇄**(2026-10-12): 문제지 보기 화면의 선택(localStorage, 기본 켜짐). 스냅샷의 지문 `works`·문항
  `work_titles`(sql/68)로 묻지 않는 (가)(나) 최상위 상자를 뺀다. 확실하지 않으면(옛 스냅샷·범위 표시·상자 없음) 지문 전체
- **인쇄 방식**(2026-10-04): 낱장 / 중철 제본(A3 가로 양면). 화면 선택이고 localStorage 에
  기억한다(`print-layout-pref.ts`, 저장 설정 아님). 번호 어긋남 안내를 확인하기 전에는 중철로
  그리지 않는다 — 그 안내가 인쇄물에 찍혀 면이 한 면씩 밀리기 때문이다. 중철의 양면 넘김 방향(짧은 쪽·긴 쪽,
  2026-11-10)도 같은 곳에 기억하고 `usePaperPrintPrefs` → 페이지 → 두 문서 → `A4Document`(`bookletDuplex`) → `BookletStack` 으로
  내려간다. 긴 쪽이면 뒷면에 `booklet-side--turned` 를 붙여 인쇄 CSS 가 180° 돌린다
- **중철 뒷표지 안내**(2026-11-07): 두 문서(`ProblemPaperView`·`ProblemAnswerKeyView`)가 `onLayout` 으로 본문 쪽 수를 알리고,
  `usePaperBodyPages` 가 그 수를 판(학생용·교사용·답지)과 함께 든다. `adviseDropBackCover` 가 참이면 `PaperBackCoverAdvice` 띠가
  '뒷표지 없애기'(`coverWithoutBack` 로 저장)를 먼저 권한다. 학생용·교사용 문서는 판마다 `key` 로 새로 마운트해 알림이 반드시 온다
- 배점은 인쇄하지 않는다(2026-09-08). `PaperSettings.showScore` 키는 RPC 화이트리스트
  호환용으로만 남아 있고 렌더러는 보지 않는다
- 출처는 **기본으로 찍는다**(2026-09-19). `DEFAULT_PAPER_SETTINGS.showSource` 가 true 이고
  툴바 체크박스는 **'출처 숨기기'** 라 뜻이 뒤집혀 있다 — 뒤집는 곳은 `PaperToolbar` 하나뿐이고
  저장 키·렌더러·RPC 화이트리스트는 계속 `showSource`(표시) 다. `normalizePaperSettings` 는
  저장된 불리언을 그대로 존중한다(출처 없이 만든 옛 문제지를 기본값으로 덮지 않는다).
  **RPC 화이트리스트의 기본값도 같다**(sql/34 — `jsonb_typeof` 로 **불리언일 때만** 그 값을 쓰고
  나머지는 표시. 검증은 `sql/verify_problem_paper_settings.sql`).
  화면 기본과 서버 기본이 갈리면 키를 빠뜨린 직접 호출이 화면과 반대로 저장된다
- 인쇄물 **머리글에는 출처를 모아 찍지 않는다**(문제지·교사용·답지 셋 다). `source_labels` 는
  계속 저장하지만 쓰는 곳은 문제지 **목록 화면**뿐이다
- 인쇄물은 **셋**이다(2026-09-21): 문제지 / 교사용(문항 밑에 정답·해설) / 답지(빠른 정답 격자
  다음에 해설). OMR 답안지는 쓰지 않아 뺐다. 문제지와 교사용은 `ProblemPaperView` 한 컴포넌트가
  `showAnswers` 로 가른다 — 두 벌로 두면 선생님 종이와 학생 종이의 문항 모양이 갈라진다
- 교사용의 **긴 해설(평문 400자 초과)은 문단 단위 블록으로 갈라** 흘려 보낸다. 문항 블록에
  담으면 한 쪽을 넘기는 순간 인쇄 엔진이 문항까지 통째로 축소한다(답 줄은 짧아서 그대로 둔다)
- **답지는 늘 2단**(2026-12-02, `ANSWER_KEY_COLUMNS` — 문제지 답지). 해설은 길이와 상관없이
  문단마다 블록으로 흐른다. 문단 가르기는 교사용과 같은 `explanationParts`(explanation-parts.ts) 한 곳이다 —
  최상위에 날글자·꾸밈 태그가 끼면 갈지 않는다(갈면 글자가 사라지거나 줄이 바뀐다)
  해설 표가 한 단보다 넓으면 그린 뒤 실제 폭을 재 `zoom` 으로 줄인다(`FitTablesHtml` + `fit-wide-tables.ts`) — 낱장은
  인쇄 엔진 측정용 사본(`.a4-measure`)이 구한 배율을 그대로 쓴다
- 정답 표기(`③`·'미입력')와 해설 고르기는 `answers.ts` 한 곳이다 — 교사용·빠른 정답·답지
  해설 셋이 같은 함수를 쓴다
- 문항마다 **출처를 그 위에** 작은 글씨로 찍는다(`.pb-q__source`, `sourceLabel`). 학기까지
  싣는다(sql/35, 옛 스냅샷에는 없어 옵셔널)
- **여러 문항 담기**: `bulk-add.ts`(상한·문구) + `usePaperBulkAdd`(선택·폴더 조회) +
  `PaperPickBar`. 상한 200 은 RPC 와 같은 값이고, 넘치면 **일부만 담지 않고 막는다**
- **비율로 담기**: `type-mix.ts`(계산·뽑기, 순수) + `type-mix-queries.ts`(가벼운 풀 ≤1,000행 →
  뽑힌 id 로 되읽기) + `usePaperTypeMix` + `TypeMixDialog`/`TypeMixForm`. 잠금과 조건 세대는
  `usePaperBulkAdd` 의 것을 **나눠 쓴다**(셋이 같은 캔버스를 채운다)
- **빼기 조건**: `paper-exclusions.ts`(임베드 반조인·`answer` 조건) + `PaperExcludeBar` +
  `PaperExcludePickerDialog`. 조합 화면에만 있고 `exclude_papers`·`answered_only`(기본 켬)를 `bulk.patch` 로 바꾼다.
  폴더 조건과 달리 '이 지문 전체 담기' 와 상세 창 형제까지 따라간다. 함수 경로는 `p_exclude_papers`(sql/97)
- **문항 갈래 필터**(`question_kind`)는 아카이브와 조합 화면이 함께 쓰는 필터 줄에 있다 —
  그것만으로 폴더 담기·골라 담기가 유형을 따른다
- **학교급 필터**(`school_level`, `school-level.ts`)도 같은
  필터 줄에 있다. `toProblemQuery` 가 학년들로 펴고, 학교·학년 칸을 그 학교급으로 좁힌다
  (`SourceFacets.schoolsByLevel`)

### 인쇄

기존 A4 엔진(`A4Document`)을 그대로 쓴다. 문서 종류를 늘리는 일은 **블록 배열을 만들어
넘기는 컴포넌트 하나**를 쓰는 것이 전부다. 타이포그래피 스코프는 `.pb-sheet`
(개념지의 `.eb-sheet-table` 과 같은 역할, `src/styles/problem-paper.css`).

⚠️ 지문은 **문단 단위 블록**으로 쪼갠다. 통째로 한 블록에 넣으면 한 쪽을 넘는 순간
`transform: scale()` 로 깨알같이 줄어든다. 문항은 처음엔 한 블록이고 자리가 모자라면 단위 사이에서 갈린다.
최상위 **구역 상자**(`blockquote[data-box]`)도 자식 단위로 터뜨린다(`box-parts.ts`, 2026-09-27) —
조각마다 `box` 표시를 싣고 렌더러가 React 로 상자 틀을 두르며, 말머리·윗선은 첫 조각·아랫선은
마지막 조각에만 간다(`.pb-box-part--first/--last`).
문단 하나가 남은 자리에 안 들어가면 `usePaperSplit` 이 그 문단을 더 쪼갠다(2026-11-06) — 시는 행 경계,
산문은 문장 끝에서만, 양쪽에 두 줄 이상 남긴다. 문항은 〈보기〉 조각·선지 사이에서 갈려 다음 단으로 이어지고
번호·출처는 첫 조각에만 찍는다. 표·목록·상자 안 상자·그림 문항은 쪼개지 않는다.

## 배포 감시 (lib/build-watch, hooks/useBuildWatch)
- 역할: 열어 둔 탭이 옛 배포본의 코드로 계속 도는 것을 끊는다. 들어올 때 · 탭으로 돌아올 때 · 보고 있는 동안 10분마다 `/api/version` 과 자기 빌드(`lib/build-id`)를 견준다
- 의존: `lib/work-in-progress`(새로 고치면 사라질 것이 있는가, `useWorkInProgress` 로 화면이 켠다), `sonner`
- 주요 파일: `src/lib/build-watch.ts`(판단 `decideBuildAction`·허용 목록 `AUTO_RELOAD_PATHS`), `src/hooks/useBuildWatch.ts`(`AppShell` 이 부른다), `src/app/api/version/route.ts`

## lib/mini-mock (미니 모의고사 — 2026-12-15)
- 역할: 교육청 고1 학평에서 회차마다 지문을 뽑아 중1~중3 판을 조립하고, 선생님 확인으로 확정한다. 뽑기·확정은 전부 DB 함수(sql/138, service_role)이고 앱은 라우트(`/api/mini-mock`)로 부른다. 확정 함수가 같은 트랜잭션에서 학원 시스템의 `public.register_mini_mock_exam`(그쪽 mig645 · 같은 내용 재전송만 받게 잠그는 mig646 — sql/138 머리 가드가 둘 다 요구한다)을 불러 회차·정답표·영역을 등록한다 — HTTP 브릿지가 없다(두 앱이 같은 DB)
- 의존: `ProblemPaperView`(미리보기·확정 문제지 모두 수능형), `useLookFonts`·`useSignedImageUrls`, `authFetch`, 학원 시스템 아침 브리핑(3주 앞 회차를 `mini_mock_generate`, 5일 전 미확인이면 `mini_mock_confirm(NULL)`)
- 주요 파일: `src/lib/mini-mock/editions.ts`(자리·학년판 — SQL 거울), `preview.ts`(미리보기 읽기·학년판 문항), `request.ts`·`errors.ts`(라우트 본문·거절), `next-round.ts`, `src/hooks/useMiniMockSets.ts`, `src/components/mini-mock/`, `src/app/(main)/problems/mini-mock/page.tsx`

## lib/daily-test (데일리 테스트 — 2026-12-29 · 0.9.123, 문학·문법 0.9.126, 어휘 01~04 0.9.128)
- 역할: 자체교재의 주차별(어휘)·회차별(문학·문법, 책의 `unit`) 테스트지·정답 PDF 를 책마다 한 화면에 늘어놓는다. 책 목록은 코드(`catalog.ts`)이고 파일은 비공개 버킷 `exam-problem-bank` 의 `daily-tests/{slug}/r{rev}/` 아래에 있다(표 없음). 파일은 저장소 밖 도구로 올린다
- 보기·인쇄(0.9.125): 고른 PDF 를 `usePdfPrintPages` 가 쪽마다 300dpi PNG(`lib/pdf/pdfPrintImage.ts`)로 그려 같은 화면에 펼치고, 그 그림을 그대로 A4 로 찍는다(`styles/daily-test-print.css`)
- 의존: `lib/pdf`(pdf.js), `signProblemFile`(고를 때 서명), `SignedFileButton`(새 탭에서 열기), 사이드바 `nav-items.ts`(종류마다 접히는 묶음 `NavBranch` 하나, 0.9.137 — `series.ts` 의 `dailyTestSeriesGroups` 로 만든다. 펼칠 묶음은 `resolveOpenBranch` 가 하나만 고른다)
- 주요 파일: `src/lib/daily-test/catalog.ts`·`series.ts`·`paths.ts`·`pick.ts`, `src/components/daily-test/DailyTestBookScreen.tsx`·`DailyTestViewer.tsx`, `src/app/(main)/daily-tests/[book]/page.tsx`

## lib/auto-ingest (문제은행 자동 적재 — 사진 전사, 2026-12-23 · 0.9.117)
- 역할: 관리자센터 내신 분석에 올린 시험지 사진으로 기출 **초안**을 만들고(크론), 올린 선생님이 확인 화면에서 고쳐 넣는다.
  확인 전에는 은행에 아무것도 안 쓴다. 표·함수는 `exam.auto_ingest_*`(sql/145, service_role 전용) — 정본은 sql/145, 앱 거울은 `draft-schema.ts`
- 흐름: 관리자센터 분석 저장 → `auto_ingest_enqueue`(그쪽 mig669) → 크론 `/api/cron/auto-ingest`(매분, `AUTO_INGEST_ENABLED`, 한 번에 하나) →
  `pipeline`(머리글 대조·전사(지피티, 묶음 동시 3)·교정(클로드)·정답 규칙·합치기·검사) → `auto_ingest_finish_draft`('확인대기') + 관리자센터 웍스 알림 →
  확인 화면 `/problems/auto-ingest/[jobId]`(고친 것만 PATCH, 판 번호 `draft_rev` 로 겹침 막기) → 넣기 `confirm`(**먼저** `auto_ingest_commit` 으로
  은행 표에 커밋(사진 정리 7일 미룸, `assets_pending`) → 그다음 쪽 사진·그림을 은행 버킷에 올림 — 못 올리면 크론이 다시 집어
  올리고(`auto_ingest_claim_assets`, 다섯 번까지) 끝나면 `auto_ingest_assets_done` 이 정리 미루기를 되돌리고 묶음을 푼다) →
  기출 시험지 목록에 '사진 전사' 꼬리표(`ocr_meta.auto_ingest`). 분석을 지우면 확인 전 작업은 같은 트랜잭션에서 '취소'(트리거)
- 의존: lib/ai/server(호출만 — 작업은 `AI_TASKS` 에 넣지 않는다), lib/problem-ocr(parse·merge 등), sharp(사진 줄이기·이름 가리기·그림 자르기),
  supabase-admin, require-session, 관리자센터(사용량 창구·알림), 화면은 문제 은행 읽기 전용 그리개(`PassageBodyView`·`ProblemBodyView`)
- 주요 파일:
  - 계약·모양: `types.ts`·`draft-schema.ts`·`json-guards.ts`·`job-row.ts`·`rpc.ts`·`jobs.ts`
  - 크론·파이프라인: `cron.ts`·`cron-deps.ts`·`runs.ts`·`usage.ts`·`pipeline*.ts`·`transcribe.ts`·`proof.ts`·`answers.ts`·`assemble.ts`·`checks.ts`·`draft*.ts`·`photos.ts`·`image-fit.ts`·`photo-marks.ts`·`figures.ts`
  - 확인 라우트(서버): `route-access.ts`(세션 + 주인·원장 판정, 오류 JSON) · `job-photos.ts`(쪽 사진 한 장씩 · 그림 쿼리) · `bank-assets.ts`(은행 버킷 올리기·되돌리기) · `confirm.ts`(올리기 → 확정 → 결과 모름 다시 읽기)
  - 읽기 견주기(0.9.119): `loose-text.ts`(표기 차이를 걷은 글) · `loose-diff.ts`(다른 토막) · `reading-diffs.ts`(두 읽기를 함께 보이는 경고) · `unread.ts`(못 읽은 자리표·막는 경고) · `problem-numbers.ts` · `photo-labels.ts` · `quiet-notes.ts`(겹치는 메모 줄이기)
  - 확인 화면(브라우저에서도 가져오는 순수 파일): `body-text.ts`·`content-edits.ts`(본문·선지·번호·지문·빼기) · `draft-edits.ts`(고친 것 적용 — 라우트와 같은 함수) · `review-view.ts`(코드 → 상태·화면 글, 목록·작업 모양) · `review-edits.ts`(고친 것 묶기·넣기 잠금 까닭) · `review-render.ts`(초안 → 그리개 모양·그림 열쇠) · `review-client.ts`(authFetch 래퍼 — index 에서 내보내지 않는다)
  - 라우트: `src/app/api/auto-ingest/{mine, [jobId], [jobId]/pages/[n], [jobId]/figure, [jobId]/confirm, [jobId]/discard}/route.ts`, `src/app/api/cron/auto-ingest/route.ts`
  - 화면: `src/app/(main)/problems/auto-ingest/{page.tsx, [jobId]/page.tsx}`, `src/components/auto-ingest/`, 훅 `useAutoIngestList`·`useAutoIngestReview`·`useAuthedImages`(Bearer 사진 → blob, 동시 3)·`useCommitField`
  - `/problems/sources` 띠(`AutoIngestPendingBanner`) · 사이드바는 '기출 시험지' 의 `extraPrefixes`
