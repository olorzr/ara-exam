import { describe, expect, it } from 'vitest';
import { EDITS_SAVE_HINT, canApplyEdit, confirmBlockReasons, editKey, editsOverLimit, mergeEdit, parseNumberInput, parsePointsInput, reviewSpotCount, trimChoiceInputs } from './review-edits';
import { MAX_DRAFT_EDITS, applyDraftEdits, type DraftEdit } from './draft-edits';
import { sampleDraft } from './test-fixtures';

const P = '11111111-1111-4111-8111-111111111111';
const Q = '22222222-2222-4222-8222-222222222222';

describe('editKey · mergeEdit', () => {
  it('같은 칸은 바꿔 끼우고 다른 칸은 더한다', () => {
    const a: DraftEdit = { op: 'answer', problemId: P, answer: '1' };
    const b: DraftEdit = { op: 'answer', problemId: P, answer: '2' };
    const c: DraftEdit = { op: 'points', problemId: P, points: 3 };
    expect(editKey(a)).toBe(editKey(b));
    expect(mergeEdit([a, c], b)).toEqual([c, b]);
    expect(mergeEdit([a], { op: 'answer', problemId: Q, answer: '3' })).toHaveLength(2);
  });

  it('유형을 바꾸면 같은 문항의 앞선 정답 고침을 버리고 비우기를 싣는다 — 그 뒤 입력이 비우기를 대신한다', () => {
    const answer: DraftEdit = { op: 'answer', problemId: P, answer: '2' };
    const other: DraftEdit = { op: 'answer', problemId: Q, answer: '3' };
    const type: DraftEdit = { op: 'type', problemId: P, type: '서술형' };
    const cleared: DraftEdit = { op: 'answer', problemId: P, answer: null };
    const merged = mergeEdit([answer, other], type);
    expect(merged).toEqual([other, type, cleared]);
    const after: DraftEdit = { op: 'answer', problemId: P, answer: '새 답' };
    expect(mergeEdit(merged, after)).toEqual([other, type, after]);
  });

  it('유형을 두 번 바꿔 저장값의 유형으로 돌아와도 정답은 비운 채다(코덱스 3R)', () => {
    const draft = sampleDraft();
    const q = draft.problems[0];
    expect(q.answer).not.toBeNull();
    const back = mergeEdit(mergeEdit([], { op: 'type', problemId: q.id, type: '주관식' }), { op: 'type', problemId: q.id, type: q.type });
    const applied = applyDraftEdits(draft, back);
    expect(applied.ok && applied.draft.problems[0]).toMatchObject({ type: q.type, answer: null, answerSource: '비움' });
  });

  it('작품 고침은 지문·자리마다 따로', () => {
    expect(editKey({ op: 'work', passageId: P, index: 0, title: 'a', author: '' }))
      .not.toBe(editKey({ op: 'work', passageId: P, index: 1, title: 'a', author: '' }));
  });
});

describe('editsOverLimit', () => {
  it('저장 한 번 상한을 넘으면 참, 안내는 그 앞에서(코덱스 13R)', () => {
    const many = (n: number) => Array.from({ length: n }, () => ({ op: 'points' as const, problemId: Q, points: 1 }));
    expect(editsOverLimit(many(MAX_DRAFT_EDITS))).toBe(false);
    expect(editsOverLimit(many(MAX_DRAFT_EDITS + 1))).toBe(true);
    expect(EDITS_SAVE_HINT).toBeLessThan(MAX_DRAFT_EDITS);
  });
});

describe('canApplyEdit', () => {
  it('없는 문항이면 거짓', () => {
    const draft = sampleDraft();
    expect(canApplyEdit(draft, { op: 'answer', problemId: Q.replace('2', '9'), answer: '1' })).toBe(false);
    expect(canApplyEdit(draft, { op: 'answer', problemId: draft.problems[0].id, answer: '' })).toBe(true);
  });
});

describe('confirmBlockReasons', () => {
  const job = { status: '확인대기' as const, draftInvalid: false, expiresAt: '2030-01-01T00:00:00Z' };
  const now = Date.parse('2026-12-23T00:00:00Z');

  it('막을 것이 없으면 빈 목록', () => {
    const draft = { ...sampleDraft(), warnings: [] };
    expect(confirmBlockReasons({ job, draft, dirty: false, now })).toEqual([]);
  });

  it('막는 경고·기한·저장 안 함을 모두 적는다', () => {
    const draft = { ...sampleDraft(), warnings: [{ code: 'x', level: 'block' as const, message: '막음' }] };
    const reasons = confirmBlockReasons({ job: { ...job, expiresAt: '2026-01-01T00:00:00Z' }, draft, dirty: true, now });
    expect(reasons).toEqual(['확인 기한이 지났어요.', '막음', '고친 것을 먼저 저장해 주세요.']);
  });

  it('틀린 값·치는 중인 칸을 센다', () => {
    const reasons = confirmBlockReasons({ job, draft: sampleDraft(), dirty: false, now, fields: { pending: 2, invalid: 1 } });
    expect(reasons).toHaveLength(2);
    expect(reasons[0]).toContain('맞지 않는 값이 든 칸이 1개');
    expect(reasons[1]).toContain('고치는 중인 칸이 2개');
  });

  it('확인 차례가 아니거나 초안이 어긋나면 그 까닭 하나', () => {
    expect(confirmBlockReasons({ job: { ...job, status: '완료' }, draft: sampleDraft(), dirty: false, now })).toHaveLength(1);
    expect(confirmBlockReasons({ job: { ...job, draftInvalid: true }, draft: null, dirty: false, now })[0]).toContain('어긋나');
  });
});

describe('parsePointsInput', () => {
  it('빈 칸·숫자·쉼표 소수·글자', () => {
    expect(parsePointsInput(' ')).toBeNull();
    expect(parsePointsInput('4.5')).toBe(4.5);
    expect(parsePointsInput('4,5')).toBe(4.5);
    expect(parsePointsInput('-1')).toBeUndefined();
    expect(parsePointsInput('네')).toBeUndefined();
  });

  it('소수는 둘째 자리까지만 — 은행 칸 NUMERIC(5,2)(코덱스 24R)', () => {
    expect(parsePointsInput('4.25')).toBe(4.25);
    expect(parsePointsInput('4,25')).toBe(4.25);
    expect(parsePointsInput('4.125')).toBeUndefined();
  });
});

describe('선지·빼기 고침 묶기', () => {
  const choices = (n: number): DraftEdit => ({ op: 'choices', problemId: Q, choices: Array.from({ length: n }, (_, i) => `몸${i + 1}`) });

  it('선지는 고쳐 둔 정답 앞에 놓이고, 새 선지에 안 맞는 정답은 비우기가 된다', () => {
    const answer: DraftEdit = { op: 'answer', problemId: Q, answer: '⑤' };
    expect(mergeEdit([answer], choices(5))).toEqual([choices(5), answer]);
    expect(mergeEdit([answer], choices(3))).toEqual([choices(3), { ...answer, answer: null }]);
    expect(mergeEdit([choices(5), answer], choices(3))).toEqual([choices(3), { ...answer, answer: null }]);
  });

  it('빼면 그 지문·문항의 다른 고침을 모두 버린다', () => {
    const other: DraftEdit = { op: 'points', problemId: P, points: 2 };
    const remove: DraftEdit = { op: 'remove', id: Q };
    expect(mergeEdit([choices(5), { op: 'html', id: Q, html: '<p>x</p>' }, other], remove)).toEqual([other, remove]);
    expect(mergeEdit([{ op: 'work', passageId: P, index: 0, title: 'a', author: '' }], { op: 'remove', id: P })).toHaveLength(1);
  });
});

describe('칸 글 다듬기', () => {
  it('번호 — 1~999 의 정수만', () => {
    expect([' 7 ', '12번', '999'].map(parseNumberInput)).toEqual([7, 12, 999]);
    expect(['', '0', '1000', '1.5', '가'].map(parseNumberInput)).toEqual([null, null, null, null, null]);
  });

  it('선지 — 뒤쪽 빈칸만 걷는다', () => {
    expect(trimChoiceInputs(['가', '나', '', ' ', ''])).toEqual(['가', '나']);
    expect(trimChoiceInputs(['가', '', '다', '', ''])).toEqual(['가', '', '다']);
    expect(trimChoiceInputs(['', ''])).toEqual([]);
  });

  it('확인할 곳은 확인 단계만 센다', () => {
    const w = (level: 'block' | 'warn' | 'info') => ({ code: 'x', level, message: 'm' });
    expect(reviewSpotCount({ warnings: [w('warn'), w('info'), w('block'), w('warn')] })).toBe(2);
    expect(reviewSpotCount(null)).toBe(0);
  });
});

describe('선지를 줄였다 늘리기', () => {
  it('비워진 정답이 되살아나지 않는다', () => {
    const draft = sampleDraft();
    const saved = { ...draft, problems: [{ ...draft.problems[0], choices: ['가', '나', '다'], answer: '3' }] };
    const id = saved.problems[0].id;
    const show = (edits: DraftEdit[]) => {
      const r = applyDraftEdits(saved, edits);
      if (!r.ok) throw new Error('거절');
      return r.draft;
    };
    const cut = mergeEdit([], { op: 'choices', problemId: id, choices: ['가', '나'] }, saved);
    const back = mergeEdit(cut, { op: 'choices', problemId: id, choices: ['가', '나', '새 오답'] }, show(cut));
    expect(show(back).problems[0]).toMatchObject({ choices: ['가', '나', '새 오답'], answer: null, answerSource: '비움' });
    // 차례를 바꿨거나 주관식으로 적어 둔 답이면 비운다
    expect(show(mergeEdit([], { op: 'choices', problemId: id, choices: ['다', '나', '가'] }, saved)).problems[0].answer).toBeNull();
    const essay = [{ op: 'type', problemId: id, type: '주관식' }, { op: 'answer', problemId: id, answer: '2' }].reduce<DraftEdit[]>((l, e) => mergeEdit(l, e as DraftEdit, show(l)), []);
    expect(show(mergeEdit(essay, { op: 'choices', problemId: id, choices: ['정답', '오답'] }, show(essay))).problems[0]).toMatchObject({ type: '객관식', answer: null });
    // 정답이 그대로 맞으면 비우기를 싣지 않는다
    expect(mergeEdit([], { op: 'choices', problemId: id, choices: ['가', '나', '라'] }, saved)).toHaveLength(1);
  });
});
