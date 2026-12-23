/**
 * 번호만 다르게 읽은 같은 문항 찾기(순수 함수) — 겹쳐 읽은 쪽의 문항을 한 묶음은 1번, 다른 묶음은 2번으로 읽으면 공용 병합이 다른 문항으로 보고
 * 카드가 둘 남는다. 어느 번호가 맞는지는 사진만 안다 — 합치지 않고 알린다.
 */
import type { ProblemDraft } from '@/lib/problem-ocr/merge';
import { editDistance } from './edit-distance';
import { sameRegion } from './figure-need';
import { looseText } from './loose-text';
import { notice } from './owner-checks';
import type { AutoIngestWarning } from './types';

/** 견주는 글자 수 · 봐주는 오독 몫 · 이보다 짧은 글은 우연히 같을 수 있어 자리까지 겹쳐야 한다 */
const TEXT_CHARS = 300;
const MISREAD_SHARE = 0.1;
const TEXT_MIN = 20;

const textOfProblem = (q: ProblemDraft): string => looseText([q.stem_html, ...q.choices].join(' ')).chars.slice(0, TEXT_CHARS).join('');

/** 자리가 겹치는가 — 좌표를 못 읽었으면 null */
const samePlace = (a: ProblemDraft, b: ProblemDraft): boolean | null => (a.box === null || b.box === null ? null : sameRegion(a.box, b.box));

/** 두 글이 같은 문항의 것인가 — 자리까지 겹치면 '㉠'·'㉡' 두 글자쯤은 잘못 읽은 것으로 본다. 짧은 글은 다른 자리면 우연히 같은 것이다 */
function isTwin(a: string, b: string, place: boolean | null): boolean {
  if (a.length < TEXT_MIN && place === false) return false;
  const slack = Math.max(place ? 2 : 0, a.length * MISREAD_SHARE);
  return Math.abs(a.length - b.length) <= slack && editDistance(a, b) <= slack;
}

/**
 * 같은 쪽에 글이 거의 같은 두 문항 — 한 묶음이 둘 다 읽었으면 정말 두 문항이다.
 * @param problems - 합친 문항
 * @param refIds - 묶음마다 ref → 합친 id
 * @returns 뒤 문항에 붙는 확인 경고
 */
export function twinProblems(problems: readonly ProblemDraft[], refIds: readonly ReadonlyMap<string, string>[]): AutoIngestWarning[] {
  const seen = refIds.map((m) => new Set(m.values()));
  const texts = new Map(problems.map((q) => [q, textOfProblem(q)]));
  return problems.flatMap((q, i) => {
    const mine = texts.get(q) ?? '';
    const twin = mine === '' ? undefined : problems.slice(0, i).find((o) => o.page_no === q.page_no
      && !seen.some((ids) => ids.has(o.id) && ids.has(q.id)) && isTwin(mine, texts.get(o) ?? '', samePlace(o, q)));
    return twin ? [notice('problem_twice', { kind: 'problem', draft: q }, `${twin.number ?? '?'}번과 글이 거의 같아요. 같은 문항을 번호만 다르게 읽었을 수 있어요 — 그렇다면 한쪽을 빼 주세요.`)] : [];
  });
}
