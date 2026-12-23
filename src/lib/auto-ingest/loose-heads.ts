/**
 * 머리글 없는 지문·번호 없는 문항의 같은 자리 찾기(순수 함수) — 공용 병합은 글 앞 40자가 **똑같아야** 같은 항목으로 본다. 겹쳐 읽은 쪽을
 * 한 번은 '아버지가방에', 한 번은 '아버지가 방에' 로 읽으면 같은 지문이 초안에 둘 들어갔다. 묶음끼리 느슨한 글로 견줘 같은 이름을 준다.
 */
import type { OcrItem } from '@/lib/problem-ocr/schema';
import type { PassageDraft } from '@/lib/problem-ocr/merge';
import { normalizeLabel } from '@/lib/problem-ocr/merge-keys';
import { editDistance } from './edit-distance';
import { looseText } from './loose-text';
import { labelRange, missingCount, missingParts, partRanges, photoLabel, withCleanLabels, workCount } from './photo-labels';
import type { OwnerBatch } from './owner-checks';

/** 견주는 앞 글자 수 · 봐주는 오독 몫 */
const HEAD_CHARS = 40;
const MISREAD_SHARE = 0.15;

const similar = (a: string, b: string): boolean =>
  a === b || editDistance(a, b) <= Math.floor(Math.min(a.length, b.length) * MISREAD_SHARE);

const headText = (it: OcrItem): string =>
  looseText(it.kind === 'passage' ? it.html : it.stem_html).chars.slice(0, HEAD_CHARS).join('');

/**
 * 항목마다 병합에 쓸 앞글 — 다른 묶음의 같은 쪽·같은 종류에서 거의 같은 앞글이 있으면 그것을 따른다(한 묶음 안의 둘은 합치지 않는다).
 * @param batches - 묶음
 * @returns 항목 → 앞글(mergeOcrDrafts 의 `headOf`)
 */
export function looseHeads(batches: readonly OwnerBatch[]): (item: OcrItem) => string {
  const heads = new Map<OcrItem, string>();
  const known = new Map<string, string[]>();
  for (const b of batches) {
    const taken = new Set<string>();
    for (const it of b.draft.items) {
      if (it.kind === 'passage' ? it.label || it.continued : it.number !== null) continue;
      const slot = `${it.page}|${it.kind}`;
      const list = known.get(slot) ?? [];
      const mine = headText(it);
      const same = list.find((h) => !taken.has(`${slot}|${h}`) && similar(h, mine));
      const head = same ?? mine;
      if (!same) known.set(slot, [...list, mine]);
      taken.add(`${slot}|${head}`);
      heads.set(it, head);
    }
  }
  return (it) => heads.get(it) ?? headText(it);
}

/** 번호까지 다른 머리글을 같은 지문으로 보려면 앞글이 이만큼은 있어야 한다 */
const SURE_HEAD_CHARS = 20;

/** 지문 머리글 하나와 읽힌 자리 */
interface Named { at: number; page: number; label: string; head: string; full: boolean }

const rangeOf = (label: string): string => normalizeLabel(labelRange(label).range);

/** 두 머리글이 같은 지문의 것일 수 있는가(앞글은 이미 닮았다) */
const mayShare = (label: string, mine: string | null, head: string): boolean =>
  !mine || rangeOf(label) === rangeOf(mine) || head.length >= SURE_HEAD_CHARS;

/**
 * 같은 지문의 머리글을 묶음마다 다르게 읽은 것 — 다른 묶음의 같은 쪽에 앞글이 거의 같은 지문이 있으면 **한 머리글**(번호 뒤의 글까지 읽은
 * 것 가운데 가장 앞 묶음의 것 — 뒤 묶음만 읽은 조건으로 덮지 않는다)로 맞춘다. 맞추지 않으면 공용 병합이 같은 지문의 카드를 둘 만들었다. 서로 어긋난 머리글은 `labelConflicts` 가 알린다.
 * @param input - 읽은 그대로의 묶음
 * @returns 머리글을 다듬고 맞춘 묶음(원본은 그대로)
 */
export function withSharedLabels(input: readonly OwnerBatch[]): OwnerBatch[] {
  const batches = withCleanLabels(input);
  const fullAt = (at: number, k: number) => labelRange(input[at].draft.items[k].label ?? '').tail;
  const named: Named[] = batches.flatMap((b, at) => b.draft.items.flatMap((it, k) =>
    (it.kind === 'passage' && it.label && !it.continued ? [{ at, page: it.page, label: it.label, head: headText(it), full: fullAt(at, k) }] : [])));
  return batches.map((b, at) => {
    const taken = new Set(named.filter((n) => n.at === at).map((n) => `${n.page}|${n.label}`));
    const labelFor = (it: OcrItem, k: number): string | null => {
      const head = headText(it);
      if (head === '') return it.label;
      const others = named.filter((n) => n.at !== at && n.page === it.page && similar(n.head, head) && mayShare(n.label, it.label, head));
      // 한 묶음이 닮은 지문 둘을 갈라 읽었으면 어느 쪽인지 모른다
      if (others.some((n) => others.some((m) => m.at === n.at && m.label !== n.label))) return it.label;
      const all = [...others, ...(it.label ? [{ at, page: it.page, label: it.label, head, full: fullAt(at, k) }] : [])].sort((x, y) => x.at - y.at);
      const best = (all.find((n) => n.full) ?? all[0])?.label;
      if (best === undefined || best === it.label || taken.has(`${it.page}|${best}`)) return it.label;
      taken.add(`${it.page}|${best}`);
      return best;
    };
    const items = b.draft.items.map((it, k) => (it.kind === 'passage' && !it.continued ? { ...it, label: labelFor(it, k) } : it));
    return { ...b, draft: { ...b.draft, items } };
  });
}

/** 두 머리글이 어긋나는가 — 한쪽이 번호만 읽은 것·안내 문장·띄어쓰기·꺾쇠 차이는 아니다. 가리키는 작품 범위('(가)~(다)')는 견준다 */
function labelsDiffer(rawA: string, rawB: string): boolean {
  const parts = [partRanges(rawA), partRanges(rawB)];
  if (parts[0] !== '' && parts[1] !== '' && parts[0] !== parts[1]) return true;
  const counts = [workCount(rawA), workCount(rawB)];
  if (counts[0] !== null && counts[1] !== null && counts[0] !== counts[1]) return true;
  const [a, b] = [photoLabel(rawA), photoLabel(rawB)];
  if (rangeOf(a) !== rangeOf(b)) return true;
  // 다듬기 전에 둘 다 뒷글이 있었으면 한쪽만 조건('(가)만 참고')을 읽은 것도 어긋난 것이다 — 번호만 읽은 것은 줄여 적은 것이라 조용하다
  return labelRange(rawA).tail && labelRange(rawB).tail && looseText(normalizeLabel(a)).chars.join('') !== looseText(normalizeLabel(b)).chars.join('');
}

/**
 * 지문마다 묶음들이 읽은 머리글이 어긋난 것 — 맞춘 뒤에는 차이가 안 보이므로 맞추기 전 묶음을 본다.
 * @param batches - 읽은 그대로의 묶음(다듬으면 '(가)~(다)' 같은 범위가 사라진다)
 * @param refIds - 묶음마다 ref → 합친 id
 * @returns 합친 id → 어긋난 두 머리글
 */
export function labelConflicts(batches: readonly OwnerBatch[], refIds: readonly ReadonlyMap<string, string>[]): Map<string, [string, string]> {
  const first = new Map<string, string[]>();
  const out = new Map<string, [string, string]>();
  batches.forEach((b, i) => b.draft.items.forEach((it) => {
    const id = refIds[i]?.get(it.ref);
    if (it.kind !== 'passage' || it.continued || !it.label || !id) return;
    const seen = first.get(id) ?? [];
    const other = seen.find((l) => labelsDiffer(l, it.label ?? ''));
    if (other !== undefined && !out.has(id)) out.set(id, [other, it.label]);
    first.set(id, [...seen, it.label]);
  }));
  return out;
}

/**
 * 어느 읽기든 머리글이 가리킨 작품이 합친 지문에 없는 것 — 한 읽기만 '(가)~(다)' 를 읽어도 빠진 작품의 단서다.
 * @param batches - 읽은 그대로의 묶음
 * @param refIds - 묶음마다 ref → 합친 id
 * @param passages - 합친 지문
 * @returns 합친 id → 없는 표시들
 */
export function lostParts(
  batches: readonly OwnerBatch[], refIds: readonly ReadonlyMap<string, string>[], passages: readonly Pick<PassageDraft, 'id' | 'html' | 'works'>[],
): Map<string, string[]> {
  const byId = new Map(passages.map((p) => [p.id, p]));
  const bodies = new Map(passages.map((p) => [p.id, `${p.works.filter((w) => w.label && !p.html.includes(w.label)).map((w) => `${w.label}${'작품'.repeat(10)}`).join('')} ${p.html}`]));
  const out = new Map<string, string[]>();
  batches.forEach((b, i) => b.draft.items.forEach((it) => {
    const id = refIds[i]?.get(it.ref);
    const body = id === undefined ? undefined : bodies.get(id);
    if (it.kind !== 'passage' || !it.label || id === undefined || body === undefined) return;
    const p = byId.get(id);
    const short = p ? missingCount(it.label, p.html, p.works.map((w) => w.title)) : null;
    const named = missingParts(it.label, body);
    const parts = named.length === 0 && short !== null ? [short] : named;
    if (parts.length > (out.get(id)?.length ?? 0)) out.set(id, parts);
  }));
  return out;
}
