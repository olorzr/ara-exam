/**
 * 지문 머리글이 가리키는 문항 자리(순수 함수) — '1~3' 뿐 아니라 구역을 섞어 적은 머리글('6~8, 서논술형 2' · '선택형 7~9, 서답형 1번')도 읽는다.
 *
 * 번호 빠짐 검사는 읽힌 가장 큰 번호까지만 세어, 머리글에 적힌 마지막 문항을 통째로 놓치면 아무 말이 없었다(코덱스 21R).
 */
import { labelRange as simpleRange } from '@/lib/problem-ocr/verify-structure';
import { ingestWarning, passageTarget } from './draft-warnings';
import { inEssaySection, slotKeyOf } from './problem-slot';
import type { AutoIngestDraft, AutoIngestWarning, DraftProblem } from './types';

/** 적힌 구역 — main 선택형, essay 서답형, any 구역 없이 번호만 */
type HeadingArea = 'main' | 'essay' | 'any';
/** 머리글이 가리키는 자리 하나 */
export interface HeadingSlot { area: HeadingArea; number: number }

const RANGE_IN_BRACKET_RE = /^\s*[[(〈<【〔]([^\])〉>】〕]*\d[^\])〉>】〕]*)[\])〉>】〕]/u;
const LEAD_MARK_RE = /^[\s※*◎●○■□▶▷◆◇★☆]+/u;
const TOKEN_RE = /^([가-힣]{1,6}형|객관식|주관식)?(?:문항)?제?(\d{1,3})번?(?:문항|문제|문)?(?:~([가-힣]{1,6}형|객관식|주관식)?제?(\d{1,3})번?(?:문항|문제|문)?)?$/u;
const MAIN_AREAS: ReadonlySet<string> = new Set(['선택형', '선다형', '객관식']);
const areaOf = (name: string): HeadingArea => (MAIN_AREAS.has(name) ? 'main' : 'essay');
/** 구역 이름 속의 가운뎃점('서·논술형') — 숫자 사이의 것('1·2')은 나누는 표시다 */
const NAME_DOT_RE = /(?<=[가-힣])[·•‧・ㆍᆞ/](?=[가-힣]*형)/gu;
/** 이보다 넓은 범위는 잘못 읽은 머리글이다(verify-structure 와 같은 값) */
const SPAN_MAX = 20;

/**
 * 머리글이 가리키는 문항 자리들.
 * @param label - 지문 머리글
 * @returns 자리들, 번호 범위로 읽히지 않으면 빈 배열
 */
export function headingSlots(label: string): HeadingSlot[] {
  const text = label.normalize('NFKC').replace(/번?\s*(?:부터|에서)\s*(?=\D{0,6}\d)/gu, '~').replace(/번?\s*까지/gu, '');
  // 괄호가 없으면 안내 문장 앞까지('선택형 7~9번: 다음 글을 읽고')
  const bare = text.replace(LEAD_MARK_RE, '').split(/:|\s(?=다음|아래|제시|윗)|\(?단,/u)[0];
  const range = (RANGE_IN_BRACKET_RE.exec(text.replace(LEAD_MARK_RE, ''))?.[1] ?? bare).replace(LEAD_MARK_RE, '').replace(/\s+/g, '').replace(/[∼〜\u2012-\u2015\u2212-]/gu, '~')
    .replace(NAME_DOT_RE, (dot, at: number, all: string) => (/번$/.test(all.slice(0, at)) ? dot : '')).replace(/[•‧・ㆍᆞ]/gu, '·');
  const out: HeadingSlot[] = [];
  let area: HeadingArea = 'any';
  for (const token of range.split(/[,·/및와과]/u)) {
    const m = TOKEN_RE.exec(token);
    if (!m) return [];
    // 구역은 다음 구역이 나올 때까지 이어진다('서답형 1, 2')
    if (m[1]) area = areaOf(m[1]);
    const [from, to] = [Number(m[2]), Number(m[4] ?? m[2])];
    // 구역을 넘는 범위('선택형 19 ~ 서답형 2')는 양 끝만 안다
    if (m[3] && areaOf(m[3]) !== area) {
      out.push({ area, number: from }, { area: areaOf(m[3]), number: to });
      area = areaOf(m[3]);
      continue;
    }
    if (from < 1 || to < from || to - from > SPAN_MAX) return [];
    for (let n = from; n <= to; n++) out.push({ area, number: n });
  }
  return out;
}

/** 그 자리의 문항인가 — 서답형 구역의 번호를 이어 세는 시험도 있어 번호만 적힌 자리는 구역을 가리지 않는다 */
function isAt(q: Pick<DraftProblem, 'type' | 'number' | 'essaySection'>, slot: HeadingSlot): boolean {
  if (q.number !== slot.number) return false;
  if (slot.area === 'any') return true;
  const essay = inEssaySection(q.type, q.essaySection);
  return slot.area === 'main' ? !essay : essay || q.type !== '객관식';
}

const keyOf = (slot: HeadingSlot): string => slotKeyOf(slot.area === 'essay', slot.number);

/**
 * 머리글에는 적혔는데 초안에 없는 문항.
 * @param draft - 초안
 * @returns '20' · '서술형 2' 같은 자리(겹치지 않게)
 */
export function headingMissing(draft: Pick<AutoIngestDraft, 'passages' | 'problems'>): string[] {
  const slots = draft.passages.flatMap((p) => headingSlots(p.label));
  return [...new Set(slots.filter((s) => !draft.problems.some((q) => isAt(q, s))).map(keyOf))];
}

/**
 * 머리글이 가리키는데 그 지문에 안 붙은 문항 — 번호만 적힌 단순한 범위는 구조 검사(verifyStructure)가 이미 알린다.
 * @param draft - 초안
 * @returns 지문마다 경고 하나
 */
export function headingUnlinked(draft: Pick<AutoIngestDraft, 'passages' | 'problems'>): AutoIngestWarning[] {
  return draft.passages.flatMap((p) => {
    if (simpleRange(p.label).length > 0) return [];
    const loose = headingSlots(p.label).filter((s) => {
      const found = draft.problems.filter((q) => isAt(q, s));
      return found.length > 0 && !found.some((q) => q.passageKey === p.key);
    });
    if (loose.length === 0) return [];
    return [ingestWarning('passage_unlinked', 'warn', `머리글이 가리키는 ${loose.map((s) => `${keyOf(s)}번`).join(', ')}이 이 지문에 붙어 있지 않아요.`, passageTarget(p))];
  });
}
