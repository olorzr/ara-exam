import { describe, expect, it } from 'vitest';
import { matrixChoices, pairedChoices } from './paired-choices';

describe('pairedChoices', () => {
  it('keeps the two source columns aligned without repeating their labels in every row', () => {
    const stem = '<p>질문</p><p>㉮　　㉯</p>';
    const choices = Array.from({ length: 5 }, (_, i) =>
      `<u>㉮</u> ㄱ, ${i}<br><u>㉯</u> ㄴ`);
    expect(pairedChoices(stem, choices)).toEqual({
      stemHtml: '<p>질문</p>',
      rows: choices.map((_, i) => [`ㄱ, ${i}`, 'ㄴ']),
    });
  });

  it('does not reinterpret ordinary multiline choices', () => {
    expect(pairedChoices('<p>질문</p>', ['가<br>나'])).toBeNull();
  });
});

describe('matrixChoices', () => {
  it('keeps interview section, analysis, and strategy in three columns', () => {
    const stem = '<p>질문</p><p>질문 분석　답변 전략</p>';
    const choices = Array(5).fill('[A]<br>ⓑ<br>㉯');
    expect(matrixChoices(stem, choices)?.headers).toEqual(['구간', '질문 분석', '답변 전략']);
    expect(matrixChoices(stem, choices)?.rows[0]).toEqual(['[A]', 'ⓑ', '㉯']);
  });

  it('keeps dictionary headword and example columns aligned', () => {
    const stem = '<p>질문</p><figure data-figure="1"></figure><p>ⓐ　ⓑ　ⓒ</p>';
    const choices = Array.from({ length: 5 }, (_, i) => `<strong>밭게</strong> 부<br>㉠<br>㉡${i}`);
    expect(matrixChoices(stem, choices)?.headers).toEqual(['ⓐ', 'ⓑ', 'ⓒ']);
    expect(matrixChoices(stem, choices)?.rows[0]).toEqual(['<strong>밭게</strong> 부', '㉠', '㉡0']);
  });

  it('keeps the two source columns aligned outside the 보기 box', () => {
    const stem = '<blockquote data-box="보기"><p>자료</p></blockquote><p>A B</p>';
    const choices = Array.from({ length: 5 }, (_, i) => `진양성${i}<br>진음성${i}`);
    expect(matrixChoices(stem, choices)).toEqual({
      stemHtml: '<blockquote data-box="보기"><p>자료</p></blockquote>',
      headers: ['A', 'B'],
      rows: choices.map((_, i) => [`진양성${i}`, `진음성${i}`]),
    });
  });

  it('keeps the three source columns aligned', () => {
    const stem = '<blockquote data-box="보기"><p>자료</p></blockquote><p>㉠　　㉡　　㉢</p>';
    const choices = Array.from({ length: 5 }, (_, i) => `가${i}<br>나${i}<br>다${i}`);
    expect(matrixChoices(stem, choices)).toEqual({
      stemHtml: '<blockquote data-box="보기"><p>자료</p></blockquote>',
      headers: ['㉠', '㉡', '㉢'],
      rows: choices.map((_, i) => [`가${i}`, `나${i}`, `다${i}`]),
    });
  });

  it('keeps two meaning-extension examples aligned under ㉠ and ㉡', () => {
    const stem = '<blockquote data-box="보기"><p>대화</p></blockquote><p>㉠　　㉡</p>';
    const choices = Array(5).fill('물은 낮은 곳으로 흐른다.<br>환경에 대한 관심도가 낮다.');
    expect(matrixChoices(stem, choices)?.headers).toEqual(['㉠', '㉡']);
    expect(matrixChoices(stem, choices)?.rows[0]).toHaveLength(2);
  });

  it('keeps Middle Korean answer forms aligned in three columns', () => {
    const stem = '<p>물음</p><p>㉮　　㉯　　㉰</p>';
    const choices = Array(5).fill('니이라<br>바이라<br>다락라');
    expect(matrixChoices(stem, choices)?.headers).toEqual(['㉮', '㉯', '㉰']);
  });

  it('keeps four indirect-quotation forms aligned', () => {
    const stem = '<p>물음</p><p>ⓐ　ⓑ　ⓒ　ⓓ</p>';
    const choices = Array(5).fill('오늘<br>있으라고<br>자기의<br>남기라고');
    expect(matrixChoices(stem, choices)?.headers).toEqual(['ⓐ', 'ⓑ', 'ⓒ', 'ⓓ']);
  });

  it('removes a four-column header inside the source box', () => {
    const stem = '<blockquote data-box="보기"><p>자료</p><p>A B C D</p></blockquote>';
    const choices = Array(5).fill('불황<br>거시<br>사용<br>미시');
    expect(matrixChoices(stem, choices)?.stemHtml).toBe('<blockquote data-box="보기"><p>자료</p></blockquote>');
    expect(matrixChoices(stem, choices)?.headers).toEqual(['A', 'B', 'C', 'D']);
  });

  it('leaves unrelated multiline choices alone', () => {
    expect(matrixChoices('<p>질문</p>', Array(5).fill('가<br>나<br>다'))).toBeNull();
  });
});

describe('머리글 뒤의 빈 문단(코덱스 r116)', () => {
  it('편집기가 붙인 빈 문단이 있어도 표로 찍고, 머리글은 발문에서 뗀다', () => {
    const cells = Array(5).fill('가<br>나');
    expect(matrixChoices('<p>질문</p><p>A B</p><p><br></p>', cells)).toMatchObject({ stemHtml: '<p>질문</p>', headers: ['A', 'B'] });
    expect(matrixChoices('<p>질문</p><blockquote><p>A B</p><p></p></blockquote><p></p>', cells)?.stemHtml).toBe('<p>질문</p><blockquote></blockquote>');
    // 머리글 뒤의 밑줄 답칸은 빈 문단이 아니다 — 지우지 않는다(코덱스 r117)
    expect(matrixChoices('<p>질문</p><p>㉠　㉡</p><p><u>　　</u></p>', cells)).toBeNull();
    expect(pairedChoices('<p>질문</p><p>㉮ ㉯</p><p>&nbsp;</p>', Array(5).fill('<u>㉮</u> ㄱ<br><u>㉯</u> ㄴ'))?.stemHtml).toBe('<p>질문</p>');
  });
});
