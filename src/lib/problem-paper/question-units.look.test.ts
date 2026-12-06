import { describe, expect, it } from 'vitest';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import { questionCuts, questionLastResortCuts, questionUnits, type QuestionUnit } from './question-units';

/**
 * 수능형·내신형 디자인의 문항 단위 — 짧은 선지는 한 줄·세 칸 묶음 하나가 단위다.
 * ⚠️ 디자인을 안 주면 단위가 예전과 글자 그대로 같아야 한다(기본 디자인·책 내지·기출 공유 사이트).
 */

const snap = (over: Partial<PaperItemSnapshot> = {}): PaperItemSnapshot => ({
  number: 1, question_type: '객관식', stem_html: '<p>물음</p>', choices: ['가', '나', '다', '라', '마'], answer: '1',
  score: null, explanation_html: '', area_path: [], work_title: '', render_mode: 'text', image_path: '',
  figure_paths: [], passage: null,
  source: { source_type: '내신기출', title: '', school_name: '성수고', year: '2026', grade: '고1', exam_type: '중간', publisher: '' },
  ...over,
});
const kinds = (units: readonly QuestionUnit[]) => units.map((unit) => unit.kind);
const LONG = Array.from({ length: 5 }, () => '소리의 길이에 따라 뜻이 달라지는 낱말이다.');

describe('questionUnits — 디자인이 없으면 예전 그대로', () => {
  it('선지마다 단위 하나', () => {
    expect(kinds(questionUnits(snap(), false))).toEqual(['head', 'choice', 'choice', 'choice', 'choice', 'choice']);
  });

  it('빈 선택을 넘겨도 같다 — 단 수·번호만으로는 묶지 않는다', () => {
    const plain = questionUnits(snap(), true);
    expect(questionUnits(snap(), true, {})).toEqual(plain);
    expect(questionUnits(snap(), true, { columns: 1, number: 3 })).toEqual(plain);
  });
});

describe('questionUnits — 수능형', () => {
  const exam = { look: 'exam', columns: 2, number: 1 } as const;

  it('짧은 선지는 한 줄 묶음 하나', () => {
    expect(questionUnits(snap(), false, exam)).toEqual([
      expect.objectContaining({ kind: 'head' }),
      { kind: 'choice-group', layout: 'row' },
    ]);
  });

  it('서너 글자 선지 다섯은 세 칸 묶음', () => {
    const units = questionUnits(snap({ choices: ['비음화', '유음화', '구개음화', '된소리', '축약'] }), false, exam);
    expect(units.at(-1)).toEqual({ kind: 'choice-group', layout: 'grid' });
  });

  it('긴 선지는 묶지 않는다 — 선지마다 단위라 단 끝에서 갈릴 수 있다', () => {
    expect(kinds(questionUnits(snap({ choices: LONG }), false, exam)))
      .toEqual(['head', 'choice', 'choice', 'choice', 'choice', 'choice']);
  });

  it('교사용은 묶음 뒤에 답 단위가 붙고, 평소에는 묶음 앞뒤로 자르지 않는다 — 묶음 앞은 최후의 자리다(코덱스 13R)', () => {
    const units = questionUnits(snap(), true, exam);
    expect(kinds(units)).toEqual(['head', 'choice-group', 'answer']);
    expect(questionCuts(units, { from: 0, to: units.length })).toEqual([]);
    expect(questionLastResortCuts(units, { from: 0, to: units.length })).toEqual([1]);
    // 이미 자른 뒤 조각·기본 디자인(묶음 없음)에는 없다
    expect(questionLastResortCuts(units, { from: 1, to: units.length })).toEqual([]);
    const classic = questionUnits(snap(), true);
    expect(questionLastResortCuts(classic, { from: 0, to: classic.length })).toEqual([]);
  });

  it('발문 조각이 있으면 묶음 앞에서 자를 수 있다 — 묶음은 통째로 넘어간다', () => {
    const units = questionUnits(
      snap({ stem_html: '<p>물음</p><blockquote data-box="보기"><p>ㄱ</p><p>ㄴ</p></blockquote>' }), false, exam,
    );
    expect(kinds(units)).toEqual(['head', 'stem', 'stem', 'choice-group']);
    expect(questionCuts(units, { from: 0, to: units.length })).toEqual([2, 3]);
  });

  it('머리 뒤에 발문 조각이 하나 더 있어도 묶음이 든 문항은 머리 바로 뒤가 최후의 자리다(코덱스 마지막 라운드 14)', () => {
    const units = questionUnits(
      snap({ stem_html: '<p>물음</p><blockquote data-box="보기"><p>ㄱ</p></blockquote>' }), true, exam,
    );
    expect(kinds(units)).toEqual(['head', 'stem', 'choice-group', 'answer']);
    // 평소 후보는 묶음 앞 하나 — 축소될 때만 머리 바로 뒤도 실제 배치로 본다
    expect(questionCuts(units, { from: 0, to: units.length })).toEqual([2]);
    expect(questionLastResortCuts(units, { from: 0, to: units.length })).toEqual([1]);
    // 묶음이 범위 밖(이미 자른 앞 조각)이거나 기본 디자인이면 없다
    expect(questionLastResortCuts(units, { from: 0, to: 2 })).toEqual([]);
    const classic = questionUnits(snap({ stem_html: '<p>물음</p><blockquote data-box="보기"><p>ㄱ</p></blockquote>' }), true);
    expect(questionLastResortCuts(classic, { from: 0, to: classic.length })).toEqual([]);
  });

  it("교사용은 '정답' 꼬리표 폭까지 세어 배치가 달라질 수 있다", () => {
    const choices = ['가나', '다라', '마바', '사', '아자'];
    expect(questionUnits(snap({ choices }), false, exam).at(-1)).toEqual({ kind: 'choice-group', layout: 'row' });
    const teacher = questionUnits(snap({ choices, answer: '3' }), true, exam);
    expect(teacher.find((unit) => unit.kind === 'choice-group')).not.toEqual({ kind: 'choice-group', layout: 'row' });
  });

  it('1단은 폭이 넓어 2단에서 세 칸이던 선지가 한 줄이 된다', () => {
    const choices = Array.from({ length: 5 }, () => '비음화');
    expect(questionUnits(snap({ choices }), false, exam).at(-1)).toEqual({ kind: 'choice-group', layout: 'grid' });
    expect(questionUnits(snap({ choices }), false, { ...exam, columns: 1 }).at(-1))
      .toEqual({ kind: 'choice-group', layout: 'row' });
  });

  it('단 수·번호를 안 주면 2단 · 한 자리 번호로 본다', () => {
    expect(questionUnits(snap(), false, { look: 'exam' })).toEqual(questionUnits(snap(), false, exam));
  });

  it('주관식·서술형은 그대로 빈칸 단위다', () => {
    expect(kinds(questionUnits(snap({ question_type: '서술형', choices: [] }), false, exam))).toEqual(['head', 'blank']);
  });

  it('짝·행렬 표 선지는 묶음으로 바꾸지 않는다', () => {
    const paired = snap({ choices: ['㉮: 가 / ㉯: 나', '㉮: 다 / ㉯: 라', '㉮: 마 / ㉯: 바', '㉮: 사 / ㉯: 아', '㉮: 자 / ㉯: 차'] });
    expect(kinds(questionUnits(paired, false, exam))).toEqual(kinds(questionUnits(paired, false)));
  });
});

describe('questionUnits — 내신형', () => {
  const school = { look: 'school', columns: 2, number: 1 } as const;

  it('짧으면 한 줄', () => {
    expect(questionUnits(snap(), false, school).at(-1)).toEqual({ kind: 'choice-group', layout: 'row' });
  });

  it('세 칸 배치가 없다 — 한 줄에 안 들면 선지마다 단위', () => {
    const units = questionUnits(snap({ choices: Array.from({ length: 5 }, () => '비음화') }), false, school);
    expect(kinds(units)).toEqual(['head', 'choice', 'choice', 'choice', 'choice', 'choice']);
  });
});
