import { describe, expect, it } from 'vitest';
import { figureKey, figureRequests, reviewSections, toPassageBody, toProblemBody, warningsFor } from './review-render';
import { sampleDraft } from './test-fixtures';
import type { AutoIngestDraft, DraftProblem } from './types';

const JOB = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('review-render', () => {
  it('그림 열쇠는 본문 번호와 같은 1부터', () => {
    const draft = sampleDraft();
    const reqs = figureRequests(JOB, draft);
    expect(reqs).toEqual([{ key: figureKey(draft.problems[0].id, 1), url: expect.stringContaining(`/api/auto-ingest/${JOB}/figure?page=1`) }]);
    expect(toProblemBody(draft.problems[0]).figure_paths).toEqual([reqs[0].key]);
  });

  it('문항·지문 모양', () => {
    const draft = sampleDraft();
    const body = toProblemBody({ ...draft.problems[0], answer: null });
    expect(body).toMatchObject({ number: 1, question_type: '객관식', answer: '', render_mode: 'text', explanation_html: '' });
    expect(toPassageBody(draft.passages[0])).toMatchObject({ title: '동백꽃', label: '(가)', render_mode: 'text' });
  });

  it('차례대로 지문 아래에 묶고, 지문 없는 문항은 이어 붙인다', () => {
    const base = sampleDraft();
    const q = (number: number, passageKey: string | null): DraftProblem => ({ ...base.problems[0], id: `q${number}`, number, passageKey });
    const draft: AutoIngestDraft = {
      ...base,
      passages: [...base.passages, { ...base.passages[0], id: 'p2', key: 'p2' }],
      problems: [q(3, 'p1'), q(1, null), q(2, null), q(4, 'p1')],
    };
    const sections = reviewSections(draft);
    expect(sections.map((s) => [s.passage?.key ?? null, s.problems.map((p) => p.number)])).toEqual([
      [null, [1, 2]], ['p1', [3, 4]], ['p2', []],
    ]);
  });

  it('서답형 구역은 본 문항 뒤에 — 1번부터 다시 세도 섞이지 않는다(코덱스 13R)', () => {
    const base = sampleDraft();
    const q = (id: string, number: number, essaySection?: true): DraftProblem =>
      ({ ...base.problems[0], id, number, passageKey: null, ...(essaySection ? { essaySection } : {}) });
    const sections = reviewSections({ ...base, passages: [], problems: [q('s1', 1, true), q('m2', 2), q('m1', 1)] });
    expect(sections.flatMap((s) => s.problems.map((p) => p.id))).toEqual(['m1', 'm2', 's1']);
  });

  it('경고는 대상 id 로 고른다', () => {
    const w = [{ code: 'a', level: 'warn' as const, message: 'm', target: { kind: 'problem' as const, id: 'x', label: '1번' } }];
    expect(warningsFor(w, 'x')).toHaveLength(1);
    expect(warningsFor(w, 'y')).toHaveLength(0);
  });
});
