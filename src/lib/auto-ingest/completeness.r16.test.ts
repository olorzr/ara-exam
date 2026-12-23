import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { spotWarnings } from './test-spots';
import { parseDraft } from './draft-schema';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 16R 이 재현한 갈래를 실제 묶음 응답 → 초안까지 돌려 본다 — 예외 없이, 의심스러우면 막는다
const PAGES = [1, 2, 3].map((n) => ({ n, width: 1000, height: 1400 }));
const BOX = { column: 1, top: 0.1, bottom: 0.3 };

function item(over: Record<string, unknown>): Record<string, unknown> {
  return {
    kind: 'problem', ref: 'Q1', page: 2, box: BOX, passage_ref: null, number: 1, label: null, works: [], html: '', continued: false,
    continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'], answer: null,
    has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false, ...over,
  };
}

const passage = (over: Record<string, unknown> = {}) => item({
  kind: 'passage', ref: 'P1', number: null, label: '[1~2]', html: '<p>옛날 옛적에 호랑이가 살았다.</p>', stem_html: '', choices: [], ...over,
});

function batch(pages: number[], items: unknown[]): ParsedBatch {
  const parsed = parseBatchOutput({ pages, raw: JSON.stringify({ items, warnings: [], marks: [], name_boxes: [] }) });
  if (!parsed) throw new Error('견본 묶음을 못 읽음');
  return parsed;
}

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String((seq += 1)).padStart(12, '0')}`;
const assemble = (batches: ParsedBatch[]) =>
  assembleDraft({ identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches, proof: null, newId }).draft;
const spotCodes = (batches: ParsedBatch[]) => spotWarnings(assemble(batches).warnings).map((w) => w.code);

describe('완성도 관문 — 코덱스 16R 재현', () => {
  it('깨끗한 여러 묶음 초안(겹친 쪽을 같게 읽음)은 알리지 않는다', () => {
    const fig = { has_figure: true, figures: [{ ...BOX, page: 2 }], stem_html: '<p>그림을 보고 답하시오.</p><figure data-figure="1"></figure>' };
    const shared = [passage(), item({ passage_ref: 'P1', ...fig }), item({ ref: 'Q2', number: 2, passage_ref: 'P1' })];
    const draft = assemble([batch([1, 2], [item({ ref: 'Q0', number: 3, page: 1 }), ...shared]), batch([2, 3], shared)]);
    expect(spotWarnings(draft.warnings)).toEqual([]);
    expect(draft.problems.map((q) => q.number)).toEqual([1, 2, 3]);
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });

  it('① 주인 묶음(앞 묶음)이 더 읽었으면 그 읽기를 쓰고, 다르면 어느 쪽이 더 읽었든 두 읽기를 함께 알린다(갈아 끼우지 않는다)', () => {
    const more = item({ stem_html: '<p>알맞은 것은? (단, 둘째 문단 기준)</p>', choices: ['가', '나 다음', '다', '라', '마'] });
    const draft = assemble([batch([1, 2], [more]), batch([2, 3], [item({})])]);
    expect(spotWarnings(draft.warnings).map((w) => w.code)).toEqual(['reading_conflict']);
    expect(spotWarnings(draft.warnings)[0].message).toContain('단, 둘째 문단');
    expect(draft.problems[0]).toMatchObject({ html: more.stem_html });
    expect(draft.problems[0].choices[1]).toBe('나 다음');
    expect(spotCodes([batch([1, 2], [item({})]), batch([2, 3], [more])])).toContain('reading_conflict');
    expect(spotCodes([batch([1, 2], [item({})]), batch([2, 3], [item({ stem_html: '<p>틀린 것은?</p>' })])])).toContain('reading_conflict');
  });

  it('② 같은 쪽의 다른 문항 그림으로 그림 자리를 메우지 않는다 — 같은 항목을 두 번 낸 것은 한 번만 센다', () => {
    const q1 = item({ page: 1, has_figure: true, figures: [{ ...BOX, page: 1 }] });
    const q2 = item({ ref: 'Q2', number: 2, page: 1, stem_html: '<p>그림을 보고</p><figure data-figure="1"></figure>', has_figure: true });
    expect(spotCodes([batch([1], [q1, q2])])).toContain('figure_lost');
    expect(spotCodes([batch([1], [q1, q1])])).toEqual([]);
    // 쪽 합계로는 같다(앞 묶음의 1번 그림 둘 = 뒤 묶음의 1번 하나 + 2번 하나) — 주인마다 보면 2번 그림이 빠졌다
    const twice = item({ page: 1, has_figure: true, figures: [{ ...BOX, page: 1 }, { ...BOX, top: 0.5, bottom: 0.7, page: 1 }] });
    expect(spotCodes([batch([1], [twice]), batch([1, 2], [q1, q2])])).toContain('figure_lost');
  });

  it('③ 번호를 못 읽은 문항은 같은 발문의 번호 있는 문항이 있어도 알린다', () => {
    expect(spotCodes([batch([1], [item({ page: 1 }), item({ ref: 'Q2', page: 1, number: null })])])).toContain('number_unread');
  });

  it('④ 이름표가 겹친 두 문항의 새 이름표가 지문 이름표를 덮지 않는다 — 파서가 무엇이든 버리면 알린다', () => {
    const items = [item({ page: 1 }), item({ page: 1, number: 2, stem_html: '<p>둘째 물음</p>' }), passage({ ref: 'Q1~2', page: 1 })];
    const draft = assemble([batch([1], items)]);
    expect(draft.passages).toHaveLength(1);
    expect(draft.problems.map((q) => q.number)).toEqual([1, 2]);
    expect(spotCodes([batch([1], [item({ page: 1 }), item({ ref: '', number: 2, page: 1 })])])).toContain('item_dropped');
  });

  it('⑤ 주관식인데 선지 칸을 읽었으면(글자 하나뿐이어도) 알린다', () => {
    expect(spotCodes([batch([1], [item({ page: 1, question_type: '주관식', choices: ['가', '', '', '', ''] })])])).toContain('type_choices_conflict');
  });
});
