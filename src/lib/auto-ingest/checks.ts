/**
 * 초안 검사 — 고칠 수 있는 것은 고치고, 결과는 경고(확인할 곳)로 남긴다.
 *
 * 정화기 왕복(normalizeBoxAttributes → sanitizeProblemHTML)·그림 자리(reconcileFigurePlaceholders)는 은행에 넣은 뒤
 * 화면이 하는 처리와 같다 — 미리 돌려 선생님이 확인한 모습이 은행에서도 그대로이게 한다. 은행에 못 넣는 모양
 * (빈 본문·선지 없는 객관식)은 자리 글을 넣고 block 경고 — 선생님이 고치기 전엔 은행에 못 넣는다.
 */
import { normalizeBoxAttributes } from '@/lib/box-labels';
import { longestKnownPrefix } from '@/lib/problem-bank/area-tree';
import { reconcileFigurePlaceholders } from '@/lib/problem-bank/figure-placeholders';
import { sanitizeInlineHTML, sanitizeProblemHTML } from '@/lib/sanitize-problem';
import { CHOICE_ANSWER_RE } from './answers';
import { AREA_TREE } from './areas';
import { answerWithinChoices } from './draft-schema';
import { ingestWarning, passageTarget, problemTarget } from './draft-warnings';
import { ESSAY_SECTION, inEssaySection } from './problem-slot';
import { DRAFT_LIMITS as L, type AutoIngestDraft, type AutoIngestWarning, type WarningTarget } from './types';

/** 못 읽은 본문 자리 글 */
export const UNREAD_HTML = '<p>(읽지 못했어요 — 시험지를 보고 적어 주세요)</p>';
/** 못 읽은 선지 자리 글 */
export const UNREAD_CHOICE = '(읽지 못함)';
/** 못 읽은 선지가 남았을 때 — 확인 화면은 선지를 못 고친다 */
const UNREAD_CHOICE_TEXT = '읽지 못한 선지가 있어요. 이 화면에서는 선지를 고칠 수 없어요 — 버리고 사진을 다시 올리거나 원장님께 알려 주세요.';
/** 문자 사용 영역(PUA) — 글꼴 전용 기호가 섞이면 다른 화면에서 깨진다 */
const PUA_RE = /[\uE000-\uF8FF]/;
/** 지문에 붙은 발문 꼴('12. … 것은?') */
const GLUED_STEM_RE = /(?:^|[\s>])\d{1,2}\s*\.\s*[^<]{0,120}?(?:것은|것끼리|않은 것은)\s*\?/;

/** 견줄 때 푸는 글자 참조 */
const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'" };

/**
 * 태그를 걷은 글(빈칸을 접는다) — 정화 전후 글자가 사라졌는지 견준다.
 * @param html - HTML
 * @returns 글
 */
export function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, ' ')
    .replace(/&(nbsp|amp|lt|gt|quot|#39|#x27);/g, (_m, e: string) => ENTITIES[e] ?? ' ')
    .replace(/\s+/g, ' ').trim();
}


/**
 * 본문 HTML 을 은행 모양으로 다듬는다.
 * @param html - 본문
 * @param figures - 그림 수
 * @param target - 경고 대상
 * @param out - 경고를 더할 곳
 * @returns 다듬은 HTML
 */
export function cleanBody(html: string, figures: number, target: WarningTarget, out: AutoIngestWarning[]): string {
  const clean = sanitizeProblemHTML(normalizeBoxAttributes(html));
  if (textOf(clean) !== textOf(html)) out.push(ingestWarning('sanitize_dropped', 'warn', '허용되지 않는 서식이 빠졌어요. 시험지와 견줘 주세요.', target));
  const fitted = reconcileFigurePlaceholders(clean, figures);
  if (fitted !== clean) out.push(ingestWarning('figure_places', 'info', '그림 자리를 그림 수에 맞췄어요. 그림 위치를 봐 주세요.', target));
  if (PUA_RE.test(fitted)) out.push(ingestWarning('pua_char', 'warn', '화면에서 깨질 수 있는 특수 글자가 있어요.', target));
  if (!textOf(fitted) && figures === 0) {
    out.push(ingestWarning('body_unread', 'block', '본문을 읽지 못했어요. 적어 주세요.', target));
    return UNREAD_HTML;
  }
  if (fitted.length > L.html) {
    out.push(ingestWarning('body_too_long', 'block', '본문이 너무 길어 잘렸어요. 시험지를 보고 고쳐 주세요.', target));
    return UNREAD_HTML;
  }
  return fitted || UNREAD_HTML;
}

/**
 * 영역 경로를 목록 안으로 줄인다.
 * @param path - 경로
 * @param target - 경고 대상
 * @param out - 경고를 더할 곳
 * @returns 아는 앞부분
 */
export function checkArea(path: string[], target: WarningTarget, out: AutoIngestWarning[]): string[] {
  const known = longestKnownPrefix(AREA_TREE, path);
  if (known.length !== path.length) out.push(ingestWarning('area_unknown', 'info', `영역 '${path.join(' > ')}' 을 목록에 맞게 줄였어요.`, target));
  return known;
}

/**
 * 선지를 다듬는다 — 정화·개수. 번호 기호는 걷지 않는다 — 사진 전사는 선지 몸만 받고(스키마), '②와 ③' 같은 몸을 지웠다(코덱스 18R).
 * @param choices - 선지
 * @param target - 경고 대상
 * @param out - 경고를 더할 곳
 * @returns 다듬은 선지(객관식 2~5개, 모자라면 자리 글)
 */
export function checkChoices(choices: string[], target: WarningTarget, out: AutoIngestWarning[]): string[] {
  const clean = choices.map((c) => [...sanitizeInlineHTML(c).trim()].slice(0, L.choiceText).join(''));
  const filled = clean.map((c) => c || UNREAD_CHOICE);
  // 못 읽은 선지가 합친 뒤에도 남았으면 막는다 — 이 화면은 선지를 못 고치고, 정답이 그 자리를 가리킬 수 있다(코덱스 13R)
  if (clean.some((c) => !textOf(c) || c === UNREAD_CHOICE)) out.push(ingestWarning('choice_unread', 'block', UNREAD_CHOICE_TEXT, target));
  if (filled.length >= 2) {
    if (filled.length !== 5) out.push(ingestWarning('choice_count', 'warn', `선지가 ${filled.length}개예요. 시험지와 견줘 주세요.`, target));
    return filled;
  }
  out.push(ingestWarning('choices_unread', 'block', '선지를 읽지 못했어요. 적어 주세요.', target));
  return [...filled, UNREAD_CHOICE, UNREAD_CHOICE].slice(0, Math.max(2, filled.length));
}

/**
 * 문항 번호가 from 부터 빠짐없는지.
 * @param numbers - 문항 번호(차례대로)
 * @param from - 처음 번호(기본 1)
 * @returns 빠진 번호
 */
export function missingNumbers(numbers: readonly number[], from = 1): number[] {
  const set = new Set(numbers);
  const max = Math.max(0, ...numbers);
  return Array.from({ length: Math.max(0, max - from + 1) }, (_, i) => i + from).filter((n) => !set.has(n));
}

/**
 * 빠진 문항 자리 — 서술형 구역은 따로 센다(번호를 다시 시작하든 이어 가든 그 구역의 처음 번호부터).
 * @param problems - 초안 문항
 * @returns '3' · '서술형 2' 같은 빠진 자리
 */
export function missingSlots(problems: ReadonlyArray<{ type: string; number: number; essaySection?: boolean }>): string[] {
  const isEssay = (q: { type: string; essaySection?: boolean }) => inEssaySection(q.type, q.essaySection);
  const essay = problems.filter(isEssay).map((q) => q.number);
  const main = missingNumbers(problems.filter((q) => !isEssay(q)).map((q) => q.number)).map(String);
  const essayMissing = essay.length ? missingNumbers(essay, Math.min(...essay)).map((n) => `${ESSAY_SECTION} ${n}`) : [];
  return [...main, ...essayMissing];
}

function checkPassages(draft: AutoIngestDraft, out: AutoIngestWarning[]): void {
  for (const p of draft.passages) {
    const target = passageTarget(p);
    p.html = cleanBody(p.html, p.figures.length, target, out);
    p.areaPath = checkArea(p.areaPath, target, out);
    if (GLUED_STEM_RE.test(textOf(p.html))) out.push(ingestWarning('stem_in_passage', 'warn', '지문 안에 문항 발문이 섞인 것 같아요.', target));
  }
}

function checkProblems(draft: AutoIngestDraft, out: AutoIngestWarning[]): void {
  for (const q of draft.problems) {
    const target = problemTarget(q);
    q.html = cleanBody(q.html, q.figures.length, target, out);
    q.areaPath = checkArea(q.areaPath, target, out);
    if (q.type !== '객관식') { q.choices = []; continue; }
    q.choices = checkChoices(q.choices, target, out);
    if (q.answer !== null && (!CHOICE_ANSWER_RE.test(q.answer) || !answerWithinChoices(q.answer, q.choices.length))) {
      out.push(ingestWarning('answer_shape', 'warn', '정답 꼴이 이상해 비웠어요.', target));
      q.answer = null;
      q.answerSource = '비움';
    }
  }
}

/**
 * 초안을 검사한다(제자리에서 고친다).
 * @param draft - buildDraft 가 만든 초안
 * @returns 같은 초안(경고가 더해졌다)
 */
export function checkDraft(draft: AutoIngestDraft): AutoIngestDraft {
  const out: AutoIngestWarning[] = [];
  checkPassages(draft, out);
  checkProblems(draft, out);
  const missing = missingSlots(draft.problems);
  if (missing.length > 0) {
    out.push(ingestWarning('number_gap', 'warn', `빠진 문항 번호: ${missing.slice(0, 20).join(', ')}${missing.length > 20 ? ' …' : ''}`));
  }
  if (draft.problems.some((q) => q.answer === null)) {
    out.push(ingestWarning('answers_empty', 'info', '정답을 비운 문항이 있어요. 확인 화면에서 넣어 주세요.'));
  }
  draft.warnings = [...draft.warnings, ...out];
  return draft;
}
