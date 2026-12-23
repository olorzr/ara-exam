import { describe, expect, it } from 'vitest';
import { assembleDraft, collectNameBoxes, pageRanges } from './assemble';
import { parseDraft } from './draft-schema';
import type { ProofResult } from './proof';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

const PAGES = [{ n: 1, width: 1000, height: 1400 }, { n: 2, width: 1000, height: 1400 }];

function item(over: Record<string, unknown>): Record<string, unknown> {
  return {
    kind: 'problem', ref: 'Q1', page: 1, box: { column: 1, top: 0.1, bottom: 0.3 }, passage_ref: null, number: 1, label: null,
    works: [], html: '', continued: false, continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>',
    choices: ['가', '나', '다', '라', '마'], answer: null, has_figure: false, figures: [], area_path: ['문학'], unit_path: [],
    grammar_paths: [], ...over,
  };
}

function batch(pages: number[], items: unknown[], marks: unknown[], boxes: unknown[] = []): ParsedBatch {
  const parsed = parseBatchOutput({ pages, raw: JSON.stringify({ items, warnings: [], marks, name_boxes: boxes }) });
  if (!parsed) throw new Error('견본 묶음을 못 읽음');
  return parsed;
}

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String((seq += 1)).padStart(12, '0')}`;

const passageItem = item({
  kind: 'passage', ref: 'P1', number: null, label: '[1~2]', html: '<p>가나다 지문</p>', stem_html: '', choices: [],
  question_type: '객관식', area_path: ['문학', '산문 문학', '현대 소설'],
});

describe('assembleDraft', () => {
  it('두 묶음을 합쳐 교정·정답까지 실은 초안을 만든다', () => {
    const b1 = batch([1, 2], [passageItem, item({ ref: 'Q1', passage_ref: 'P1', number: 1 })],
      [{ number: 1, marked_choice: 3, mark: 'correct', corrected_answer: null }], [{ page: 1, x: 0.7, y: 0, w: 0.2, h: 0.05 }]);
    const b2 = batch([2], [item({ ref: 'Q2', page: 2, number: 2, question_type: '서술형', choices: [] })],
      [{ number: 2, marked_choice: null, mark: 'wrong', corrected_answer: null }], [{ page: 1, x: 0.7, y: 0, w: 0.2, h: 0.05 }]);
    const proof: ProofResult = {
      edits: [{ target: 'P1', field: 'html', choice: null, find: '가나다', replace: '<u>가나다</u>' }],
      marks: new Map([['1', { markedChoice: 3, mark: 'correct', correctedAnswer: null }]]), notes: [],
    };
    const { draft, nameBoxes } = assembleDraft({
      identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches: [b1, b2], proof, newId,
    });
    expect(parseDraft(draft, SAMPLE_IDENTITY)).toMatchObject({ ok: true });
    expect(draft.passages[0].html).toContain('<u>가나다</u>');
    expect(draft.problems.map((q) => [q.number, q.answer, q.answerSource])).toEqual([[1, '3', '맞은 문항의 고른 번호'], [2, null, '비움']]);
    expect(nameBoxes).toHaveLength(1);
  });

  it('교정이 없으면 정답을 모두 비우고 경고한다', () => {
    const b1 = batch([1], [item({})], [{ number: 1, marked_choice: 2, mark: 'correct', corrected_answer: null }]);
    const { draft } = assembleDraft({
      identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES.slice(0, 1), batches: [b1], proof: null,
      schoolDiffers: true, newId,
    });
    expect(draft.problems[0].answer).toBeNull();
    expect(draft.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['proof_unavailable', 'answer_marks_unchecked', 'header_school']));
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });

  it('객관식 1번과 서술형 1번을 둘 다 남기고 정답·표식도 자리마다', () => {
    const b1 = batch([1], [
      item({}), item({ ref: 'Q2', number: 1, question_type: '서술형', choices: [], stem_html: '<p>서술하시오.</p>' }),
    ], [
      { number: 1, essay: false, marked_choice: 4, mark: 'correct', corrected_answer: null },
      { number: 1, essay: true, marked_choice: null, mark: 'wrong', corrected_answer: '모범 답' },
    ]);
    const proof: ProofResult = {
      edits: [], notes: [' ', ' 흐림 '], missingPages: [2], markConflicts: ['서술형 1'],
      marks: new Map([['1', { markedChoice: 4, mark: 'correct', correctedAnswer: null }]]),
    };
    const { draft } = assembleDraft({
      identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches: [b1], proof, newId,
    });
    expect(draft.problems.map((q) => [q.type, q.number, q.answer])).toEqual([['객관식', 1, '4'], ['서술형', 1, null]]);
    expect(draft.warnings.filter((w) => w.code === 'proof_note').map((w) => w.message)).toEqual(['흐림']);
    expect(draft.warnings.find((w) => w.code === 'proof_partial')?.message).toContain('2쪽');
    expect(draft.warnings.find((w) => w.code === 'proof_mark_conflict')?.message).toContain('서술형 1번');
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });

  it('서답형 구역이 1번부터 다시 세도 객관식 1번·서답형 단답 1번을 둘 다 남긴다(코덱스 12R)', () => {
    const b1 = batch([1], [
      item({}), item({ ref: 'Q2', number: 1, question_type: '주관식', choices: [], essay_section: true, stem_html: '<p>쓰시오.</p>' }),
    ], [
      { number: 1, essay: false, marked_choice: 2, mark: 'correct', corrected_answer: null },
      { number: 1, essay: true, marked_choice: null, mark: 'wrong', corrected_answer: '은유법' },
    ]);
    const proof: ProofResult = { edits: [], notes: [], marks: new Map([
      ['1', { markedChoice: 2, mark: 'correct', correctedAnswer: null }],
      ['서술형 1', { markedChoice: null, mark: 'wrong', correctedAnswer: '은유법' }],
    ]) };
    const { draft } = assembleDraft({
      identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES.slice(0, 1), batches: [b1], proof, newId,
    });
    expect(draft.problems.map((q) => [q.type, q.number, q.essaySection ?? false, q.answer]))
      .toEqual([['객관식', 1, false, '2'], ['주관식', 1, true, '은유법']]);
    expect(draft.warnings.map((w) => w.code)).not.toContain('number_duplicate');
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });

  it('쪽 범위 글', () => {
    expect(pageRanges([1, 2, 3, 5, 7, 8])).toBe('1~3, 5, 7~8쪽');
    expect(pageRanges([4])).toBe('4쪽');
  });

  it('이름 칸은 같은 것을 하나로', () => {
    const box = { page: 1, x: 0.5, y: 0.1, w: 0.1, h: 0.1 };
    expect(collectNameBoxes([batch([1], [], [], [box]), batch([1], [], [], [box])])).toEqual([box]);
  });
});
