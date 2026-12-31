# 도메인 용어 정의

## 카테고리 (Category)
- 정의: 단어를 분류하는 계층 구조 (중등/고등 > 학년 > 출판사 > 학기 > 대단원 > 소단원). 고등 선택과목 교과서는 학년 폴더가 '선택과목'(학년 `''`)이고 학기 층 없이 출판사 > 대단원
- 코드에서의 사용: `Category` 타입, `categories` 테이블
- 관련 파일: `src/types/index.ts`, `sql/01_schema.sql`

## 단어 (Word)
- 정의: 학생이 학습할 개별 어휘 항목 (단어 + 뜻)
- 코드에서의 사용: `Word` 타입, `words` 테이블
- 관련 파일: `src/types/index.ts`, `sql/01_schema.sql`

## 시험지 (Exam)
- 정의: 카테고리에서 선택한 단어로 생성된 주관식 시험 문서
- 코드에서의 사용: `Exam` 타입, `exams` 테이블
- 관련 파일: `src/types/index.ts`, `sql/01_schema.sql`

## 시험지 단어 (ExamWord)
- 정의: 시험지 생성 시점의 단어 스냅샷 (원본 수정과 무관하게 보존)
- 코드에서의 사용: `ExamWord` 타입, `exam_words` 테이블
- 관련 파일: `src/types/index.ts`, `sql/01_schema.sql`

## 합격선 (Pass Percentage)
- 정의: 시험 통과에 필요한 최소 정답률 (기본값 80%). **미만이면 재시험** — 학원의 모든 시험에 적용된다
- 어디에 있나: 단어 시험지 `exams.pass_percentage`, **개념지 `concept_sheets.pass_percentage`**(sql/25)
- 코드에서의 사용: `pass_percentage`, `pass_count`, `DEFAULT_PASS_PERCENTAGE`, `passCountOf`
- 관련 파일: `src/lib/constants.ts`, `src/lib/pass-count.ts`, `src/app/(main)/exam/create/page.tsx`,
  `src/components/exam-builder/PassPercentageField.tsx`
- ⚠️ 합격 개수 계산식(CEIL)은 **네 곳이 1:1 미러**다: `create_exam_with_words` RPC ·
  `pass-count.ts` · ara-system migration 477 · ara-system `scripts/backfill-araexam-grades.js`

## 재시험 (Retake)
- 정의: 합격선 미만인 학생이 한 번 더 보는 시험. 단어시험은 **같은 단어를 다시 섞은 시험지**를
  새로 만들고(시험 기록 화면의 '재시험' 버튼), 개념시험은 **같은 개념지를 합격할 때까지** 다시 본다
- 코드에서의 사용: `exams.parent_exam_id` + `retake_number`(이 앱의 시험지), `handleRetest`
- 관련 파일: `src/hooks/useExamHistory.ts`, `src/components/exam/ExamHistoryCard.tsx`,
  `sql/10_migration_lock_exam_words.sql`(차수·셔플·제목 접미사를 서버가 결정)
- ⚠️ **학원 관리 시스템에서는 재시험이 회차가 아니다**(그쪽 mig477) — 재시험지는 원본 회차에 붙고
  (`exam_retake_papers`), 학생별 차수는 `exam_results.attempt_no` 로 표현된다. 원본이 미등록이면
  동기화가 409 로 거절한다

## 외부지문 및 프린트 (External Level)
- 정의: 교과서 외 학교별 특이 지문/프린트물의 단어를 관리하는 별도 카테고리. 계층은 `학교 > 년도 > 학년 > 프린트/작품명`
- 코드에서의 사용: `EXTERNAL_LEVEL` 상수, `CategoryLevel` 타입, `buildExternalTree`
- 관련 파일: `src/lib/constants.ts`, `src/types/index.ts`, `src/lib/category-tree.ts`, `src/components/words/CategoryForm.tsx`
- ⚠️ **카테고리 관리(`/categories`)에 외부지문 탭은 없다**(2026-09-14). 학교는 관리자시스템이 원본이고, 프린트는 `학교 프린트 시험지` 업로드가 `ensureSchoolMaterial` 로 자동 등록한다 — 앱에 프린트 이름을 고치거나 지우는 화면은 없다(이름 변경 전파는 DB 트리거 `exam.sync_school_material_name` 뿐)

## 학기 — 교과서 학기 ↔ 시험 학기 (semester)
- 정의: 이 저장소의 `semester` 칸은 **두 가지 뜻**이다. 섞으면 한쪽 화면이 조용히 빈다
  - **교과서 학기** — 교과서 권이 어느 학기 것인가. `major_chapters`·`categories`·`concept_sheets`·`reference_texts.units[].semester`. 값은 `'1학기'`·`'2학기'`·**`''` = 학기 구분 없음**(2026-10-11). 고등 선택과목(문학·화법과 언어·독서와 작문)은 한 권을 학교마다 1학기에도 2학기에도 쓰므로 `''` 로 둔다. 공통국어·중등 국어는 학기별 권이다
  - **시험 학기** — 그 시험을 **본** 학기. `problem_sources`·`print_bundles`·ara-system `school_exam_scopes`. 학기 구분 없는 교과서로 2학기에 본 시험이면 출처 학기는 `'2학기'` 다
- 코드에서의 사용: 교과서 학기 선택지·변환은 `src/lib/semester.ts`(`semesterOptionsFor` — 고등만 `'학기 구분 없음'`, `toStoredSemester` — 표시값 → `''`). `getMajorChapters` 는 `undefined` 가 '전체', `''` 는 '학기 구분 없음만' 이다. 트리(`category-tree.ts`·`reference-texts/unit-browse-tree.ts`)는 `''` 교과서의 대단원을 학기 폴더 없이 교과서 바로 아래 둔다. 검수 화면의 단원 칸(`fetchUnitTree`)은 학기로 거르지 않는다 — 가진 학기가 시험 학기이기 때문이다
- 관련 파일: `src/lib/semester.ts`, `src/lib/category-tree.ts`, `src/lib/problem-bank/unit-master.ts`, `sql/63_major_chapters_semesterless.sql`

## 학년 — 교과서 학년 ↔ 시험 학년 (grade)
- 정의: `grade` 칸도 학기처럼 **두 가지 뜻**이다
  - **교과서 학년** — 교과서가 어느 학년 것인가. `major_chapters`·`categories`·`concept_sheets`·`reference_texts.units[].grade`. 값은 `'중1'`~`'고3'`·**`''` = 학년 구분 없음, 화면 이름 '선택과목'**(2026-10-11). 고등 선택과목(문학·화법과 언어·독서와 작문)은 고2 에서도 고3 에서도 배우므로 `''` 로 둔다
  - **시험 학년** — 그 시험을 **본** 학년. `problem_sources.grade`·ara-system `school_exam_scopes.grade`. 선택과목 교과서로 고3 이 본 시험이면 출처 학년은 `'고3'` 이다
  - 외부지문의 학년 `''` 은 '미지정'(모름)이라 또 다른 뜻이다(아래 항목)
- 코드에서의 사용: 선택지·변환은 `src/lib/textbook-grade.ts`(`gradeOptionsFor` — 고등만 '선택과목', `toStoredGrade`, 트리 이름 `textbookGradeLabel` — 고등의 `''` 만 '선택과목'). `getMajorChapters` 는 `undefined` 가 '전체', `''` 는 '선택과목만'. 시험 학년으로 교과서를 찾는 곳(검수 단원 칸 `fetchUnitTree`, 참고자료 단원 신호)은 **그 학년 또는 `''`** 를 함께 본다. 관리자시스템 교과서 이름도 '선택과목' 이고 `curriculumToc.textbookFitsGrade` 가 같은 학교급 모든 학년 칸에 보여 준다
- 관련 파일: `src/lib/textbook-grade.ts`, `src/lib/category-tree.ts`, `src/lib/problem-bank/unit-master.ts`, `sql/64_major_chapters_gradeless.sql`

## 년도 / 학년 (외부지문의 year · grade)
- 정의: 프린트/작품명이 어느 **학년도**의 어느 **학년** 것인지. 같은 이름의 프린트를 해마다 따로 둘 수 있게 하는 구분자다. 중등/고등 교과 카테고리는 `year` 를 쓰지 않는다(학기가 그 역할)
- 코드에서의 사용: `school_materials.year/grade`, `categories.year/grade`, `concept_sheets.year/grade`. 값은 TEXT(`'2026'`, `'중2'`)이고 **빈 문자열 `''` 이 "미지정"** 이다. UI 표시값 `'미지정'` ↔ 저장값 `''` 변환은 `toStoredValue`/`toOptionValue` 한 곳에서만 한다
- 관련 파일: `src/lib/external-category.ts`, `src/lib/kst-year.ts`, `sql/15_migration_external_year_grade.sql`

## 학교 프린트 시험지 (print sheet)
- 정의: 아이들이 학교에서 받아 온 **프린트를 스캔해 만든 개념지**. 시험지 자체는 `concept_sheets` 행이고 `print_bundle_id` 가 채워져 있다는 점만 다르다 — 편집·빈칸 변환·인쇄·합격 기준·성적 연동이 전부 개념지와 같다
- ⚠️ **개념지 목록(`/exam/builder`)에는 보이지 않는다.** `print_bundle_id IS NULL` 인 행만 그 목록에 나오고, 프린트 시험지는 `/print-sheets` 에서만 보인다(한 학기에 수십 장이라 섞이면 개념지가 묻힌다)
- ⚠️ '프린트' 라는 말이 이 저장소에 **셋** 있다: ① 카테고리 레벨 `외부지문 및 프린트`(단어·개념지의 학교별 분류), ② 기출 출처 유형 `프린트`(기출 문제 은행), ③ 이 기능. 이 기능은 ①의 카테고리를 **그대로 쓴다**(학교 > 년도 > 학년 > 프린트명)
- 묶음마다 **단어 등록**을 켤 수 있다 — 아래 '프린트 단어 등록' 참조
- 스캔 없이 **직접 입력**해서도 만든다 — 아래 '직접 입력 시험지' 참조
- 목록은 **내가 올린 것 / 다른 선생님이 올린 것** 탭으로 갈린다 — 아래 '만든 사람 탭' 참조
- 코드에서의 사용: `concept_sheets.print_bundle_id`, `createSheetForBundle`, `bundleSheetCategory`
- 관련 파일: `src/lib/print-scan/save.ts`, `src/lib/print-scan/bundle-plan.ts`, `src/app/(main)/print-sheets/`, `sql/26_print_scans.sql`

## 프린트 단어 등록 (register_words · words_meta)
- 정의: 학교 프린트에 **'단어 — 뜻' 으로 인쇄된 어휘**를 그 프린트의 카테고리(학교 > 년도 > 학년 > 프린트명)에 단어로 등록하는 기능. 묶음마다 켜고 끄며 기본은 꺼짐(`print_bundles.register_words`)
- ⚠️ **뜻이 적힌 단어만 등록한다.** 뜻이 없는 단어는 AI 가 사전 뜻을 지어내지 않고 이름만 경고로 알린다 — 지어내면 학생이 외울 답이 선생님이 나눠 준 프린트와 달라진다
- ⚠️ 단어가 들어갈 카테고리는 시험지와 **같은 자연키**여야 한다: `bundleWordsCategory` 가 `bundleSheetCategory` 를 변환해 만든다(따로 적으면 언젠가 한쪽만 고쳐져 시험지와 단어가 다른 폴더로 갈라진다)
- 등록 영수증은 `print_bundles.words_meta`. ⚠️ `ocr_meta` 와 **따로 둔다** — '다시 읽기' 가 `ocr_meta` 를 통째로 덮어쓰는데 단어 등록은 목록 버튼으로 따로 돌 수 있어 수명이 다르다
- ⚠️ 영수증 안에서도 **누적값과 마지막 시도를 가른다**: `wordCount`(올려 둔 단어 수, 줄지 않음)가 칩·단어 관리 링크·삭제 안내의 단일 출처(`registeredWordCount`)이고, `status`/`registered`/`skipped`/`noMeaning`/`unverified` 는 **마지막 시도**의 결과다. 다시 등록하면 전부 중복이라 `registered` 가 0 이고, 다시 등록하다 실패하면 그 시도의 숫자가 전부 0 인데 단어는 DB 에 그대로 있다
- ⚠️ **뜻도 본문과 대조한다.** 단어만 본문에 있으면 모델이 사전 풀이를 붙여 와도 통과하므로, 공백을 접은 본문에 그 뜻이 글자 그대로 있어야 등록한다(아니면 `unverified` 로 돌려주고 알린다)
- 읽기가 끝난 뒤 자동으로 돌고, 목록의 **'단어 등록'** 버튼으로 나중에 따로 돌릴 수도 있다(업로드 때 안 켠 프린트·옛 프린트를 되살리는 유일한 길). 다시 등록해도 `ON CONFLICT DO NOTHING` 이라 멱등이다
- 기능 플래그는 `print_ocr` 을 **재사용한다**(새 `AiFeature` 는 다섯 곳을 함께 고쳐야 한다)
- 코드에서의 사용: `registerBundleWords`, `runPrintWords`, `parsePrintWords`, `wordsChip`, `usePrintWordsRegister`
- 관련 파일: `src/lib/print-words/`, `src/hooks/usePrintWordsRegister.ts`, `sql/28_print_bundle_words.sql`

## 스캔 정보 (ScanMeta)
- 정의: 스캔 한 건이 공통으로 지니는 값 — **학교급 → 학교 → 학년 → 학년도 → 학기 → 중간·기말**. PDF 를 고르는 자리에서 **한 번만** 묻고, 저장할 때 그 스캔의 묶음마다 복사한다
- 묻는 차례가 곧 좁혀 가는 차례다(기출 업로드의 `SourceMetaForm` 과 같은 규약): 학교급을 골라야 학교 목록(중등 15 / 고등 5)과 학년(중1~3 / 고1~3)을 그 급으로 좁힌다. 학교급을 바꾸면 **학교·학년을 비운다**(학년도·학기·시험은 급과 무관해 남긴다)
- ⚠️ **학교급은 저장하지 않는다** — 선택지를 좁히는 데만 쓰고 `grade`('중2')의 접두사로 되찾는다(`levelFromGrade`). 아래 '학교급' 항목과 같은 규약
- ⚠️ 값은 **표시값**이다('미지정' 이 섞일 수 있다). `''` 로 바꾸는 일은 저장 직전 `toBundleInsert` 에서 `toStoredValue` 로 한 번만 한다
- ⚠️ DB 는 여전히 **묶음 단위**다(`print_bundles.school_id`·`year`·`grade`·`semester`·`exam_type`). 읽는 쪽(카테고리 트리·rename 트리거·목록 줄)이 전부 묶음 행을 보기 때문이다 — 스캔 표에 두면 그 모두가 조인을 하나 더 타야 한다
- 제목은 학교를 고르면 `2026 상현중 중2 1학기 중간` 으로 **자동으로 채워지고**, 직접 치면 멈추고, 비우면 다시 따라간다(`titleAuto` — 기출 폼의 `suggestTitle` 과 같은 규약). 학교를 고르기 전에는 **빈 제목**이다(학교 없는 `2026` 이 이름으로 박히면 그대로 남는다)
- 코드에서의 사용: `ScanMetaValues`, `ScanMetaState`, `applyScanMetaPatch`, `suggestScanTitle`, `schoolsForLevel`, `validateScanMeta`, `ScanMetaForm`
- 관련 파일: `src/lib/print-scan/scan-meta.ts`, `src/components/print-scan/ScanMetaForm.tsx`, `sql/29_print_bundle_exam_meta.sql`

## 프린트 이름 규칙 (composePrintName)
- 정의: 저장되는 프린트 이름은 **스캔 제목 + 프린트별 이름**이다 — `2026 상현중 중2 1학기 중간` + `봄봄 학습지`. 합치는 자리는 `composePrintName` **한 곳**이고 `normalizeCategoryName` 을 거친다
- 프린트별 이름은 **비워도 된다**(프린트가 한 장뿐인 스캔). 그때는 스캔 제목이 곧 프린트 이름이다
- ⚠️ 한 스캔 안에서 합친 이름이 **겹치면 막는다**(`validateBundles`). 겹치면 `school_materials` 의 `UNIQUE(name, school_id, year, grade)` 에 막혀 두 프린트가 카테고리 트리에서 한 자리를 쓰고 시험지 제목까지 같아진다
- 이 이름 하나가 `print_bundles.name` → `concept_sheets.unit`(= 시험지 제목이자 카테고리) → `school_materials.name`(트리 잎) → 단어 카테고리 `chapter` 로 그대로 흐른다. 그래서 **시험지 제목도 이 이름 그대로**다(`generateConceptTitle` 을 쓰면 학교·년도가 두 번 나온다)
- 코드에서의 사용: `composePrintName`, `validateBundles`, `toBundleInsert`, `createSheetForBundle`
- 관련 파일: `src/lib/print-scan/scan-meta.ts`, `src/lib/print-scan/bundle-plan.ts`, `src/lib/print-scan/save.ts`

## 프린트 스캔 (PrintScan)
- 정의: 선생님이 올린 **스캔 PDF 한 건**. 한 파일에 여러 아이의 여러 프린트가 섞여 있는 것이 보통이라 묶음으로 나눠 읽는다
- 원본 PDF 를 Storage 에 남긴다 — **'다시 읽기' 가 이 파일에 달려 있다**(파일 없이 다시 읽을 방법이 없다)
- 코드에서의 사용: `PrintScan`, `printScanPdfPath(scanId)`, `print-scans/{id}/original.pdf`
- 관련 파일: `src/types/print-scan.ts`, `src/lib/print-scan/storage-paths.ts`, `src/lib/print-scan/run-scan.ts`

## 프린트 묶음 (PrintBundle)
- 정의: 스캔 안의 **프린트 한 장** = 시험지 한 장. 원본 쪽 집합(`pages`) + 분류(학교·년도·학년·학기·시험) + 프린트명 + 손글씨·단어 등록 여부를 들고 있다. OCR 은 묶음 단위로 돈다
- 분류는 **스캔에서 복사된다**(위 '스캔 정보' 참조) — 화면은 스캔마다 한 번만 묻는다. 학기·시험은 `sql/29` 로 생겼고 `''` 가 미지정이다
- ⚠️ 그 `semester` 를 `bundleSheetCategory` 에 **넣지 않는다** — 외부지문 계층은 `학교 > 년도 > 학년 > 프린트` 라 학기가 자연키에 없다. 넣으면 이미 만든 시험지가 트리에서 다른 자리로 옮겨가고 ara-system 성적 시리즈 이름도 갈라진다
- 상태: `대기 → 읽는중 → 읽기완료 | 실패`. ⚠️ 어떤 길로 실패해도 **'읽는중' 으로 남기지 않는다**(영영 돌고 있는 것처럼 보인다). 취소로 시작조차 못 한 묶음은 '실패' 가 아니라 **'대기'** 다
- ⚠️ `page_paths` 는 `pages` 와 **같은 순서**다. 못 올린 쪽은 빈 문자열로 자리를 남긴다 — 압축하면 쪽 번호와 어긋나 엉뚱한 쪽 이미지가 옆에 붙는다
- 어디서 왔는지(`source`, sql/56): `scan`(스캔을 읽음, 기본) · `typed`(직접 입력 — 원본 쪽이 없다)
- 코드에서의 사용: `PrintBundle`, `PrintBundleStatus`, `PrintBundleSource`, `runBundle`, `bundleBatches`, `register_words`
- 관련 파일: `src/lib/print-scan/run.ts`, `src/lib/print-scan/bundles.ts`, `sql/26_print_scans.sql`

## 직접 입력 시험지 (typed print sheet)
- 정의: 스캔을 읽지 않고 선생님이 편집기에 **직접 쳐서** 만든 학교 프린트 시험지(2026-09-30). 개념지를 만드는 것과 같다
- 저장 모양은 스캔과 같다 — **파일 없는 스캔 한 건**(`file_path ''`, `page_count 0`) + **쪽 없는 묶음 한 장**(`source 'typed'`, `pages '{}'`, 처음부터 `읽기완료`) + 빈 시험지. 스캔 단위 목록·지우기·카테고리 트리·편집 화면을 그대로 쓰려고
- 이름·저장값은 스캔 길과 **같은 함수**다(`composePrintName`·`toStoredValue`) — 따로 이으면 같은 프린트가 두 폴더로 갈라진다
- 원본 쪽·읽기·**단어 등록·문답 시험지가 없다**(둘 다 읽어 둔 원문 `ocr_html` 을 쓴다). 목록 줄은 상태 대신 '직접 입력' 칩을 달고, 시험지가 없으면 '읽기' 대신 '시험지 만들기' 를 낸다
- 코드에서의 사용: `isTypedBundle`, `toTypedBundleInsert`, `createTypedPrintSheet`, `/print-sheets/new`
- 관련 파일: `src/lib/print-scan/typed.ts`, `src/lib/print-scan/typed-create.ts`, `src/app/(main)/print-sheets/new/page.tsx`, `sql/56_print_bundle_typed_source.sql`

## 만든 사람 탭 (OwnerScope)
- 정의: 목록을 **내가 만든 것 / 다른 선생님이 만든 것** 으로 가르는 탭. 문제지 조합 목록과 학교 프린트 시험지 목록이 쓴다. 들어올 때마다 내 것부터 연다(기억하지 않는다)
- 가르는 기준은 행의 `user_id` 하나다(트리거가 `auth.uid()` 로 채우고 잠근다). 프린트는 **스캔**의 `user_id` 로 가른다 — 시험지 행은 '시험지 만들기' 를 누른 사람 것이 된다
- ⚠️ **권한이 아니다.** 읽기는 학원 공유라 다른 선생님 것도 연다. 권한은 DB 정책이 따로 정한다 — 프린트는 학원 공유, 문제지는 고치기(sql/103)·지우기(sql/104)가 만든 선생님 + 원장뿐이다(2026-11-13). 다른 선생님 탭에는 만든 사람 이름을 `public.profiles` 에서 읽어 붙인다(못 읽으면 말없이 생략)
- 코드에서의 사용: `OwnerScope`, `applyOwnerScope`, `OwnerScopeTabs`, `fetchCreatorNames`, `useCreatorNames`
- 관련 파일: `src/lib/owner-scope.ts`, `src/components/ui/owner-scope-tabs.tsx`, `src/lib/creator-names.ts`

## 손글씨 포함 (include_handwriting)
- 정의: 아이가 **손으로 적은 답·필기까지** 옮길지 여부. 묶음마다 고르고 기본은 꺼짐(인쇄된 활자만)
- 꺼짐: 손글씨는 무시하고 손으로 채운 빈칸도 `(   )` 로 남긴다. 켜짐: 손글씨를 `<em>` 으로 감싸 인쇄된 글과 구분한다(채점 표시 ○×✓ 는 양쪽 다 옮기지 않는다)
- 코드에서의 사용: `PrintBundle.include_handwriting`, `buildPrintOcrPrompt` 의 손글씨 블록
- 관련 파일: `src/lib/print-scan/prompt.ts`

## 문답 시험지 (print QA)
- 정의: 학교 프린트에 **이미 적혀 있는** 물음과 답을 문항으로 갈라 둔 것(`print_bundles.qa_items`). 광희중처럼 선생님이 `N. 물음 … 답: 정답` 꼴로 만든 프린트가 대상이다
- 같은 묶음의 **빈칸 시험지**(개념지)와 **다른 것**이다 — 둘은 같은 원문(`ocr_html`)에서 나오고 서로를 덮지 않는다. 화면도 다르다(`/print-sheets/[id]` vs `/print-sheets/[id]/qa`)
- 인쇄물 셋: **문제지**(답 없이 답 쓰는 줄) · **교사용**(문제 밑에 답) · **답지**(번호와 답, 근거 포함)
- ⚠️ 번호는 **프린트에 인쇄된 번호를 그대로** 찍는다(`numberPrintQaItems`). 새로 1번부터 매기지 않는다 — 선생님도 학생도 원본과 나란히 놓고 본다. 대신 문항을 빼면 번호가 빈다(감수한 값)
- ⚠️ 물음·답이 원문에 글자 그대로 없으면: **물음은 남기고 '원문과 달라요' 로 짚고**, **답은 비운다.** 문항이 통째로 사라지는 쪽이 더 나쁘고, 지어낸 답이 '인쇄된 답' 으로 들어가면 검증 없이 교사용에 찍힌다
- ⚠️ `ocr_html` 이 다시 읽혀 바뀌면 **지우지 않고 알린다**(`qa_meta.sourceHash` ↔ `isQaStale`) — 손으로 고친 답과 모범답안이 거기 들어 있다
- 코드에서의 사용: `PrintQaItem`, `qa_items`, `qa_meta`, `runPrintQaSplit`, `numberPrintQaItems`, `usePrintQa`
- 관련 파일: `src/lib/print-qa/`, `src/components/print-qa/`, `sql/31_print_bundle_qa.sql`

## 답 출처 (answerSource)
- 정의: 그 문항의 답이 **어디서 왔는가**. `printed`(프린트에 인쇄돼 있던 답) · `handwritten`(학생 손글씨) · `ai`(AI 모범답안) · `teacher`(선생님이 직접 씀) · `none`(아직 없음)
- 왜 가르나: 믿을 만한 정도가 전혀 다르다. 모범답안 **기본 대상은 `none`·`handwritten`** 이고, `ai` 답은 교사용·답지에 **출처와 근거를 함께** 찍어 선생님이 확인하게 한다
- 손글씨 판정은 `include_handwriting` 을 켜고 읽은 묶음의 **`<em>` 자리**로만 한다(`handwriting.ts`) — 모델에게 묻지 않는다. 끄고 읽었으면 손글씨는 아예 안 옮겨져 `none` 이 된다
- 손으로 고친 답은 `teacher` 가 되고 **근거를 함께 버린다**(`editAnswer`) — 답이 바뀌었는데 옛 근거가 남으면 거짓 근거가 된다
- 코드에서의 사용: `PrintQaAnswerSource`, `defaultAnswerTargets`, `answerTag`
- 관련 파일: `src/lib/print-qa/{items,print-format,handwriting}.ts`

## 모범답안 (model answer)
- 정의: 답이 비어 있거나 학생 필기뿐인 문항에 AI 가 **개념지·작품 전문·기출 지문·다른 프린트**를 근거로 지어 주는 답
- 참고자료는 `lib/quiz-references` 가 찾는다 — 신호는 **프린트 이름의 작품 부분 → 프린트에 인쇄된 작품명**(`qa_meta.work`) 순이고, 학교·학년·학년도가 함께 쓰인다. ⚠️ **자기 시험지는 후보에서 뺀다**(`excludeSheetId`)
- ⚠️ **근거를 못 찾아도 답은 버리지 않는다**(O,X·단답형과 다른 대접). 서술형은 자료를 종합해 쓰는 것이 보통이라 버리면 빈 문항만 남는다 — 대신 `evidenceSource: null` 로 두고 화면·교사용에 **'근거 없음'** 을 반드시 찍는다
- 근거를 찾는 차례는 **프린트 본문 → 참고자료** 다. 양쪽에 있으면 프린트로 적는다(선생님이 손에 든 것이 그 프린트다)
- 코드에서의 사용: `runPrintQaAnswers`, `parsePrintQaAnswers`, `applyGeneratedAnswers`, `qa_meta.references`
- 관련 파일: `src/lib/print-qa/{prompt-answers,parse-answers,run-answers}.ts`

## 마킹 모드 (marking mode)
- 정의: 개념지 편집기·미리보기에서 **본문을 드래그하면 마크(빈칸 후보)가 붙고, 마크를 누르면 떨어지는** 상태. 꺼져 있으면 두 화면 어디서도 포인터로 마크가 바뀌지 않는다 — 기존 개념지는 미리보기로 바로 열리므로 인쇄하려다 단어를 누른 것만으로 문서가 바뀌면 안 된다
- 편집기와 미리보기가 **한 값**을 나눠 쓴다. 화면을 오가도 되돌리지 않는다
- 미리보기에서는 개념지 탭에만 단추가 있고, 꺼져 있으면 마크를 `concept` 모드(클릭할 수 없는 하이라이트)로 그린다. '전체 출력' 탭은 늘 비대화형이다
- 사이드바의 해제·전체 해제·AI 추천 빈칸은 단추를 눌러 하는 일이라 이 모드와 무관하다
- 코드에서의 사용: `markingMode`, `toggleMarkingMode`, `MarkingModeToggle`, `ExamSheetRenderer.interactive`, `resolveTransformMode`
- 관련 파일: `src/hooks/useConceptSheetEditor.ts`, `src/components/exam-builder/{MarkingModeToggle,ExamEditor,ExamPreview,ExamSheetRenderer}.tsx`, `src/lib/exam-transform.ts`

## AI 추천 빈칸 (concept pick)
- 정의: 개념지 본문에서 빈칸으로 낼 용어를 AI 가 골라 **곧바로 마킹**하는 기능. 붙인 낱말을 칩으로 보여 주고 개별·전체 되돌리기가 있다. 개념지와 프린트 시험지 **양쪽**에서 쓴다(같은 편집기)
- ⚠️ 추천은 **띄어쓰기 없는 한 어절**이어야 한다. `extractMarks` 가 마킹 구간을 공백으로 쪼개 세므로, 구절을 고르면 빈칸이 여러 개가 되고 마킹 수(= 문항 수 = 합격 기준의 분모)가 부풀어 학원 성적까지 어긋난다
- ⚠️ 본문에 **글자 그대로** 있는 말만 쓴다. `addMarkByText` 는 한 텍스트 노드 안에서만 찾으므로 서식으로 쪼개진 구절은 못 붙이고, 그 개수를 사람에게 알린다
- **양은 개수가 아니라 밀도로 정한다**(2026-09-15 갱신). 선생님이 손으로 마킹한 개념지 120장(빈칸 8,100개)을 세어 나온 값 — 본문 1,000자당 52개 — 을 `CONCEPT_PICK_DENSITY_PER_100`(100자당 5개)로 프롬프트에 싣는다. 실측표는 [concept-pick-criteria.md](concept-pick-criteria.md) 에 있다. ⚠️ '장당 10개 안팎' 같은 절대 개수로 되돌리지 말 것 — 그 규칙으로 뚫은 프린트는 1,000자당 9~14개로 **선생님 기준의 1/5** 이었다
- **본문을 묶음으로 나눠 차례로 묻는다**(2026-09-15). `CONCEPT_PICK_CHUNK_CHARS`(1,000자)씩 줄 경계로 나누고(`chunkPlainText`) 묶음마다 한 번씩 AI 를 부른 뒤 **받는 즉시 마킹한다**. 취소하면 거기까지는 남는다. `CONCEPT_PICK_MAX_COUNT`(60)는 이제 **묶음 하나의 상한**이다
- 다시 누르면 '이미고른용어' 를 뺀 나머지에서 아직 외울 만한 것만 더 고르며, **빈 배열은 정상 응답**이다 — `conceptPickEmptyNotice` 가 셋을 가른다 — '더 추천할 용어가 없어요'(안내) / '고른 용어를 본문에 붙이지 못했어요'(서식으로 쪼개진 낱말) / '마킹할 용어를 찾지 못했어요'(검증에서 전부 걸러짐)
- **표·해설에서 고르고 작품 원문은 건드리지 않는다**(2026-09-15). 평문에 표는 `| 칸 | 칸 |`, 제목은 `#`, 목록은 `-` 로 남겨 모델이 원문과 해설을 가릴 수 있게 한다. 자리 규칙도 실측에서 나왔다 — 손 마킹의 **97.9% 가 표 안**이고 그중 대부분이 **라벨 칸이 아니라 오른쪽 내용 칸**이다. 학교 프린트 시험지는 표가 아니라 `N. 물음 … 답: 정답` 꼴이라 **'답:' 뒤 문장에만** 뚫는다(발문에 구멍이 나면 문제가 사라진다)
- **근거 한 줄(`reason`)은 받지 않는다**(2026-09-15). 한 묶음에 수십 개가 오는데 하나하나에 문장을 붙이면 출력 토큰이 곱절이 되어 기다리는 시간만 늘고, 사이드바에서는 아무도 읽지 않았다
- **자리 힌트(context)**: 추천마다 그 말이 있던 본문 구절을 함께 받는다. 같은 시어가 원문과 풀이표에 다 있을 때 **어디에 빈칸을 뚫을지** 정하는 재료다(`findMarkTarget`). 쓸 수 없는 힌트는 비우되 **추천은 버리지 않는다**
- 코드에서의 사용: `runConceptPick`, `chunkPlainText`, `parseConceptPicks`, `conceptPickEmptyNotice`, `findMarkTarget`, `useConceptPick`, `AiPickSection`
- 관련 파일: `src/lib/concept-pick/`, `src/hooks/useConceptPick.ts`, `src/components/exam-builder/AiPickSection.tsx`, `docs/concept-pick-criteria.md`

## 쪽 방향 판정 (page orientation)
- 정의: 스캔한 쪽이 바로 서 있는지 AI 에게 **먼저 묻고**, 뒤집혔으면 돌려서 읽는 단계. 학교 프린트 스캔에만 있다
- 작은 이미지(긴 변 900px)로 방향만 묻는다 — 글자를 읽을 필요가 없어 본문 읽기보다 훨씬 싸다
- ⚠️ **fail-open**: 판정이 실패하면 '돌리지 않음' 으로 두고 그냥 읽는다. 이 단계가 읽기를 막으면 안 된다
- ⚠️ `hasText` 는 빈 뒷면과 '글이 있는데 못 읽은 쪽' 을 가른다. 프롬프트가 "읽을 내용이 없는 쪽도 html 을 빈 문자열로" 라고 시키므로 **빈 본문만으로는 오류를 알 수 없다**
- 코드에서의 사용: `probePageOrientation`, `PageOrientation`, `PageRotation`
- 관련 파일: `src/lib/page-orientation/`, `src/lib/pdf/pdfRenderer.ts`

## 미지정 (UNSPECIFIED_OPTION)
- 정의: 년도·학년이 정해지지 않은 상태. Select 에는 `'미지정'` 으로 보이고 DB 에는 `''` 로 저장된다. base-ui Select 가 빈 문자열 value 를 다루기 까다로워 센티널을 쓴다
- 코드에서의 사용: `UNSPECIFIED_OPTION`, `toStoredValue`, `toOptionValue`
- 관련 파일: `src/lib/external-category.ts`

## 카테고리 레벨 (CategoryLevel)
- 정의: 최상위 분류 ('중등' | '고등' | '외부지문 및 프린트')
- 코드에서의 사용: `CategoryLevel` 타입
- 관련 파일: `src/types/index.ts`

## 내신 시험범위 (Naesin Scope)
- 정의: ara-system 수업 > 내신 관리가 (학교×학년×학년도×학기×중간/기말) 단위로 저장한 시험범위·교과서·단원 체크·시험 기간. 이 앱은 읽기 전용으로 연동해 시험지 생성 시 해당 범위의 단어 카테고리를 자동 선택한다
- 코드에서의 사용: `ScopeSlotRow`, `fetchScopeSlot`, `matchScopeToCategories`, `publicDb()` (public 스키마 읽기 전용 — 쓰기 금지)
- 관련 파일: `src/lib/naesin-scope/`, `src/lib/supabase-public.ts`, `src/components/exam/NaesinScopeLoader.tsx`

## 기출 출처 (ProblemSource)
- 정의: 올라간 기출 시험지 한 건. 학교 내신·모의고사·문제집·프린트 네 종류
- ⚠️ **앱에는 올리는 화면이 없다**(2026-09-30). 원장님이 적재 스크립트(`~/.claude/tools/ingest-exam.js`)로 올리고, 선생님은 '기출 시험지' 의 목록으로 보기(옛 '올라간 기출')에서 찾아 시험지 화면에서 고친다. 검수 절차(검수 마치기·문항별 검수 표시·'검수한 것만')도 걷었다 — `status`·`problems.status`·`verified_*` 컬럼은 남아 있지만 화면이 쓰지 않는다
- 코드에서의 사용: `ProblemSource`, `problem_sources` 표, `source_type`
- 관련 파일: src/types/problem-bank.ts, src/lib/problem-bank/source-form.ts, sql/17_problem_bank.sql

## 기출 시험지 (exam sheets)
- 정의: 문제 은행 메뉴 **'기출 시험지'** — 2026-11-22 '기출 세트' 와 '올라간 기출' 을 한 메뉴로 합쳤다. 화면 위 링크 탭 두 개: **[세트로 보기]**(`/problems/sets`, 아래 '기출 세트') · **[목록으로 보기]**(`/problems/sources`, 아래 '올라간 기출'). 주소는 둘 그대로이고, 탭은 반대편 화면의 맨 주소로 간다(지금 화면 탭은 링크가 아니다)
- 보기 → 고치기: 세트 한 장의 학교 줄 '고치기', 읽기 전용 시험 보기 머리 '원본 대조로 고치기'. 고치기 화면에서 읽기 전용 보기로 가는 링크는 두지 않는다(끝나지 않은 쓰기와 겹친다)
- 코드에서의 사용: `ExamSheetTabs`, `EXAM_SHEET_TABS`, `sourceEditHref`
- 관련 파일: `src/components/problem-sets/ExamSheetTabs.tsx`, `src/lib/problem-bank/exam-sheet-tabs.ts`, `src/components/layout/nav-items.ts`

## 올라간 기출 (source list)
- 정의: '기출 시험지' 의 **목록으로 보기** — 올라간 기출 시험지 목록(`/problems/sources`, 옛 메뉴 이름 '올라간 기출'·'출처·검수'). 표 한 줄이 시험지 한 건이고, 위 필터 줄의 드롭다운(유형·학교급·학교·학년도·학년·학기·시험·교과서)과 제목 검색으로 좁힌다. 제목을 누르면 원본과 나란히 보며 고치는 시험지 화면으로 간다
- ⚠️ 칸 규칙은 **아카이브 필터와 한 벌이다**(`buildSourceAxes` 가 `buildFilterAxes` 를 불러 출처 칸만 고른다). 조회 조건도 `applySourceAxes` 한 곳이 아카이브(`source.` 임베드)와 이 목록(표 자체)에 건다 — 같은 조건이 두 화면에서 다른 개수를 내면 안 된다
- 문항이 0개인 시험지는 '문항 없음' 으로 짚는다 — 적재가 덜 끝난 것이다
- 코드에서의 사용: `SourceListFilters`, `toSourceListQuery`, `fetchSources`, `useSourceList`, `SourceTable`, `SourceFilterBar`
- 관련 파일: `src/lib/problem-bank/source-list-filters.ts`, `src/lib/problem-bank/source-list.ts`, `src/app/(main)/problems/sources/page.tsx`

## 기출 세트 (exam set)
- 정의: **학교만 다른 같은 시험의 묶음.** 내신기출은 학년도·학년·학기·시험·교과서가 같은 시험들(예: 2026 고2 1학기 기말 · 문학 비상 — 82곳), 모의고사는 학년도·학년·회차·주관이 같은 과목들(예: 2027 고3 9월 모평 · 평가원 — 공통 · 언어와 매체 · 화법과 작문). 기출 공유 사이트(exam-share)의 '세트' 와 같은 뜻이다(2026-11-13 원장님 요청). 평가문제집·문제집·프린트는 세트가 아니다
- 화면: 문제 은행 › 기출 시험지 › **세트로 보기**(`/problems/sets`, 옛 메뉴 이름 '기출 세트') — 카드 격자 → 세트 한 장(`/problems/sets/view?type=…`, 학교 줄 — 줄은 보기, '고치기' 단추는 원본 대조 고치기) → **읽기 전용 시험 보기**(`/problems/sets/exam/[id]`, 문항·지문 / 원본 / 답지 탭, 머리에 '원본 대조로 고치기'). 고치기는 목록으로 보기의 시험지 화면(`/problems/sources/[id]`)이 맡는다
- ⚠️ 평가원 회차(수능·모평 등)는 학년이 빈 출처와 '고3' 출처를 **한 세트**로 합친다(기출 트리와 같은 규칙, `isKiceRound`)
- ⚠️ 카드의 'N곳' 은 **학교 수**이고 시험 건수(`exam_count`)와 다를 수 있다 — 같은 학교가 한 세트에 두 건(과목 둘) 든 세트가 있다
- ⚠️ 교과서가 빈 내신 세트(2015 개정 등)는 '문제 아카이브에서 모아 보기' 링크가 없다 — 아카이브의 교과서 칸은 '미지정만' 을 못 거른다. 같은 회차에 주관이 다른 모의고사 출처가 섞인 세트도 없다(아카이브에 주관 칸이 없다)
- 코드에서의 사용: `SourceSet`·`SourceSetKey`, `exam.source_sets()`(sql/107), `sourceSetKey`(JSON 배열 열쇠)
- 관련 파일: src/lib/problem-bank/source-sets.ts, source-sets-payload.ts, source-set-link.ts, source-set-filters.ts, source-set-queries.ts, exam-view-order.ts, src/components/problem-sets/, src/app/(main)/problems/sets/, sql/107_problem_source_sets.sql

## 지문 (Passage)
- 정의: 여러 문항이 함께 쓰는 글. "[1~3] 다음 글을 읽고 물음에 답하시오" 의 그 글
- 코드에서의 사용: `Passage`, `passages` 표, 문항의 `passage_id`
- 관련 파일: src/lib/problem-ocr/merge.ts, src/lib/problem-paper/blocks.ts

## 작품 (PassageWork)
- 정의: 지문에 실린 글 **한 편** — `{label, title, author}`. `(가) 진달래꽃 – 김소월 / (나) 엄마 걱정 – 기형도` 처럼 한 지문에 여러 편이 실리므로 **지문의 작품은 목록**(`passages.works`)이고, 문항이 묻는 작품도 목록(`problems.work_titles`)이다(sql/33)
- `label` 은 시험지의 구분 표시를 **괄호 없이** 담는다('가'·'나'). 본문 HTML 의 `<blockquote data-box="가">` 와 같은 표기이고, 인쇄·화면에서 괄호를 다시 붙인다
- ⚠️ **빈 목록의 뜻이 다르다**: 지문의 `works` 가 비면 '제목을 얻지 못한 글' 이고, 문항의 `work_titles` 가 비면 **'이 지문 전체'** 여서 트리거가 지문의 작품으로 채운다. 그래서 저장된 문항의 목록은 늘 명시적이다
- ⚠️ **비면 비문학이지만, 비문학이라고 늘 비지는 않는다.** OCR 규칙이 '비문학은 인쇄된 제목이 있을 때만 적는다' 라서 『거울 뉴런』·『정전기가 겨울로 간 까닭은』 같은 글도 목록에 든다 — 갈래를 가리려면 [작품 갈래](#작품-갈래-workkind)를 볼 것
- ⚠️ **〈보기〉·〈자료〉 상자 안에만 실린 글은 작품이 아니다.** 그 상자는 문항이 견주려고 딸고 온 참고 자료지 이 시험지가 묻는 작품이 아니다 — 넣으면 작품 트리에 문항 한두 건짜리 잎이 서고, 지은이·갈래를 긁어올 지문이 없어 '영역 미지정 › 지은이 미입력' 으로 떨어진다. `merge.ts` 의 대조는 딸린 지문이 있을 때만 도므로(`passage_id IS NULL` 이면 견줄 지문이 없다) **막는 것은 OCR 프롬프트 규칙 하나뿐**이다(`WORK_RULES`)
- 표기 정규화는 `normalizePassageWorks`·`splitWorkTitles` ↔ DB `exam.normalize_works`·`exam.split_work_titles` **1:1 거울**이다. 한쪽만 바꾸면 앱이 보낸 값과 트리거가 저장한 값이 갈라진다
- 관련 파일: src/lib/problem-bank/work-title.ts, src/components/problem-review/PassageWorksEditor.tsx, src/components/problem-review/ProblemWorksField.tsx, sql/33_problem_bank_multi_works.sql

## 작품명 (work title)
- 정의: 작품 한 편의 제목. 아카이브 왼쪽 '작품' 탭의 축이고, 문항 조회는 `work_titles` 배열 포함(`contains`)으로 건다 — `(가)(나)` 를 함께 묻는 문항이 **두 작품 어느 쪽으로 훑어도** 나온다 ('그 작품만' 을 켜면 배열 같음(`eq`)이라 그 작품 하나만 묻는 문항만 — [그 작품만 · 그 문법만](#그-작품만--그-문법만-solo-filter))
- 지은이는 **지문의 작품에만** 있다 — 작품 트리가 `갈래 › 지은이 › 작품` 이라 문항의 지은이는 제목으로 되찾는다(`work-counts.ts` 의 `collectWorkAuthors`). 갈래도 같은 방식으로 지문에서 되찾는다
- 표기 정규화는 `normalizeWorkTitle` ↔ DB `exam.normalize_work_title` **1:1 거울**이다 — 감싸는 기호(「」『』〈〉"")만 양끝에서 벗긴다. 한쪽만 바꾸면 같은 작품이 두 폴더로 갈라진다
- 지문 → 문항 전파는 **DB 트리거**가 한다(sql/33 `passages_sync_work_titles`). 사람이 문항에 좁혀 적은 작품명은 **자리로 이름만** 따라가고 좁힘 자체는 보존된다
- ⚠️ **새 작품이 붙을 때 따라가는 것은 작품이 두 편 이상이던 지문뿐이다.** 한 편뿐이던 지문에서는 '전체를 묻는다' 와 '그 한 편으로 좁혔다' 가 저장값으로 구별되지 않아, 따라가게 두면 한 편만 묻던 문항이 **말없이 두 편을 묻는 문항이 된다**(없는 사실을 지어내는 쪽이다). 지문을 합칠 때도 같은 까닭으로 묻는 작품이 늘지 않는다 — 새 작품은 검수 화면에서 체크로 붙인다
- OCR 은 작품마다 **어디서 얻었는지**(`title_source`: `printed`/`inferred`)를 낸다. `inferred` 면 파서가 '본문으로 알아봤어요((나) 엄마 걱정)' 경고를 만들어 검수 화면에 그 편을 짚어 준다
- ⚠️ 문항이 낸 작품은 **딸린 지문의 작품과 대조**해 없는 이름을 버린다(`parse.ts`). 안 그러면 모델이 지어낸 이름이 트리에 잎으로 남고, 트리거가 '사람이 좁혀 적은 값' 으로 보아 영영 보존한다
- 코드에서의 사용: `Passage.works`, `Problem.work_titles`, `normalizeWorkTitle`, `buildWorkTree`, `tallyWorkCounts`
- 관련 파일: src/lib/problem-bank/work-title.ts, src/lib/problem-bank/work-tree.ts, src/lib/problem-bank/work-counts.ts, sql/33_problem_bank_multi_works.sql

## 작품명 열쇠·대장·동의어 (work title key / canon / alias)
- 정의: 같은 작품이 표기만 달라 두 잎으로 서지 않게 하는 세 층. **열쇠**(`workTitleKey` ↔ `exam.work_title_key`)는 띄어쓰기·한자 괄호를 지우고 옛 글자(아래아·사이ㅅ·홀로 선 ㅣ·방점)와 끝 문장부호를 접은 비교용 문자열이다. **대장**(`exam.work_title_canon`)은 열쇠마다 사람이 읽을 **대표 표기** 하나를 든다. **동의어**(`exam.work_title_alias`)는 글자가 다른 같은 작품(두꺼비↔두터비)의 열쇠를 대표에게 잇는다
- 저장은 늘 대표 표기다 — 트리거(`aa_works_c_canon_*`)가 어느 길로 들어와도 바꿔 넣는다. 처음 보는 열쇠는 들어온 표기가 대표가 된다
- ⚠️ **열쇠는 표기가 아니다.** 옛 글자를 표기에서 일괄로 바꾸면 `ᄆᆞᄋᆞᆷ` 이 `마암` 이 된다 — 대표 표기는 사람이 정한다(`exam.set_canonical_work_title`)
- 대표 표기 규칙(사용자 결정 2026-09-27): 첫 구절로 부르는 작품(시조)은 **초장 첫 두 음보, 원문 낱말 + 현대 글자**(「동짓달 기나긴 밤을」「두터비 파리를 물고」). **해독자·이본은 따로 선다**(「제망매가(김완진 해독)」, 「열녀춘향수절가」 ↔ 「춘향전」)
- 코드에서의 사용: `workTitleKey`, `foldWorkTitleKey`, `exam.canonical_work_title`, `exam.alias_work_title`
- 관련 파일: src/lib/problem-bank/work-title.ts, sql/46_problem_bank_work_title_canon.sql, sql/47_problem_bank_work_title_alias.sql, sql/50_problem_bank_work_title_fold.sql

## 닮은 작품명 (work title suspects)
- 정의: **지은이 표기가 하나라도 겹치거나 한쪽이 비어 있고**, 열쇠가 ① 앞부분이 같거나(시조 초장을 다른 데서 끊음) ② 한두 글자만 다른(두꺼비↔두터비) 작품 쌍. 열쇠로는 확실히 접을 수 없어 **찾아내기만** 하고 사람이 정한다 — 같은 작품이면 동의어(`exam.alias_work_title`), 다른 작품이면 `exam.work_title_distinct`(`exam.mark_work_titles_distinct`)
- ⚠️ **불변식: `exam.work_title_suspects()` 는 늘 0건이다.** 적재 스크립트가 넣기 전(`work_title_suspects_for`)과 COMMIT 직전에 확인하고, 걸리면 멈춘다. 앱으로 올라온 시험지가 만든 쌍도 다음 적재에서 걸린다
- ⚠️ 자동으로 합치지 않는 까닭: 「배를 매며」·「배를 밀며」(장석남)는 한 지문에 함께 실린 **다른 시**다. 「사미인곡」·「속미인곡」도 한 글자 차이다
- 코드에서의 사용: `exam.work_titles_look_alike`, `exam.work_title_suspects`, `exam.work_title_suspects_for`
- 관련 파일: sql/51_problem_bank_work_title_suspects.sql, sql/52_problem_bank_work_title_helpers.sql, sql/53_problem_bank_work_title_dedupe.sql, ~/.claude/tools/ingest-exam.js

## 작품 갈래 (WorkKind)
- 정의: 작품이 **문학**인가 **비문학**인가 **문법**인가. 아카이브 왼쪽 '작품' 탭의 1단 폴더이고 `'literary' | 'nonliterary' | 'grammar' | 'unknown'` 넷이다(폴더 차례도 그 순서다)
- ⚠️ **저장하는 값이 아니라 파생값이다.** 그 작품이 실린 **지문의 영역**(`passages.area_path`)에서 정한다 — 대영역이 `'문학'` 이면 문학, [문법 영역](#문법-분류-grammar_paths)이면 문법, 다른 이름이면 비문학, 영역이 없으면 `unknown`('영역 미지정' 폴더)
- ⚠️ **문법은 비문학이 아니다.** 『훈민정음』·『통일 시대의 우리말』은 설명문처럼 생겼지만 묻는 것이 국어 지식이라, 비문학 폴더에 섞이면 독서 지문을 훑을 때 늘 걸리적거린다. 판정은 검수 화면의 문법 칸과 **같은 함수**(`isGrammarArea`)를 쓴다 — 영역 이름을 `work-counts.ts` 에 따로 적으면 두 화면이 서로 다른 글을 문법이라고 부른다
- ⚠️ **지은이 유무로 가리면 안 된다**: 『홍길동전』은 지은이 없이 문학이고 『왜 속도를 고민해야 하는가?』(김용섭)는 지은이 있는 비문학이다
- ⚠️ **문항이 아니라 지문의 영역으로 센다.** 문항의 영역은 *그 물음*의 영역이라, 문학 지문에 딸린 문법 문항은 `화법과 언어 > 언어` 로 태깅된다
- 같은 제목이 여러 갈래에 걸리면 **많은 쪽**, 동률이면 **문학 › 문법 › 비문학** 차례로 고른다(지은이를 '가장 많이 쓰인 이름' 으로 고르는 것과 같은 규약)
- 코드에서의 사용: `WorkKind`, `workKindOfArea`, `collectWorkKinds`, `WorkFacet.kind`
- 관련 파일: src/lib/problem-bank/work-counts.ts, src/lib/problem-bank/work-tree.ts, src/lib/problem-bank/facets.ts

## 작품 트리 정렬 (WorkTreeOrder)
- 정의: 작품 탭을 **지은이순**(`'author'`, 기본)으로 볼지 **작품명순**(`'title'`)으로 볼지. 작품명순은 갈래 아래에 작품을 평면으로 세우고 `제목 — 지은이 (n)` 로 적는다
- ⚠️ **주소(필터)에 싣지 않는다.** 필터는 '무엇을 보는가' 라 링크로 주고받지만 정렬은 '어떻게 보는가' 라 사람마다 다르다 — localStorage 에 브라우저별로 남긴다
- 코드에서의 사용: `WorkTreeOrder`, `isWorkTreeOrder`, `buildWorkTree(facets, order)`, `readWorkTreeOrder`
- 관련 파일: src/lib/problem-bank/work-tree.ts, src/lib/problem-bank/work-tree-pref.ts, src/components/problem-bank/WorkTreePanel.tsx

## 파생 컬럼 (derived work columns)
- 정의: `passages.title`/`author` 와 `problems.work_title`. 작품 목록을 `' · '` 로 이어 만든 값이고 **DB 트리거가 채운다**(sql/33)
- ⚠️ **앱에서 보내지 않는다** — `search_text`(sql/17)·`char_count`(sql/30)와 같은 계약이다. 보내면 목록과 문자열 가운데 어느 쪽이 참인지 알 수 없어진다. `updateProblem`/`updatePassage` 는 저장 뒤 **트리거가 확정한 값을 돌려받아** 화면을 맞춘다
- 왜 지우지 않았나: 인쇄 스냅샷(sql/23)·검색 평문·지문 고르기·참고자료 신호 등 **문자열을 읽는 곳이 스무 군데**다. 파생으로 남기면 그 전부가 그대로 돈다
- 트리거가 **표마다 두 벌**인 까닭: 화면이 목록과 옛 문자열을 한 UPDATE 에 함께 보내면, 한 벌짜리 규칙("문자열이 바뀌었으니 목록을 다시 만든다")이 **방금 더한 작품을 지운다**. `aa_works_a_*`(목록이 SET 에 있으면 목록이 이긴다) → `aa_works_b_*`(문자열만 바뀌었을 때의 back-compat) 순서로 가른다

## 작품 후보 (work candidates)
- ⚠️ **2026-09-30 기출 업로드 화면과 함께 쓰는 곳이 사라졌다.** 아래는 그때의 규약 기록이다. `work-candidates.ts` 의 `printLabelOf` 만 참고자료 찾기가 계속 쓴다
- 정의: 기출 업로드 화면의 **'작품' 칸**에 자동으로 채워지는, 그 학교에 **이미 적혀 있는 작품명들**. 출처는 둘이다 — ① 학교 프린트 시험지의 프린트별 이름(`print_bundles.name` 에서 스캔 제목 접두를 벗긴 나머지), ② 같은 학교 기출 지문의 작품들(`passages.works` 를 **낱개로 펴서** 쓴다 — 이어 붙인 이름을 후보로 주면 모델이 그런 작품이 있는 줄 알고 베껴 적는다)
- ⚠️ **저장하지 않는다.** OCR 프롬프트의 `작품후보` 로만 실려, 모델이 작품을 알아보고 **그 표기 그대로** 적게 한다(표기가 갈리면 작품 트리가 쪼개진다)
- 학년이 다른 줄은 후보에서 **뺀다**(작품은 학년마다 통째로 다르다). 학년도·학기·시험은 줄 세우기에만 쓴다
- 직접 고쳐 적은 값은 힌트가 덮지 않는다(`worksAuto`) — 교과서 자동 채움과 같은 계약이고, **칸을 비우는 것도 직접 고른 값**이다('이 시험지엔 작품 없음'). 자동은 학교·학교급을 바꿀 때 다시 켜진다
- 기출 지문 쪽 후보는 **검수를 마친(`완료`) 출처**의 것만 쓴다 — 아직 확인 안 된 추측이 다음 업로드의 표준 표기가 되면 틀린 이름이 스스로 번진다
- 코드에서의 사용: `WorkCandidate`, `rankWorkCandidates`, `toWorkHints`, `useWorkCandidates`, `SourceFormValues.works`
- 관련 파일: src/lib/problem-bank/work-candidates.ts, src/hooks/useWorkCandidates.ts, src/lib/problem-ocr/prompt-works.ts

## O,X·단답형 (passage quiz)
- 정의: 지문(문학 작품·비문학 글)을 넣으면 AI 가 만들어 주는 **O,X 문항과 단답형 문항**. `/problems/quiz`
- ⚠️ **저장하지 않는다.** DB 표가 없고 새로고침하면 사라진다 — 만들어 고치고 인쇄까지가 한 자리다
  (문항으로 저장하려면 `question_type` CHECK·출처 NOT NULL·인쇄 렌더러 3곳을 함께 고쳐야 한다)
- ⚠️ 근거 구절과 단답형 답이 지문 **또는 참고자료 하나**에 글자 그대로 있는지 기계가 대조한다(`foldStrict`).
  없으면 그 문항을 버리고 몇 개를 왜 뺐는지 화면에 적는다 — 프롬프트와 파서는 한 쌍이라
  한쪽만 느슨하게 하지 말 것
- 개수는 비우면 AI 가 정하고(유형마다 최대 `PASSAGE_QUIZ_MAX_PER_TYPE`), 숫자를 적으면 그만큼, 0 이면 안 낸다
- **만들 유형**(섞어서 · O,X 만 · 단답형만)은 따로 저장하지 않고 개수에서 읽는다(`quizTypeMode`) —
  단추는 개수 칸을 고칠 뿐이다(`applyQuizTypeMode`: O,X 만 = 단답형 0). 칸에 직접 0 을 적어도 같은 뜻이다
- **지문 불러오기**는 두 곳이다 — 작품 전문·개념(원장만 — 기본, 교과서 단원·작품·문법 트리와 작품/개념 칩으로 고른다)
  과 기출 지문. 원장이 아니면 기출 지문만 보인다(2026-12-16, sql/142). 붙여넣기는 그대로다. 작품은 해설을 뺀 원문, 개념은 상자·표 내용까지 평문으로 들어간다
  (`pickedFromReferenceText`). 불러온 전문은 참고자료 후보에서 빠진다(`excludeTextId`)
- 기능 플래그는 `passage_quiz`(마스터는 `AI_OCR_BETA`)
- 코드에서의 사용: `runPassageQuiz`, `parsePassageQuiz`, `usePassageQuiz`, `QuizItem`, `numberQuizItems`,
  `QuizTypeMode`, `PickedPassage`
- 관련 파일: src/lib/passage-quiz/, src/hooks/usePassageQuiz.ts, src/components/passage-quiz/,
  src/app/(main)/problems/quiz/page.tsx, src/lib/problem-bank/passage-search.ts, src/lib/quiz-references/picked.ts

## 참고자료 (quiz reference)
- 정의: 문제 만들기(O,X·단답형)가 지문과 **함께 읽는** 글. 네 곳에서 온다 —
  개념지 · 학교 프린트 시험지 원문 · 기출 지문 · 작품 전문(원장만 — 2026-12-16, sql/142)
- 왜: 시험지에는 작품의 일부만 실린다. 잘린 지문만 보면 화자·정서·표현법처럼 **가르친 내용**을
  물을 수가 없는데, 그 내용은 이미 개념지와 프린트에 적혀 있다
- 고르는 법: **자동으로 붙이고 왜 붙었는지 밝힌다**(`reason`). 사람이 빼거나 더할 수 있고,
  ⚠️ **뺀 자료는 다시 찾기로 되살아나지 않는다**(`dismissedRef`)
- 자동 `QUIZ_REFERENCE_MAX_AUTO`(3)건 · 합쳐 `QUIZ_REFERENCE_MAX_TOTAL`(5)건 ·
  한 건은 `QUIZ_REFERENCE_TEXT_MAX`(15,000자)까지만 보내고 잘리면 화면에 '앞부분만 보냄' 을 띄운다
- ⚠️ **근거의 출처는 파서가 정한다**(`QuizItem.source`) — 모델에게 묻지 않는다. 지문을 먼저 보므로
  양쪽에 다 있는 구절은 지문(`''`)이고, 두 자료에 걸쳐 이어 붙인 근거는 버려진다
- 정답표는 참고자료에서 온 근거에 `[개념지 · 봄봄]` 처럼 자료 이름을 함께 찍는다
- 코드에서의 사용: `QuizReferenceText`, `AttachedReference`, `useQuizReferences`,
  `rankReferenceCandidates`, `fetchReferenceCandidates`
- 관련 파일: src/lib/quiz-references/, src/hooks/useQuizReferences.ts,
  src/components/passage-quiz/QuizReferencesSection.tsx, src/lib/passage-quiz/reference.ts

## 작품 전문 · 개념 (ReferenceText)
- 정의: 개념 관리에 올려 두는 **교과서 단원별 지식 창고**(sql/30·60·79 `exam.reference_texts`). `/reference-texts`, 사이드바 '작품 전문 · 개념'.
  ⚠️ **원장 전용**(2026-12-16 원장님 결정) — 읽기도 원장만(sql/142 RLS, 쓰기는 sql/84). 메뉴·화면·문제 만들기의 전문 탭·후보 모두 원장에게만 보인다.
  한 표에 두 갈래가 든다(`kind`, 2026-10-28): **작품**(제재 원문 전체 — 문제 만들기가 참고자료로 읽는다) ·
  **개념**(단원 핵심 개념·제재 개관 정리 — 표·목록이 든 HTML). ⚠️ **개념지(`concept_sheets`, 빈칸 시험지)와 다른 것**이다
- 본문 형식(`format`): `text` 평문(작품 기본 — 텍스트 노드로 그린다) · `html`(개념 기본 — 문항 정화기 `sanitizeProblemHTML`
  프로필, 저장할 때·그릴 때 정화). 편집 화면의 '표·상자 서식으로 바꾸기' 가 오간다
- 차례(`seq`, 단원 안 순서 0~9999)·태그(`tags`, '핵심 정리'·'제재 개관'·'더 읽어 보기' …, 최대 8).
  단원으로 훑으면 개념 → 차례 → 제목 순이다. '더 읽어 보기' 제재는 소단원을 따로 만들지 않고 태그로 단다
- `source_key` — 헤드리스 적재(`~/.claude/tools/ingest-reference-texts.js`)의 멱등 열쇠. 앱은 보내지 않는다
- 참고자료(문제 만들기) 자동 찾기·직접 고르기는 **작품만** 본다(`kind = '작품'`)
- 올리는 법: 붙여넣기 · `.txt` · **글자가 박힌** PDF. ⚠️ 스캔한 PDF 는 못 읽는다 —
  그때는 학교 프린트 시험지로 올리면 AI 가 읽어 준다(`pdfImportVerdict` 가 그 길을 알려 준다)
- ⚠️ PDF 가져오기는 `readPageText` 를 쓴다(`extractPageText` 아님) — 그쪽의 쪽당 200자 문턱은
  기출 OCR 용이라 시집처럼 쪽이 짧은 글이 통째로 빈다
- `char_count` 는 DB 트리거가 채운다 — 목록이 무거운 본문을 읽지 않고 길이를 보여 주려는 값이다
- 분류(sql/60, 2026-10-03): **교과서 단원 여럿**(`units`) · **문법**(`grammar_paths`) · **판본 메모**(`note`).
  작품은 제목·지은이 칸 그 자체이고 '문제 은행에서 작품 고르기' 로 기출과 같은 표기를 채운다.
  ⚠️ **학교 축은 없다**(원장님 결정)
- 판본 메모: 같은 작품이 교과서마다 본문이 조금 다르면 **판본마다 따로 올려** 각각 그 교과서 단원만 붙이고
  이 칸에 적어 가른다. 거의 같으면 한 편에 단원을 여럿 붙인다. 작품 트리에서는 한 잎에 `(2)` 로 모인다
- 코드에서의 사용: `ReferenceText`, `ReferenceTextListItem`, `useReferenceTextEditor`, `useReferenceTexts`,
  `useReferenceTextFacets`
- 관련 파일: sql/30_reference_texts.sql, sql/60_reference_texts_classification.sql, sql/79_reference_texts_kind_format.sql,
  src/lib/reference-texts/, src/types/reference-text.ts, src/app/(main)/reference-texts/, src/components/reference-texts/

## 평가문제집 (출처 유형)
- 정의: 출판사가 교과서마다 내는 단원별 **평가문제집** — 기출 출처 유형 `source_type '평가문제집'`(sql/80, 2026-10-28).
  학교·시험이 없고(`school_name ''`·`exam_type ''`) 교과서(`textbook`)·출판사(`publisher`)·학년·학기로 찾는다
- 출처 하나 = **소단원 하나**(대단원 평가·종합 문제 묶음은 따로 하나). 출처 제목이 곧 책 이름이다
  ('동아 중2-1 평가문제집 2-(1) 시와 화자') — 목록·인쇄의 출처 줄도 제목을 쓴다(`sourceLabel`)
- 문항 번호는 출처 안에서 1부터 다시 매기고, 책의 원래 구역(족집게 예상·소단원 평가 …)은 문항 `tags` 에 단다. 배점은 없다
- **문제 은행에서는 숨긴다**(2026-11-05, sql/85) — 책 만들기의 '문제지 만들기'(`/books/papers/new`, 필터 칸 `with_workbook`)에서만 보였다
- **2026-12-16 운영 DB 에서 걷었다** — 평가문제집 출처는 원장님이 따로 지웠고, sql/143 이 유형 CHECK 에서도 뺐다(새로 넣을 수 없다). 앱의 숨김 코드(`with_workbook` 등)는 다음 단계에 걷는다
- 그 화면의 기출 트리 맨 뒤 '평가문제집' 가지 — 교과서 › 학년·학기 › 책. 책 잎은 출처 제목 **같음**(`source_title`, 주소 `src`, sql/82)까지 건다
- 관련 파일: sql/80_problem_source_workbook_type.sql, sql/82_problem_bank_source_title_axis.sql, src/lib/problem-bank/workbook-tree.ts

## 전문 단원 (ReferenceUnit)
- 정의: 작품 전문이 실린 교과서 단원 하나 — `{ grade, textbook, semester, unit_path }`(sql/60 `units` 의 원소)
- 카테고리 관리(중등·고등)의 **이름 스냅샷**이다(id 아님) — 문항 `unit_path` 와 같은 규약. 문항은 교과서·학년·학기를
  출처 행에 두지만 전문에는 출처가 없어 원소가 함께 든다. `unit_path` 는 [대단원] 또는 [대단원, 소단원]
- 전문 하나에 **최대 8개**(`REFERENCE_UNITS_MAX` = DB 검사 함수의 상한). 겹침·빈 단원은 보내기 전에 걷는다
- 코드에서의 사용: `ReferenceUnit`, `unitFromCategory`, `unitKey`(JSON 열쇠), `unitLabel`, `normalizeReferenceUnits`,
  `toggleReferenceUnit`
- 관련 파일: src/lib/reference-texts/units.ts, src/components/reference-texts/UnitPickBody.tsx

## 전문 훑기 축 (ReferenceBrowseAxis)
- 정의: 작품 전문 목록을 지금 무엇으로 훑고 있는가 — 왼쪽 패널 세 탭(교과서 · 단원 / 작품 / 문법)의 잎 값
- **한 번에 하나**다(세 탭은 대안 경로 — 아카이브가 트리를 누를 때 다른 축을 비우는 것과 같은 판단). '분류 없음' 도
  불리언 칸이 아니라 갈래(`unit-none`·`grammar-none`)다. 검색어는 축과 따로 함께 걸린다
- 잎 id = `axisKey(축)` 이라 강조가 축에서 바로 나온다(작품은 `workKey`, 문법은 `grammarNodeKey` 그대로)
- 단원 축의 값은 **범위**(`ReferenceUnitScope`)다 — 학년만 · 교과서까지 · 학기까지 · 대단원(·소단원)까지.
  빠진 칸(`undefined`)은 '그 아래 전부', 빈 칸(`''`)은 '미지정인 것만' 이다. 단원 트리는 **폴더마다** 맨 앞에
  `(전체)` 잎을 달아 그 범위를 고르게 한다(교과서 하나를 통째로 보는 길)
- 코드에서의 사용: `ReferenceBrowseAxis`, `ReferenceUnitScope`, `toReferenceTextQuery`, `axisKey`, `unitScopeKey`,
  `tabForAxis`, `describeAxis`
- 관련 파일: src/lib/reference-texts/filters.ts, browse-trees.ts, unit-browse-tree.ts,
  src/components/reference-texts/ReferenceSidePanel.tsx

## 그 작품만 · 그 문법만 (solo filter)
- 정의: 아카이브·문제지 조합 필터 줄의 체크 하나(`ProblemFilters.solo`, 주소 `solo=1`). **축마다 뜻이 다르다**(2026-10-12):
  - 작품 축 — 그 작품 **하나만 묻는** 문항(`work_titles = {작품}`, 같음). (가)(나) 를 함께 묻는 문항은 빠지고, 복합 지문이어도 발문이 그 작품만 묻는 문항은 남는다
  - 문법 축 — 문학·독서 지문에 딸리지 **않은** 문항(`passage_area` 가 `'화법과 언어'` 또는 `''`). 지문 없는 문항과 문법 설명글·대화문·「훈민정음」 지문의 문항이 남는다
- 축이 없으면 아무 조건도 만들지 않고 칸도 안 그린다. 트리를 눌러 축을 바꿔도 켜진 채 남는다. 작품·문법을 둘 다 골랐으면 작품 축 하나만 건다(칸 이름이 그렇게 말한다)
- ⚠️ 왼쪽 트리의 `(n)` 건수는 이 체크를 반영하지 않는다(전역 패싯이다) — 필터 줄의 'N개' 가 반영한다
- 코드에서의 사용: `soloApplies`·`soloToggleLabel`·`GRAMMAR_SOLO_PASSAGE_AREAS`, `ProblemQuery.only_work`·`passage_areas`
- 관련 파일: src/lib/problem-bank/solo-filter.ts, src/lib/problem-bank/queries.ts, sql/67_problem_bank_passage_area.sql

## 지문 대영역 복제 (passage_area)
- 정의: 문항 행에 복제해 둔 **딸린 지문**의 대영역(`passages.area_path[1]`, 지문 없으면 `''`). 문항의 `area_path` 는 그 물음의 영역이라 지문을 가리지 못한다
- DB 트리거가 채운다 — 앱에서 보내지 말 것(`aa_passage_area_problems`, 지문 쪽 `passages_sync_area`). 어느 영역이 '문법 전용' 인가는 SQL 이 아니라 TS(`solo-filter.ts`)가 정한다
- 관련 파일: sql/67_problem_bank_passage_area.sql, src/lib/problem-bank/passage-shape.ts(검수 화면이 지문 대영역을 바꾸면 딸린 문항을 다시 읽는다)

## 지문 없는 문항만 · 복합 지문 빼기 (passage type filter)
- 정의: 문제 은행·문제지 조합 필터 줄에 **늘 보이는** 체크 둘(2026-11-29). 축을 골라야 뜨는 [그 작품만 · 그 문법만](#그-작품만--그-문법만-solo-filter)과 다르다
  - 지문 없는 문항만 — 지문에 딸리지 않은 문항(`passage_id is null`). 화법과 언어 지문(문법 설명글·대화문)에 딸린 문항도 빠진다
  - 복합 지문 빼기 — 작품이 둘 이상 등록된 지문의 문항을 뺀다. 작품이 하나뿐인 지문·작품이 비어 있는 지문·지문 없는 문항은 남는다. 표에서 출발하면 지문 반조인 임베드(`composite_passage`), 작품·문법 함수에서 출발하면 인자 `p_composite_min_works`(sql/119)
- 보통 조건이다 — 주소(`nopsg=1`·`nocomp=1`)에 싣고 '조건 지우기' 가 끈다. 왼쪽 트리의 `(n)` 은 반영하지 않는다
- 코드에서의 사용: `ProblemFilters.no_passage`·`no_composite`, `applyPassageType`·`withCompositeEmbed`·`COMPOSITE_MIN_WORKS`, `ArchiveRpcArgs.p_composite_min_works`
- 관련 파일: src/lib/problem-bank/passage-type-filter.ts, src/lib/problem-bank/archive-rpc.ts, src/lib/problem-bank/filter-params.ts, sql/119_problem_bank_archive_composite.sql

## 복합 지문 (composite passage)
- 정의: 작품이 **둘 이상 등록된** 지문(`passages.works` 길이 ≥ 2) — (가)(나) 처럼 여러 편을 함께 실은 지문. 상자 표시가 아니라 등록된 작품 수로 센다(사용자 결정 2026-11-29): (가) 시 + (나) 평론처럼 평론이 작품으로 등록되지 않았으면 한 편이라 복합이 아니고, 평론이 작품으로 등록됐으면 두 편이라 복합이다
- 코드에서의 사용: `COMPOSITE_MIN_WORKS`(앱이 정한다 — 표 경로의 `works->1` 과 함수 인자가 모두 이 값에서 나온다). ⚠️ 문항·지문 표에 작품 수 칸을 두지 않는다(기출 공유 사이트가 행 전체 글자로 판을 잰다 — sql/119 머리말)

## 패싯 서버 캐시 (archive facets cache)
- 정의: 아카이브 트리·선택지 재료(`archive_facets()` 결과)를 서버가 한 행에 들고 있다가, 패싯이 읽는 칸(문항 영역·단원·문법·작품, 지문 작품·영역, 출처 칸)을 바꾼 트랜잭션이 생겼을 때만 다시 세는 것. 탭 안 캐시(`facets-cache.ts`, 5분)와 겹으로 돈다
- 코드에서의 사용: `exam.archive_facets_cache`(한 행 — payload·built_snapshot) · `exam.archive_facets_dirty`(쓴 트랜잭션 xid) · `exam.archive_facets_refresh(p_force)` · 트리거 `archive_facets_dirty_*`(넣기·지우기는 문장 단위, 고치기는 `_upd` 행 단위 — 패싯 칸의 최종 값이 달라진 행만)
- 관련 파일: sql/71_problem_bank_archive_facets_cache.sql, src/lib/problem-bank/facets.ts

## 작품·문법 축 함수 출발 (archive list RPC)
- 정의: 아카이브 목록에서 작품이나 문법을 고르면 문항 표가 아니라 GIN 인덱스를 타는 함수에서 출발하고, 나머지 조건은 같은 체인이 그 결과에 거는 것. 영역·단원·검색만 걸리면 예전처럼 표에서 출발한다
- 코드에서의 사용: `splitArchiveRpc`·`ARCHIVE_LIST_RPC`(archive-rpc.ts), `exam.problems_for_archive`, 체인은 `applyProblemFilters`·`applyProblemOrder`(query-chain.ts)
- 관련 파일: sql/72_problem_bank_archive_list_rpc.sql, src/lib/problem-bank/archive-rpc.ts, src/lib/problem-bank/query-chain.ts, src/lib/problem-bank/queries.ts

## 묻는 작품만 인쇄 (trim works)
- 정의: 문제지 보기 화면의 체크 '복합 지문은 묻는 작품만'(기본 켜짐, localStorage `ara-paper-trim-works`). (가)(나) 지문에서 그 묶음 문항들이 묻는 작품(`work_titles` 합집합)에 없는 작품의 **최상위 구역 상자**를 빼고 인쇄한다
- **확실할 때만 뺀다** — 스냅샷에 `works` 가 없거나(sql/68 이전 문제지), 표시가 `(가)`~`(차)` 하나씩이 아니거나(`가~라`), 상자가 최상위에 하나씩 없거나, 작품 상자 안에 다른 (가)~(차) 상자가 있거나, 한 문항이라도 '지문 전체' 를 물으면 지문 전체를 찍는다. 뺀 구역의 그림은 인쇄 준비(서명) 확인에서도 빠진다. 작품으로 등록되지 않은 구역·머리 문단·〈보기〉는 늘 남긴다
- 문제지 **저장 설정이 아니다** — 같은 문제지를 지문 전체로도 뽑는다
- 코드에서의 사용: `trimPassageToAskedWorks`·`trimmableGroupCount`, `buildPaperBlocks(…, { trimWorks })`, `PaperPassageSnapshot.works?`·`PaperItemSnapshot.work_titles?`
- 관련 파일: src/lib/problem-paper/trim-works.ts, src/lib/problem-paper/passage-blocks.ts, src/lib/problem-paper/print-layout-pref.ts, sql/68_problem_paper_snapshot_works.sql

## 문항 (Problem)
- 정의: 발문·선지·정답을 가진 문제 하나. 단어 시험지의 '문항'과는 다른 개념이다.
  배점 컬럼(`score`)은 남아 있지만 2026-09-08 부터 읽지도 보여 주지도 않는다
- 코드에서의 사용: `Problem`, `problems` 표
- 관련 파일: src/types/problem-bank.ts, src/components/problem-review/ProblemEditorCard.tsx

## 문제지 (ProblemPaper)
- 정의: 아카이브 문항을 골라 조합한 인쇄물. 본문은 담은 시점의 **스냅샷**이라 원본이 바뀌어도 변하지 않는다
- 한 장은 **1~200문항**이다(RPC 가 강제하고 앱의 `PAPER_MAX_ITEMS` 가 그 거울이다)
- 만든 뒤에도 **고칠 수 있다**(2026-11-12, 아래 '문제지 고치기')
- 코드에서의 사용: `ProblemPaper`, `problem_papers` / `problem_paper_items`, RPC `create_problem_paper` · `update_problem_paper`
- 관련 파일: src/lib/problem-paper/compose.ts, sql/17_problem_bank.sql, sql/103_problem_paper_edit.sql(두 RPC 의 정식 정의)

## 문제지 고치기 (paper edit)
- 정의: 저장된 문제지의 **순서 바꾸기 · 문항 빼기 · 새 문항 넣기**(+ 제목·단 수·출처 숨기기). 만들기와 같은 조합 화면(`PaperComposeBody`)을 쓴다
- **남긴 문항은 담을 때 굳힌 내용 그대로**(`{ item }`)이고, 새로 담은 문항만 지금 원본으로 굳힌다(`{ problem }`). 뺐던 문항을 저장 전에 다시 담으면 원래 항목이 돌아온다
- 같은 지문 묶음에 새 문항을 넣으면 그 묶음의 **지문 판을 물려받는다**(한 묶음 = 한 지문). 지금 원본과 다르면 저장 뒤 그 번호를 알린다.
  묶음을 지금 문제 은행 것으로 바꾸는 길은 묶음 머리의 **'최신 지문으로'**(`refreshGroup` — 항목 id 를 떼어 새로 굳힌다)뿐이다
- 누가: **만든 선생님 + 원장**. OMR 채점 문제지는 **채점 전까지만**(판정은 ara-system 계약 함수 `problem_paper_exam_state`). OMR 켜기/끄기는 여전히 만들 때만
- 막힌 까닭 토큰: `not_owner` · `graded` · `grade_check_failed`(`in_book` 은 책 만들기와 함께 걷었다, sql/142)(그 밖에 충돌 `conflict`, 없음 `missing`)
- **정답표 반영 대기**: OMR 문제지를 고치면 남는 표시(`exam.problem_paper_sync_pending`). 성적 시스템이 새 정답표를 받으면 발신 라우트가 지운다 — 남아 있으면 보기 화면이 누구에게나 경고한다
- 코드에서의 사용: `PaperItem.itemId`, `StoredPaperItem`, `PaperEditEntry`, `PaperEditBlock`, `usePaperComposer(seed)`, `usePaperEditSave`, 화면 `/problems/papers/[id]/edit`
- 관련 파일: src/lib/problem-paper/edit-items.ts, src/lib/problem-paper/paper-edit.ts, src/components/problem-paper/PaperEditScreen.tsx, src/components/problem-paper/PaperEditWorkspace.tsx, sql/103_problem_paper_edit.sql, sql/142_books_out_of_paper_edit_reference_owner_read.sql(지금 정본)

## 빼기 조건 (paper exclusions)
- 정의: 문제지 만들기 화면에서 **고른 폴더와 상관없이** 문항을 걸러 내는 두 조건 — 다른 문제지에 이미 담긴 문항, 정답이 없는 문항(`answer = ''`, 기본으로 뺀다)
- 폴더 조건이 아니라서 '조건 지우기' 로 풀리지 않고 주소에도 안 실리며, '이 지문 전체 담기' 와 상세 창의 형제 문항에도 걸린다
- 코드에서의 사용: `ProblemFilters.exclude_papers`·`answered_only`, `PaperExclusionQuery`, `paperExclusionsOf`, RPC 인자 `p_exclude_papers`
- 관련 파일: src/lib/problem-bank/paper-exclusions.ts, src/components/problem-paper/PaperExcludeBar.tsx, sql/97_problem_bank_archive_exclude_papers.sql

## OMR 채점 문제지 (omr paper)
- 정의: 만들 때 **'OMR 채점(90A)'** 을 골라 둔 문제지. 저장 직후 학원 성적 시스템(ara-system)에 시험으로 등록되고,
  학생은 학원의 기성 **90A 답안지**에 객관식 답을 마킹한다. 주관식·서술형은 스캔 뒤 검수 화면에서 선생님이 O/X 로 채점한다
- 옵트인이고 **만들 때만** 정한다(나중에 켜거나 끌 수 없다 — 새로 만든다). 문항·순서는 **채점 전까지** 고칠 수 있고, 고치면 정답표를 다시 등록한다(2026-11-12, sql/103)
- 성적 시스템 자리: 학교급 > **'문제은행 시험지'**(최상위 — 주간 내신 테스트 알림톡에 안 실린다) > **만든 선생님** 폴더 >
  문제지 하나 = 시험 하나(**회차 번호 없음**, 제목이 곧 시험 이름)
- 정답표 규칙: 번호는 **문제지 안의 자리**, 객관식은 보기 번호 `'1'`~`'5'`, **복수 정답은 `'1,4'`**(오름차순·공백 없는 쉼표 —
  성적 시스템이 칠한 보기를 모두 읽어 **전부·그것만** 칠해야 정답으로 본다). 미입력·⑥ 이상은 만들기 전에 막는다
- 인쇄: 학생용 첫 쪽에 표시 안내, 91문항부터 `답안지 N장`·보조 번호(`2-1`)·구분 줄(단어 객관식 시험지와 같은 규약)
- 코드에서의 사용: `PaperSettings.omr`, `buildOmrAnswerKey`, `/api/sync-paper-to-grades`
- 관련 파일: src/lib/problem-paper/omr-payload.ts, src/app/api/sync-paper-to-grades/route.ts,
  src/components/problem-paper/PaperOmrMarks.tsx, sql/54_problem_paper_omr_setting.sql
- 【2026-12-06 · 0.9.110】 답안지는 이제 **OMR 카드**(아래)로 고른다 — 카드가 없는 옛 문제지는 그대로 90A 다

## OMR 카드 (omr card)
- 정의: OMR 채점 문제지에 붙는 답안지 양식. 관리자센터 `public.omr_templates` 의 한 행이고, 문제지 설정에는
  `{ id, name, perSheet }` 스냅샷으로 굳는다(`perSheet` = 한 장의 객관식 칸 수). 성적 시스템 시험에도 같은 양식이 붙어 그대로 스캔된다
- **추천 카드**: 학원 카드 10종(객관식 20·30·40·45·50·60·70·80·90·100 — 출결번호 있음 · 주관식 0 · 5지선다) 가운데
  **객관식 마지막 번호**가 들어가는 장 수가 가장 적고, 그중 칸이 가장 작은 카드. 만들기 화면의 기본값이고 직접 고르면 그 카드다.
  기성 **90A**(`MC90A`)는 추천 후보가 아니고 직접 고를 수만 있다(종이를 다 쓸 때까지)
- 고치기 화면은 카드를 저절로 바꾸지 않는다(이미 뽑았을 수 있다) — 추천만 한 줄로 알린다
- 코드에서의 사용: `PaperSettings.omrCard`, `PaperOmrCard`, `adviseOmrCard`, `useOmrCardChoice`, 발신 본문 `omrTemplateId`
- 관련 파일: src/lib/problem-paper/omr-card-advice.ts, src/lib/problem-paper/omr-cards.ts, src/hooks/useOmrCardChoice.ts,
  src/components/problem-paper/PaperOmrCardPicker.tsx, sql/122_problem_paper_omr_card.sql

## 교사용 (teacher sheet)
- 정의: 문항 **바로 밑에** 정답과 해설이 붙은 문제지. 객관식은 정답 선지에 표시가 붙고,
  학생이 쓸 답 줄과 이름·점수란은 빠진다. 문제지와 **같은 컴포넌트**가 그린다
- 코드에서의 사용: `ProblemPaperView showAnswers`, `renderPaperBlocks({ showAnswers })`, `ViewMode 'teacher'`
- 관련 파일: src/components/problem-paper/PaperPrintParts.tsx, src/components/problem-paper/PaperPrintBlocks.tsx

## 답지 (answer key)
- 정의: **빠른 정답**(번호·정답을 5개씩 늘어놓은 격자)이 먼저 오고 그 아래 **해설**이 붙는
  인쇄물. 2026-09-20 전에는 '정답표' 라 불렀고 해설이 없었다. 해설이 달린 문항이 하나도
  없으면 빠른 정답만 인쇄한다. **늘 2단**이다(2026-12-02 — 문제지·책의 단 수 설정과 상관없다).
  해설은 문단마다 다음 단으로 이어지고, 해설 머리의 정답 줄은 '정답' 꼬리표만 초록이다
- 코드에서의 사용: `ProblemAnswerKeyView`, `renderAnswerKeyBlocks`, `ANSWER_KEY_COLUMNS`, `explanationEntries`,
  `explanationParts`, `ViewMode 'key'`
- 관련 파일: src/components/problem-paper/ProblemAnswerKeyView.tsx, src/components/problem-paper/AnswerKeyBlocks.tsx,
  src/lib/problem-paper/answers.ts, src/lib/problem-paper/explanation-parts.ts

## 폴더 전체 담기 (bulk add)
- 정의: 문제지 조합 화면에서 **지금 조건에 걸린 문항 전부**를 한 번에 담는 것. 화면에 60개만
  보여도 조건에 걸린 것을 다시 조회해 담는다. 200문항을 넘는 폴더는 **일부만 담지 않고 막는다**
  (잘라 담으면 지문에 딸린 문항이 중간에서 끊긴다)
- 코드에서의 사용: `usePaperBulkAdd.addFolder`, `fetchProblemsForBulkAdd`, `folderTooBigMessage`
- 관련 파일: src/hooks/usePaperBulkAdd.ts, src/lib/problem-paper/bulk-add.ts, src/components/problem-paper/PaperPickBar.tsx

## 문항 갈래 (question kind)
- 정의: 선생님이 말하는 **객관식/주관식** 두 가지. DB 의 `question_type` 은 셋이지만
  (`'객관식'·'주관식'·'서술형'`) **'서술형' 은 '주관식' 갈래에 든다** — 비율을 말할 때 그 둘을
  가르지 않고 인쇄도 비객관식을 한 모양(답 쓰는 빈칸)으로 그린다. 필터 값은 `objective`·
  `subjective` 이고 저장값이 아니다
- 코드에서의 사용: `QuestionKind`, `kindOf`, `QUESTION_KIND_TYPES`, 아카이브 필터 `kind`
- 관련 파일: src/lib/problem-bank/question-kind.ts, src/lib/problem-bank/filters.ts

## 비율로 담기 (type mix)
- 정의: 문제지 조합 화면에서 **문항 수와 객관식 비율**(객관식만·8:2·주관식만 …)을 정해 지금
  조건에 걸린 문항에서 **무작위로** 담는 것. 같은 지문의 문항은 붙여 담고, 한쪽 갈래가
  모자라면 **다른 갈래로 채우지 않고** 덜 담으며 그 사실을 담기 전에 알린다
- 코드에서의 사용: `planTypeMix`, `sampleTypeMix`, `usePaperTypeMix`, `fetchTypeMixPool`
- 관련 파일: src/lib/problem-paper/type-mix.ts, src/lib/problem-bank/type-mix-queries.ts,
  src/hooks/usePaperTypeMix.ts, src/components/problem-paper/TypeMixDialog.tsx

## 교과서 (textbook)
- 정의: 그 기출이 다루는 교과서. 값은 카테고리 관리의 **출판사 이름 스냅샷**(`exam.publishers.name`)이다
- 코드에서의 사용: `ProblemSource.textbook`, `fetchUnitTree`, 아카이브 필터 `book`
- 관련 파일: src/lib/problem-bank/unit-master.ts, src/components/problem-ocr/SourceTextbookField.tsx

## 단원 경로 (unit_path)
- 정의: 문항·지문이 실린 교과서 단원을 **이름 배열**로 스냅샷한 값 (`['1. 문학', '(1) 시의 화자']`, 최대 2단).
  마스터는 카테고리 관리(대단원·소단원)이고 여기서는 고르기만 한다 — area_path 와 같은 규약
- 코드에서의 사용: `Problem.unit_path`, `buildUnitTree`, `UNIT_DEPTH_LABELS`
- 관련 파일: src/lib/problem-bank/unit-tree.ts, src/lib/problem-bank/unit-master.ts, sql/18_problem_bank_units.sql

## 문법 분류 (grammar_paths)
- 정의: 문항이 묻는 문법 개념을 **이름 경로 문자열의 목록**으로 스냅샷한 값
  (`['단어 > 품사 > 명사', '문장 > 문법 요소 > 피동 표현']`, 문항당 최대 5개).
  체계는 수능 문법 교재 목차(6개 대분류 / 100개 핵심 개념) + 중학 기출을 보고 더한 대분류
  (`남북한 언어` — 중3 '통일 시대의 우리말', 어휘 차이·표기와 맞춤법 차이·동질성 3개념)이고
  마스터는 **코드 상수**다
- ⚠️ area_path·unit_path 와 **모양이 다르다**: 그쪽은 배열 하나가 경로 하나라 문항에 한 개만
  붙지만, 문법은 한 문항이 개념 두셋을 걸쳐서 경로를 `' > '` 로 이어 붙인 문자열을 원소로 담는다.
  그래서 상위 검색이 `contains`(@>)가 아니라 **`overlaps`(&&)** 다 — 고른 마디와 그 아래 경로를
  전부(중간 마디 포함) 펴서 찾는다. 손으로 중간 마디(`'단어 > 품사'`)를 넣은 문항도 걸려야 하기 때문이다
- 깊이는 가지마다 다르다(담화·어문 규정은 2단, 나머지는 3단). DB 제약은 경로 길이가 아니라 **개수**다
- **태깅 규칙**(원장님 2026-10-12): 한 가지 안에서 문항이 실제로 묻는 개념이 하나면 그 잎, 둘이면 두 잎,
  **셋 이상이거나 가지 전반을 두루 물으면 그 가지의 [혼합](#혼합-문법-태그)** 하나.
  **중세 국어 문법 문항은 `국어의 역사 > 중세 국어` 안에만** 단다(품사·음운·훈민정음·국어의 변천과 섞지 않는다)
- 코드에서의 사용: `Problem.grammar_paths`, `GRAMMAR_TREE`, `GRAMMAR_ALL_PATHS`, `grammarPathsUnder`,
  `expandGrammarAncestors`, `isGrammarArea`, RPC `add_grammar_paths`, 아카이브 필터 `gram`
- 훑어보는 화면은 [문법 트리](#문법-트리-grammar-browse-tree), 개수는 [문법 개념 건수](#문법-개념-건수-grammarfacet) 참고
- 관련 파일: src/lib/problem-bank/grammar-tree.ts, src/lib/problem-bank/grammar-master.ts(마스터·태깅 규칙),
  src/components/problem-review/GrammarTagPicker.tsx, sql/21_problem_bank_grammar.sql

## 혼합 (문법 태그)
- 정의: 문법 분류에서 **여러 개념을 두루 묻는 문항**을 담는 잎(`'단어 > 품사 > 혼합'`). 개념이 셋 이상인
  가지마다 맨 뒤에 하나씩 붙는다(17곳). 개념이 둘뿐인 `국어의 변천` 에는 없다 — 둘 다 묻으면 두 잎을 단다
- 왜: '조사' 를 눌렀을 때 9품사를 두루 묻는 문항까지 나오면 안 된다(원장님 2026-10-12). 셋 이상을 잎마다
  흩어 달던 문항과 옛 '중간 마디' 태그(`'단어 > 품사'`)를 sql/69 가 혼합으로 옮겼다
- 마스터 원본에 손으로 적지 않고 규칙으로 붙인다(`withMixedLeaf`) — 가지를 새로 더할 때 빠뜨리지 않게
- 코드에서의 사용: `GRAMMAR_MIXED_LEAF`, `GRAMMAR_MIXED_MIN_CONCEPTS`(grammar-master.ts). 적재 검사기는
  `~/.claude/tools/exam-specs/grammar-rule.cjs`
- 관련 파일: src/lib/problem-bank/grammar-master.ts, sql/69_problem_bank_grammar_mixed.sql

## 구역 상자 (data-box)
- 정의: 지문·발문 안의 상자·구간 표시. 값의 종류에 따라 인쇄 모양이 셋이다 —
  `보기`·`자료`·`조건`(+번호)은 〈보기〉 테두리 상자, `가`~`마`는 (가) 머리글, `A`~`E`는 [A] 왼쪽 세로선.
  괄호는 인쇄 CSS 가 붙이므로 값에는 넣지 않는다
- 코드에서의 사용: `isBoxLabel`, `normalizeBoxAttributes`, `BOX_LABEL_OPTIONS`
- 관련 파일: src/lib/box-labels.ts, src/lib/sanitize-problem.ts, src/styles/problem-paper.css

## 학교급 (SchoolLevel)
- 정의: 중등 / 고등. 업로드 폼에서 학교·학년 선택지를 좁히는 데만 쓰고 **저장하지 않는다** —
  DB 에서는 학년('중2') 접두사로 되찾는다
- 아카이브 필터로도 쓴다(`school_level`, 주소 `lvl`) — 저장 컬럼이 없어 그 학교급의 학년 전부로
  펴서(`grades` → `source.grade in (…)`) 찾는다. 학년이 빈 출처는 어느 학교급에도 안 걸린다
- 코드에서의 사용: `SCHOOL_LEVEL_OPTIONS`, `gradeOptionsForLevel`, `levelFromGrade`,
  `SchoolLevelFilter`, `gradesForSchoolLevel`, `gradeFitsSchoolLevel`
- 관련 파일: src/lib/problem-bank/source-form.ts, src/lib/problem-bank/school-level.ts

## 영역 경로 (area_path)
- 정의: 문항의 분류를 **이름 배열**로 스냅샷한 값 (`['문학','현대시']`). 마스터는 ara-system 이 소유하고 여기서는 고르기만 한다
- 코드에서의 사용: `Problem.area_path`, `isKnownPath`, `longestKnownPrefix`
- 관련 파일: src/lib/problem-bank/area-tree.ts, src/lib/problem-bank/area-master.ts

## 이미지로 출제 (render_mode: 'image')
- 정의: 글로 옮기지 못한 문항·지문을 **통째로 잘라 둔 원본 이미지**로 인쇄하는 방식
- ⚠️ **마지막 수단이다.** 그림만 잘라 본문 제자리에 끼울 수 있으면(그림 자리표시자)
  글로 둔다 — 글이라야 고칠 수 있고 검색되고 문제지에서 다시 조판된다
- 코드에서의 사용: `render_mode`, `image_path`
- 관련 파일: src/lib/problem-ocr/crop.ts, src/components/problem-paper/PaperPrintBlocks.tsx

## 그림 자리표시자 (figure placeholder)
- 정의: 본문 HTML 안의 빈 `<figure data-figure="n"></figure>`. 그림이 **원래 있던 자리**를
  `<img>` 없이 남기는 표시다. 숫자는 `figure_paths` 배열의 **1-based 순번**이고,
  화면·인쇄가 그 자리에서 본문을 갈라 서명 URL 이미지를 끼운다
- 왜 URL 을 안 넣나: 그림은 비공개 버킷에 있어 **만료되는 서명 URL** 로만 열린다.
  만료된 URL 을 본문에 굳히면 인쇄물에서 빈칸이 된다
- 코드에서의 사용: `splitByFigurePlaceholders`, `reconcileFigurePlaceholders`,
  `shiftFigurePlaceholders`, `replaceFigureAt`, `FigurePlaceholderNode`
- 다시 자르기: 검수에서 그 자리의 그림만 갈아끼운다(`replaceFigureAt` → 번호가 그대로라
  본문을 건드리지 않는다). 빼고 다시 붙이면 그림이 맨 뒤로 가고 뒷번호가 당겨진다
- ⚠️ 편집기에 TipTap 노드가 없으면 글자 하나만 고쳐도 자리표시자가 사라진다
- 관련 파일: src/lib/problem-bank/figure-placeholders.ts,
  src/components/problem-editor/FigurePlaceholderNode.ts

## 참고 텍스트 (page text)
- 정의: PDF 에 **박혀 있는 글자**를 쪽마다 뽑아, 이미지와 **함께** 모델에게 주는 것.
  글자 하나하나는 이쪽이 정확하고, 구조(밑줄·상자·그림·문항 경계)는 이미지에서 본다
- ⚠️ 기출은 대부분 스캔본이라 **보통 비어 있다.** 있으면 공짜로 좋아지는 보너스다
- ⚠️ 복합기가 붙인 자동 OCR 레이어는 걸러낸다 — 우리가 쓰려는 것보다 못한 인식 결과라
  "정확한 글자" 라고 주면 오히려 더 틀린다
- 코드에서의 사용: `PageText`, `collectPageTexts`, `OcrMeta.textSource`
- 관련 파일: src/lib/pdf/pdfText.ts, src/lib/problem-ocr/page-text.ts

## 단 가르기 (column split)
- 정의: 2단 조판 쪽을 **단별 이미지 두 장**으로 나눠 보내는 것. 읽을 순서가 하나뿐이 되어
  두 단이 섞이지 않고, 같은 바이트가 절반의 넓이에 쓰여 글자가 커진다
- ⚠️ 홈(단 사이 여백)을 못 찾으면 **가르지 않는다** — 1단을 반으로 자르면 모든 줄이
  두 동강 난다
- 코드에서의 사용: `OCR_SPLIT_COLUMNS`, `detectGutter`, `RenderedImage.part`
- 관련 파일: src/lib/pdf/columnDetect.ts, src/lib/pdf/pdfColumns.ts

## 위아래 가르기 (row split)
- 정의: 한 조각(1단 쪽, 또는 켜 두면 단 하나)을 **빈 줄에서 위·아래 두 장**으로 나눠 보내는 것.
  한 장에 담는 글이 절반이 되어 글자가 더 큰 화소로 보인다(A4 1단 10pt 기준 13px → 18px)
- ⚠️ **이미지를 더 크게 보내는 것으로는 대신할 수 없다** — 모델이 자기 상한에 맞춰 도로 줄인다
- ⚠️ 빈 줄을 못 찾으면 **가르지 않는다**. 겹침은 최소 틈의 절반보다 작아, 겹친 부분이 빈 틈
  안에 머문다(같은 줄이 두 장에 나오면 모델이 두 번 옮긴다)
- ⚠️ **기출은 쓰지 않는다** — 그림 크롭이 쪽 기준 `top`·`bottom` 에 달려 있다
- 코드에서의 사용: `PRINT_SPLIT_ROWS`, `PRINT_SPLIT_COLUMN_ROWS`, `findRowGap`, `RenderedImage.part`
- 관련 파일: src/lib/pdf/rowDetect.ts, src/lib/pdf/pdfRows.ts, src/lib/pdf/pdfColumns.ts

## 추론 노력 (reasoning effort)
- 정의: AI 턴 하나가 얼마나 오래 생각할지(low·medium·high). 작업마다 서버 표가 정한다
- ⚠️ 전사(프린트·기출 읽기)는 high — 낮은 노력은 **글자가 바뀌는 오류**를 낸다
- ⚠️ 높은 노력은 반대 방향으로 틀린다 — 글을 **다듬는다**(마침표→쉼표, 비슷한 말로 바꾸기).
  프롬프트가 그 예를 들어 막는다
- 코드에서의 사용: `TaskRun.effort`, `ocr_meta.model`(실제로 답한 모델)
- 관련 파일: src/lib/ai/server/tasks.ts

## 화질 강등 (degraded page)
- 정의: 쪽 이미지가 바이트 예산을 못 맞춰 사다리 아래 칸(작게·낮은 화질)으로 인코딩된 것
- 노이즈가 많아 압축이 안 되는 스캔일수록 여기 걸리는데, 그런 쪽이 가장 안 읽힌다 —
  조용히 낮추지 말고 '확인 필요' 로 알린다
- ⚠️ **기록과 경고의 문턱이 다르다**: 한 칸이라도 내려가면 기록(`DEGRADED_STEP`),
  사람에게는 두 칸부터 알린다(`DEGRADED_WARN_STEP`). 한 칸은 큰 스캔에서 예사로 걸린다
- 코드에서의 사용: `encodeWithinBudgetStep`, `DEGRADED_STEP`, `DEGRADED_WARN_STEP`,
  `RenderedPages.degraded`(`{page, step}`), `ocr_meta.degradedPages`
- 관련 파일: src/lib/pdf/pdfBudget.ts, src/lib/print-scan/quality.ts

## 학원 AI (academy AI)
- 정의: 이 앱 서버가 학원 키로 부르는 AI(OpenAI·Anthropic). 선생님은 아무것도 설치하지 않는다.
  2026-12-18 전에는 선생님 PC 의 '코덱스 브릿지'(`ws://127.0.0.1:8899`, 'ARA AI' 설치 프로그램)로
  선생님 자기 ChatGPT 를 썼다 — 그 코드는 걷었고 설치한 프로그램은 지워도 된다
- 사용량 한도는 관리자센터와 함께 쓴다(선생님 50%, 원장은 세지 않음) — 화면 이름도 '학원 AI'(`/settings/ai`)
- 코드에서의 사용: `AiTask`, `requestDraft`, `TASK_RUN`, `checkUsage`·`recordUsage`
- 관련 파일: src/lib/ai/tasks.ts, src/lib/ai/server/*, src/app/api/ai/draft/route.ts, Ara-system `app/api/integrations/ai-usage/route.ts`

## 답지 (answer_key_paths)
- 정의: 시험지와 **따로** 받은 정답표 파일. 별지 PDF 하나 또는 사진 여러 장이다. 같은 PDF 안에 정답표가 붙어 있는 경우는 답지가 아니라 **정답표 쪽**(업로드에서 역할로 지정, `ocr_meta.pages`)이다
- 코드에서의 사용: `ProblemSource.answer_key_paths`(Storage 경로 배열), `AnswerKeyInput`, `sourceAnswerKeyPath(sourceId, index, ext)`
- 관련 파일: src/lib/problem-ocr/answer-key-input.ts, src/lib/problem-ocr/answer-key-upload.ts, src/lib/problem-ocr/run-answer-key.ts, sql/19_problem_bank_answer_key.sql

## 학교 기출 트리 (school exam tree)
- 정의: 아카이브·문제지 조합 왼쪽에서 **학교 › 학년도 › 학년 › 학기·시험** 으로 훑는 폴더. `source_type='내신기출'` 출처만 나오고, 마스터가 아니라 실제로 읽어 둔 출처(패싯)로 만든다
- 코드에서의 사용: `SchoolExamFacet`, `buildSchoolExamTree`, `SourceFacets.schoolExams`
- 관련 파일: src/lib/problem-bank/school-exam-tree.ts, src/components/problem-bank/SchoolExamTreePanel.tsx, src/components/problem-bank/ArchiveSidePanel.tsx, src/app/(main)/problems/papers/new/page.tsx

## 문법 트리 (grammar browse tree)
- 정의: 아카이브·문제지 조합 왼쪽에서 **대분류 › 중분류 › 개념** 으로 훑는 폴더. 다른 세 트리와 달리
  **마스터(`GRAMMAR_TREE`) 전체**를 그리고 개념마다 문항 수를 얹는다 — 아직 한 문항도 없는
  개념도 흐리게(`dimmed`) 보이고, 고를 수는 있다
- ⚠️ 마스터로 만드는 까닭: 문법 태그는 업로드가 아니라 **나중에 손으로** 붙는 것이라,
  패싯(태깅된 경로)만 쓰면 '태그 0건 → 선택지 0건 → 붙일 길 없음' 이라는 닭-달걀이 된다
- 가지도 고를 수 있어야 해서(= '품사 전체') 가지마다 **`(전체)` 잎**을 단다.
  교과서 단원 트리가 이미 쓰는 방식이라 `FacetTree` 의 클릭 규약은 그대로 둔다
- 코드에서의 사용: `buildGrammarBrowseTree`, `grammarFilterPatch`, `grammarNodeKey`,
  `grammarSelectOptions`, `GRAMMAR_SELF_LEAF`, `GRAMMAR_ALL_PATHS`
- 관련 파일: src/lib/problem-bank/grammar-browse-tree.ts, src/components/problem-bank/GrammarTreePanel.tsx, src/components/problem-bank/ArchiveSidePanel.tsx, src/app/(main)/problems/papers/new/page.tsx

## 문법 개념 건수 (GrammarFacet)
- 정의: 문법 경로마다 붙는 **문항 수**. 트리 라벨의 `(5)` 가 이것이다
- ⚠️ **조상은 자손의 합이 아니다.** 한 문항이 같은 조상 아래 태그를 둘 달 수 있고(피동+사동)
  조상 자신으로 태깅된 문항도 있어서(`'단어 > 품사'`) 그냥 더하면 한 문항을 두 번 센다.
  문항마다 걸리는 경로를 집합으로 모아 **경로당 한 번만** 센다 —
  그래야 상위 검색(고른 마디와 그 아래 경로의 `overlaps`)의 결과 수와 맞는다
- 다른 필터를 반영하지 않는 **전역값**이다(작품 패싯과 같은 규약). `FACET_MAX_ROWS` 를 넘으면 근사치가 된다
- 코드에서의 사용: `GrammarFacet`, `fetchGrammarFacets`, `tallyGrammarCounts`, `useProblemArchive().grammarCounts`
- 관련 파일: src/lib/problem-bank/grammar-counts.ts, src/lib/problem-bank/facets.ts

## 중철 제본 인쇄 (booklet)
- 정의: A3 가로 용지 한 면에 A4 두 쪽을 나란히 앉혀 양면으로 뽑고, 겹쳐 반으로 접어 가운데를 철하는 책자 인쇄.
  쪽 수는 4의 배수로 올리고 남는 자리는 끝에 빈 면으로 둔다. 앞표지가 있으면 첫 빈 면은 표지 바로 뒤(표지 안쪽, 1장 뒷면 왼쪽)에 두고 본문은 그다음 오른쪽 면에서 시작한다(2026-11-07)
- 면 배정(0-based, `total` = 4의 배수로 올린 쪽 수, 장 k): 앞면 `[total-1-2k, 2k]`, 뒷면 `[2k+1, total-2-2k]`
- 프린터는 **양면 · 짧은 면 뒤집기**(A3 가로에서는 짧은 변이 좌우다). 거꾸로 나오면 '긴 면' 이 맞는 드라이버다
- **양면 넘김 방향**(`BookletDuplex`, 2026-11-10): 중철 안내 띠의 [짧은 쪽] [긴 쪽] 단추로 인쇄 창에서 고를 방향을 정한다(그 컴퓨터에 기억, 처음 값 짧은 쪽).
  긴 쪽이면 면 배정은 그대로 두고 **뒷면만 인쇄할 때 180° 돌려** 찍는다(`bookletTurnsBack`, `.booklet-side--turned`). 화면 미리보기는 똑바로 두고 캡션이 알린다
- 인쇄 창은 **여백 없음 · 배율 기본값**. 면은 쪽보다 40px 낮게 그린다(`BOOKLET_SIDE_HEIGHT_PX`) — 같으면 프린터 여백 때문에 면마다 빈 쪽이 붙는다(2026-10-13)
- 쪽 번호는 **책 바깥쪽 아래**: 왼쪽 면은 왼쪽 끝, 오른쪽 면은 오른쪽 끝(`print-booklet.css` 의 `[data-slot='left']` 규칙)
- **뒷표지 안내**(2026-11-07): 본문이 3·7·11…쪽이라 뒷표지만 빼면 빈 면이 없을 때, 문제지 보기 화면이 '뒷표지 없애기' 를 먼저 권한다(인쇄되지 않는 띠). '그대로 두기' 는 그 화면에서만 접는다
- 코드에서의 사용: `bookletSheets`, `bookletBlankCount`, `bookletTurnsBack`, `BookletDuplex`(`'short' | 'long'`), `BookletStack`(`duplex`), `A4Document` 의 `booklet`·`bookletDuplex`, `PaperPrintLayout`(`'single' | 'booklet'`), `BOOKLET_SIDE_SLACK_PX`, `adviseDropBackCover`, `usePaperBodyPages`, `PaperBackCoverAdvice`
- 관련 파일: src/lib/print/booklet.ts, src/components/print/BookletStack.tsx, src/styles/print-booklet.css, src/lib/problem-paper/print-layout-pref.ts, src/lib/problem-paper/booklet-advice.ts, src/hooks/usePaperBodyPages.ts, src/components/problem-paper/PaperBackCoverAdvice.tsx

## 문제지 표지 (PaperCover)
- 정의: 문제지 인쇄물의 첫 장. **간단 표지**(`simple` — 학원 이름·제목·부제·이름 칸을 앱이 그린다)와
  **그림 표지**(`image` — 선생님이 만든 그림을 올려 그대로 쓴다). 행이 없으면 표지 없음
- 쪽 번호(`n / N`)에 세지 않는다. 중철에서는 1쪽 자리(1장 앞면 오른쪽)에 오고, 빈 면이 생기면 그 바로 뒤 자리가 빈다
- **뒷표지**(`backKind`, 2026-10-25): 없음(`none`) · 앞표지 디자인의 짝(`design` — 간단 표지일 때만, 학원 이름·저작권 안내·연도) ·
  올린 그림(`image`). 앞표지가 있어야 있고 같은 행에 둔다(sql/75). 쪽 번호에 세지 않고 중철에서는 책의 맨 뒤 자리(1장 앞면 왼쪽)에 온다
- 코드에서의 사용: `PaperCover`, `PaperBackCoverKind`, `normalizePaperCover`, `effectiveBackKind`, `coverTitleFor`, `usePaperCover`, `PaperCoverPage`, `PaperBackCoverPage`, `renderCoverSlots`, `A4CoverSheet`(`side`)
- 관련 파일: src/lib/problem-paper/cover.ts, src/lib/problem-paper/cover-queries.ts, src/components/problem-paper/PaperCoverDialog.tsx, src/components/problem-paper/PaperBackCoverFields.tsx, src/components/problem-paper/covers/BackCover.tsx, sql/61_problem_paper_covers.sql, sql/75_problem_paper_cover_back_teacher.sql

## 표지 디자인 (PaperCoverLayout)
- 정의: 간단 표지의 모양. `basic`(간단 — 예전부터 있던 모양)과 클로드 디자인 시안을 옮긴 여섯 가지
  `editorial`(에디토리얼) · `rings`(링) · `spines`(책등) · `soft`(블러) · `sketch`(스케치) · `zine`(라인드로잉, 2026-10-25). 그림 표지에는 디자인이 없다
- 디자인 표지는 기존 칸으로 채운다 — **부제 첫 줄이 과정, 둘째 줄부터가 단원**(`splitSubtitle`), 연도는 문제지를 만든 해(`coverYearOf`),
  **선생님** 줄은 표지에 적은 이름(`teacher`) 또는 문제지를 만든 선생님(`coverTeacherName`, 둘 다 비면 그 줄이 없다).
  '이름 칸 넣기' 는 디자인에서는 **학생 빈칸** 하나다(날짜 칸은 2026-10-25 시안에서 빠졌다)
- 코드에서의 사용: `PaperCoverLayout`, `COVER_LAYOUTS`, `COVER_LAYOUT_LABELS`, `COVER_LAYOUT_COMPONENTS`, `CoverLayoutProps`, `titleScale`, `useCoverFontsReady`
- 관련 파일: src/lib/problem-paper/{cover,cover-text,cover-scale,cover-copy,cover-fonts}.ts, src/components/problem-paper/covers/, src/components/problem-paper/CoverLayoutPicker.tsx, src/styles/paper-covers/, sql/70_problem_paper_cover_layout.sql, sql/75_problem_paper_cover_back_teacher.sql

## 선택지 (SelectOption)
- 정의: 고르는 칸의 **값과 보여 줄 이름 한 쌍**(`{ value: '__all__', label: '유형 전체' }`)
- ⚠️ base-ui 의 `Select.Value` 는 `Select.Root` 에 `items`(값→이름 지도)가 없으면 고른 **값을
  그대로** 그린다. `SelectItem` 의 children 은 팝업 안에서만 쓰이고, `SelectItem` 의 `label` 은
  타이프어헤드용이라 대신해 주지 않는다. 그래서 아카이브 필터가 `__all__` 로 보였다
- `OptionSelect` 는 `items` 와 `SelectItem` 을 **같은 배열**에서 만들어 어긋날 수 없게 하고,
  원시 `Select` 는 `items` 를 **타입으로 강제**한다
- 코드에서의 사용: `SelectOption`, `OptionSelect`, `toSelectOptions`
- 관련 파일: src/components/ui/option-select.tsx, src/components/ui/select.tsx, src/lib/problem-bank/filter-axes.ts

## 미지정만 (UNSPECIFIED_AXIS)
- 정의: 아카이브 필터에서 **저장값이 비어 있는 행만** 고르는 값(`'__none__'`). 필터의 빈 문자열은 '전체'(조건 없음)라서, '미지정인 것만'은 따로 표시해야 한다
- 코드에서의 사용: `UNSPECIFIED_AXIS`, `toProblemQuery`(센티널만 `''` 조건으로 바꾼다), `queries.ts`(조건 유무를 `!== undefined` 로 가른다)
- 관련 파일: src/lib/problem-bank/filters.ts, src/lib/problem-bank/queries.ts, src/lib/problem-bank/school-exam-tree.ts, src/components/problem-bank/ProblemFilterBar.tsx

## 옛한글 (Old Hangul) · 중세국어
- 정의: 지금은 안 쓰는 글자가 섞인 한글. 아래아 `ㆍ`, 반치음 `ㅿ`, 옛이응 `ㆁ`, 여린히읗 `ㆆ`,
  순경음 `ㅸ`, 어두 자음군 `ㅄ·ㅳ·ㅺ` 등. 국어 시험지에서는 훈민정음 언해·용비어천가·두시언해 같은
  중세국어 자료로 나온다
- 코드에서의 사용: `hasYetHangul`(감지), `markYetHangul`·`yetHangulClass`(문항은 옛 글자가 든 문단·선지에만 글꼴 클래스), `yetHangulPageWarning`(쪽 경고)
- 관련 파일: src/lib/yet-hangul/, src/app/globals.css(`.yet-hangul`·`.yet-hangul-serif`)
- ⚠️ **낱자 하나만 있는 글은 옛한글로 세지 않는다** — 'ㆍ의 소실' 을 묻는 문법 문항까지
  블록 글꼴이 바뀌면 안 된다

## 빈칸 (blank)
- 정의: 시험지에서 답을 넣는 자리로, 전각 공백을 밑줄이나 네모로 감싼 글(`<u>　　　</u>`, `<u>　㉠　</u>`, `<code>　ⓐ　</code>`). 주관식 답 쓰는 빈칸(`.pb-q__blank`)과는 다르다
- 코드에서의 사용: `markBlanks`(렌더 시점 표시), `isBlankText`, `.pb-blank`
- 관련 파일: src/lib/problem-bank/blanks.ts, src/styles/problem-paper.css

## 붙은 문항 (glued question)
- 정의: 지문과 상관없이 혼자 서는 문항이 업체 정리본 순서 때문에 앞 지문에 붙어 들어온 것. 지문의 작품을 물려받아 그 작품 문항으로 나온다
- 코드에서의 사용: 적재 도구의 `should_detach`·`apply_detach`, 스펙의 `keep_on_passage`(지문을 쓰는 문항이라는 표시)
- 관련 파일: ~/.claude/tools/exam-specs/detach.py, detach_apply.py, detach-gate.py, sql/86_problem_bank_detach_glued_questions.sql

## 첫가끝 코드 (조합형 자모, conjoining jamo)
- 정의: 옛한글 음절을 **초성·중성·종성 자모를 순서대로 늘어놓아** 적는 유니코드 방식
  (초성 U+1100~115F·U+A960~, 중성 U+1160~11A7·U+D7B0~, 종성 U+11A8~11FF·U+D7CB~).
  글꼴의 `ljmo`·`vjmo`·`tjmo` 기능이 그 자모들을 한 글자 모양으로 합쳐 그린다.
  이 앱의 **저장 형태**다
- 코드에서의 사용: `composeSyllable`, `CHOSEONG`/`JUNGSEONG`/`JONGSEONG`
- 관련 파일: src/lib/yet-hangul/jamo-tables.ts, src/lib/yet-hangul/compose.ts
- ⚠️ 현대 한글은 완성형 음절(U+AC00~D7A3) 하나로 저장된다. 옛한글 음절은 **통째로 첫가끝**이라야
  한다 — `normalizeYetHangul` 이 NFC 뒤에 `가+ᇫ` 같은 섞인 모양을 다시 자모로 푼다(자모만 담은
  안전망 글꼴이 그 모양을 못 합친다). **NFKC 는 쓰면 안 된다**(호환 자모까지 바꾼다)

## 한양 PUA (Hanyang PUA)
- 정의: 아래아한글이 옛한글을 저장하던 사용자 정의 영역 코드(U+E0BC–F8F7). 표준이 아니라
  글꼴이 없으면 깨진 네모로 보이고, AI 에게는 뜻 없는 코드다
- 코드에서의 사용: `hanyangPuaCount`(옮길 수 있는 글자에서 뺀다), `markHanyangPua`(→ `〔옛〕`),
  `YET_HANGUL_MARKER`
- 관련 파일: src/lib/yet-hangul/detect.ts, src/lib/pdf/pdfText.ts
- ⚠️ `hasUsableText` 의 '깨진 글자' 판정에서 **이 구간은 뺀다** — 세면 중세국어 쪽의 PDF 글자
  레이어가 통째로 버려진다

## 방점 (tone mark)
- 정의: 중세국어에서 음절 왼쪽에 찍어 성조를 나타내던 점. 한 점(거성) U+302E, 두 점(상성) U+302F.
  **그 음절 바로 뒤**에 이어 적는다
- 코드에서의 사용: `TONE_MARKS`(`'.'`→한 점, `':'`→두 점), `composeSyllable`
- 관련 파일: src/lib/yet-hangul/jamo-tables.ts
- ⚠️ 결합 문자라 정규식 **문자 클래스에 넣으면 lint(`no-misleading-character-class`)에 걸린다**

## 옛한글 대체 표기 (⟦ ⟧)
- 정의: 모델이 조합형 자모를 못 낼 때 음절 하나를 **낱자로 풀어** 적게 하는 약속.
  `⟦ㅎㆍㄴ⟧` → `ᄒᆞᆫ`, 방점은 닫는 괄호 앞에 `.`·`:` (`⟦ㄴㆍ:⟧`)
- 코드에서의 사용: `convertYetHangulNotation`, `hasUnconvertedNotation`,
  `UNCONVERTED_NOTATION_WARNING`
- 관련 파일: src/lib/yet-hangul/compose.ts, src/lib/problem-ocr/normalize-html.ts,
  src/lib/print-scan/parse.ts
- ⚠️ 변환은 **정화보다 먼저**, 괄호 **밖**의 낱자는 건드리지 않는다. 못 바꾼 괄호는 남기고 경고한다

## 책 (Book) — 걷음
- 정의: 저장된 문제지를 장으로 묶어 A4 무선제본으로 찍던 원장 전용 '책 만들기'(표지만 항목 · 다 만든 책 · 장 · 판 · 책등 · 책등 글꼴 · 목차 · 내지 구성 지문).
  **2026-12-16(0.9.111)에 화면·코드·DB 표를 모두 걷었다** — sql/142·143, 옛 sql/76~78 은 `sql/archive/`. 낱말 뜻은 git 기록(0.9.110 이전 이 문서)에 남아 있다
- 남긴 것: 인쇄 엔진의 `breakBefore`·`padPagesTo`·`PagePlan.blank`·`blockPagesOf`(lib/print/paginate.ts), 표지 꼬리 `' - 정답 및 해설'`(lib/problem-paper/cover.ts)
- 문제지 고치기 상태 응답의 `in_book`·`workbook` 키는 배포 전에 열어 둔 탭을 위해 늘 `false` 로 남는다(sql/142) — 앱은 읽지 않는다

## 칸선 없는 나란히 표 (verse table)
- 정의: 향찰과 해독, 한시와 번역처럼 원문과 풀이를 줄 맞춰 나란히 적은 글을 담는 두 칸 표. 칸선 없이 그리고 글자 크기는 본문과 같다. 공백·탭으로 줄을 맞추면 화면이 한 칸으로 접어 뭉개지므로 이 표로만 담는다
- 코드에서의 사용: `<table data-layout="verse">`, `VERSE_LAYOUT`(sanitize-problem.ts), `VerseTableAttribute`(편집기), 적재 도구 `layout-lint.cjs` 의 `toVerseTables`
- 관련 파일: src/lib/sanitize-problem.ts, src/components/problem-editor/VerseTableAttribute.ts, src/styles/problem-paper.css

## 문제집 서식 (workbook markup)
- 정의: 작품 전문 · 개념 본문이 평가문제집 쪽처럼 보이게 하는 표시 일곱 가지 — 말머리 상자 · 어휘 풀이 표 · 여백 해설 표 · 흐름 목록(화살표 도식) · 형광펜 · 구절 풀이 · 표식. 문항 정화기는 하나도 받지 않는다
- 코드에서의 사용: `CALLOUT_TONES`·`CALLOUT_PRESETS`·`GLOSS_LAYOUT`·`VOCAB_LAYOUT`·`REFERENCE_TABLE_LAYOUTS`(workbook-markup.ts), `sanitizeReferenceHTML`, `WORKBOOK_EXTENSIONS`
- 관련 파일: src/lib/workbook-markup.ts, src/lib/sanitize-reference.ts, src/styles/reference-sheet.css, src/components/problem-editor/WorkbookExtensions.ts

## 말머리 상자 (callout)
- 정의: 문제집의 '학습 목표'·'핵심 포인트'·'쌤의 비밀 노트' 같은 이름 붙은 색 상자. 이름은 책에 인쇄된 그대로(24자까지), 색은 갈래 여덟 가지
- 코드에서의 사용: `<blockquote data-callout="학습 목표" data-tone="goal">`, `CalloutAttribute`(편집기)
- 관련 파일: src/lib/workbook-markup.ts, src/styles/reference-sheet.css

## 여백 해설 (gloss)
- 정의: 작품 원문(연·문단) 옆에 붙는 출판사 해설('→ 1~2연: …'). 원문 칸 · 해설 칸 두 칸 표로 담고, 화살표는 화면이 그린다. 참고자료로 보낼 때는 해설 칸을 걷는다
- 코드에서의 사용: `<table data-layout="gloss">`, `GLOSS_LAYOUT`, `stripWorkbookNotes`
- 관련 파일: src/lib/workbook-markup.ts, src/lib/reference-texts/workbook-plain.ts

## 어휘 풀이 표 (vocab table)
- 정의: 낱말 칸 · 풀이 칸 두 칸 표(한자는 `<small>`). 화면은 밑줄 친 낱말 바로 밑에 풀이를 놓는다
- 코드에서의 사용: `<table data-layout="vocab">`, `VOCAB_LAYOUT`
- 관련 파일: src/lib/workbook-markup.ts, src/styles/reference-sheet.css

## 구절 풀이 (phrase note)
- 정의: 구절 바로 밑(또는 위)에 붙는 작은 글씨 풀이. 자습서의 행간 풀이('푸른 파도가' 밑 '시각적 심상', '우리 집 현관' 위 '항구')다. 연·문단 옆에 붙는 여백 해설과 달리 구절 하나에 붙는다. 밑줄은 따로 `<u>` 라 줄 전체에 밑줄을 긋고 그 안의 구절에만 달 수 있다. 참고자료로 보낼 때는 풀이 글자를 뺀다
- 코드에서의 사용: `<span data-note="…">`, 위면 `data-note-pos="over"`, `PhraseNoteMark`(편집기), `isPhraseNote`, `PHRASE_NOTE_MAX`
- 관련 파일: src/lib/workbook-markup.ts, src/components/problem-editor/WorkbookMarks.ts, src/components/problem-editor/PhraseNoteControls.tsx, src/styles/reference-phrase-marks.css

## 낱말 뜻풀이 (vocab note)
- 정의: 구절 풀이 가운데 낱말의 사전식 뜻인 것. 구절의 역할을 풀어 주는 **설명**(구절 해설)과 갈래가 다르다. 보기 화면은 낱말 오른쪽 위 ✦ 만 찍고 뜻은 글 끝 **어휘 목록**에 모은다. 어휘 풀이 표(`table[data-layout="vocab"]`)와는 다른 것이다 — 표는 본문에 저장된 표이고 목록은 그릴 때 만든다
- 코드에서의 사용: `<span data-note="…" data-note-kind="vocab">`, `NOTE_KIND_VOCAB`, `isNoteKind`, `appendVocabList`, `EXPLANATION_NOTE_SELECTOR`(자리를 재는 쪽은 설명뿐이다)
- 관련 파일: src/lib/reference-texts/vocab-list.ts, src/lib/workbook-markup.ts, src/styles/reference-phrase-marks.css

## 표식 (shape mark)
- 정의: 낱말에 그리는 □ ○ △ ◇ ☆ 다섯 가지. □ ○ 는 낱말을 두르고 △ ◇ ☆ 는 낱말 앞 작은 기호와 점선 밑줄이다. 범례('□: 수고로운 현실')는 새 표시 없이 여백 해설 칸에 글로 적는다. 문항의 네모 표시(`<code>`)와 □ 는 모양이 같지만 표식은 참고자료에만 있다
- 코드에서의 사용: `<span data-shape="box|circle|triangle|diamond|star">`, `ShapeMark`(편집기), `SHAPE_KINDS`, `SHAPE_LABELS`, `SHAPE_GLYPHS`
- 관련 파일: src/lib/workbook-markup.ts, src/components/problem-editor/WorkbookMarks.ts, src/styles/reference-phrase-marks.css

## 묶음 · 부분 (bundle · part)
- 정의: 평가문제집 개념의 **묶음**은 단원 총괄(단원 전체를 아우르는 글 하나)과 제재 정리(지문마다 하나)다. **부분**은 묶음에 든 낱개 개념이다. 부분은 지우지 않고 목록·트리·고르기에서 숨기며 주소로만 열린다. 묶음을 지우면 부분도 함께 지워진다
- 코드에서의 사용: `reference_texts.part_of`, `bundle_digest`(도구 전용), `isReferenceBundle`, `referenceDeletePrompt`, 열쇠 `평가문제집|<교과서>|<학년-학기>|묶음|…`
- 붙은 글(0.9.79, sql/102): 제재 정리는 작품 전문 맨 위, 단원 총괄의 **여백 글**은 총괄 오른쪽 칸에 그려진다(`attached_to`, 붙은 곳을 지우면 비워진다). 목록에는 안 보이고 `fetchReferenceAttachments` · `referenceAttachSlot` · `ReferenceAttachedBody` 가 그린다
- 관련 파일: src/lib/reference-texts/bundle.ts, src/lib/reference-texts/queries.ts, sql/98_reference_texts_part_of.sql, ~/.claude/tools/regroup-concepts.js

## 흐름 목록 (flow list)
- 정의: 화살표 도식(전 ↓ 중 ↓ 후, 화자 → 청자)을 담는 점 목록. 항목마다 상자, 사이에 화살표를 화면이 그린다
- 코드에서의 사용: `<ul data-flow="down|right">`, `FlowAttribute`
- 관련 파일: src/lib/workbook-markup.ts, src/styles/reference-sheet.css

## 각주 (footnote)
- 정의: 지문·〈보기〉 끝에 `* 낱말 : 풀이` 꼴로 단 단어 설명. 참고사항이라 작은 글씨로 찍는다(데이터는 그대로, 그릴 때 알아본다)
- 코드에서의 사용: `markFootnotes`, `FOOTNOTE_CLASS`(`pb-note`)
- 관련 파일: src/lib/problem-bank/footnotes.ts, src/styles/problem-paper.css

## 이어지는 조각 (continues)
- 정의: 긴 지문 문단이 단·쪽 끝에서 잘려 다음 블록으로 이어지는 앞쪽 조각. 같은 문단이라 조각 사이에 문단 간격을 두지 않는다
- 코드에서의 사용: `PassagePartBlock.continues`, CSS `.pb-passage-part--continues`
- 관련 파일: src/hooks/usePaperSplit.ts, src/lib/problem-paper/part-split-plan.ts

## 문항 단위 (question unit)
- 정의: 문항을 단 끝에서 자를 수 있는 가장 작은 덩어리. 머리(번호 + 발문 첫 조각)·발문 조각·그림·선지 하나·표 선지·빈칸·교사용 답이다. 자르는 자리는 단위 사이뿐이다
- 코드에서의 사용: `QuestionUnit`, `PaperProblemBlock.units`·`range`·`tight`, `questionCuts`
- 관련 파일: src/lib/problem-paper/question-units.ts, src/lib/problem-paper/split-target.ts, src/components/problem-paper/PaperQuestion.tsx

## 시험지 디자인 (paper design · look)
- 정의: 문제지 보기 화면에서 고르는 인쇄 모양. `기본`(지금까지의 모양) · `수능형`(수능 시험지 문법) · `내신형`(중·고등학교 내신 시험지 문법). 문제지·교사용·답지에 함께 걸리고, 고른 값은 그 컴퓨터(localStorage)에 기억된다. 문제지에 저장하지 않는다. 기본이면 DOM 이 예전과 글자 그대로 같다
- 코드에서의 사용: `PaperDesign`('classic'·'exam'·'school'), `PaperLook`('exam'·'school' — 기본은 없음), `lookOf`, 렌더러의 선택 인자 `look`, CSS 범위 `.pb-look`·`.pb-look--exam`·`.pb-look--school`·`.pb-look--fallback`(디자인 글꼴을 못 받아 기기 글꼴로 찍는 판), `useLookFonts`
- 관련 파일: src/lib/problem-paper/paper-look.ts, src/lib/problem-paper/print-layout-pref.ts, src/hooks/useLookFonts.ts, src/components/problem-paper/PaperDesignToggle.tsx, src/components/problem-paper/look/, src/styles/paper-look*.css

## 선지 묶음 (choice group)
- 정의: 수능형·내신형에서 짧은 선지들을 한 줄(`row`)이나 세 칸(`grid`, 수능형만)에 함께 놓으려고 하나로 묶은 문항 단위(선지 수는 정해져 있지 않다 — 글자 폭 어림으로 정한다). 배치는 단위를 만들 때 한 번 정해 단위에 싣는다. 머리 바로 뒤 묶음 앞은 '최후의 자리' — 안 자르면 문항이 줄어 찍힐 때만 자른다
- 코드에서의 사용: `QuestionUnit` 의 `{ kind: 'choice-group', layout }`, `choiceGroupLayout`, `questionLastResortCuts`, `PartMeasure.lastResortCuts`·`grouped`, `layoutOrder`·`settler`(축소될 묶음 문항은 후보마다 끝까지 잘라 본다)
- 관련 파일: src/lib/problem-paper/choice-layout.ts, src/lib/problem-paper/question-units.ts, src/lib/problem-paper/part-split-plan.ts

## 오류 신고 (problem report)
- 정의: 선생님이 문제지를 풀리다(또는 문제 은행에서) 찾은 문항 오류를 원장에게 알리는 기록. 신고 때의 문항 모습(스냅샷)·문제지 제목·문제지 안 번호를 복사해 두어 문항이 다시 올라와도 무엇을 신고했는지 남는다. 처리(고침·반려)는 원장만
- 코드에서의 사용: `ProblemReport`, `ReportCategory`(answer·text·passage·figure·tag·source·other — tag 는 작품·단원·영역 꼬리표, source 는 출처·원래 번호 줄, sql/114), `ReportStatus`(open·fixed·rejected), `reportPlaceLabel`, `notified_at`, `tags`(신고 때 원본 문항의 작품·단원·영역·문법 태그, `parseReportTags`·`reportTagLines`), `reportSourceLabel`(출처 줄 — 스냅샷 출처로 카드와 같은 규칙), `ReportState`(태그·출처 신고 창이 보여 주는 지금 상태 + 지문 `token`, `useReportState`)
- 관련 파일: sql/113_problem_reports.sql, sql/114_problem_report_tag_source_categories.sql, src/lib/problem-report/, src/components/problem-report/, src/app/(main)/problems/reports/page.tsx, src/app/api/notify-problem-report/route.ts

## 미니 모의고사 (mini mock)
- 정의: 중1·중2·중3 이 매주 보는 짧은 모의고사. 2027년부터 교육청 고1 학력평가에서 회차마다 지문 묶음을 뽑아 조립한다(그 전은 마더텅 시험지). 한 벌 = (학원연도, 회차 번호). 자리(slot) 다섯 — 화작 3 · 문법 2 · 독서 4 · 문학 3 · 독서2 3 — 를 학년판(edition)마다 골라 쓴다: 중3 화작·문법·독서·문학(12) / 중2 화작·독서·문학(10) / 중1 화작·독서·독서2(10). 선생님 한 명이 확인하면(또는 시험 5일 전 자동) 확정되고 학년판 문제지 세 장과 학원 시스템 회차가 생긴다
- 코드에서의 사용: `MiniMockSlot`, `MiniMockGrade`, `MINI_MOCK_EDITION_SLOTS`, `MiniMockPreview`, `MiniMockGroup`(fresh = 지금도 후보인가), `miniMockRoundLabel`('27-03회'), 표 `exam.mini_mock_detached`(지문에서 떨어져 나간 문항 — 단독 문법 후보에서 뺀다)·`exam.mini_mock_sets`·`mini_mock_set_groups`·`mini_mock_papers`
- 만든 날짜: 문제지 머리글의 'N학년도'는 문제지를 만든 날짜(`problem_papers.created_at`)의 연도로 찍힌다. 그래서 확정할 때 이 날짜를 그 학원연도 안으로 맞춘다 — 전해 12월에 확정하면 1월 1일, 해를 넘겨 확정하면 12월 31일로 남고 문제지 목록에도 그 날짜 자리에 선다. 실제로 확정한 때는 `mini_mock_sets.confirmed_at` 이다
- 관련 파일: sql/138_mini_mock.sql, src/lib/mini-mock/, src/components/mini-mock/, src/app/(main)/problems/mini-mock/page.tsx, src/app/api/mini-mock/

## 데일리 테스트 (daily test)
- 정의: 수업에서 바로 뽑아 보는 짧은 시험지를 모은 메뉴. 미니 모의고사와, 주차별 테스트지가 있는 자체교재(THE ARA 어휘 17~23 등)가 들어 있다. 교재 테스트지는 만들어 둔 PDF 를 여는 것이라 문제 은행 문항이 아니다. 성적은 학원 시스템의 주간 테스트 › 어휘 테스트(17·18은 중등, 19~23은 고등)에 회차마다 적는다
- 종류(series): 책을 묶는 이름 — THE ARA 어휘·어휘·문학·문법. 사이드바에는 종류만 보이고 누르면 권이 펼쳐진다. 책 제목은 '종류 이름 + 권 번호'로 짓는다
- 코드에서의 사용: `DAILY_TEST_SERIES`, `DailyTestBook`(`slug`·`series`·`title`·`rev` = 올린 PDF 의 판·`weeks`), `DailyTestWeek`, `DAILY_TEST_BOOKS`, `dailyTestPath`, `DailyTestKind`(test·answer), `DailyTestPick`(화면에서 고른 파일 — 주차 또는 전체 + 종류)
- 관련 파일: src/lib/daily-test/, src/components/daily-test/, src/app/(main)/daily-tests/[book]/page.tsx

## 자동 적재 작업 (auto-ingest job)
- 정의: 관리자센터 내신 분석에 올린 시험지 사진 한 벌을 기출 초안으로 만들어 문제은행에 넣기까지의 작업 하나(분석마다 살아 있는 작업은 하나). 상태는 대기 → 진행중 → 확인대기 → 완료 이고, 그 밖에 건너뜀·보류(머리글이 분석과 다름)·실패(세 번 못 읽음)·취소(분석이 지워짐·올린 선생님 퇴직)·만료(확인 30일 지남)·버림(선생님이 버림)으로 끝난다. 화면 이름은 '사진 전사'
- 코드에서의 사용: 표 `exam.auto_ingest_jobs`, `AutoIngestJob`, `AutoIngestState`, `AutoIngestReason`, `AutoIngestJobView`(화면에 보내는 모양 — 임대 토큰·묶음 결과 없음), `AutoIngestListItem`, `stateLabel`, 스위치 `AUTO_INGEST_ENABLED`, 은행 출처 표시 `ocr_meta.auto_ingest`({job, confirmedBy, answerSources} — 이 열쇠가 있으면 기출 공유가 가져가지 않는다)
- 관련 파일: sql/145_auto_ingest_jobs.sql, src/lib/auto-ingest/, src/app/api/auto-ingest/, src/app/api/cron/auto-ingest/route.ts, src/app/(main)/problems/auto-ingest/

## 확인할 곳 (review spot)
- 정의: 초안에서 선생님이 시험지와 견줘 볼 자리(경고 단계 warn·block). 넣기를 잠그지 않는다 — 잠그는 것은 본문·선지가 비어 넣을 수 없는 block 뿐이고, 그 자리를 고치면 풀린다. 표기만 다른 것은 세지 않는다
- 코드에서의 사용: `reviewSpotCount`, `AutoIngestWarning.level`, `reading_conflict`(두 묶음이 다르게 읽음)
- 관련 파일: src/lib/auto-ingest/review-edits.ts, src/lib/auto-ingest/reading-diffs.ts, src/lib/auto-ingest/unread.ts

## 초안 (draft)
- 정의: 자동 적재 작업이 사진으로 만든, 아직 문제은행에 넣지 않은 시험 한 벌(출처·쪽·지문·문항·경고). 선생님이 확인 화면에서 정답·배점·유형·작품명과 본문·선지·번호·딸린 지문을 고치고 문항·지문을 뺄 수 있고, 고칠 때마다 판 번호(`draft_rev`)가 오른다 — 다른 곳에서 먼저 고쳤으면 저장이 `stale_rev` 로 거절된다. 경고 단계 `block`(넣기 막음)이 하나라도 있으면 넣을 수 없다
- 코드에서의 사용: `AutoIngestDraft`, `DraftPassage`, `DraftProblem`, `DraftFigure`(쪽 비율 좌표), `AutoIngestWarning`(level info·warn·block), `DraftEdit`(answer·points·type·work·html·choices·number·passage·remove — 화면은 초안 전체가 아니라 고친 것만 보낸다), `applyDraftEdits`, `draftRev`, `confirmBlockReasons`
- 관련 파일: src/lib/auto-ingest/types.ts, src/lib/auto-ingest/draft-schema.ts(sql/145 거울), src/lib/auto-ingest/draft-edits.ts, src/lib/auto-ingest/review-edits.ts

## 정답 근거 (answer source)
- 정의: 초안 문항의 정답을 어디서 정했는가. 넷뿐이다 — '맞은 문항의 고른 번호'(채점 표시가 맞은 문항에 학생이 고른 번호) · '고쳐 적은 답'(틀린 문항 옆에 고쳐 적은 답) · '비움'(못 찾음 — 서술형은 늘 비움) · '선생님 입력'(확인 화면에서 고친 값). 정답이 비면 근거는 반드시 '비움'(그 역도). 확인 화면은 정답 칸 옆에 꼬리표(채점 표시·고쳐 적은 답·정답 없음·선생님 입력)로 글과 함께 보인다
- 코드에서의 사용: `AnswerSource`, `ANSWER_SOURCES`, `DraftProblem.answerSource`, `AnswerSourceBadge`, 은행에 넣으면 `ocr_meta.auto_ingest.answerSources`(문항 번호 → 근거)
- 관련 파일: src/lib/auto-ingest/answers.ts, src/lib/auto-ingest/types.ts, src/components/auto-ingest/AnswerSourceBadge.tsx
