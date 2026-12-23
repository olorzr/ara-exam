/** 코덱스 4R(0.9.119) 회귀 — 번호와 정답 · 이어짐 · 머리글 · 짧은 표 행 · 부호 밑줄 · 메모 */
import { describe, expect, it } from 'vitest';
import type { PassageDraft, ProblemDraft } from '@/lib/problem-ocr/merge';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { buildDraft } from './draft';
import { applyDraftEdits, type DraftEdit } from './draft-edits';
import { parseDraft } from './draft-schema';
import { looseDiff } from './loose-diff';
import { looseText } from './loose-text';
import type { OwnerBatch } from './owner-checks';
import { photoBase } from './owner-readings';
import { quietNotes } from './quiet-notes';
import { passageDiff, problemDiff } from './reading-diffs';
import { mergeEdit } from './review-edits';
import { SAMPLE_IDENTITY, sampleDraft } from './test-fixtures';
import type { AutoIngestWarning } from './types';

const WHOLE = { freeStart: false, freeEnd: false };
const item = (o: Partial<OcrItem>): OcrItem => ({
  kind: 'passage', ref: 'P1', page: 3, box: null, passage_ref: null, number: null, label: null, works: [], html: '', continued: false, continues: false,
  question_type: '객관식', stem_html: '', choices: [], answer: null, score: null, work_titles: [], area_path: [], unit_path: [], grammar_paths: [], figures: [], ...o,
} as unknown as OcrItem);
const batch = (pages: number[], ...items: OcrItem[]): OwnerBatch => ({ draft: { items, warnings: [] }, pages });
const base = (...batches: OwnerBatch[]) => { let n = 0; return photoBase(batches, () => `id-${(n += 1)}`); };
const BODY = '<p>바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다.</p>';

describe('번호를 고치면 읽어 둔 정답을 비운다', () => {
  const d = sampleDraft();
  const q = { ...d.problems[0], answer: '2', answerSource: '맞은 문항의 고른 번호' as const };
  const draft = { ...d, problems: [q] };
  const number: DraftEdit = { op: 'number', problemId: q.id, number: q.number + 5 };
  const after = (edits: DraftEdit[]) => { const r = applyDraftEdits(draft, edits); return r.ok ? r.draft.problems[0] : null; };

  it('채점 표식에서 온 답은 비우고, 같은 번호면 둔다', () => {
    expect(after([number])).toMatchObject({ number: q.number + 5, answer: null, answerSource: '비움' });
    expect(after([{ ...number, number: q.number }])).toMatchObject({ answer: '2' });
  });

  it('선생님이 넣은 답은 번호를 언제 고쳐도 남는다 — 저장값과 같게 다시 적은 답도', () => {
    const answer = (a: string): DraftEdit => ({ op: 'answer', problemId: q.id, answer: a });
    for (const edits of [mergeEdit([answer('3')], number), mergeEdit(mergeEdit([], number), answer('3'))]) {
      expect(after(edits)).toMatchObject({ answer: '3', answerSource: '선생님 입력' });
    }
    const retyped = mergeEdit(mergeEdit([], number), answer('2'));
    expect(after(mergeEdit(retyped, { op: 'number', problemId: q.id, number: q.number + 6 }))).toMatchObject({ number: q.number + 6, answer: '2', answerSource: '선생님 입력' });
  });
});

describe('지문 — 이어짐과 머리글', () => {
  const problem = item({ kind: 'problem', ref: 'Q1', page: 4, number: 1, passage_ref: 'P1', stem_html: '<p>물음</p>', choices: ['가', '나'] });

  it('이어진다고 읽힌 쪽에서 주인 읽기가 끝나면 다음 쪽을 봤어도 알린다', () => {
    const codes = (continues: boolean) => base(batch([1, 2, 3], item({ html: BODY, continues })), batch([3, 4, 5], item({ html: BODY }), problem))
      .warnings.map((w) => w.code);
    expect(codes(true)).toContain('passage_open');
    expect(codes(false)).not.toContain('passage_open');
  });

  const two = (a: string, b: string) => base(batch([1, 2, 3], item({ label: a, html: BODY })), batch([3, 4, 5], item({ label: b, html: BODY }), problem));

  it('조건을 다르게 읽은 머리글은 카드 하나에 두 글을 함께 보인다', () => {
    const r = two('[1~2] 다음 글을 화자의 관점에서 해석하시오.', '[1~2] 다음 글을 청자의 관점에서 해석하시오.');
    expect(r.merged.passages).toHaveLength(1);
    expect(r.merged.problems[0].passage_id).toBe(r.merged.passages[0].id);
    const said = r.warnings.filter((w) => w.code === 'reading_conflict').map((w) => w.message).join();
    expect(said).toContain('화자');
    expect(said).toContain('청자');
  });

  it('번호를 다르게 읽어도 카드 하나 · 한쪽이 번호만 읽은 것은 알리지 않는다', () => {
    const range = two('1~2', '1~3');
    expect(range.merged.passages).toHaveLength(1);
    expect(range.warnings.map((w) => w.code)).toContain('reading_conflict');
    const bare = two('1~2', '[1~2] 다음 글을 화자의 관점에서 해석하시오.');
    expect(bare.merged.passages).toHaveLength(1);
    expect(bare.warnings.map((w) => w.code)).not.toContain('reading_conflict');
  });

  it('은행 칸보다 긴 머리글은 잘린 몫을 보이며 알린다', () => {
    const label = `[1~2] ${'가'.repeat(70)}제외하시오`;
    const p = { id: '00000000-0000-4000-8000-0000000000a1', label, works: [], html: BODY, page_no: 1, box: null, area_path: [], unit_path: [], has_figure: false, figures: [], lastPage: 1, open: false, pageSpan: 1 } as unknown as PassageDraft;
    const q = { id: '00000000-0000-4000-8000-0000000000a2', passage_id: p.id, number: 1, question_type: '객관식', stem_html: '<p>물음</p>', choices: ['가', '나'], answer: null, score: null, work_titles: [], area_path: [], unit_path: [], grammar_paths: [], page_no: 1, box: null, has_figure: false, figures: [] } as unknown as ProblemDraft;
    const make = (passage: PassageDraft) => buildDraft({ identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: sampleDraft().pages, merged: { passages: [passage], problems: [q], warnings: [] }, answers: new Map() });
    const cut = make(p);
    expect(cut.warnings.find((w) => w.code === 'label_cut')?.message).toContain('제외하시오');
    expect(parseDraft(cut)).toMatchObject({ ok: true });
    expect(make({ ...p, label: '1~2' }).warnings.map((w) => w.code)).not.toContain('label_cut');
  });
});

describe('두 읽기 견주기', () => {
  const q = (choice: string, next = '나') => ({ stem_html: '<p>물음</p>', choices: [choice, next], question_type: '객관식' } as unknown as ProblemDraft);
  it('조사가 바로 붙은 자료 번호는 선지 번호가 아니다', () => {
    expect(problemDiff(q('에서만 나타나는 표현이다'), q('①에서만 나타나는 표현이다'), WHOLE).texts).toHaveLength(1);
    expect(problemDiff(q('의미를 강조한다'), q('① 의미를 강조한다', '② 나'), WHOLE).texts).toEqual([]);
    expect(problemDiff(q('의미를 강조한다'), q('①의미를 강조한다', '②나'), WHOLE).texts).toEqual([]);
  });

  it('숫자가 든 짧은 표 행이 표 밖이면 알린다', () => {
    const row = (...c: string[]) => `<tr>${c.map((x) => `<td>${x}</td>`).join('')}</tr>`;
    const p = (html: string) => ({ html } as unknown as PassageDraft);
    const head = row('항목', '가', '나');
    expect(passageDiff(p(`<table>${head}</table><p>계 7 12</p>`), p(`<table>${head}${row('계', '7', '12')}</table>`), WHOLE).notes).toHaveLength(1);
  });

  it('부호에만 그은 밑줄은 알리고, 밑줄이 옆 부호까지 뻗은 차이는 알리지 않는다', () => {
    const marks = (a: string, b: string) => looseDiff(looseText(a), looseText(b), WHOLE).runs.map((r) => r.kind);
    expect(marks('철수야, 어디 가니?', '철수야<u>,</u> 어디 가니?')).toEqual(['mark']);
    expect(marks('<u>산에 간다</u>.', '<u>산에 간다.</u>')).toEqual([]);
  });
});

it('선지 수 메모 뒤에 다른 말이 붙었으면 남긴다', () => {
  const target = { kind: 'problem' as const, id: 'a', label: '1번' };
  const w = (code: string, message: string): AutoIngestWarning => ({ code, level: 'warn', message, target });
  const left = (message: string) => quietNotes([w('choice_count', '선지가 넷'), w('ocr_note', message)]).length;
  expect(left('선지를 4개만 읽었어요. <보기>의 마지막 줄은 잘렸어요.')).toBe(2);
  for (const same of ['선지를 4개만 읽었어요. 원본과 맞춰 채워 주세요.', '객관식인데 선지를 하나도 읽지 못했어요. 원본과 맞춰 채워 주세요.', '선지가 4개예요. 이 시험지는 보통 5개라 빠졌을 수 있어요.']) expect(left(same)).toBe(1);
});
