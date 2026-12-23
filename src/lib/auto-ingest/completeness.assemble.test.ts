import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import { parseDraft } from './draft-schema';
import type { ProofResult } from './proof';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 15R 이 재현한 여섯 갈래를 실제 묶음 응답 → 초안까지 돌려 본다 — 빠진 것은 모두 넣기를 막아야 한다
const PAGES = [1, 2, 3].map((n) => ({ n, width: 1000, height: 1400 }));
const BOX = { column: 1, top: 0.1, bottom: 0.3 };

function item(over: Record<string, unknown>): Record<string, unknown> {
  return {
    kind: 'problem', ref: 'Q1', page: 1, box: BOX, passage_ref: null, number: 1, label: null, works: [], html: '', continued: false,
    continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'], answer: null,
    has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false, ...over,
  };
}

function batch(pages: number[], items: unknown[], marks: unknown[] = []): ParsedBatch {
  const parsed = parseBatchOutput({ pages, raw: JSON.stringify({ items, warnings: [], marks, name_boxes: [] }) });
  if (!parsed) throw new Error('견본 묶음을 못 읽음');
  return parsed;
}

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String((seq += 1)).padStart(12, '0')}`;
const mark = (number: number, choice: number) => ({ number, essay: false, marked_choice: choice, mark: 'correct', corrected_answer: null });

function assemble(batches: ParsedBatch[], proof: ProofResult | null = null) {
  return assembleDraft({ identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches, proof, newId }).draft;
}

const blockCodes = (batches: ParsedBatch[]) => blockingWarnings(assemble(batches).warnings).map((w) => w.code);

describe('완성도 관문 — 코덱스 15R 재현', () => {
  it('멀쩡한 초안은 막지 않는다', () => {
    const draft = assemble([batch([1, 2], [item({}), item({ ref: 'Q2', number: 2, page: 2 })])]);
    expect(blockingWarnings(draft.warnings)).toEqual([]);
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });

  it('① 겹쳐 읽은 묶음이 낸 빈 다섯째 칸이 앞 묶음의 4칸에 가려지면 막는다', () => {
    const codes = blockCodes([
      batch([1, 2], [item({ page: 2, choices: ['가', '나', '다', '라'] })], [mark(1, 2)]),
      batch([2, 3], [item({ page: 2, choices: ['가', '나', '다', '라', ''] })], [mark(1, 2)]),
    ]);
    expect(codes).toContain('choice_count_lost');
  });

  it('② 주관식으로 읽혔는데 선지가 다섯이면 선지가 지워진 채 통과하지 않는다', () => {
    expect(blockCodes([batch([1], [item({ question_type: '주관식' })])])).toContain('type_choices_conflict');
  });

  it('③ 600자를 넘는 선지는 잘린 채 통과하지 않는다', () => {
    const long = `${'가'.repeat(610)} 아니다`;
    expect(blockCodes([batch([1], [item({ choices: [long, '나', '다', '라', '마'] })])])).toContain('choice_cut');
  });

  it('④ "다음 그림" 자리표시자가 있는데 좌표가 없으면 막는다', () => {
    const stem = '<p>다음 그림을 보고 답하시오.</p><figure data-figure="1"></figure>';
    expect(blockCodes([batch([1], [item({ stem_html: stem, has_figure: true, figures: [] })])])).toContain('figure_lost');
    expect(blockCodes([batch([1], [item({ stem_html: stem, has_figure: true, figures: [{ ...BOX, page: 1 }] })])])).not.toContain('figure_lost');
  });

  it('⑤ 그 쪽을 안 본 묶음의 표식은 독립된 합의로 세지 않는다', () => {
    const proof: ProofResult = { edits: [], marks: new Map([['1', { markedChoice: 2, mark: 'correct', correctedAnswer: null }]]), notes: [] };
    const draft = assemble([batch([1], [item({})]), batch([2], [item({ ref: 'Q2', number: 2, page: 2 })], [mark(1, 2)])], proof);
    expect(draft.problems[0]).toMatchObject({ number: 1, answer: null });
    // 그 쪽을 본 묶음의 표식이면 예전처럼 들어간다
    const seen = assemble([batch([1], [item({})], [mark(1, 2)])], proof);
    expect(seen.problems[0].answer).toBe('2');
  });

  it('⑥ 마지막 문항 번호를 못 읽으면 막고, 이름표를 나눠 쓴 두 문항은 둘 다 남긴다', () => {
    const last = item({ ref: 'Q2', number: null, stem_html: '<p>마지막 물음</p>' });
    expect(blockCodes([batch([1], [item({}), last])])).toContain('number_unread');
    const shared = assemble([batch([1], [item({}), item({ number: 2, stem_html: '<p>둘째 물음</p>' })])]);
    expect(shared.problems.map((q) => q.number)).toEqual([1, 2]);
    expect(blockingWarnings(shared.warnings)).toEqual([]);
  });
});
