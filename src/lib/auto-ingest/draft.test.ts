import { describe, expect, it } from 'vitest';
import type { PassageDraft, ProblemDraft } from '@/lib/problem-ocr/merge';
import type { AnswerDecision } from './answers';
import { parseDraft } from './draft-schema';
import { buildDraft, clampAreaPath, overflowWarnings, problemWorkTitles, toDraftWorks } from './draft';
import { examSourceId } from './source-id';
import { SAMPLE_IDENTITY } from './test-fixtures';

const PID = '00000000-0000-4000-8000-0000000000a1';
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function passage(over: Partial<PassageDraft> = {}): PassageDraft {
  return {
    id: PID, label: '[1~2]', works: [{ label: '', title: '동백꽃', author: '김유정' }, { label: '', title: ' ', author: '' }],
    html: '<p>지문</p>', page_no: 1, box: null, area_path: ['문학', '산문 문학', '현대 소설'], unit_path: [],
    has_figure: false, figures: [{ page: 1, box: { column: 1, top: 0.1, bottom: 0.3 } }], lastPage: 1, open: false, pageSpan: 1, ...over,
  };
}

function problem(n: number | null, over: Partial<ProblemDraft> = {}): ProblemDraft {
  return {
    id: uid(n ?? 99), passage_id: PID, number: n, question_type: '객관식', stem_html: '<p>물음</p>',
    choices: ['가', '나', '다', '라', '마'], answer: null, score: null, work_titles: [], area_path: ['문학'], unit_path: [],
    grammar_paths: [], page_no: 1, box: null, has_figure: false, figures: [], ...over,
  };
}

const right: AnswerDecision = { answer: '3', source: '맞은 문항의 고른 번호', warning: null };
const differ: AnswerDecision = { answer: null, source: '비움', warning: 'answer_marks_differ' };

/** 작품 목록만 쓰는 초안 지문 */
function buildPassageFor(works: ReturnType<typeof toDraftWorks>): Parameters<typeof problemWorkTitles>[1] {
  return { id: PID, key: 'p1', order: 0, label: '', html: '<p>지문</p>', pageNo: 1, areaPath: [], works, figures: [] };
}

describe('draft', () => {
  it('작품은 제목 있는 것만, 영역은 상한까지', () => {
    expect(toDraftWorks(passage().works)).toEqual([{ label: '', title: '동백꽃', author: '김유정' }]);
    // 같은 제목은 처음 것만(한 지문에 같은 작품명 둘은 초안 규칙 위반)
    const twice = [{ label: '(가)', title: '봄봄', author: '김유정' }, { label: '(나)', title: ' 봄봄 ', author: '' }];
    expect(toDraftWorks(twice)).toEqual([{ label: '(가)', title: '봄봄', author: '김유정' }]);
    // 은행 열쇠로 같은 이름(띄어쓰기만 다름)도 처음 것만(코덱스 4R)
    const spaced = [{ label: '', title: '동백꽃', author: '김유정' }, { label: '', title: '동백 꽃', author: '' }];
    expect(toDraftWorks(spaced)).toEqual([{ label: '', title: '동백꽃', author: '김유정' }]);
    expect(clampAreaPath(['a', ' ', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c', 'd']);
  });

  it('작품·문항 작품명은 전사 후보 16편까지 — 8편 상한은 서버가 동의어를 합친 뒤에 건다(코덱스 6R)', () => {
    const works = Array.from({ length: 20 }, (_, i) => ({ label: '', title: `작품${i + 1}`, author: '' }));
    const out = toDraftWorks(works);
    expect(out).toHaveLength(16);
    expect(problemWorkTitles(works.map((w) => w.title), buildPassageFor(out))).toHaveLength(16);
  });

  it('문항이 묻는 작품은 그 지문 작품 중에서만(다듬고 겹침 없이)', () => {
    const works = [{ label: '', title: '동백꽃', author: '' }, { label: '', title: '봄봄', author: '' }];
    const p = { id: PID, key: 'p1', order: 0, label: '', html: '<p>x</p>', pageNo: 1, areaPath: [], works, figures: [] };
    expect(problemWorkTitles([' 동백꽃 ', '동백꽃', '없는 작품', '봄봄'], p)).toEqual(['동백꽃', '봄봄']);
    expect(problemWorkTitles(['동백꽃'], undefined)).toEqual([]);
    // 띄어쓰기만 다르게 읽어도 지문 쪽 표기로
    expect(problemWorkTitles(['동백 꽃'], p)).toEqual(['동백꽃']);
    const draft = buildDraft({
      identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: [{ n: 1, width: 10, height: 10 }],
      merged: { passages: [passage()], problems: [problem(1, { work_titles: ['동백꽃', '봄봄'] })], warnings: [] }, answers: new Map(),
    });
    expect(draft.problems[0].workTitles).toEqual(['동백꽃']);
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });

  it('초안을 만들면 스키마를 통과하고 정답·근거·경고가 실린다', () => {
    const draft = buildDraft({
      identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: [{ n: 1, width: 1000, height: 1400 }],
      merged: { passages: [passage()], problems: [problem(1), problem(2, { question_type: '서술형' })], warnings: ['묶음 메모'] },
      answers: new Map([['1', right], ['서술형 2', differ]]),
    });
    expect(parseDraft(draft, SAMPLE_IDENTITY)).toMatchObject({ ok: true });
    expect(draft.source.sourceId).toBe(examSourceId(SAMPLE_IDENTITY, null));
    expect(draft.passages[0]).toMatchObject({ key: 'p1', order: 0, label: '[1~2]' });
    expect(draft.passages[0].figures[0].page).toBe(1);
    expect(draft.problems[0]).toMatchObject({ number: 1, passageKey: 'p1', answer: '3', answerSource: '맞은 문항의 고른 번호' });
    expect(draft.problems[1]).toMatchObject({ choices: [], answer: null, answerSource: '비움' });
    expect(draft.warnings.map((w) => w.code)).toEqual(['ocr_note', 'answer_marks_differ', 'answers_differ']);
    expect(draft.warnings.map((w) => w.level)).toEqual(['warn', 'info', 'warn']);
  });

  it('지문 80·문항 200 을 넘으면 자르되 확인 경고를 단다(코덱스 11R)', () => {
    const passages = Array.from({ length: 81 }, (_, i) => passage({ id: uid(1000 + i) }));
    const problems = Array.from({ length: 201 }, (_, i) => problem(i + 1, { id: uid(5000 + i), passage_id: null }));
    const draft = buildDraft({
      identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: [{ n: 1, width: 10, height: 10 }],
      merged: { passages, problems, warnings: [] }, answers: new Map(),
    });
    expect(draft.passages).toHaveLength(80);
    expect(draft.problems).toHaveLength(200);
    const spots = draft.warnings.filter((w) => w.level === 'warn');
    expect(spots.map((w) => w.code)).toEqual(['passage_overflow', 'problem_overflow']);
    expect(spots[0].message).toContain('81개');
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
    expect(overflowWarnings('지문', 80, 80)).toEqual([]);
  });

  it('합친 뒤에도 잘린 본문이 남았으면 확인 경고(코덱스 13R)', () => {
    const draft = buildDraft({
      identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: [{ n: 1, width: 10, height: 10 }],
      merged: { passages: [passage({ truncated: true })], problems: [problem(1, { truncated: true }), problem(2)], warnings: [] }, answers: new Map(),
    });
    const cut = draft.warnings.filter((w) => w.code === 'body_cut');
    expect(cut.map((w) => [w.level, w.target?.id])).toEqual([['warn', PID], ['warn', uid(1)]]);
  });

  it('지문이 없는 문항·없는 지문 id 는 passageKey null', () => {
    const draft = buildDraft({
      identity: SAMPLE_IDENTITY, subject: null, textbook: '해냄', pages: [{ n: 1, width: 10, height: 10 }],
      merged: { passages: [], problems: [problem(1, { passage_id: 'gone' })], warnings: [] }, answers: new Map(),
    });
    expect(draft.problems[0].passageKey).toBeNull();
    expect(draft.source.textbook).toBe('해냄');
    expect(parseDraft(draft, SAMPLE_IDENTITY).ok).toBe(true);
  });
});

it('같은 번호로 두 번 읽힌 문항은 앞의 것도 정답을 비우고 알린다(24R)', () => {
  const build = (problems: ProblemDraft[]) => buildDraft({
    identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: [{ n: 1, width: 10, height: 10 }],
    merged: { passages: [], problems, warnings: [] }, answers: new Map([['2', right]]),
  });
  const one = problem(1, { passage_id: null });
  const two = problem(2, { passage_id: null });
  const twice = build([one, two, { ...two, id: uid(50) }]);
  expect(twice.problems.map((q) => [q.answer, q.answerSource])).toEqual([[null, '비움'], [null, '비움'], [null, '비움']]);
  expect(twice.warnings.filter((w) => w.code === 'answer_slot_twice').map((w) => w.target?.id)).toEqual([two.id]);
  expect(build([one, two]).problems[1].answer).toBe('3');
});
