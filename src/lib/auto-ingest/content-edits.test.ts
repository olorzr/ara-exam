import { describe, expect, it } from 'vitest';
import { answerFits, applyContentEdit, keepsAnswer, parseContentEdit, tidyContentEdit, type ContentEdit } from './content-edits';
import { applyDraftEdits, parseDraftEdits, type DraftEdit } from './draft-edits';
import { parseDraft } from './draft-schema';
import { sampleDraft } from './test-fixtures';
import { UNREAD_CHOICE, UNREAD_HTML, dropResolvedUnread } from './unread';
import type { AutoIngestDraft, AutoIngestWarning } from './types';

const Q = '00000000-0000-4000-8000-000000000003';
const P = '00000000-0000-4000-8000-000000000002';
const Q2 = '00000000-0000-4000-8000-000000000009';
const five = ['가', '나', '다', '라', '마'];
const block = (code: string, id: string): AutoIngestWarning => ({ code, level: 'block', message: 'm', target: { kind: 'problem', id, label: '1번' } });

/** 문항이 둘인 초안 */
function two(): AutoIngestDraft {
  const d = sampleDraft();
  return { ...d, problems: [...d.problems, { ...d.problems[0], id: Q2, number: d.problems[0].number + 1 }] };
}
const run = (d: AutoIngestDraft, ...edits: DraftEdit[]): AutoIngestDraft => {
  const r = applyDraftEdits(d, edits);
  if (!r.ok) throw new Error('거절');
  return r.draft;
};

describe('applyContentEdit', () => {
  it('본문 — 정화해 넣고, 빈 글은 거절한다(원본은 그대로)', () => {
    const d = sampleDraft();
    const next = applyContentEdit(d, { op: 'html', id: Q, html: '<p onclick="x()">새 물음<script>1</script></p>' });
    expect(next?.problems[0].html).toContain('새 물음');
    expect(next?.problems[0].html).not.toMatch(/script|onclick/);
    expect(applyContentEdit(d, { op: 'html', id: P, html: '<p>새 지문</p>' })?.passages[0].html).toContain('새 지문');
    expect(applyContentEdit({ ...d, problems: [{ ...d.problems[0], figures: [] }] }, { op: 'html', id: Q, html: '<p>&nbsp;</p>' })).toBeNull();
    expect(applyContentEdit(d, { op: 'html', id: Q2, html: '<p>x</p>' })).toBeNull();
    expect(d).toEqual(sampleDraft());
  });

  it('선지 — 객관식이 되고, 맞지 않는 정답은 비우며, 빈 선지는 거절한다', () => {
    const d = sampleDraft();
    expect(applyContentEdit(d, { op: 'choices', problemId: Q, choices: five })?.problems[0]).toMatchObject({ choices: five, answer: '3' });
    expect(applyContentEdit(d, { op: 'choices', problemId: Q, choices: ['가', '나'] })?.problems[0]).toMatchObject({ answer: null, answerSource: '비움' });
    expect(applyContentEdit(d, { op: 'choices', problemId: Q, choices: ['가', ' ', '다'] })).toBeNull();
    const essay = { ...d, problems: [{ ...d.problems[0], type: '서술형' as const, choices: [], answer: null, answerSource: '비움' as const }] };
    const back = applyContentEdit(essay, { op: 'choices', problemId: Q, choices: five });
    expect(back?.problems[0].type).toBe('객관식');
    expect(back && parseDraft(back).ok).toBe(true);
  });

  it('번호·딸린 지문 — 없는 지문은 거절, 지문을 바꾸면 묻는 작품을 비운다', () => {
    const d = sampleDraft();
    expect(applyContentEdit(d, { op: 'number', problemId: Q, number: 17 })?.problems[0].number).toBe(17);
    expect(applyContentEdit(d, { op: 'number', problemId: Q, number: 1000 })).toBeNull();
    expect(applyContentEdit(d, { op: 'passage', problemId: Q, passageKey: null })?.problems[0]).toMatchObject({ passageKey: null, workTitles: [] });
    expect(applyContentEdit(d, { op: 'passage', problemId: Q, passageKey: '없음' })).toBeNull();
    expect(applyContentEdit(d, { op: 'passage', problemId: Q, passageKey: d.problems[0].passageKey })).toBe(d);
  });

  it('빼기 — 마지막 문항은 못 빼고, 지문을 빼면 문항은 남는다', () => {
    expect(applyContentEdit(sampleDraft(), { op: 'remove', id: Q })).toBeNull();
    expect(applyContentEdit(two(), { op: 'remove', id: Q })?.problems.map((q) => q.id)).toEqual([Q2]);
    const d = applyContentEdit(two(), { op: 'remove', id: P });
    expect(d?.passages).toEqual([]);
    expect(d?.problems.every((q) => q.passageKey === null && q.workTitles.length === 0)).toBe(true);
    expect(applyContentEdit(two(), { op: 'remove', id: '없음' })).toBeNull();
  });
});

describe('고친 뒤의 경고', () => {
  it('못 읽은 자리를 고치면 막힘이 풀리고, 안 고치면 남는다', () => {
    const d = sampleDraft();
    const unread = { ...d, problems: [{ ...d.problems[0], html: UNREAD_HTML, choices: [UNREAD_CHOICE, ...five.slice(1)] }], warnings: [block('body_unread', Q), block('choice_unread', Q)] };
    expect(dropResolvedUnread(unread)).toBe(unread.warnings);
    expect(run(unread, { op: 'html', id: Q, html: '<p>물음</p>' }).warnings.map((w) => w.code)).toEqual(['choice_unread']);
    expect(run(unread, { op: 'html', id: Q, html: '<p>물음</p>' }, { op: 'choices', problemId: Q, choices: five }).warnings).toEqual([]);
    // 옛 판의 다른 막힘은 저장할 때 확인으로 낮춘다
    expect(run({ ...unread, warnings: [block('section_conflict', Q)] }, { op: 'html', id: Q, html: '<p>물음</p>' }).warnings.map((w) => w.level)).toEqual(['warn']);
    // 못 읽은 본문은 그림이 있어도 글이 있어야 채운 것이다
    expect(applyContentEdit(unread, { op: 'html', id: Q, html: '<p></p>' })).toBeNull();
  });

  it('뺀 문항의 경고는 사라지고, 번호를 고치면 이름표가 따라간다', () => {
    const d = { ...two(), warnings: [block('body_unread', Q), { ...block('x', Q2), level: 'warn' as const }] };
    const next = run(d, { op: 'remove', id: Q }, { op: 'number', problemId: Q2, number: 8 });
    expect(next.warnings.map((w) => [w.code, w.target?.label])).toEqual([['x', '8번']]);
    expect(run(d)).toBe(d);
  });

  it('지문을 옮긴 문항은 옛 지문의 작품 연결을 되살리지 않는다', () => {
    const d = sampleDraft();
    const next = run(d, { op: 'passage', problemId: Q, passageKey: null }, { op: 'work', passageId: P, index: 0, title: '봄봄', author: '' });
    expect(next.problems[0].workTitles).toEqual([]);
  });
});

describe('parseContentEdit', () => {
  it('맞는 모양만 받는다', () => {
    const good: ContentEdit[] = [
      { op: 'html', id: Q, html: '<p>x</p>' }, { op: 'choices', problemId: Q, choices: ['가', '나'] },
      { op: 'number', problemId: Q, number: 3 }, { op: 'passage', problemId: Q, passageKey: null }, { op: 'remove', id: P },
    ];
    for (const e of good) expect(parseContentEdit(e)).toEqual(e);
    expect(parseDraftEdits(good)).toEqual(good);
    const bad: unknown[] = [
      null, { op: 'html', id: 'x', html: 'a' }, { op: 'html', id: Q, html: '' }, { op: 'choices', problemId: Q, choices: ['가'] },
      { op: 'choices', problemId: Q, choices: [...five, '바'] }, { op: 'number', problemId: Q, number: 1.5 },
      { op: 'passage', problemId: Q, passageKey: 3 }, { op: 'remove', id: 'x' }, { op: 'delete', id: Q },
    ];
    for (const e of bad) expect(parseContentEdit(e)).toBeNull();
  });

  it('보내기 전에 날 HTML 을 정화한다 — 다른 고침은 그대로', () => {
    expect(tidyContentEdit({ op: 'choices', problemId: Q, choices: [`가<!--${'나'.repeat(5000)}-->`, '다'] })).toMatchObject({ choices: ['가', '다'] });
    expect(tidyContentEdit({ op: 'html', id: Q, html: '<p onclick="x()">글</p>' })).toMatchObject({ html: '<p>글</p>' });
    const other = { op: 'answer', problemId: Q, answer: '1' };
    expect(tidyContentEdit(other)).toBe(other);
  });

  it('keepsAnswer — 객관식이 아니던 답은 선지 번호가 아니다', () => {
    const q = (type: '객관식' | '주관식', answer = '3') => ({ type, answer, choices: ['가', '나', '다', '라'] });
    expect([keepsAnswer(q('객관식'), ['가', '나', '다']), keepsAnswer(q('객관식'), ['가', '나']), keepsAnswer(q('주관식'), ['가', '나', '다'])]).toEqual([true, false, false]);
  });

  it('keepsAnswer — 답이 가리키던 선지가 다른 번호로 옮겨 가면 두지 않는다. 오타 고침·다른 선지 바꾸기는 둔다', () => {
    const q = { type: '객관식' as const, answer: '3', choices: ['가', '나', '다', '라'] };
    expect(keepsAnswer(q, ['다', '나', '가', '라'])).toBe(false);
    expect(keepsAnswer(q, ['가', '새', '나', '다'])).toBe(false);
    expect(keepsAnswer(q, ['가', '나', '라'])).toBe(false);
    expect(keepsAnswer(q, ['다', '나', '새', '라'])).toBe(false);
    expect(keepsAnswer(q, ['나', '가', '다', '라'])).toBe(true);
    expect(keepsAnswer(q, ['가', '나', '댜', '라'])).toBe(true);
  });

  it('answerFits', () => {
    expect([answerFits(null, 2), answerFits('2', 2), answerFits('3', 2), answerFits('글', 5)]).toEqual([true, true, false, false]);
  });
});
