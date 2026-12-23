/**
 * 항목 종류가 버리는 칸에 든 값 — 사진 경로가 넣기를 막는 근거다(순수 함수, 코덱스 25R).
 *
 * 문항은 `html`·`label`·이어짐 표시를, 지문은 `stem_html`·`choices`·문항 번호·지문 참조·서술형 구역·문법 분류를 저장하지 않는다.
 * 모델이 조건절을 문항의 `html` 에 적거나 지문 본문을 `stem_html` 에 적으면 그 글이 **말없이** 사라졌다 — 버릴 칸에 무엇이든
 * 들어 있으면 그 이름을 돌려주고, 파서가 `field_discarded` 로 표시해 막는다. 정답(`answer`)은 사진 경로가 늘 버리는 칸이라
 * (정답은 학생 채점 표시에서 얻는다) 여기서 세지 않는다.
 */

/** 글 칸에 내용이 있는가 — 태그·띄어쓰기를 뺀 글자, 또는 그림 자리표시자 */
function hasContent(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  if (/<figure\b/i.test(v)) return true;
  return v.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;|\s/gi, '') !== '';
}

/** 문항 이름표의 꼴('서답형1'·'서·논술형 2번'·'선택형 문항 3'·'5-1') */
const LABEL_NAME_RE = /^(?:(?:서답|서술|서논술|논술|단답|선택|완성|약술|주관|객관)(?:형|식)?|문항|문제|제)*\d*(?:[-~]\d+)?번?(?:문항|문제)?$/;

/** 문항의 이름표 칸에 이름('서답형1')이 아니라 다른 글이 들었는가 — 짧은 조건('갑만 포함')도 버려지면 안 된다 */
function isLabelSentence(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const t = v.replace(/<[^>]*>/g, '').replace(/[\s[\]()〔〕【】<>〈〉·ㆍ・※*]/g, '').replace(/[.:]$/, '');
  return !LABEL_NAME_RE.test(t);
}

/** 칸 이름 → 그 칸에 버려질 값이 있는가 */
type Check = (raw: Record<string, unknown>) => boolean;

const PROBLEM_DROPS: ReadonlyArray<[string, Check]> = [
  ['html', (r) => hasContent(r.html)],
  ['label', (r) => typeof r.label === 'string' && r.label.trim() !== ''],
  ['label_text', (r) => isLabelSentence(r.label)],
  ['continued', (r) => r.continued === true],
  ['continues', (r) => r.continues === true],
];

const PASSAGE_DROPS: ReadonlyArray<[string, Check]> = [
  ['stem_html', (r) => hasContent(r.stem_html)],
  ['choices', (r) => Array.isArray(r.choices) && r.choices.some(hasContent)],
  ['number', (r) => r.number !== null && r.number !== undefined],
  ['passage_ref', (r) => typeof r.passage_ref === 'string' && r.passage_ref.trim() !== ''],
  ['essay_section', (r) => r.essay_section === true],
  ['grammar_paths', (r) => Array.isArray(r.grammar_paths) && r.grammar_paths.length > 0],
];

/**
 * 항목 종류가 버리는 칸 중 값이 든 칸.
 * @param raw - 모델이 낸 항목(검증 전)
 * @param kind - 항목 종류
 * @returns 값이 든 버릴 칸 이름들(없으면 빈 목록)
 */
export function discardedFields(raw: Record<string, unknown>, kind: 'passage' | 'problem'): string[] {
  return (kind === 'problem' ? PROBLEM_DROPS : PASSAGE_DROPS).filter(([, has]) => has(raw)).map(([name]) => name);
}
