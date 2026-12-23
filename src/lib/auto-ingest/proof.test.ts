import { describe, expect, it } from 'vitest';
import type { PassageDraft, ProblemDraft } from '@/lib/problem-ocr/merge';
import {
  PROOF_GUIDE, applyEdit, cleanNotes, countOccurrences, parseProof, problemByTarget, proofCall, proofPayload,
  proofTarget, type ProofEdit,
} from './proof';
import { applyProofEdits } from './proof-apply';

function passage(over: Partial<PassageDraft> = {}): PassageDraft {
  return {
    id: 'p-a', label: '[1~2]', works: [], html: '<p>가나다 라마</p>', page_no: 1, box: null, area_path: [], unit_path: [],
    has_figure: false, figures: [], lastPage: 1, open: false, pageSpan: 1, ...over,
  };
}

function problem(over: Partial<ProblemDraft> = {}): ProblemDraft {
  return {
    id: 'q-a', passage_id: 'p-a', number: 1, question_type: '객관식', stem_html: '<p>적절한 것은?</p>',
    choices: ['하나', '둘', '셋', '넷', '다섯'], answer: null, score: null, work_titles: [], area_path: [], unit_path: [],
    grammar_paths: [], page_no: 1, box: null, has_figure: false, figures: [], ...over,
  };
}

const merged = () => ({ passages: [passage()], problems: [problem(), problem({ id: 'q-b', number: null })] });

describe('proof', () => {
  it('보낼 전사는 짧은 이름을 쓰고 번호 없는 문항은 뺀다', () => {
    const payload = proofPayload(merged());
    expect(payload).toEqual({
      passages: [{ ref: 'P1', label: '[1~2]', page: 1, html: '<p>가나다 라마</p>' }],
      problems: [{ target: 'Q1', type: '객관식', passage: 'P1', page: 1, html: '<p>적절한 것은?</p>', choices: ['하나', '둘', '셋', '넷', '다섯'] }],
    });
  });

  it('호출 내용은 지침 + 전사, 이미지를 그대로 싣는다', () => {
    const call = proofCall(merged(), ['data:1', 'data:2']);
    expect(call.prompt.startsWith(PROOF_GUIDE)).toBe(true);
    expect(call.prompt).toContain('2장(1쪽부터 2쪽까지');
    expect(call.images).toEqual(['data:1', 'data:2']);
  });

  it('응답을 읽는다 — 이상한 고침은 버린다', () => {
    const raw = JSON.stringify({
      edits: [
        { target: 'P1', field: 'html', choice: null, find: '가나다', replace: '<u>가나다</u>', reason: '밑줄' },
        { target: 'P1', field: 'choice', choice: 1, find: 'a', replace: 'b', reason: '' },
        { target: 'X1', field: 'html', choice: null, find: 'a', replace: 'b', reason: '' },
        { target: 'Q1', field: 'html', choice: null, find: 'a', replace: 'a', reason: '' },
        { target: 'S2', field: 'html', choice: null, find: 'a', replace: 'b', reason: '' },
      ],
      marks: [
        { number: 1, marked_choice: 2, mark: 'correct', corrected_answer: null },
        { number: 1, essay: true, marked_choice: null, mark: 'wrong', corrected_answer: null },
      ],
      notes: [' 3쪽 흐림 ', '   ', 7],
    });
    const got = parseProof(raw);
    expect(got?.edits.map((e) => e.target)).toEqual(['P1', 'S2']);
    expect(got?.marks.get('1')?.markedChoice).toBe(2);
    expect(got?.marks.get('서술형 1')?.mark).toBe('wrong');
    expect(got?.notes).toEqual(['3쪽 흐림']);
    expect(parseProof('x')).toBeNull();
  });

  it('선지 번호가 1~5 밖이거나 그 문항 선지 수 밖이면 버리거나 건너뛴다 — 던지지 않는다(코덱스 11R)', () => {
    const raw = JSON.stringify({ edits: [0, 6, -1, 2.5].map((choice) => (
      { target: 'Q1', field: 'choice', choice, find: '하나', replace: '첫째', reason: '' })), marks: [], notes: [] });
    expect(parseProof(raw)?.edits).toEqual([]);
    const m = { passages: [passage()], problems: [problem({ choices: ['하나', '둘'] })] };
    const edits: ProofEdit[] = [
      { target: 'Q1', field: 'choice', choice: 0, find: '하나', replace: '첫째' },
      { target: 'Q1', field: 'choice', choice: 4, find: '넷', replace: '넷째' },
      { target: 'Q1', field: 'choice', choice: 2, find: '둘', replace: '둘째' },
    ];
    const res = applyProofEdits(m, edits);
    expect(res.applied).toBe(1);
    expect(res.skipped.map((e) => e.choice)).toEqual([0, 4]);
    expect(m.problems[0].choices).toEqual(['하나', '둘째']);
  });

  it('한 번만 나오는 글만 바꾼다', () => {
    expect(countOccurrences('아아아', '아아')).toBe(1);
    expect(applyEdit('<p>가 가</p>', { find: '가', replace: '나' })).toBeNull();
    expect(applyEdit('<p>가 나</p>', { find: '가', replace: '$&다' })).toBe('<p>$&다 나</p>');
  });

  it('지문·발문·선지에 적용하고 못 한 것은 건너뛴다', () => {
    const m = merged();
    const edits: ProofEdit[] = [
      { target: 'P1', field: 'html', choice: null, find: '가나다', replace: '<u>가나다</u>' },
      { target: 'Q1', field: 'html', choice: null, find: '적절한', replace: '<strong>적절한</strong>' },
      { target: 'Q1', field: 'choice', choice: 3, find: '셋', replace: '셋째' },
      { target: 'Q9', field: 'html', choice: null, find: 'a', replace: 'b' },
      { target: 'P1', field: 'html', choice: null, find: '없는 글', replace: 'b' },
    ];
    const res = applyProofEdits(m, edits);
    expect(res.applied).toBe(3);
    expect(res.skipped.map((e) => e.target)).toEqual(['Q9', 'P1']);
    expect(m.passages[0].html).toBe('<p><u>가나다</u> 라마</p>');
    expect(m.problems[0].stem_html).toContain('<strong>적절한</strong>');
    expect(m.problems[0].choices[2]).toBe('셋째');
  });

  it('서술형 구역은 S, 나머지는 Q — 같은 번호가 구역마다 있어도 갈린다', () => {
    expect(proofTarget('서술형', 1, undefined)).toBe('S1');
    expect(proofTarget('주관식', 1, undefined)).toBe('Q1');
    // 인쇄된 서답형 구역의 단답형(코덱스 12R)
    expect(proofTarget('주관식', 1, true)).toBe('S1');
    const essay = problem({ id: 'q-s', number: 1, question_type: '서술형', choices: [], stem_html: '<p>서술하시오</p>' });
    const m = { passages: [passage()], problems: [problem(), essay] };
    expect((proofPayload(m).problems as Array<{ target: string }>).map((q) => q.target)).toEqual(['Q1', 'S1']);
    const res = applyProofEdits(m, [{ target: 'S1', field: 'html', choice: null, find: '서술', replace: '<strong>서술</strong>' }]);
    expect(res.applied).toBe(1);
    expect(essay.stem_html).toContain('<strong>서술</strong>');
    expect(m.problems[0].stem_html).toBe('<p>적절한 것은?</p>');
  });

  it('같은 구역·번호가 둘이면 고치지 않는다', () => {
    const twins = [problem(), problem({ id: 'q-c' })];
    expect(problemByTarget(twins, 'Q1')).toBeUndefined();
    expect(problemByTarget(twins, 'S1')).toBeUndefined();
    expect(problemByTarget([problem()], 'Q1')?.id).toBe('q-a');
  });

  it('쪽 범위를 주면 그 쪽에서 시작하는 것만 싣고 지문 ref 는 전체 차례 그대로', () => {
    const m = {
      passages: [passage(), passage({ id: 'p-b', page_no: 9 })],
      problems: [problem(), problem({ id: 'q-9', number: 30, passage_id: 'p-b', page_no: 9 })],
    };
    const payload = proofPayload(m, { first: 9, last: 16 });
    expect(payload).toMatchObject({ passages: [{ ref: 'P2', page: 9 }], problems: [{ target: 'Q30', passage: 'P2' }] });
    const call = proofCall(m, ['data:9'], { first: 9, last: 9 });
    expect(call.prompt).toContain('9쪽부터 9쪽까지');
    expect(call.prompt).not.toContain('"Q1"');
  });

  it('메모는 다듬고 빈 것·글이 아닌 것은 버린다', () => {
    expect(cleanNotes([' a ', '', '  ', 3, 'b'])).toEqual(['a', 'b']);
    expect(cleanNotes('x')).toEqual([]);
    expect(cleanNotes(Array.from({ length: 30 }, () => 'n'))).toHaveLength(20);
  });
});
