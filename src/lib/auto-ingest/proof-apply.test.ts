import { describe, expect, it } from 'vitest';
import type { ProblemDraft } from '@/lib/problem-ocr/merge';
import { applyProofEdits, changesFigures, lostInSanitize, removesContent, rewrittenChars, shrunkChars } from './proof-apply';
import type { ProofEdit } from './proof';

function base(stem: string, choices = ['가', '나', '다', '라', '마']) {
  const q = {
    id: 'q', passage_id: null, number: 1, question_type: '객관식', stem_html: stem, choices, answer: null, score: null,
    work_titles: [], area_path: [], unit_path: [], grammar_paths: [], page_no: 1, box: null, has_figure: false, figures: [],
  } as ProblemDraft;
  return { passages: [], problems: [q] };
}
const html = (find: string, replace: string): ProofEdit => ({ target: 'Q1', field: 'html', choice: null, find, replace });

describe('proof-apply — 코덱스 19R', () => {
  it('지우는 고침 — 글 4자 이상·꾸밈·표 칸·머리 칸·합친 칸이 줄면 지운다고 본다', () => {
    expect(removesContent('<p>알맞은 것은? (단, 둘째 문단 기준)</p>', '<p>알맞은 것은?</p>')).toBe(true);
    expect(removesContent('<p>알맞은 거슨?</p>', '<p>알맞은 것은?</p>')).toBe(false);
    expect(removesContent('<u>ㄱ</u>', 'ㄱ')).toBe(true);
    expect(removesContent('<u>ㄱ의</u> 뜻', '<u>ㄱ</u>의 뜻')).toBe(false);
    expect(removesContent('<table><tr><td>가</td><td>나</td></tr></table>', '<table><tr><td>가나</td></tr></table>')).toBe(true);
    expect(removesContent('<table><tr><th>가</th></tr></table>', '<table><tr><td>가</td></tr></table>')).toBe(true);
    expect(removesContent('<table><tr><td rowspan="2">가</td></tr></table>', '<table><tr><td>가</td></tr></table>')).toBe(true);
  });

  it('지우는 고침은 적용하지 않고 따로 센다 — 발문의 조건절, 선지의 밑줄', () => {
    const m = base('<p>알맞은 것은? (단, 둘째 문단 기준)</p>', ['<u>ㄱ</u>', '나', '다', '라', '마']);
    const res = applyProofEdits(m, [html(' (단, 둘째 문단 기준)', ''), { target: 'Q1', field: 'choice', choice: 1, find: '<u>ㄱ</u>', replace: 'ㄱ' }]);
    expect(res.applied).toBe(0);
    expect(res.removals).toHaveLength(2);
    expect(m.problems[0].stem_html).toBe('<p>알맞은 것은? (단, 둘째 문단 기준)</p>');
    expect(m.problems[0].choices[0]).toBe('<u>ㄱ</u>');
  });

  it('처음 글에서 찾고, 자리가 겹치는 고침은 둘 다 건너뛰며, 자리 차례로 한 번에 바꾼다', () => {
    const m = base('<p>ㄱ은 A이고 ㄴ은 B이다.</p>');
    const res = applyProofEdits(m, [html('ㄱ은 A이고 ㄴ은 B이다.', 'ㄱ은 B이고 ㄴ은 C이다.'), html('B', 'C')]);
    expect(res.applied).toBe(0);
    expect(res.skipped).toHaveLength(2);
    expect(m.problems[0].stem_html).toBe('<p>ㄱ은 A이고 ㄴ은 B이다.</p>');
    const n = base('<p>ㄱ은 A이고 ㄴ은 B이다.</p>');
    // 뒤 고침이 앞 고침의 결과(A→B 로 생긴 B)를 찾지 않는다
    expect(applyProofEdits(n, [html('B이다', 'C이다'), html('A이고', 'B이고')]).applied).toBe(2);
    expect(n.problems[0].stem_html).toBe('<p>ㄱ은 B이고 ㄴ은 C이다.</p>');
  });
});

describe('proof-apply — 코덱스 20R', () => {
  it('합치면 지우는 고침들은 하나도 적용하지 않는다', () => {
    const m = base('<p>갑과 을 모두의 발언을 고려하시오.</p>');
    const res = applyProofEdits(m, [html('갑과 ', ''), html(' 모두', '')]);
    expect(res.applied).toBe(0);
    expect(res.removals).toHaveLength(2);
    expect(m.problems[0].stem_html).toBe('<p>갑과 을 모두의 발언을 고려하시오.</p>');
  });

  it('작은 오타 고침 여럿은 그대로 적용한다', () => {
    const m = base('<p>갑과 을 모두의 발언을 고러하시오. 둘째 문다 기준.</p>');
    const res = applyProofEdits(m, [html('고러', '고려'), html('문다', '문단')]);
    expect(res.applied).toBe(2);
    expect(m.problems[0].stem_html).toBe('<p>갑과 을 모두의 발언을 고려하시오. 둘째 문단 기준.</p>');
  });

  it('그림 자리표시자를 바꾸는 고침은 적용하지 않는다', () => {
    expect(changesFigures('<figure data-figure="1"></figure>', '<figure data-figure="2"></figure>')).toBe(true);
    expect(changesFigures('<p>가</p><figure data-figure="1"></figure>', '<p>나</p><figure data-figure="1"></figure>')).toBe(false);
    const stem = '<p>비교하시오.</p><figure data-figure="1"></figure><figure data-figure="2"></figure>';
    const m = base(stem);
    const res = applyProofEdits(m, [html('<figure data-figure="1">', '<figure data-figure="2">'), html('<figure data-figure="2">', '<figure data-figure="1">')]);
    expect(res.applied).toBe(0);
    expect(res.removals).toHaveLength(2);
    expect(m.problems[0].stem_html).toBe(stem);
  });
});

describe('proof-apply — 코덱스 22R', () => {
  it('늘린 고침이 지운 고침을 덮어도 지운 글자는 고친 자리마다 센다', () => {
    const m = base('<p>갑과 을 모두의 발언을 고려하시오.</p>');
    const res = applyProofEdits(m, [html('갑과 ', ''), html(' 모두', ''), html('고려하시오', '차근차근 검토하시오')]);
    expect(res.applied).toBe(0);
    expect(res.removals).toHaveLength(3);
    expect(m.problems[0].stem_html).toBe('<p>갑과 을 모두의 발언을 고려하시오.</p>');
  });

  it('고침 하나가 글을 다른 글로 바꿔 써도 지운 것으로 본다 — 같은 길이 오타 고침 여럿은 된다', () => {
    expect(rewrittenChars('갑과 을 모두의', '병과 정 둘다의')).toBe(4);
    expect(rewrittenChars('거슨', '것은')).toBe(2);
    expect(shrunkChars('고려하시오', '차근차근 검토하시오')).toBe(0);
    expect(shrunkChars('갑과 ', '')).toBe(2);
    const m = base('<p>갑과 을 모두의 발언을 고려하시오.</p>');
    expect(applyProofEdits(m, [html('갑과 을 모두의', '병과 정 둘다의')]).removals).toHaveLength(1);
    const t = base('<p>가튼 거슨 무어신가 아라보자 그리고 이써요.</p>');
    const fixes = [html('가튼', '같은'), html('거슨', '것은'), html('무어신가', '무엇인가'), html('아라보자', '알아보자'), html('이써요', '있어요')];
    expect(applyProofEdits(t, fixes).applied).toBe(5);
    expect(t.problems[0].stem_html).toBe('<p>같은 것은 무엇인가 알아보자 그리고 있어요.</p>');
  });

  it('정화에서 사라질 고침(<math> 감싸기)은 적용하지 않는다 — 꾸밈 b·strong 은 그대로', () => {
    const m = base('<p>물음</p>', ['B가 아니다', '나', '다', '라', '마']);
    const res = applyProofEdits(m, [{ target: 'Q1', field: 'choice', choice: 1, find: 'B가 아니다', replace: '<math>B가 아니다</math>' }]);
    expect(res.applied).toBe(0);
    expect(res.removals).toHaveLength(1);
    expect(m.problems[0].choices[0]).toBe('B가 아니다');
    expect(lostInSanitize('<p><math><mi>x</mi></math>=3</p>', (v) => v.replace(/<math>.*<\/math>/, ''))).toBe(true);
    const b = base('<p>밑줄 친 말</p>');
    expect(applyProofEdits(b, [html('밑줄 친 말', '<strong>밑줄 친</strong> 말')]).applied).toBe(1);
  });

  it('저장된 모양의 칸은 정화해도 그대로다(보기 상자·표·밑줄)', () => {
    const stem = '<p>다음을 보고 <u>답하시오</u>.</p><blockquote data-box="보기"><p>ㄱ. 가</p></blockquote><table><tbody><tr><td>가</td></tr></tbody></table>';
    const m = base(stem);
    expect(applyProofEdits(m, [html('답하시오', '답하시오')]).removals).toHaveLength(0);
  });
});

describe('proof-apply — 띄어쓰기 고침(코덱스 29R)', () => {
  it('띄어쓰기만 넣거나 빼는 고침은 지운 글자로 세지 않는다', () => {
    expect(rewrittenChars('아버지가방에', '아버지가 방에')).toBe(0);
    expect(shrunkChars('아버지가 방에', '아버지가방에')).toBe(0);
    expect(removesContent('<p>아버지가 방에 들어가신다.</p>', '<p>아버지가방에들어가신다.</p>')).toBe(false);
  });

  it('지운 글자는 여전히 센다', () => {
    expect(removesContent('<p>갑과 을 모두의 의견</p>', '<p>의견</p>')).toBe(true);
  });
});
