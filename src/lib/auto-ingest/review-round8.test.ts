/** 코덱스 8R(0.9.119) 회귀 — 함께 고친 선지 · 머리글 덮기와 고치기 · 지문 연결 · 표지만 읽은 작품 · 말줄임표 */
import { describe, expect, it } from 'vitest';
import type { ProblemDraft } from '@/lib/problem-ocr/merge';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { keepsAnswer } from './content-edits';
import { applyDraftEdits, parseDraftEdits } from './draft-edits';
import { photoBase } from './owner-readings';
import type { OwnerBatch } from './owner-checks';
import { missingParts } from './photo-labels';
import { problemDiff } from './reading-diffs';
import { mergeEdit } from './review-edits';
import { sampleDraft } from './test-fixtures';
import { DRAFT_LIMITS } from './types';

const WHOLE = { freeStart: false, freeEnd: false };
const q = (...choices: string[]) => ({ stem_html: '<p>물음</p>', choices, question_type: '객관식' } as unknown as ProblemDraft);
const item = (o: Partial<OcrItem>): OcrItem => ({
  kind: 'passage', ref: 'P1', page: 3, box: null, passage_ref: null, number: null, label: null, works: [], html: '<p>바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다.</p>', continued: false, continues: false,
  question_type: '객관식', stem_html: '', choices: [], answer: null, score: null, work_titles: [], area_path: [], unit_path: [], grammar_paths: [], figures: [], ...o,
} as unknown as OcrItem);
const batch = (pages: number[], ...items: OcrItem[]): OwnerBatch => ({ draft: { items, warnings: [] }, pages });
const base = (...batches: OwnerBatch[]) => { let n = 0; return photoBase(batches, () => `id-${(n += 1)}`); };

it('정답 선지는 그것 하나만 고친 때에만 정답을 둔다', () => {
  const before = ['가', '<u>나는</u> 학교에 간다.', '나는 <u>학교에</u> 간다.', '라'];
  const keeps = (after: string[]) => keepsAnswer({ type: '객관식', answer: '2', choices: before }, after);
  expect(keeps(['가', '나는 <u>학교에</u> 갔다.', '<u>나는</u> 학교에 갔다.', '라'])).toBe(false);
  expect(keeps(['가', '<u>나는</u> 학교에 갔다.', before[2], '라'])).toBe(true);
  expect(keeps(['거', before[1], '너는 <u>학교에</u> 간다.', '라'])).toBe(true);
});

describe('머리글', () => {
  const PLAIN = '[1~2] 다음 글을 읽고 답하시오.';
  const COND = '[1~2] 다음 글을 읽되 (가)만 참고하시오.';
  it('뒤 묶음만 읽은 조건이 앞 묶음의 온전한 머리글을 덮지 않는다', () => {
    const r = base(batch([1, 2, 3], item({ label: PLAIN })), batch([3, 4, 5], item({ label: COND })));
    expect(r.merged.passages.map((x) => x.label)).toEqual(['1~2']);
    expect(r.warnings.find((w) => w.code === 'reading_conflict')?.message).toContain('(가)만 참고');
  });

  it('확인 화면에서 고칠 수 있다 — 너무 길면 거절한다', () => {
    const draft = sampleDraft();
    const id = draft.passages[0].id;
    const r = applyDraftEdits(draft, mergeEdit([{ op: 'label', id, label: '1~4' }], { op: 'label', id, label: ' 1~3 ' }));
    expect(r.ok && r.draft.passages[0].label).toBe('1~3');
    expect(parseDraftEdits([{ op: 'label', id, label: '가'.repeat(DRAFT_LIMITS.label + 1) }])).toBeNull();
    expect(applyDraftEdits(draft, [{ op: 'label', id: draft.problems[0].id, label: '1' }]).ok).toBe(false);
  });
});

it('같은 지문을 읽고도 한쪽만 붙인 문항은 알린다 — 지문을 못 본 묶음은 조용하다', () => {
  const problem = (ref: string | null) => item({ kind: 'problem', ref: 'Q3', number: 3, passage_ref: ref, stem_html: '<p>피동 표현을 사용한 것은?</p>', choices: ['가', '나'] });
  const passage = item({ label: '1~2' });
  const notes = (...second: OcrItem[]) => base(batch([1, 2, 3], passage, problem('P1')), batch([3, 4, 5], ...second)).diffs.flatMap((d) => d.notes).join();
  expect(notes(passage, problem(null))).toContain('딸린 지문');
  expect(notes(passage, problem('P1'))).not.toContain('딸린 지문');
  expect(notes(problem(null))).not.toContain('딸린 지문');
});

it('표지만 있고 글이 없는 작품은 빠진 것이다', () => {
  const label = '[1~2] 다음 (가), (나)를 읽고';
  expect(missingParts(label, '<p>(가) 바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.</p><p>(나)</p>')).toEqual(['(나)']);
  expect(missingParts(label, '<p>(가)</p><p>(나) 바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.</p>')).toEqual(['(가)']);
  expect(missingParts(label, '<p>(가) 바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.</p><p>(나)</p><figure data-figure="1"></figure>')).toEqual([]);
});

it('자료 번호 뒤의 을사용해 · 말줄임표와 마침표', () => {
  expect(problemDiff(q('을사용해 드러낸다', '나', '다'), q('①을사용해 드러낸다', '②나', '③다'), WHOLE).texts).toHaveLength(1);
  const n = (a: string, b: string) => problemDiff(q(a, '나'), q(b, '나'), WHOLE).texts.length;
  expect([n('그게 사실이야.', '그게 사실이야…'), n('그게 사실이야...', '그게 사실이야…'), n('그게 사실이야……', '그게 사실이야….')]).toEqual([1, 0, 0]);
});
