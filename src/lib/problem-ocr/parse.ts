import { sanitizeInlineHTML, sanitizeProblemHTML } from '@/lib/sanitize-problem';
import { longestKnownPrefix, type AreaTreeNode } from '@/lib/problem-bank/area-tree';
import {
  formatGrammarPath, GRAMMAR_DEPTH_MAX, GRAMMAR_TREE, normalizeGrammarPaths,
} from '@/lib/problem-bank/grammar-tree';
import { UNIT_DEPTH_MAX } from '@/lib/problem-bank/unit-tree';
import {
  normalizePassageWorks, normalizeWorkLabel, splitWorkTitles, WORKS_MAX,
} from '@/lib/problem-bank/work-title';
import { normalizeOcrPassageHtml, normalizeOcrStemHtml } from './normalize-html';
import type { PassageWork, QuestionType } from '@/types/problem-bank';
import {
  OCR_CHOICE_MAX, OCR_HTML_MAX, OCR_MAX_FIGURES_PER_ITEM, OCR_MAX_ITEMS_PER_BATCH, OCR_MAX_WARNINGS,
  OCR_MAX_WORKS_PER_ITEM, PHOTO_LABEL_MAX,
} from './constants';
import {
  int, isRecord, isOverLength, normalizeChoice, normalizeWork, nullableStr,
  figureNeed, figureUnseen, parseBox, parseFigure, QUESTION_TYPES, str, stripChoiceMarker,
} from './parse-values';
import { markupLost, photoEquivalentTags, preparedLost, sameMarkup } from './photo-markup';
import { discardedFields } from './discarded-fields';
import { canonicalFigureIndices, fieldChanged, figurePairingBroken, type FidelityField } from './field-fidelity';
import type { OcrDraft, OcrFigure, OcrItem } from './schema';
import {
  reconcileFigurePlaceholders, remapFigurePlaceholders,
} from '@/lib/problem-bank/figure-placeholders';
import { normalizeLabel, tidyPhotoLabel } from './merge-keys';
import { notationWarning, yetHangulPageWarnings } from './yet-hangul-pages';
import { finalizeYetHangul } from '@/lib/yet-hangul';
import { pushDraftWarning as pushWarning, type DraftWarning } from './warnings';

/**
 * AI 출력(JSON 문자열) → 검증된 초안.
 *
 * ⚠️ 검증기는 **관대하지 않다.** 여기서 나온 값이 그대로 DB 에 들어가고 문제지로 인쇄된다.
 *    모양이 이상한 항목은 버리고 경고로 알린다 — 조용히 통과시키면
 *    "읽었다는데 내용이 이상한" 문항이 아카이브에 쌓인다.
 *
 * 원칙은 **구조는 엄격, 항목은 관대**다.
 *  - 전체 모양(`{ items: [...] }`)이 깨졌으면 `null` — 호출부가 "형식 오류"로 처리한다.
 *  - 항목 하나가 이상하면 그것만 버리고 나머지는 살린다(한 묶음을 통째로 잃지 않는다).
 *
 * 이 함수가 **정화(sanitize)의 첫 관문**이다. AI 출력은 신뢰 경계 밖이라
 * DB 로 가기 전에 여기서 반드시 한 번 거른다.
 */

/** 파서에 넘길 맥락 — 이 묶음이 무엇을 보냈는지 알아야 헛것을 걸러낼 수 있다 */
export interface ParseContext {
  /** 이 묶음에 실제로 보낸 쪽 번호들 */
  pages: number[];
  /** 영역 세트 트리. 비어 있으면 영역 검증을 건너뛴다 */
  areaTree?: AreaTreeNode[];
  /** 교과서 단원 트리. 비어 있으면 단원 검증을 건너뛴다 */
  unitTree?: AreaTreeNode[];
  /**
   * 항목 하나의 작품 상한(기본 `WORKS_MAX` = 은행 8편). 사진 자동 적재는 동의어를 서버가 합친 **뒤에** 8편으로 자르려고
   * 후보를 더 들고 온다(코덱스 6R)
   */
  maxWorks?: number;
  /**
   * 사진 자동 적재 경로(기본 false — PDF 기출 OCR 은 예전 그대로). 참이면 ① 빈 선지 칸을 **끝 칸까지 남겨** 합치기·검사까지
   * 들고 가고(못 읽은 5번 선지가 4지선다로 보이지 않게), ② 모델이 준 `answer` 를 **유형 판정 전에** 버린다
   * (정답은 채점 표식으로만 정한다 — "2,4" 같은 답이 객관식을 주관식으로 바꾸고 선지를 지우지 않게, 코덱스 14R)
   */
  photo?: boolean;
}

/** 속성 없는 빈 자리표시자 */
const BARE_PLACEHOLDER_RE = /<figure\s+data-figure\s*=\s*["']?([1-9])["']?\s*>\s*<\/figure>/gi;

/**
 * 본문의 그림 자리표시자를 **살아남은 그림에 맞춘다.**
 *
 * 두 단계다: ① 버린 그림 때문에 밀린 번호를 옮겨 붙이고, ② 그러고도 남거나 모자란
 * 번호를 실제 개수에 맞춘다. ①을 건너뛰면 1번 자리에 2번 그림이 그려진다.
 * @param html - 정화까지 끝난 본문
 * @param mapping - 옛 번호 → 새 번호 (`null` 은 버린 것)
 * @param count - 살아남은 그림 수
 * @param misplaced - 사진 경로만 — ①이 번호 밖을 바꿨으면 참으로 둔다
 * @returns 맞춰진 본문
 */
function fitFigures(
  html: string, mapping: readonly (number | null)[], count: number, misplaced?: { value: boolean },
): string {
  const remapped = remapFigurePlaceholders(html, mapping);
  // 사진 경로 — 번호만 바뀌어야 한다(그림 번호는 읽기가 견주지 않는다). 자리표시자를 맨 모양으로 다시 쓰면서 속성·안의 글·겹이
  // 바뀌었으면(`<figure data-figure="1" style>가나다</figure>` 의 글이 자리표시자 밖으로 나간다) 그림 자리를 못 믿는다(코덱스 29R).
  // 버린 그림(옮길 번호 없음)의 맨 자리표시자가 빠지는 것만은 된다 — 버린 그림은 따로 막는다(figure_need)
  const expected = html.replace(BARE_PLACEHOLDER_RE, (all, n: string) => (mapping[Number(n) - 1] ? all : ''));
  if (misplaced && !sameMarkup(expected, remapped)) misplaced.value = true;
  return reconcileFigurePlaceholders(remapped, count);
}

/**
 * 항목 하나를 검증한다. 못 쓰겠으면 null 을 돌려주고 경고를 남긴다.
 */
/**
 * 작품명 출처를 짚는 경고 — **작품 한 편마다** 부른다.
 *
 * **지문**과 **지문 없는 단독 문항** 두 곳에서 부른다 — 딸린 지문이 있는 문항은 그 이름을
 * 지문에서 물려받으므로(sql/33 트리거) 지문 쪽에서 이미 짚었고, 문항마다 또 붙이면 같은 말이
 * 문항 수만큼 늘어 경고 상한을 먹는다.
 *
 * ⚠️ `'printed'` 라고 **말했을 때만** 넘어간다. null·빠뜨림·모르는 값을 인쇄로 넘기면
 *    제목은 있는데 출처가 없는 응답이 **경고 없이** 인쇄된 이름으로 확정된다(코덱스 리뷰 3R).
 * @param warnings - 담을 목록
 * @param at - 이 항목을 가리키는 정보
 * @param work - 다듬은 작품 (구분 표시가 있으면 경고에도 적는다 — 어느 편 얘긴지 알아야 고친다)
 * @param source - 모델이 밝힌 출처
 */
function pushWorkSourceWarning(
  warnings: DraftWarning[],
  at: Omit<DraftWarning, 'message'>,
  work: PassageWork,
  source: 'printed' | 'inferred' | null,
): void {
  if (!work.title || source === 'printed') return;
  const workName = work.label ? `(${work.label}) ${work.title}` : work.title;
  pushWarning(warnings, {
    ...at,
    // ⚠️ **상한에 밀려도 남긴다**(코덱스 리뷰 3R). 인쇄된 이름과 모델이 알아본 이름을 가르는
    //    신호가 이것뿐이라, 밀려나면 확인 안 된 추측이 그대로 '표준 표기' 로 굳고 다음
    //    업로드의 작품 후보로 번진다. 다만 옛한글·병합 경고에게는 자리를 내준다
    keep: 'work',
    // 겹쳐 읽은 다음 묶음이 다른 이름·표시를 내면 이 말은 틀린 말이 된다 — 병합이 걷어낸다
    about: { work: work.title, label: work.label },
    message: source === 'inferred'
      ? `작품명을 본문으로 알아봤어요(${workName}). 맞는지 확인해 주세요.`
      : `작품명(${workName})이 인쇄된 것인지 알 수 없어요. 원본과 맞춰 주세요.`,
  });
}

/**
 * 모델이 낸 작품 목록을 다듬는다 — 작품마다 출처 경고까지 만든다.
 *
 * ⚠️ 제목이 없는 원소는 **버린다.** 지은이만 아는 작품은 어느 폴더에도 놓을 수 없고
 *    (작품 트리가 `지은이 › 작품` 두 단이다) DB 도 같은 규칙으로 버린다(`exam.normalize_works`).
 * @param raw - 모델이 낸 works
 * @param at - 이 항목을 가리키는 정보
 * @param warnings - 담을 목록 (딸린 지문이 있는 문항이면 '미뤄 둔' 목록이 온다)
 * @returns 다듬은 작품 목록
 */
function parseWorks(
  raw: unknown,
  at: Omit<DraftWarning, 'message'>,
  warnings: DraftWarning[],
  max: number = WORKS_MAX,
): PassageWork[] {
  // 모델 칸 수 상한은 기본 그대로(OCR_MAX_WORKS_PER_ITEM) — 후보를 더 들고 오는 자동 적재만 그 상한까지 받는다
  const rowCap = max > WORKS_MAX ? max : OCR_MAX_WORKS_PER_ITEM;
  const rows = Array.isArray(raw) ? raw.slice(0, rowCap) : [];
  const out: PassageWork[] = [];

  for (const entry of rows) {
    if (!isRecord(entry)) continue;
    // ⚠️ **'printed' 라고 말했을 때만** 인쇄된 것으로 친다(코덱스 리뷰 3R). null·빠뜨림·
    //    모르는 값을 인쇄로 넘기면, 제목은 있는데 출처가 없는 응답이 **경고 없이** 인쇄된
    //    이름으로 확정된다 — 문턱을 내린 대가로 얻어야 할 안전장치가 그 자리에서 사라진다
    const source = entry.title_source === 'printed' || entry.title_source === 'inferred'
      ? entry.title_source
      : null;
    const label = normalizeWorkLabel(str(entry.label, 8));
    const author = normalizeWork(nullableStr(entry.author, 60)) ?? '';

    // ⚠️ **쪼개기가 경고보다 먼저다**(코덱스 stop 리뷰). 모델이 한 칸에 `'먼 후일 · 독은
    //    아름답다'` 로 이어 적어 오면 저장되는 것은 **쪼갠 두 편**인데, 경고를 이어 붙은
    //    이름으로 만들면 그 이름이 최종 목록에 없어 `dropStaleWarnings` 가 통째로 버린다 —
    //    확인 안 된 추정 작품 두 편이 **아무 표시 없이** 들어간다.
    //    쪼개기·중복 제거·상한은 `normalizePassageWorks` 와 **같은 규칙**이어야 한다
    for (const title of splitWorkTitles(str(entry.title, 120))) {
      if (out.length >= max) break;
      if (out.some((w) => w.title === title)) continue;
      const work: PassageWork = { label, title, author };
      // ⚠️ **알아본 작품명은 우리가 짚는다** — 모델에게 경고까지 적으라고 하면 적을 때도 있고
      //    안 적을 때도 있어, 인쇄된 이름과 알아낸 이름을 화면에서 구별할 수 없다(코덱스 리뷰 2R)
      pushWorkSourceWarning(warnings, at, work, source);
      out.push(work);
    }
  }

  // 표기를 한 번 더 맞춘다(DB 의 `exam.normalize_works` 와 같은 규칙 — 한쪽만 다르면 저장값이
  // 갈라진다). 위에서 같은 규칙으로 걸렀으므로 여기서 더 걸러지는 것은 없어야 한다
  return normalizePassageWorks(out, max);
}

function parseItem(
  raw: unknown,
  ctx: ParseContext,
  pageSet: Set<number>,
  warnings: DraftWarning[],
  deferred: DraftWarning[],
): OcrItem | null {
  if (!isRecord(raw)) return null;

  const kind: 'passage' | 'problem' | null = raw.kind === 'passage'
    ? 'passage'
    : raw.kind === 'problem' ? 'problem' : null;
  if (!kind) return null;

  const ref = str(raw.ref, 16);
  if (!ref) return null;

  const page = int(raw.page);
  // 보내지 않은 쪽을 지어냈다면 그 항목은 근거가 없다 — 버린다.
  // 버린 항목에는 행이 안 생기므로 ref 를 싣지 않는다(가리킬 카드가 없다)
  if (page === null || !pageSet.has(page)) {
    pushWarning(warnings, {
      message: `보내지 않은 쪽(${page ?? '?'})을 가리킨 항목이 있어 건너뛰었어요.`,
    });
    return null;
  }

  const number = int(raw.number);
  /** 이 항목을 가리키는 정보 — 병합이 여기에 행 id 를 붙인다 */
  const at: Omit<DraftWarning, 'message'> = { ref, kind, page, number };

  // 정화 — 사진 경로는 같은 뜻의 허용 태그로 바꿔 살리고, 그래도 뜻 있는 표기를 잃으면 적어 둔다(코덱스 21R).
  // 날 칸과 저장할 칸의 글자·구조도 견준다 — 허용한 다듬기 밖에서 글이 바뀌었으면 적어 둔다(코덱스 22R, `field-fidelity.ts`)
  const lost = { value: false };
  const changed = { value: false };
  const misplaced = { value: false };
  const clean = (value: string, prepare: (h: string) => string, sanitize: (h: string) => string, field: FidelityField): string => {
    // 사진 경로는 그림 번호를 정화 전에 제자리에서 정수 표기로(`01` → `1`, 코덱스 28R)
    const input = ctx.photo ? canonicalFigureIndices(photoEquivalentTags(value)) : value;
    const before = prepare(input);
    const after = sanitize(before);
    // 다듬기(빈 문단·상자 말머리)도 정화처럼 요소·속성을 잃으면 안 된다 — 정화 전·뒤만 보면 다듬기가 지운 속성을 못 봤다(코덱스 29R)
    if (ctx.photo && (preparedLost(input, before) || markupLost(before, after))) lost.value = true;
    const stored = finalizeYetHangul(after);
    if (ctx.photo && fieldChanged(value, stored, field)) changed.value = true;
    return stored;
  };

  const rawType = str(raw.question_type, 8) as QuestionType;
  let question_type: QuestionType = QUESTION_TYPES.includes(rawType) ? rawType : '객관식';

  // ⚠️ 빈 선지를 걸러내며 압축하면 안 된다 — 정답은 **자리 번호**라 뒤 선지가 당겨지면
  //    정답이 다른 선지를 가리킨다(['A','','C','D','E'] + 정답 '3' → 3번이 D 가 된다).
  //    가운데 빈 자리는 그대로 두고 뒤쪽만 잘라 낸 뒤 경고한다(코덱스 리뷰 13R).
  const rawChoices = Array.isArray(raw.choices)
    // 선지는 `normalizeOcrPassageHtml` 을 안 타므로 옛한글을 여기서 굳힌다(정화 뒤다)
    ? raw.choices.slice(0, 5)
      .map((c) => clean(str(c, OCR_CHOICE_MAX), (h) => stripChoiceMarker(h, ctx.photo === true), sanitizeInlineHTML, 'choice'))
    : [];
  let lastChoice = rawChoices.length - 1;
  while (!ctx.photo && lastChoice >= 0 && rawChoices[lastChoice] === '') lastChoice -= 1;
  const choices = rawChoices.slice(0, lastChoice + 1);
  const blankChoices = choices
    .map((c, i) => (c === '' ? i + 1 : 0))
    .filter((n) => n > 0);
  if (blankChoices.length > 0) {
    pushWarning(warnings, {
      ...at,
      message: `${blankChoices.join(', ')}번 선지를 읽지 못했어요. 검수에서 채워 주세요.`,
    });
  }

  let answer = ctx.photo || raw.answer === null || raw.answer === undefined
    ? null
    : normalizeChoice(str(raw.answer, 200));
  if (answer === '') answer = null;

  // 객관식인데 정답이 1~5 가 아니면 주관식으로 본다.
  // 그대로 두면 채점·정답표에서 선지 번호와 대조가 어긋난다.
  if (question_type === '객관식' && answer !== null && !/^[1-5]$/.test(answer)) {
    pushWarning(warnings, {
      ...at,
      message: `정답 '${answer}' 이 선지 번호가 아니라 주관식으로 뒀어요.`,
    });
    question_type = '주관식';
  }

  const rawArea = Array.isArray(raw.area_path)
    ? raw.area_path.map((a) => str(a, 60)).filter(Boolean)
    : [];
  const area_path = rawArea.length > 0
    ? longestKnownPrefix(ctx.areaTree ?? [], rawArea)
    : [];
  if (rawArea.length > 0 && area_path.length < rawArea.length) {
    pushWarning(warnings, {
      ...at,
      message: `영역 '${rawArea.join(' > ')}' 가 분류표에 없어 일부만 남겼어요.`,
    });
  }

  const rawUnit = Array.isArray(raw.unit_path)
    ? raw.unit_path.map((u) => str(u, 80)).filter(Boolean)
    : [];
  // ⚠️ 상한(2)을 반드시 넘긴다 — 트리를 못 읽은 환경에서는 검증 없이 통과하는데,
  //    3단이 그대로 들어가면 DB 의 cardinality CHECK 에 걸려 저장이 통째로 실패한다
  const unit_path = rawUnit.length > 0
    ? longestKnownPrefix(ctx.unitTree ?? [], rawUnit, UNIT_DEPTH_MAX)
    : [];
  if (rawUnit.length > 0 && unit_path.length < rawUnit.length) {
    pushWarning(warnings, {
      ...at,
      message: `단원 '${rawUnit.join(' > ')}' 가 교과서 단원표에 없어 일부만 남겼어요.`,
    });
  }

  // ⚠️ 작품명은 **여기서** 다듬는다. 저장 경로(save.ts)는 모델 값을 그대로 넣으므로
  //    여기서 안 하면 「동백꽃」·동백꽃·"동백꽃" 이 서로 다른 작품으로 쌓인다
  const passage_ref = nullableStr(raw.passage_ref, 16);
  // 딸린 지문이 있는 문항의 출처 경고는 **미뤄 둔다**(지문 쪽에서 짚었으므로 대개 버려진다) —
  // 그 참조가 끝내 안 풀려 **단독 문항이 되면** `parseOcrDraft` 가 이것을 꺼내 쓴다
  // (코덱스 리뷰 4R). 출처(`title_source`)는 여기서만 알 수 있어 그때 다시 만들 수 없다
  const deferWorks = kind === 'problem' && Boolean(passage_ref);
  const works = parseWorks(raw.works, at, deferWorks ? deferred : warnings, ctx.maxWorks);

  // 문법은 경로가 **여러 개**라 하나씩 검증한다. 마스터가 코드 상수라 트리가 늘 있고,
  // 그래서 area/unit 과 달리 '트리를 못 읽어 통과' 하는 길이 없다

  const rawGrammar = Array.isArray(raw.grammar_paths) ? raw.grammar_paths : [];
  const kept: string[] = [];
  const dropped: string[] = [];
  for (const entry of rawGrammar) {
    const path = Array.isArray(entry) ? entry.map((g) => str(g, 60)).filter(Boolean) : [];
    if (path.length === 0) continue;
    const known = longestKnownPrefix(GRAMMAR_TREE, path, GRAMMAR_DEPTH_MAX);
    if (known.length === 0) dropped.push(path.join(' > '));
    else kept.push(formatGrammarPath(known));
  }
  const grammar_paths = normalizeGrammarPaths(kept);
  if (dropped.length > 0) {
    pushWarning(warnings, {
      ...at,
      message: `문법 분류 '${dropped.join("', '")}' 가 분류표에 없어 뺐어요.`,
    });
  }

  // ⚠️ 길이를 **자르기 전에** 잰다. 예전에는 6,000자에서 말없이 잘라내어, 쪽을 넘어가는
  //    긴 지문의 뒷부분이 사라지고도 아무 표시가 없었다 — 선생님은 AI 가 안 읽은 줄 알았다
  if (isOverLength(raw.html, OCR_HTML_MAX) || isOverLength(raw.stem_html, OCR_HTML_MAX)) {
    pushWarning(warnings, {
      ...at,
      message: '본문이 너무 길어 뒷부분이 잘렸어요. 원본과 대조해 이어 붙여 주세요.',
    });
  }

  // 그림 좌표. 못 알아본 것은 버리되 **자리표시자 번호를 옮겨 붙인다** —
  // 그냥 버리면 뒤엣것이 앞으로 당겨져 1번 자리에 2번 그림이 그려진다
  const rawFigures = (Array.isArray(raw.figures) ? raw.figures : [])
    .slice(0, OCR_MAX_FIGURES_PER_ITEM);
  const figures: OcrFigure[] = [];
  const figureMap = rawFigures.map((entry) => {
    // 그림마다 **자기 쪽**을 쓴다 — 쪽을 넘어가는 지문을 한 항목으로 내면 다음 쪽 그림이
    // 시작 쪽에서 잘려 엉뚱한 자리가 들어간다(업로드는 성공하므로 아무도 못 알아챈다)
    const box = parseFigure(entry, pageSet, page, ctx.photo === true);
    // push 가 돌려주는 새 길이가 곧 새 1-based 번호다
    return box ? figures.push(box) : null;
  });
  if (figures.length < rawFigures.length) {
    pushWarning(warnings, {
      ...at,
      message: '그림 위치를 못 읽어 그 그림이 빠졌어요. 검수에서 직접 잘라 넣어 주세요.',
    });
  }

  // 그림 맞추기는 반환 전에 — 그림 자리가 흔들렸는지(`misplaced`)를 아래 칸에서 읽는다(코덱스 29R)
  const fitMisplaced = ctx.photo ? misplaced : undefined;
  const htmlOut = fitFigures(
    clean(str(raw.html, OCR_HTML_MAX), normalizeOcrPassageHtml, sanitizeProblemHTML, 'passage'),
    kind === 'passage' ? figureMap : [],
    kind === 'passage' ? figures.length : 0,
    fitMisplaced,
  );
  const stemOut = fitFigures(
    clean(str(raw.stem_html, OCR_HTML_MAX), normalizeOcrStemHtml, sanitizeProblemHTML, 'stem'),
    kind === 'problem' ? figureMap : [],
    kind === 'problem' ? figures.length : 0,
    fitMisplaced,
  );

  return {
    kind,
    ref,
    page,
    box: parseBox(raw.box),
    passage_ref,
    number,
    // 머리글은 **여기서** 다듬는다 — 중복 판정 키(merge-keys)와 같은 글자를 써야
    // 겹쳐 읽은 같은 지문이 표기 차이로 둘로 갈라지지 않는다
    label: (ctx.photo ? tidyPhotoLabel(nullableStr(raw.label, PHOTO_LABEL_MAX)) : normalizeLabel(nullableStr(raw.label, 40))) || null,
    works,
    // ⚠️ 다듬기가 **정화보다 먼저**다. 정화기는 허용 목록 밖 data-box 를 되돌릴 수 없게
    //    지우므로, 순서가 바뀌면 모델이 낸 '(가)' 상자 표시가 조용히 사라진다
    // ⚠️ 자리표시자를 **실제 그림 수에 맞춘다.** 모델이 한쪽만 내는 일이 흔한데,
    //    어긋난 채 저장하면 없는 그림을 찾다 빈칸이 되거나 잘라 둔 그림이 안 나온다
    html: htmlOut,
    continued: raw.continued === true,
    continues: raw.continues === true,
    question_type,
    // 사진 자동 적재만 묻는 칸 — 참일 때만 싣는다(다른 스키마의 결과는 예전 모양 그대로)
    ...(kind === 'problem' && raw.essay_section === true ? { essay_section: true } : {}),
    // 잘린 본문 표시 — 위 경고는 묶음마다라 병합 뒤 그 조각이 남았는지 모른다(코덱스 13R).
    // 두 글 칸 중 하나라도 넘치면 단다 — 사진 경로는 주인이든 아니든 어느 읽기의 잘림이든 막는다(코덱스 24R)
    ...(isOverLength(raw.html, OCR_HTML_MAX) || isOverLength(raw.stem_html, OCR_HTML_MAX) ? { truncated: true as const } : {}),
    // 사진 경로만 — 버린 그림까지 센 기대 그림(코덱스 16R)
    ...(ctx.photo ? { figure_need: figureNeed(raw, pageSet, page) } : {}),
    ...(ctx.photo && figureUnseen(raw, pageSet).length > 0 ? { figure_unseen: figureUnseen(raw, pageSet) } : {}),
    // 사진 경로만 — 항목 종류가 버리는 칸에 값이 들었다(문항의 html · 지문의 stem_html …) — 말없이 버리지 않고 막는다(코덱스 25R)
    ...(ctx.photo && discardedFields(raw, kind).length > 0 ? { field_discarded: discardedFields(raw, kind) } : {}),
    // 사진 경로만 — 날 칸의 그림 자리표시자 짝이 깨졌다(같은 번호 두 자리 · 없는 그림, 코덱스 22R)
    ...(ctx.photo && (misplaced.value
      || figurePairingBroken(str(kind === 'passage' ? raw.html : raw.stem_html, OCR_HTML_MAX), rawFigures.length))
      ? { figure_misplaced: true as const } : {}),
    stem_html: stemOut,
    choices,
    answer,
    has_figure: raw.has_figure === true || figures.length > 0,
    figures,
    area_path,
    unit_path,
    grammar_paths,
    // ⚠️ 맨 끝에 둔다 — 위의 html·stem_html 칸을 정화한 **뒤에** 읽어야 한다
    ...(lost.value ? { markup_lost: true as const } : {}),
    ...(changed.value ? { content_changed: true as const } : {}),
  };
}

/** 앞서 같은 ref 로 온 항목(새 ref 를 받은 것까지)이 모두 문항이고 번호가 다 다른가 — 같은 번호면 같은 문항을 두 번 읽은 것이다 */
function distinctProblem(item: OcrItem, items: readonly OcrItem[]): boolean {
  const same = items.filter((i) => i.ref === item.ref || i.ref.startsWith(`${item.ref}~`));
  return item.kind === 'problem' && same.every((i) => i.kind === 'problem' && i.number !== item.number);
}

/** 묶음 안에서 안 쓰인 ref(원래 ref + '~N') — 응답의 모든 ref(`reserved`)를 먼저 비켜 간다: 뒤에 올 진짜 ref 와 겹치면 그 항목이 버려진다(코덱스 16R) */
function freshRef(ref: string, refs: ReadonlySet<string>, reserved: ReadonlySet<string>): string {
  let n = 2;
  while (refs.has(`${ref}~${n}`) || reserved.has(`${ref}~${n}`)) n += 1;
  return `${ref}~${n}`;
}

/**
 * OCR 응답 원문을 검증된 초안으로 바꾼다.
 * @param raw - `generateDraft` 가 돌려준 검증 전 JSON 문자열
 * @param ctx - 이 묶음의 맥락(보낸 쪽, 영역 트리)
 * @returns 초안. 전체 모양이 깨졌으면 null
 */
export function parseOcrDraft(raw: string, ctx: ParseContext): OcrDraft | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.items)) return null;

  // 모델이 스스로 적은 경고 — 어느 항목인지는 모델 말 안에만 있다(프롬프트가 쪽·번호를
  // 함께 적으라고 시킨다). 우리가 붙일 수 있는 위치 정보는 없으므로 메시지만 담는다
  const warnings: DraftWarning[] = Array.isArray(parsed.warnings)
    ? parsed.warnings
      .map((w) => str(w, 300)).filter(Boolean)
      .slice(0, OCR_MAX_WARNINGS)
      // `fromModel` — 상한이 찼을 때 **가장 먼저 밀려나는** 경고다(코덱스 리뷰 2R).
      // 우리 파서가 낸 경고는 '선지를 못 읽었다' 처럼 무엇이 빠졌는지 아는 말이라
      // 모델의 자유 서술보다 값이 크다
      .map((message) => ({ message, fromModel: true }))
    : [];

  const pageSet = new Set(ctx.pages);
  const items: OcrItem[] = [];
  const refs = new Set<string>();
  const deferredWorkWarnings = new Map<string, DraftWarning[]>();
  // 응답에 적힌 ref 전부(파서와 같은 다듬기) — 사진 경로가 새 ref 를 지을 때 비켜 간다
  const reserved = new Set(parsed.items.map((r) => (isRecord(r) ? str(r.ref, 16) : '')).filter(Boolean));

  for (const rawItem of parsed.items.slice(0, OCR_MAX_ITEMS_PER_BATCH)) {
    // ⚠️ 항목별 경고는 **따로 받는다.** 곧바로 본 목록에 넣으면, 그 항목이 아래에서
    //    중복으로 버려질 때 경고에 남은 ref 가 **살아남은 다른 항목**으로 풀려
    //    엉뚱한 카드에 "선지가 비었어요" 가 붙는다(코덱스 리뷰 P2).
    const itemWarnings: DraftWarning[] = [];
    // 딸린 지문이 있는 문항의 작품명 출처 경고 — 참조가 안 풀릴 때만 쓴다
    const deferred: DraftWarning[] = [];
    const item = parseItem(rawItem, ctx, pageSet, itemWarnings, deferred);
    if (!item) {
      for (const w of itemWarnings) pushWarning(warnings, w);
      continue;
    }

    // 사진 경로: 번호가 다른 두 문항이 ref 하나를 나눠 쓰면 뒤엣것에 새 ref 를 준다 — 문항은 지문처럼 참조되지 않으므로
    // 어느 쪽을 가리키는지 헷갈릴 일이 없고, 버리면 읽은 문항이 말없이 빠진다(코덱스 15R)
    if (ctx.photo && refs.has(item.ref) && distinctProblem(item, items)) {
      const fresh = freshRef(item.ref, refs, reserved);
      for (const w of [...itemWarnings, ...deferred]) if (w.ref === item.ref) w.ref = fresh;
      item.ref = fresh;
    }
    // 같은 ref 가 두 번 오면 뒤에 오는 참조가 어느 쪽을 가리키는지 알 수 없다 — 먼저 온 것을 남긴다
    if (refs.has(item.ref)) {
      pushWarning(warnings, {
        message: '같은 항목을 두 번 읽어 뒤엣것을 버렸어요.',
        page: item.page,
      });
      // 버린 쪽의 경고는 **ref 를 떼고** 남긴다 — 남은 항목을 가리키면 거짓이 되지만,
      // 통째로 지우면 그 읽기에서만 보인 문제가 조용히 사라진다
      for (const w of itemWarnings) pushWarning(warnings, { ...w, ref: undefined });
      continue;
    }

    for (const w of itemWarnings) pushWarning(warnings, w);
    // 못 바꾼 `⟦ ⟧` 는 **여기서** 넣는다 — 끝에 몰면 경고 상한에 밀려 잘린다
    const notation = notationWarning(item);
    if (notation) pushWarning(warnings, notation);
    refs.add(item.ref);
    if (deferred.length > 0) deferredWorkWarnings.set(item.ref, deferred);
    items.push(item);
  }

  // 지문 참조가 이 묶음 안에서 풀리지 않으면 끊어 둔다(엉뚱한 지문에 붙는 것보다 낫다).
  // 쪽 경계를 넘어간 경우는 병합(merge.ts)이 다시 이어 붙인다.
  // ⚠️ 문항의 작품을 지문과 대조하는 일은 **여기서 하지 않는다.** 이 묶음의 지문 조각에는
  //    실린 작품이 다 안 보일 수 있고(쪽을 넘어가는 (가)(나) 지문), 그때 대조하면 문항이
  //    좁혀 적은 편이 '지문에 없는 이름' 으로 버려져 **지문 전체를 묻는 문항으로 넓어진다.**
  //    묶음을 다 합쳐 지문의 작품이 확정된 뒤에 `merge.ts` 가 대조한다
  const passageRefs = new Set(items.filter((i) => i.kind === 'passage').map((i) => i.ref));
  for (const item of items) {
    if (!item.passage_ref) continue;

    if (!passageRefs.has(item.passage_ref)) {
      pushWarning(warnings, {
        ref: item.ref,
        kind: item.kind,
        page: item.page,
        number: item.number,
        // 겹쳐 읽은 다음 묶음이 같은 문항을 지문에 제대로 붙이면 틀린 말이 된다
        about: { unlinked: true },
        message: '딸린 지문을 이 묶음에서 못 찾아 지문 없이 뒀어요.',
      });
      // ⚠️ 이제 **단독 문항**이 됐다 — 물려받을 지문이 없으므로 작품명 출처를 여기서 짚는다.
      //    참조가 있다는 이유로 위에서 미뤄 뒀는데 여기서도 안 하면, 그 작품명만 아무 확인
      //    없이 들어간다(코덱스 리뷰 4R)
      // ⚠️ **문항일 때만**이다(코덱스 리뷰 5R). 지문은 위에서 참조와 상관없이 이미 짚었으므로,
      //    참조가 딸린 지문(모델의 실수다)까지 여기서 또 짚으면 같은 경고가 두 번 담겨
      //    묶음 경고 상한(20)을 헛되이 먹는다
      if (item.kind === 'problem') {
        for (const w of deferredWorkWarnings.get(item.ref) ?? []) pushWarning(warnings, w);
      }
      item.passage_ref = null;
      // 사진 경로: 끊긴 연결을 적어 둔다 — 주인 읽기가 이 문항이면 지문 없이 넣지 않고 막는다(코덱스 22R)
      if (ctx.photo) item.passage_unresolved = true;
      continue;
    }

    // ⚠️ 참조가 풀렸어도 문항이 **한 편을 콕 집었으면** 그 이름의 출처를 짚는다(코덱스 리뷰 2R).
    //    지문 쪽 경고는 '이 지문에 이 작품이 실렸다' 를 말할 뿐, '이 문항이 그 편만 묻는다' 는
    //    **문항이 따로 한 주장**이다 — 모델이 본문을 보고 추측한 것이면 확인받아야 한다.
    //    문항이 비었으면(지문 전체) 주장한 것이 없으므로 미뤄 둔 경고를 그냥 버린다
    if (item.kind === 'problem' && item.works.length > 0) {
      for (const w of deferredWorkWarnings.get(item.ref) ?? []) pushWarning(warnings, w);
    }
  }

  // 옛한글은 비슷한 다른 자모로 읽어도 화면에서는 그럴듯해 보인다 — 살아남은 항목에서 모은다.
  // 쪽 경고는 ref 가 없어 `resolveDraftWarning` 이 쪽 대상으로 풀고, 겹쳐 읽은 묶음이 낸
  // 같은 경고는 병합의 `dedupeWarnings` 가 하나로 합친다
  for (const warning of yetHangulPageWarnings(items)) pushWarning(warnings, warning);

  return { items, warnings: warnings.slice(0, OCR_MAX_WARNINGS) };
}
