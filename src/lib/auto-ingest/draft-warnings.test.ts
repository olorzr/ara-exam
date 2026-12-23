import { sampleDraft } from './test-fixtures';
import { describe, expect, it } from 'vitest';
import { warningOk } from './draft-schema';
import { finalizeWarnings, fromOcrWarning, ingestWarning, pageTarget, passageTarget, problemTarget, retargetWarnings } from './draft-warnings';

const QID = '00000000-0000-4000-8000-000000000003';

describe('draft-warnings', () => {
  it('상한에 맞춰 자르고 스키마를 통과한다', () => {
    const w = ingestWarning('long_one', 'warn', '가'.repeat(400), { kind: 'problem', id: QID, label: '나'.repeat(80) });
    expect([...w.message]).toHaveLength(300);
    expect([...(w.target?.label ?? '')]).toHaveLength(60);
    expect(warningOk(w, 1)).toBe(true);
  });

  it('공백뿐인 글은 코드로 갈음한다(빈 글을 만들지 않는다)', () => {
    expect(ingestWarning('proof_note', 'info', '   ').message).toBe('proof_note');
    expect(ingestWarning('proof_note', 'info', ' 흐림 ').message).toBe('흐림');
  });

  it('대상 이름', () => {
    expect(problemTarget({ id: QID, type: '객관식', number: 7 })).toEqual({ kind: 'problem', id: QID, label: '7번' });
    expect(problemTarget({ id: QID, type: '서술형', number: 2 })).toEqual({ kind: 'problem', id: QID, label: '서술형 2번' });
    expect(passageTarget({ id: QID, label: '', order: 2 }).label).toBe('3번째 지문');
    expect(pageTarget(4)).toEqual({ kind: 'page', page: 4, label: '4쪽' });
  });

  it('병합 경고 — 남은 id 만 가리키고, 쪽은 범위 안만', () => {
    const ids = new Set([QID]);
    expect(fromOcrWarning({ message: '선지', targets: [{ kind: 'problem', id: QID, label: '3번' }] }, ids, 2).target)
      .toEqual({ kind: 'problem', id: QID, label: '3번' });
    expect(fromOcrWarning({ message: '버림', targets: [{ kind: 'problem', id: 'gone', label: '3번' }] }, ids, 2).target).toBeUndefined();
    expect(fromOcrWarning({ message: '쪽', targets: [{ kind: 'page', page: 9, label: '9쪽' }] }, ids, 2).target).toBeUndefined();
    expect(fromOcrWarning('그냥 글', ids, 2)).toEqual({ code: 'ocr_note', level: 'warn', message: '그냥 글' });
  });

  it('같은 경고는 하나, 막힘이 먼저', () => {
    const a = ingestWarning('a', 'info', '참고');
    const b = ingestWarning('b', 'block', '막힘');
    expect(finalizeWarnings([a, a, b]).map((w) => w.code)).toEqual(['b', 'a']);
    expect(finalizeWarnings(Array.from({ length: 600 }, (_, i) => ingestWarning('x', 'info', String(i))))).toHaveLength(500);
  });
});

describe('retargetWarnings', () => {
  it('초안에 있는 카드는 지금 이름표로, 없는 카드는 이름을 앞에 적어 쪽으로', () => {
    const d = sampleDraft();
    const q = { ...d.problems[0], number: 7 };
    const at = (id: string, page?: number) => ({ code: 'x', level: 'warn' as const, message: '봐 주세요.', target: { kind: 'problem' as const, id, page, label: '3번' } });
    const [kept, gone, plain] = retargetWarnings([at(q.id), at('gone', 99), { code: 'y', level: 'info', message: 'm' }], { ...d, problems: [q] });
    expect(kept.target).toMatchObject({ id: q.id, label: '7번' });
    expect(gone.message).toBe('3번 — 봐 주세요.');
    expect(gone.target).toEqual({ kind: 'page', page: d.pages.length, label: `${d.pages.length}쪽` });
    expect(plain.target).toBeUndefined();
  });
});
