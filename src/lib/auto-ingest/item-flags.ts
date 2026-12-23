/**
 * 파서·근거 세기가 항목마다 남긴 표시로 넣기를 막는다(순수 함수, 코덱스 21~24R) — `completeness.ts` 가 부른다.
 *
 *  - `markup_lost`: 정화가 뜻 있는 표기(첨자·밑줄·표·줄바꿈 …)를 지웠다(21R)
 *  - `content_changed`: 날 칸과 저장할 칸의 글자·구조가 허용한 다듬기 밖에서 달라졌다(`field-fidelity.ts`, 22R)
 *  - `figure_misplaced`: 날 칸의 그림 자리표시자 짝이 깨졌다 — 같은 번호 두 자리 · 없는 그림(22R)
 *  - `field_discarded`: 항목 종류가 버리는 칸(문항의 `html`·지문의 `stem_html` …)에 값이 들었다(25R — 조건절이 말없이 사라졌다)
 *  - `body_cut`: 본문이 응답 상한에서 잘렸다 — **주인 읽기가 아니어도**(24R — 잘린 다른 읽기가 조건절을 잃고도 주인과 맞아 지나갔다)
 *  - `figure_page_unseen`·`item_page_unseen`: 묶음이 **보지 않은 쪽**을 적은 그림·항목 — 다른 묶음의 읽기와 맞춰 보지 않고 **늘 막는다**
 *    (24R — 22·23R 에 맞춰 보는 길을 만들었는데 밑줄·그림·빈 선지 칸·지문 연결이 차례로 새어 걷었다. 쪽을 잘못 적은 읽기는 다시 올릴 신호다)
 * 어느 묶음의 읽기든 막는다(주인 읽기가 아니어도 — 같은 칸을 다른 묶음이 잃었다면 주인 읽기도 같은 길을 거쳤다).
 */
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { ingestWarning, pageTarget } from './draft-warnings';
import type { GateBatch } from './figure-need';
import type { AutoIngestWarning } from './types';

const HAND_OFF = ' 이 초안은 넣을 수 없어요 — 버리고 사진을 다시 올리거나 원장님께 알려 주세요.';

/** 항목 표시 → 막는 경고 코드와 글 */
const FLAGS: ReadonlyArray<{ code: string; has: (it: OcrItem) => boolean; message: string }> = [
  { code: 'markup_lost', has: (it) => it.markup_lost === true, message: '에서 읽은 첨자·밑줄·굵게·표·줄바꿈 같은 표기가 저장 모양으로 바꾸는 중에 지워졌어요(문제 은행이 담지 못하는 표기일 수 있어요).' },
  { code: 'content_changed', has: (it) => it.content_changed === true, message: '에서 읽은 글이 저장 모양으로 바꾸는 중에 달라졌어요(지워진 글·수식·배점 표기가 있어요).' },
  { code: 'figure_misplaced', has: (it) => it.figure_misplaced === true, message: '의 그림 자리가 엇갈리게 읽혔어요(같은 그림을 두 자리에 두었거나 없는 그림을 가리켰어요).' },
  { code: 'body_cut', has: (it) => it.truncated === true, message: '을 읽은 글이 너무 길어 끝이 잘렸어요(어느 읽기든 잘렸으면 빠진 글이 있을 수 있어요).' },
  { code: 'field_discarded', has: (it) => (it.field_discarded?.length ?? 0) > 0, message: '을 읽은 글 일부가 그 항목이 쓰지 않는 칸(문항의 지문 칸·지문의 발문 칸 같은 곳)에 들어 있어 버려질 뻔했어요.' },
  { code: 'figure_page_unseen', has: (it) => (it.figure_unseen?.length ?? 0) > 0, message: '의 그림이 그 사진 묶음이 보지 않은 쪽에 있다고 읽혔어요(쪽을 잘못 읽었어요).' },
];

function itemLabel(it: OcrItem): string {
  return it.kind === 'problem' && it.number !== null ? `${it.number}번 문항` : `${it.page}쪽 ${it.kind === 'passage' ? '지문' : '문항'}`;
}

/**
 * 파서가 표시한 항목 — 표시 종류·쪽·자리마다 하나.
 * @param batches - 관문 묶음
 * @returns 막는 경고
 */
export function flaggedItemWarnings(batches: readonly GateBatch[]): AutoIngestWarning[] {
  const seen = new Set<string>();
  return FLAGS.flatMap(({ code, has, message }) => batches.flatMap((b) => b.draft.items.filter(has).flatMap((it) => {
    const key = `${code}|${it.page}|${itemLabel(it)}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [ingestWarning(code, 'block', `${itemLabel(it)}${message}${HAND_OFF}`, pageTarget(it.page))];
  })));
}

/**
 * 보내지 않은 쪽을 적어 버린 항목 — 다른 묶음이 그 자리를 읽었어도 **늘 막는다**(코덱스 24R).
 * @param batches - 관문 묶음
 * @returns 막는 경고(항목 이름마다 하나)
 */
export function unseenItemWarnings(batches: readonly GateBatch[]): AutoIngestWarning[] {
  const seen = new Set<string>();
  return batches.flatMap((b) => b.evidence.unseen.flatMap((u) => {
    if (seen.has(u.label)) return [];
    seen.add(u.label);
    return [ingestWarning('item_page_unseen', 'block',
      `${u.label}을 사진 묶음이 보지 않은 쪽에 있다고 읽었어요(쪽을 잘못 읽었어요).${HAND_OFF}`, pageTarget(b.evidence.pages[0] ?? 1))];
  }));
}
