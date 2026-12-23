import { describe, expect, it } from 'vitest';
import { parseDraft } from './draft-schema';
import { textOf } from './body-text';
import { checkArea, checkChoices, checkDraft, cleanBody, missingNumbers, missingSlots } from './checks';
import { UNREAD_CHOICE, UNREAD_HTML } from './unread';
import { SAMPLE_IDENTITY, sampleDraft } from './test-fixtures';
import type { AutoIngestWarning, WarningTarget } from './types';

const T: WarningTarget = { kind: 'problem', label: '1번' };
const codes = (out: AutoIngestWarning[]) => out.map((w) => w.code);

describe('checks', () => {
  it('textOf 는 태그·참조를 푼다', () => {
    expect(textOf('<p>a &amp; b</p><p>c&nbsp;d</p>')).toBe('a & b c d');
  });

  it('정화기 왕복 — 위험한 것을 걷고 글자가 사라지면 경고', () => {
    const out: AutoIngestWarning[] = [];
    expect(cleanBody('<p>가<script>x</script></p>', 0, T, out)).toBe('<p>가</p>');
    expect(codes(out)).toEqual(['sanitize_dropped']);
  });

  it('그림 자리를 그림 수에 맞추고, 빈 본문은 자리 글 + 막힘', () => {
    const out: AutoIngestWarning[] = [];
    expect(cleanBody('<p>가</p>', 1, T, out)).toContain('data-figure="1"');
    expect(cleanBody('<p></p>', 0, T, out)).toBe(UNREAD_HTML);
    expect(codes(out)).toEqual(['figure_places', 'body_unread']);
  });

  it('PUA 글자를 짚는다', () => {
    const out: AutoIngestWarning[] = [];
    cleanBody('<p>가\uE001</p>', 0, T, out);
    expect(codes(out)).toEqual(['pua_char']);
  });

  it('영역은 목록 안의 앞부분으로', () => {
    const out: AutoIngestWarning[] = [];
    expect(checkArea(['문학', '운문 문학', '현대시'], T, out)).toEqual(['문학', '운문 문학']);
    expect(checkArea(['문학'], T, out)).toEqual(['문학']);
    expect(codes(out)).toEqual(['area_unknown']);
  });

  it('선지 — 번호 기호처럼 보이는 몸도 그대로 두고(코덱스 18R), 모자라면 자리 글 + 막힘', () => {
    const out: AutoIngestWarning[] = [];
    expect(checkChoices(['②와 ③', '(1) + (2)', '③ 다', '④ 라', '⑤ 마'], T, out)).toEqual(['②와 ③', '(1) + (2)', '③ 다', '④ 라', '⑤ 마']);
    expect(checkChoices(['가'], T, out)).toEqual(['가', UNREAD_CHOICE]);
    expect(checkChoices(['가', '나', '다', '2.5'], T, out)).toEqual(['가', '나', '다', '2.5']);
    expect(codes(out)).toEqual(['choices_unread', 'choice_count']);
  });

  it('못 읽은 선지가 남았으면 막는다(코덱스 13R)', () => {
    const out: AutoIngestWarning[] = [];
    expect(checkChoices(['가', '', '다', '라', '마'], T, out)[1]).toBe(UNREAD_CHOICE);
    checkChoices(['가', UNREAD_CHOICE, '다', '라', '마'], T, out);
    expect(out.map((w) => [w.code, w.level])).toEqual([['choice_unread', 'block'], ['choice_unread', 'block']]);
  });

  it('빠진 번호', () => {
    expect(missingNumbers([1, 2, 4, 6])).toEqual([3, 5]);
    expect(missingNumbers([])).toEqual([]);
    expect(missingNumbers([21, 23], 21)).toEqual([22]);
  });

  it('빠진 자리 — 서술형 구역은 그 구역의 처음 번호부터 따로', () => {
    const q = (type: string, number: number) => ({ type, number });
    expect(missingSlots([q('객관식', 1), q('객관식', 3), q('서술형', 1), q('서술형', 3)])).toEqual(['2', '서술형 2']);
    expect(missingSlots([q('객관식', 1), q('객관식', 2), q('서술형', 3), q('서술형', 4)])).toEqual([]);
  });

  it('선지 수보다 큰 정답 번호는 비운다', () => {
    const draft = sampleDraft();
    draft.problems[0].choices = ['가', '나', '다', '라'];
    draft.problems[0].answer = '5';
    checkDraft(draft);
    expect(draft.problems[0]).toMatchObject({ answer: null, answerSource: '비움' });
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });

  it('초안 전체 — 고친 뒤에도 스키마를 통과하고 이상한 정답은 비운다', () => {
    const draft = sampleDraft();
    draft.problems[0].answer = '7';
    draft.problems[0].html = '<p>물음</p>';
    draft.passages[0].html = '<p>12. 윗글에 대한 설명으로 적절한 것은?</p>';
    checkDraft(draft);
    expect(draft.problems[0]).toMatchObject({ answer: null, answerSource: '비움' });
    expect(codes(draft.warnings)).toEqual(expect.arrayContaining(['stem_in_passage', 'answer_shape', 'answers_empty']));
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });
});
