/** 코덱스 5R(0.9.119) 회귀 — 선지 끼워 넣기 · 서답형 구역 · 작품 범위 · 선지 번호 습관 · 부호뿐인 표 행 */
import { describe, expect, it } from 'vitest';
import type { PassageDraft, ProblemDraft } from '@/lib/problem-ocr/merge';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { textOf } from './body-text';
import { keepsAnswer } from './content-edits';
import { applyDraftEdits, parseDraftEdits, type DraftEdit } from './draft-edits';
import type { OwnerBatch } from './owner-checks';
import { photoBase } from './owner-readings';
import { missingParts, partRanges } from './photo-labels';
import { passageDiff, problemDiff } from './reading-diffs';
import { mergeEdit } from './review-edits';
import { sampleDraft } from './test-fixtures';
import { UNREAD_CHOICE } from './unread';

const WHOLE = { freeStart: false, freeEnd: false };

describe('선지를 고친 뒤의 정답', () => {
  const keeps = (answer: string, before: string[], after: string[]) => keepsAnswer({ type: '객관식', answer, choices: before }, after);

  it('빠진 선지를 끼워 넣으며 오타까지 고치면 옛 번호의 정답을 비운다', () => {
    expect(keeps('2', ['직유법', '은유뻡', '의인법', '반어법'], ['직유법', '대유법', '은유법', '의인법', '반어법'])).toBe(false);
  });

  it('한 글자만 다른 이웃 선지를 끼워 넣어도 비운다 · 정답 선지가 그대로면 둔다(6R)', () => {
    const c = ['가', '㉡은 과거의 사건을 나타낸다.', '다', '라'];
    expect(keeps('2', c, ['가', '㉠은 과거의 사건을 나타낸다.', '㉡은 현재의 사건을 나타낸다.', '다', '라'])).toBe(false);
    expect(keeps('2', c, ['가', '㉠은 과거의 사건을 나타낸다.', '㉡은 현재의 사건을 나타낸다.', '다'])).toBe(false);
    expect(keeps('2', c, [...c, '마'])).toBe(true);
  });

  it('오타만 고치면 두고, 다른 글로 바꾸면 비운다', () => {
    expect(keeps('2', ['직유법', '은유뻡', '의인법'], ['직유법', '은유법', '의인법'])).toBe(true);
    expect(keeps('1', ['다', '나'], ['댜', '나'])).toBe(true);
    expect(keeps('2', ['직유법', '은유법', '의인법'], ['직유법', '영탄과 설의', '의인법'])).toBe(false);
  });

  it('못 읽은 자리를 채우면 두고, 다른 선지가 옮겨 갔으면 비운다', () => {
    expect(keeps('2', ['직유법', UNREAD_CHOICE, '의인법'], ['직유법', '은유법', '의인법'])).toBe(true);
    expect(keeps('2', ['직유법', UNREAD_CHOICE, '의인법'], ['대유법', '직유법', '은유법', '의인법'])).toBe(false);
  });
});

describe('서답형 구역 고치기', () => {
  const d = sampleDraft();
  const q = { ...d.problems[0], essaySection: true as const, answer: '2', answerSource: '맞은 문항의 고른 번호' as const };
  const draft = { ...d, problems: [q] };
  const section = (essay: boolean): DraftEdit => ({ op: 'section', problemId: q.id, essay });
  const after = (edits: DraftEdit[]) => { const r = applyDraftEdits(draft, edits); return r.ok ? r.draft.problems[0] : null; };

  it('풀면 칸을 지우고 읽어 둔 정답을 비운다 · 그대로면 아무것도 안 바꾼다', () => {
    const off = after([section(false)]);
    expect(off).toMatchObject({ answer: null, answerSource: '비움' });
    expect(off).not.toHaveProperty('essaySection');
    expect(after([section(true)])).toMatchObject({ essaySection: true, answer: '2' });
  });

  it('선생님이 넣은 정답은 언제 풀어도 남는다', () => {
    const answer: DraftEdit = { op: 'answer', problemId: q.id, answer: '3' };
    expect(after(mergeEdit([answer], section(false)))).toMatchObject({ answer: '3', answerSource: '선생님 입력' });
  });

  it('참·거짓이 아니면 받지 않는다', () => {
    expect(parseDraftEdits([section(false)])).toEqual([section(false)]);
    expect(parseDraftEdits([{ op: 'section', problemId: q.id, essay: 'no' }])).toBeNull();
  });
});

describe('머리글이 가리키는 작품 범위', () => {
  const item = (o: Partial<OcrItem>): OcrItem => ({
    kind: 'passage', ref: 'P1', page: 3, box: null, passage_ref: null, number: null, label: null, works: [], html: '<p>바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다.</p>', continued: false, continues: false,
    question_type: '객관식', stem_html: '', choices: [], answer: null, score: null, work_titles: [], area_path: [], unit_path: [], grammar_paths: [], figures: [], ...o,
  } as unknown as OcrItem);
  const conflicts = (a: string, b: string, code = 'reading_conflict') => {
    const batches: OwnerBatch[] = [
      { draft: { items: [item({ label: a })], warnings: [] }, pages: [1, 2, 3] },
      { draft: { items: [item({ label: b }), item({ kind: 'problem', ref: 'Q1', page: 4, number: 1, passage_ref: 'P1', stem_html: '<p>물음</p>', choices: ['가', '나'] })], warnings: [] }, pages: [3, 4, 5] },
    ];
    let n = 0;
    return photoBase(batches, () => `id-${(n += 1)}`).warnings.filter((w) => w.code === code);
  };

  it('범위가 다르면 두 글을 보이고, 표기만 다르면 조용하다', () => {
    const [w] = conflicts('[1~3] 다음 (가)~(나)를 읽고 물음에 답하시오.', '[1~3] 다음 (가)~(다)를 읽고 물음에 답하시오.');
    expect(w?.message).toContain('(나)');
    expect(w?.message).toContain('(다)');
    expect(conflicts('[1~3] 다음 (가)~(다)를 읽고 물음에 답하시오.', '[1∼3] 다음 (가) ∼ (다)를 읽고 물음에 답하시오.')).toEqual([]);
    expect(conflicts('1~3', '[1~3] 다음 (가)~(다)를 읽고 물음에 답하시오.')).toEqual([]);
  });

  it('한 읽기만 범위를 읽었어도 본문에 없는 작품은 알린다(6R)', () => {
    expect(conflicts('1~3', '[1~3] 다음 (가)~(다)를 읽고 물음에 답하시오.', 'part_missing')[0]?.message).toContain('(다)');
    expect(missingParts('다음 (가)~(다)를', '<p>(가) 바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.</p><p>㈏ 바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.</p>')).toEqual(['(다)']);
    expect(missingParts('다음 (가)와 (나)를', '<p>(가) 바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.</p><p>( 나 ) 바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.</p>')).toEqual([]);
  });

  it('partRanges', () => {
    expect([partRanges('다음 (가) ～ (다)를'), partRanges('1~3')]).toEqual(['(가)~(다)', '']);
  });
});

describe('두 읽기 견주기', () => {
  const q = (...choices: string[]) => ({ stem_html: '<p>물음</p>', choices, question_type: '객관식' } as unknown as ProblemDraft);
  it('선지 하나에만 있는 번호는 자료 번호로 보고 알린다 — 모두 달아 적은 번호는 습관이다', () => {
    expect(problemDiff(q('을바탕으로 쓴다', '나를 쓴다', '다를 쓴다'), q('①을바탕으로 쓴다', '나를 쓴다', '다를 쓴다'), WHOLE).texts).toHaveLength(1);
    expect(problemDiff(q('가를 쓴다', '나를 쓴다', '다를 쓴다'), q('① 가를 쓴다', '② 나를 쓴다', '③ 다를 쓴다'), WHOLE).texts).toEqual([]);
  });

  it('다른 번호는 띄어 적었는데 혼자 붙은 번호는 자료 번호다(6R)', () => {
    const rest = ['② 나', '③ 다', '④ 라', '⑤ 마'];
    expect(problemDiff(q('을바탕으로 쓴다', '나', '다', '라', '마'), q('①을바탕으로 쓴다', ...rest), WHOLE).texts).toHaveLength(1);
  });

  it('부호뿐인 표 행이 표 밖이면 알린다', () => {
    const p = (html: string) => ({ html } as unknown as PassageDraft);
    const head = '<tr><td>항목</td><td>가</td></tr>';
    expect(passageDiff(p(`<table>${head}</table><p>○ ×</p>`), p(`<table>${head}<tr><td>○</td><td>×</td></tr></table>`), WHOLE).notes).toHaveLength(1);
    expect(passageDiff(p('<table><tr><td>판정</td></tr></table><p>×</p>'), p('<table><tr><td>판정</td></tr><tr><td>×</td></tr></table>'), WHOLE).notes).toHaveLength(1);
  });
});

it('안 보이는 글자는 글로 치지 않는다', () => {
  expect(textOf('<p>\u200b\ufeff\u3164</p>')).toBe('');
});
