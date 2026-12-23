import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import { parseDraft } from './draft-schema';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 17R 이 재현한 네 갈래를 실제 묶음 응답 → 초안까지 돌려 본다 — 확신이 없으면 막는다
const PAGES = [1, 2, 3].map((n) => ({ n, width: 1000, height: 1400 }));
const BOX = { column: 1, top: 0.1, bottom: 0.25 };

function item(over: Record<string, unknown>): Record<string, unknown> {
  return {
    kind: 'problem', ref: 'Q1', page: 1, box: BOX, passage_ref: null, number: 1, label: null, works: [], html: '', continued: false,
    continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'], answer: null,
    has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false, ...over,
  };
}

const HEAD = '다음 날 아침 마을 사람들은 강가에 모여 지난밤의 일을 이야기하기 시작했다.';
const MIDDLE = '주인공은 다리 아래에서 편지를 발견했다.';
const TAIL = '그리고 모두가 그 편지를 읽고 오래도록 말이 없었다.';
const passage = (over: Record<string, unknown>) => item({
  kind: 'passage', ref: 'P1', number: null, label: '', stem_html: '', choices: [], box: null, ...over,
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
const blockCodes = (batches: ParsedBatch[]) => blockingWarnings(assemble(batches).warnings).map((w) => w.code);

describe('완성도 관문 — 코덱스 17R 재현', () => {
  it('깨끗한 여러 묶음 초안(이어짐을 통째로 다시 읽음·같은 그림·밑줄 같음)은 막지 않는다', () => {
    const fig = { has_figure: true, figures: [{ ...BOX, page: 2 }], stem_html: '<p><u>ㄱ</u>을 보고</p><figure data-figure="1"></figure>' };
    // 앞 묶음은 두 쪽을 다 보았으니 이어지는 조각도 읽는다 — 이어진다고만 하고 조각이 없으면 passage_open(코덱스 19R)
    const first = [passage({ html: '<p>첫 쪽 글.</p>', continues: true }), passage({ ref: 'P2', page: 2, continued: true, html: `<p>${HEAD} ${TAIL}</p>` }),
      item({ ref: 'Q2', number: 2, page: 2, ...fig })];
    const jitter = { ...fig, figures: [{ ...BOX, top: 0.11, bottom: 0.26, page: 2 }] };
    const draft = assemble([
      batch([1, 2], first),
      batch([2, 3], [passage({ page: 2, continued: true, html: `<p>${HEAD} ${TAIL}</p>` }), item({ ref: 'Q2', number: 2, page: 2, ...jitter }),
        item({ ref: 'Q3', number: 3, page: 3, choices: ['1.5초', '2.5초', '3.5초', '4.5초', '5.5초'] })]),
      batch([1], [item({})]),
    ]);
    expect(blockingWarnings(draft.warnings)).toEqual([]);
    expect(draft.passages).toHaveLength(1);
    expect(draft.problems.map((q) => q.number)).toEqual([1, 2, 3]);
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });

  it('① 앞뒤만 맞는 이어짐을 같은 글로 보아 가운데 문장을 버리지 않는다', () => {
    const codes = blockCodes([
      batch([1, 2], [passage({ html: `<p>첫 쪽 글.</p><p>${HEAD} ${TAIL}</p>`, continues: true })]),
      batch([2, 3], [passage({ page: 2, continued: true, html: `<p>${HEAD} ${MIDDLE} ${TAIL}</p>` })]),
    ]);
    expect(codes).toContain('reading_conflict');
  });

  it('② 묶음마다 같은 문항·쪽의 다른 자리 그림을 하나씩 읽었으면 막는다', () => {
    const stem = '<p>두 그림을 비교하시오.</p><figure data-figure="1"></figure>';
    const codes = blockCodes([
      batch([1], [item({ stem_html: stem, has_figure: true, figures: [{ ...BOX, page: 1 }] })]),
      batch([1, 2], [item({ stem_html: stem, has_figure: true, figures: [{ ...BOX, top: 0.55, bottom: 0.75, page: 1 }] })]),
    ]);
    expect(codes).toContain('figure_lost');
  });

  it('③ 사진 선지는 번호처럼 보여도 아무것도 걷지 않는다(코덱스 18R)', () => {
    const decimals = ['1.5초', '2.5초', '3.5초', '4.5초', '5.5초'];
    expect(assemble([batch([1], [item({ choices: decimals })])]).problems[0].choices).toEqual(decimals);
    const marked = assemble([batch([1], [item({ choices: ['① 가', '(2) 나', '3) 다', '4. 라', '1) 마'] })])]);
    expect(marked.problems[0].choices).toEqual(['① 가', '(2) 나', '3) 다', '4. 라', '1) 마']);
  });

  it('④ 주인 읽기에만 밑줄이 있으면 그대로 쓰고, 다른 묶음에만 있거나 다른 자리에 그었으면 막는다(코덱스 18R)', () => {
    const plain = item({ page: 2, stem_html: '<p>ㄱ의 뜻으로 알맞은 것은?</p>' });
    const under = item({ page: 2, stem_html: '<p><u>ㄱ</u>의 뜻으로 알맞은 것은?</p>' });
    const draft = assemble([batch([1, 2], [under]), batch([2, 3], [plain])]);
    expect(blockingWarnings(draft.warnings)).toEqual([]);
    expect(draft.problems[0].html).toContain('<u>ㄱ</u>');
    expect(blockCodes([batch([1, 2], [plain]), batch([2, 3], [under])])).toContain('reading_conflict');
    const wide = item({ page: 2, stem_html: '<p><u>ㄱ의 뜻</u>으로 알맞은 것은?</p>' });
    expect(blockCodes([batch([1, 2], [under]), batch([2, 3], [wide])])).toContain('reading_conflict');
  });
});
