import { describe, expect, it } from 'vitest';
import {
  MAX_DRAFT_EDITS, applyDraftEdit, applyDraftEdits, blockingWarnings, canChangeType, duplicateNumberProblem, resolveWorkTitles, tidyChoiceInput, workLinks,
  parseDraftEdits,
} from './draft-edits';
import { sampleDraft } from './test-fixtures';
import { parseDraft } from './draft-schema';

const Q = '00000000-0000-4000-8000-000000000003';
const P = '00000000-0000-4000-8000-000000000002';

describe('tidyChoiceInput', () => {
  it('동그라미 숫자·띄어쓰기·전각 쉼표를 저장 꼴로', () => {
    expect(tidyChoiceInput(' ④ ')).toBe('4');
    expect(tidyChoiceInput('1, 3')).toBe('1,3');
    expect(tidyChoiceInput('②，⑤')).toBe('2,5');
    expect(tidyChoiceInput('2 OR 4')).toBe('2or4');
  });
});

describe('applyDraftEdit', () => {
  it('정답을 고치면 근거가 선생님 입력, 지우면 비움, 같은 값이면 그대로', () => {
    const d = sampleDraft();
    const changed = applyDraftEdit(d, { op: 'answer', problemId: Q, answer: '⑤' });
    expect(changed?.problems[0]).toMatchObject({ answer: '5', answerSource: '선생님 입력' });
    const cleared = applyDraftEdit(d, { op: 'answer', problemId: Q, answer: '  ' });
    expect(cleared?.problems[0]).toMatchObject({ answer: null, answerSource: '비움' });
    expect(applyDraftEdit(d, { op: 'answer', problemId: Q, answer: '3' })).toBe(d);
    expect(d.problems[0].answer).toBe('3');
  });

  it('객관식 정답 꼴이 틀리면 null', () => {
    expect(applyDraftEdit(sampleDraft(), { op: 'answer', problemId: Q, answer: '6' })).toBeNull();
    expect(applyDraftEdit(sampleDraft(), { op: 'answer', problemId: Q, answer: '가' })).toBeNull();
  });

  it('배점 — 0~100, null 은 비움', () => {
    expect(applyDraftEdit(sampleDraft(), { op: 'points', problemId: Q, points: 3.5 })?.problems[0].points).toBe(3.5);
    expect(applyDraftEdit(sampleDraft(), { op: 'points', problemId: Q, points: null })?.problems[0].points).toBeNull();
    expect(applyDraftEdit(sampleDraft(), { op: 'points', problemId: Q, points: 101 })).toBeNull();
  });

  it('배점은 소수 둘째 자리까지 — 셋째 자리는 고침·모양 검사 모두 거절(코덱스 24R)', () => {
    expect(applyDraftEdit(sampleDraft(), { op: 'points', problemId: Q, points: 4.13 })?.problems[0].points).toBe(4.13);
    expect(applyDraftEdit(sampleDraft(), { op: 'points', problemId: Q, points: 4.125 })).toBeNull();
    expect(parseDraftEdits([{ op: 'points', problemId: Q, points: 4.125 }])).toBeNull();
  });

  it('유형 — 바꾸면 정답을 비우고, 객관식에서 서술형으로 가면 선지를 지우고, 선지 없는 문항은 객관식이 될 수 없다', () => {
    const essay = applyDraftEdit(sampleDraft(), { op: 'type', problemId: Q, type: '서술형' });
    expect(essay?.problems[0]).toMatchObject({ type: '서술형', choices: [], answer: null, answerSource: '비움' });
    expect(essay && parseDraft(essay).ok).toBe(true);
    expect(essay && applyDraftEdit(essay, { op: 'type', problemId: Q, type: '객관식' })).toBeNull();
    expect(canChangeType({ type: '서술형', choices: [] }, '주관식')).toBe(true);
    expect(canChangeType({ type: '서술형', choices: [] }, '객관식')).toBe(false);
  });

  it('작품명 — 제목·지은이를 고치고, 없는 작품·빈 제목은 null', () => {
    const d = applyDraftEdit(sampleDraft(), { op: 'work', passageId: P, index: 0, title: ' 봄봄 ', author: '김유정' });
    expect(d?.passages[0].works[0]).toEqual({ label: '', title: '봄봄', author: '김유정' });
    expect(applyDraftEdit(sampleDraft(), { op: 'work', passageId: P, index: 1, title: 'x', author: '' })).toBeNull();
    expect(applyDraftEdit(sampleDraft(), { op: 'work', passageId: P, index: 0, title: '  ', author: '' })).toBeNull();
  });

  it('작품명을 바꾸면 그 지문 문항이 묻는 작품도 새 이름으로', () => {
    const d = applyDraftEdit(sampleDraft(), { op: 'work', passageId: P, index: 0, title: '봄봄', author: '김유정' });
    expect(d?.problems[0].workTitles).toEqual(['봄봄']);
    expect(d && parseDraft(d).ok).toBe(true);
  });

  it('workLinks · resolveWorkTitles — 지문 작품은 차례로, 없는 이름은 글자 그대로, 겹치면 하나로', () => {
    const d = sampleDraft();
    const q = { ...d.problems[0], workTitles: ['동백꽃', '없음'] };
    const links = workLinks({ passages: d.passages, problems: [q] });
    expect(links.get(q.id)).toEqual([0, '없음']);
    expect(resolveWorkTitles([0, '없음'], { works: [{ label: '', title: '봄봄', author: '' }] })).toEqual(['봄봄', '없음']);
    expect(resolveWorkTitles([0, 1], { works: [{ label: '', title: 'B', author: '' }, { label: '', title: 'B', author: '' }] })).toEqual(['B']);
  });

  it('작품명을 잇달아 바꿔도(A→B, 원래 B→C) 문항 연결은 작품 차례를 따른다', () => {
    const base = sampleDraft();
    const passage = { ...base.passages[0], works: [{ label: '', title: 'A', author: '' }, { label: '', title: 'B', author: '' }] };
    const qa = { ...base.problems[0], workTitles: ['A'] };
    const qb = { ...base.problems[0], id: '00000000-0000-4000-8000-0000000000b2', number: 2, workTitles: ['B'] };
    const d = { ...base, passages: [passage], problems: [qa, qb] };
    const res = applyDraftEdits(d, [
      { op: 'work', passageId: passage.id, index: 0, title: 'B', author: '' },
      { op: 'work', passageId: passage.id, index: 1, title: 'C', author: '' },
    ]);
    expect(res.ok && res.draft.problems.map((q) => q.workTitles)).toEqual([['B'], ['C']]);
  });

  it('없는 문항은 null', () => {
    expect(applyDraftEdit(sampleDraft(), { op: 'points', problemId: P, points: 1 })).toBeNull();
  });
});

describe('applyDraftEdits', () => {
  it('차례로 적용하고, 어긋나면 그 자리를 알린다', () => {
    const ok = applyDraftEdits(sampleDraft(), [
      { op: 'points', problemId: Q, points: 5 }, { op: 'answer', problemId: Q, answer: '1' },
    ]);
    expect(ok.ok && ok.draft.problems[0]).toMatchObject({ points: 5, answer: '1' });
    expect(applyDraftEdits(sampleDraft(), [{ op: 'points', problemId: Q, points: 5 }, { op: 'answer', problemId: Q, answer: '9' }]))
      .toEqual({ ok: false, index: 1 });
  });
});

describe('parseDraftEdits', () => {
  it('모양이 맞는 목록만', () => {
    expect(parseDraftEdits([{ op: 'points', problemId: Q, points: 2 }])).toHaveLength(1);
    expect(parseDraftEdits([])).toBeNull();
    expect(parseDraftEdits([{ op: 'points', problemId: 'x', points: 2 }])).toBeNull();
    expect(parseDraftEdits([{ op: 'delete', problemId: Q }])).toBeNull();
    expect(parseDraftEdits(Array.from({ length: MAX_DRAFT_EDITS + 1 }, () => ({ op: 'points', problemId: Q, points: 1 })))).toBeNull();
  });
});

describe('blockingWarnings', () => {
  it('block 만 고른다', () => {
    expect(blockingWarnings([
      { code: 'a', level: 'warn', message: 'm' }, { code: 'b', level: 'block', message: 'n' },
    ]).map((w) => w.code)).toEqual(['b']);
  });
});

describe('duplicateNumberProblem', () => {
  it('구역마다 번호가 겹치면 뒤 문항을 가리킨다 — 서술형 구역은 따로', () => {
    const q = sampleDraft().problems[0];
    expect(duplicateNumberProblem({ problems: [q, { ...q, id: 'b' }] })).toBe('b');
    expect(duplicateNumberProblem({ problems: [q, { ...q, id: 'b', number: q.number + 1 }] })).toBeNull();
    expect(duplicateNumberProblem({ problems: [q, { ...q, id: 'b', type: '서술형', essaySection: true }] })).toBeNull();
  });
});
