/**
 * 파서·근거 세기가 항목마다 남긴 표시를 확인 경고로(순수 함수, 코덱스 21~24R) — `completeness.ts` 가 부른다.
 *
 *  - `markup_lost`: 정화가 뜻 있는 표기(첨자·밑줄·표·줄바꿈 …)를 지웠다(21R)
 *  - `content_changed`: 날 칸과 저장할 칸의 글자·구조가 허용한 다듬기 밖에서 달라졌다(`field-fidelity.ts`, 22R)
 *  - `figure_misplaced`: 날 칸의 그림 자리표시자 짝이 깨졌다 — 같은 번호 두 자리 · 없는 그림(22R)
 *  - `field_discarded`: 항목 종류가 버리는 칸(문항의 `html`·지문의 `stem_html` …)에 **글**이 들었다(25R — 조건절이 말없이 사라졌다)
 *  - `body_cut`: 본문이 응답 상한에서 잘렸다 — 주인 읽기가 아니어도(24R)
 *  - `problem_open`: `problem_head_missing`: 문항이 다음 쪽으로·앞 쪽에서 이어진다고 읽혔다 — 문항은 조각을 잇지 않으므로 뒤가 빠졌을 수 있다(0.9.119)
 *  - `figure_page_unseen`·`item_page_unseen`: 묶음이 **보지 않은 쪽**을 적은 그림·항목(24R)
 * 어느 묶음의 읽기든 알린다. 막지 않는다 — 그 지문·문항 카드에 붙고 선생님이 고친다(원장님 결정 2026-12-23).
 */
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { ingestWarning, pageTarget } from './draft-warnings';
import type { GateBatch } from './figure-need';
import type { AutoIngestWarning } from './types';

/** 버려져도 글이 사라지지 않는 칸 — 이름표('서답형1' — 문장이 들었으면 파서가 `label_text` 도 단다)와 이어짐 표시(문항의 것은 `problem_open`·`problem_head_missing` 이 따로 본다) */
const TEXTLESS_FIELDS: ReadonlySet<string> = new Set(['label', 'continued', 'continues', 'essay_section', 'number', 'passage_ref', 'grammar_paths']);

/** 항목 표시 → 경고 코드와 글 */
const FLAGS: ReadonlyArray<{ code: string; has: (it: OcrItem) => boolean; message: string }> = [
  { code: 'markup_lost', has: (it) => it.markup_lost === true, message: '밑줄·첨자·표·줄바꿈 같은 표기 하나가 저장되지 않아요. 시험지와 견줘 주세요.' },
  { code: 'content_changed', has: (it) => it.content_changed === true, message: '저장 모양으로 바꾸는 중에 빠진 글(수식·배점 표기 포함)이 있을 수 있어요. 시험지와 견줘 주세요.' },
  { code: 'figure_misplaced', has: (it) => it.figure_misplaced === true, message: '그림 자리가 엇갈리게 읽혔어요. 그림이 맞는 자리에 있는지 봐 주세요.' },
  { code: 'body_cut', has: (it) => it.truncated === true, message: '글이 너무 길어 끝이 잘렸을 수 있어요. 끝까지 있는지 봐 주세요.' },
  { code: 'field_discarded', has: (it) => (it.field_discarded ?? []).some((f) => !TEXTLESS_FIELDS.has(f)), message: '읽은 글 일부가 빠졌을 수 있어요. 시험지와 견줘 빠진 글을 채워 주세요.' },
  { code: 'problem_open', has: (it) => it.kind === 'problem' && it.continues, message: '다음 쪽으로 이어지는 문항일 수 있어요. 선지까지 끝까지 있는지 봐 주세요.' },
  { code: 'problem_head_missing', has: (it) => it.kind === 'problem' && it.continued, message: '앞 쪽에서 이어지는 문항일 수 있어요. 발문과 <보기>가 처음부터 있는지 봐 주세요.' },
  { code: 'figure_page_unseen', has: (it) => (it.figure_unseen?.length ?? 0) > 0, message: '그림의 쪽을 잘못 읽었을 수 있어요. 그림이 맞는지 봐 주세요.' },
];

function itemLabel(it: OcrItem): string {
  return it.kind === 'problem' && it.number !== null ? `${it.number}번 문항` : `${it.page}쪽 ${it.kind === 'passage' ? '지문' : '문항'}`;
}

/**
 * 파서가 표시한 항목 — 표시 종류·자리마다 하나.
 * @param batches - 관문 묶음
 * @param refIds - 묶음마다 ref → 합친 id(카드를 가리킨다)
 * @returns 확인 경고
 */
export function flaggedItemWarnings(batches: readonly GateBatch[], refIds: readonly ReadonlyMap<string, string>[]): AutoIngestWarning[] {
  const seen = new Set<string>();
  return FLAGS.flatMap(({ code, has, message }) => batches.flatMap((b, i) => b.draft.items.filter(has).flatMap((it) => {
    const id = refIds[i]?.get(it.ref);
    const key = `${code}|${id ?? `${it.page}|${itemLabel(it)}`}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [id
      ? ingestWarning(code, 'warn', message, { kind: it.kind, id, page: it.page, label: itemLabel(it) })
      : ingestWarning(code, 'warn', `${itemLabel(it)} — ${message}`, pageTarget(it.page))];
  })));
}

/**
 * 보내지 않은 쪽을 적어 버린 항목 — 그 항목은 초안에 없을 수 있다.
 * @param batches - 관문 묶음
 * @returns 확인 경고(항목 이름마다 하나)
 */
export function unseenItemWarnings(batches: readonly GateBatch[]): AutoIngestWarning[] {
  const seen = new Set<string>();
  return batches.flatMap((b) => b.evidence.unseen.flatMap((u) => {
    if (seen.has(u.label)) return [];
    seen.add(u.label);
    return [ingestWarning('item_page_unseen', 'warn',
      `${u.label}의 쪽을 잘못 읽어 한 번 읽은 것을 버렸어요. 초안에 있는지 봐 주세요.`, pageTarget(b.evidence.pages[0] ?? 1))];
  }));
}
