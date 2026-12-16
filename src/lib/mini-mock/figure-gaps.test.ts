import { describe, expect, it } from 'vitest';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import {
  boxesFilled, boxGapCount, choiceKey, figureGapCount, hasDuplicateChoices, hasEmptyChoiceCell, hasVisibleText, isSymbolOnlyChoice, stemBody,
} from './figure-gaps';

const fig = (n: number) => `<figure data-figure="${n}"></figure>`;

/** 두 칸을 줄로 이은 선지 — 은행의 실제 꼴 */
const PAIRS = ['가 — 나', '다 — 라', '마 — 바', '사 — 아', '자 — 차'];
/** 시험에 필요한 칸만 채운 스냅샷 */
function item(over: Partial<PaperItemSnapshot>): PaperItemSnapshot {
  return {
    stem_html: '<p>발문</p>', choices: ['1', '2', '3', '4', '5'], render_mode: 'text', figure_paths: [], passage: null,
    ...over,
  } as PaperItemSnapshot;
}

describe('그림 빈자리', () => {
  it('그림이 다 있으면 0', () => {
    expect(figureGapCount([item({ stem_html: `<p>가</p>${fig(1)}`, figure_paths: ['a.jpg'] })])).toBe(0);
  });

  it('자리표시자가 부르는 경로가 비면 센다 — 받은 그림만 보면 놓친다', () => {
    expect(figureGapCount([item({ stem_html: `${fig(1)}${fig(2)}`, figure_paths: ['a.jpg', ''] })])).toBe(1); // 빈 경로와 자리표시자는 한 곳(코덱스 r110)
    expect(figureGapCount([item({ stem_html: fig(3), figure_paths: ['a.jpg'] })])).toBe(1);
    // 같은 번호가 두 번 — 2번 그림은 본문 끝으로 밀린다(코덱스 r111)
    expect(figureGapCount([item({ stem_html: `${fig(1)}${fig(1)}`, figure_paths: ['a.jpg', 'b.jpg'] })])).toBe(1);
    // 학교 프린트 경로는 선생님이 지울 수 있어 빈자리로 센다(코덱스 28R)
    expect(figureGapCount([item({ stem_html: `<p>가</p>${fig(1)}`, figure_paths: ['print-scans/a.jpg'] })])).toBe(1);
  });

  it('표준 꼴이 아닌 자리표시자는 그 자체를 빈자리로 센다 — 원본 글자와 브라우저가 다르게 읽을 수 있다', () => {
    expect(figureGapCount([item({ stem_html: '<p>가</p><figure data-figure="&#49;"></figure>', figure_paths: [] })])).toBeGreaterThan(0);
    expect(figureGapCount([item({ stem_html: '<figure data-figure="12"></figure>', figure_paths: ['a.jpg'] })])).toBe(1);
    // 큰따옴표 속성이 앞뒤에 붙고 대문자여도 표준 꼴
    expect(figureGapCount([item({
      stem_html: '<figure style="a" data-figure="1"></figure><FIGURE DATA-FIGURE="2" data-layout="b"></FIGURE>',
      figure_paths: ['a.jpg', 'b.jpg'],
    })])).toBe(0);
    const ambiguous = [
      '<figure data-figure=1/>', // 브라우저는 '1/' 로 읽고 정화기가 버린다
      '<figure data-figure=1>', "<figure data-figure='1'>", '<figure class="x" data-figure=\'1\'></figure>',
      '<figure data-figure="1" data-figure="2">', '<figure title="a>b" data-figure="1">',
      '<figure/data-figure="1">', '<figure data-figure="1"/>',
    ];
    for (const html of ambiguous) {
      expect(figureGapCount([item({ stem_html: html, figure_paths: ['a.jpg', 'b.jpg'] })]), html).toBeGreaterThan(0);
    }
  });

  it('그림이 든 HTML 에 주석·원문 글 요소·속성값 속 태그가 있으면 빈자리 — 원본 글자와 인쇄가 갈린다', () => {
    for (const html of [
      `<!-- ${fig(1)} -->${fig(1)}`, `<textarea>${fig(1)}</textarea>`, `<p style='${fig(1)}'>가</p>${fig(1)}`,
      `<span title=<figure data-figure="1">가</span>`, `<p>A > B</p>${fig(1)}`,
      // 정화기 허용 목록 밖 태그 — audio 는 안의 그림째 버린다
      `<audio>${fig(1)}</audio>`, `<b>가</b>${fig(1)}`,
    ]) {
      expect(figureGapCount([item({ stem_html: html, figure_paths: ['a.jpg'] })]), html).toBeGreaterThan(0);
    }
    // 보통 태그는 받는다
    expect(figureGapCount([item({ stem_html: `<p style="text-align: center"><strong>가</strong><br></p>${fig(1)}`, figure_paths: ['a.jpg'] })])).toBe(0);
  });

  it('속성값·다른 태그의 data-figure 도 센다 — 옛 그림 파서는 날 글자에서 읽는다(코덱스 13R)', () => {
    expect(figureGapCount([item({ stem_html: '<figure data-figure="1" title="data-figure=2"></figure>', figure_paths: ['a.jpg', 'b.jpg'] })])).toBe(1);
    expect(figureGapCount([item({ stem_html: '<p data-figure="1">가</p>', figure_paths: ['a.jpg'] })])).toBe(1);
  });

  it('속성값에 엔티티(&)가 있으면 받지 않는다 — 정화기가 풀어 원본 글자와 갈린다(코덱스 29R)', () => {
    expect(figureGapCount([item({ stem_html: '<figure title="&lt;" data-figure="1"></figure>', figure_paths: ['a.jpg'] })])).toBeGreaterThan(0);
    expect(figureGapCount([item({ stem_html: '<p title="&quot;">가</p>' })])).toBe(1);
    expect(figureGapCount([item({ stem_html: '<p>A &amp; B</p>' })])).toBe(0);
  });

  it('그림이 없어도 정화기가 글째 버리는 발문·지문은 빈자리 — 미리보기엔 보여도 인쇄에서 사라진다(코덱스 13R)', () => {
    for (const html of ['<!-- 주석 --><p>A</p>', '<p>A > B</p>', '<p><script>지문</script></p>', '<style>가</style>', '<audio>가</audio>', '<video>가</video>']) {
      expect(figureGapCount([item({ stem_html: html })]), html).toBeGreaterThan(0);
      const passage = { id: 'p1', html, render_mode: 'text', figure_paths: [] } as unknown as PaperItemSnapshot['passage'];
      expect(figureGapCount([item({ passage })]), html).toBeGreaterThan(0);
    }
    expect(figureGapCount([item({ stem_html: '<p>A &gt; B</p>' })])).toBe(0);
  });

  it('선지가 글이 아니어도 멈추지 않는다', () => {
    expect(() => figureGapCount([item({ choices: ['가', null, '다', '라', '마'] as unknown as string[] })])).not.toThrow();
  });

  it('선지에 그림이 있으면 경로가 있어도 빈자리 — 인쇄기가 선지의 그림을 버린다', () => {
    expect(figureGapCount([item({ choices: [`가 ${fig(1)}`, '2', '3', '4', '5'], figure_paths: ['a.jpg'] })])).toBe(1);
    expect(figureGapCount([item({ choices: [fig(1), '2', '3', '4', '5'] })])).toBe(2);
  });

  it('인라인 정화기가 글째 버리거나 바꾸는 선지는 빈자리 — 미리보기엔 보여도 인쇄에서 사라진다', () => {
    expect(figureGapCount([item({ choices: ['<script>정답</script>', '2', '3', '4', '5'] })])).toBe(1);
    expect(figureGapCount([item({ choices: ['<p>1</p>', '2', '3', '4', '5'] })])).toBe(1);
    expect(figureGapCount([item({ choices: ['<strong>1</strong>', '<u>2</u>', '3<br/>삼', '<span style="a">4</span>', '5'] })])).toBe(0);
  });

  it('기호(①~⑤)만 있는 선지는 빈자리 — 발문 표의 칸이 비었는지 가릴 수 없다(코덱스 16R, sql/138 과 같은 식)', () => {
    expect(isSymbolOnlyChoice('①')).toBe(true);
    expect(isSymbolOnlyChoice('<u>③</u> ')).toBe(true);
    expect(isSymbolOnlyChoice('&nbsp;⑤')).toBe(true);
    expect(isSymbolOnlyChoice('①&#160;')).toBe(true);
    expect(isSymbolOnlyChoice('①\u200b')).toBe(true);
    expect(isSymbolOnlyChoice('① 가')).toBe(false);
    expect(isSymbolOnlyChoice('1')).toBe(false);
    // 기호뿐인 선지 다섯 + 다섯이 다 제 번호로 시작하는 벌 하나(코덱스 r133)
    expect(figureGapCount([item({ choices: ['①', '②', '③', '④', '⑤'] })])).toBe(6);
  });

  it('<br> 로 가른 칸이 하나라도 비면 빈자리 — 인쇄기가 표 칸으로 찍을 수 있다(코덱스 14·15R)', () => {
    expect(hasEmptyChoiceCell('<u>㉮</u><br><u>㉯</u>')).toBe(true);
    expect(hasEmptyChoiceCell('<u>㉮</u> 가<br> <u>㉯</u> <span> </span>')).toBe(true);
    expect(hasEmptyChoiceCell('가<br>&nbsp;')).toBe(true);
    expect(hasEmptyChoiceCell('가<BR/>\ufeff')).toBe(true);
    expect(hasEmptyChoiceCell('3<br>')).toBe(true);
    expect(hasEmptyChoiceCell('<u>㉮</u> 가<br><u>㉯</u> 나')).toBe(false);
    expect(hasEmptyChoiceCell('<u>㉮</u>가<br>다<br/><u>㉯</u>나')).toBe(false);
    expect(hasEmptyChoiceCell('가')).toBe(false);
    expect(figureGapCount([item({ choices: ['<u>㉮</u><br><u>㉯</u>', '2', '3', '4', '5'] })])).toBe(1);
  });

  it('표 선지 열 머리글만 남은 발문은 빈자리 — 인쇄기가 머리글을 뗀다(코덱스 15R)', () => {
    expect(hasVisibleText(stemBody('<p>A B</p>'))).toBe(false);
    expect(hasVisibleText(stemBody('<p>㉮\u3000㉯</p>\n'))).toBe(false);
    expect(hasVisibleText(stemBody('<blockquote><p> ㉠ ㉡ ㉢</p></blockquote>'))).toBe(false);
    expect(hasVisibleText(stemBody('<p>질문 분석\ufeff답변 전략</p>'))).toBe(false);
    expect(stemBody('<p>적절한 것은?</p><p>A B</p>')).toBe('<p>적절한 것은?</p>');
    expect(stemBody('<p>적절한 것은?</p>')).toBe('<p>적절한 것은?</p>');
    expect(stemBody('<p>답은 A</p>')).toBe('<p>답은 A</p>');
    expect(figureGapCount([item({ stem_html: '<p>A B</p>', choices: ['가<br>나', '1<br>2', '3<br>4', '5<br>6', '7<br>8'] })])).toBe(1);
    expect(figureGapCount([item({ stem_html: '<p>A B</p>', choices: PAIRS, figure_paths: ['a.jpg'] })])).toBe(0);
  });

  it('빈 상자는 그림 빈자리와 따로 센다 — 발문과 지문 모두(코덱스 r66)', () => {
    const emptyNote = '<p>본문</p><blockquote data-box="보기"><p> </p></blockquote >';
    const p = { id: 'ps', render_mode: 'text', html: emptyNote, figure_paths: [] } as unknown as PaperItemSnapshot['passage'];
    const withPassage = item({ stem_html: '<p>물음</p>', passage: p });
    expect(boxGapCount([withPassage, withPassage])).toBe(1);
    expect(figureGapCount([withPassage])).toBe(0);
    const stem = item({ stem_html: '<p>〈보기〉를 바탕으로 답하시오</p><blockquote data-box="보기"><p>A B</p></blockquote>' });
    expect(boxGapCount([stem])).toBe(1);
    expect(boxGapCount([item({ stem_html: '<p>물음</p><blockquote data-box="보기"><p>글</p></blockquote>' })])).toBe(0);
  });

  it('상자마다 본문 — 머리글을 뗀 뒤 〈보기〉가 비면 빈자리(코덱스 r44·r45)', () => {
    const header = '<p>〈보기〉를 바탕으로 답하시오</p><blockquote data-box="보기"><p>A B</p></blockquote>';
    expect(stemBody(header)).toBe('<p>〈보기〉를 바탕으로 답하시오</p><blockquote data-box="보기"></blockquote>');
    expect(boxesFilled(stemBody(header), [])).toBe(false);
    expect(figureGapCount([item({ stem_html: header, choices: PAIRS })])).toBe(0);
    expect(boxGapCount([item({ stem_html: header })])).toBe(1);
    const kept = '<p>물음</p><blockquote data-box="보기"><p>글</p><p>A B</p></blockquote>';
    expect(stemBody(kept)).toBe('<p>물음</p><blockquote data-box="보기"><p>글</p></blockquote>');
    expect(boxGapCount([item({ stem_html: kept })])).toBe(0);
    expect(boxesFilled(`<blockquote data-box="보기">${fig(1)}</blockquote>`, ['a.png'])).toBe(true);
    expect(boxesFilled(`<blockquote data-box="보기">${fig(1)}</blockquote>`, [' '])).toBe(false);
    expect(boxesFilled('<blockquote data-box="가"><p>가</p><blockquote data-box="A"><p>&nbsp;</p></blockquote></blockquote>', [])).toBe(false);
    expect(boxesFilled('<blockquote data-box="보기"/><p></p></blockquote>', [])).toBe(false);
    // 'İ' 는 toLowerCase 로 두 단위가 된다 — 자리를 원문과 맞춰야 상자를 찾는다(코덱스 r46)
    expect(boxesFilled('<p>İİ</p><BLOCKQUOTE data-box="보기"><p>본문</p></BLOCKQUOTE>', [])).toBe(true);
    expect(boxesFilled('<blockquote data-box><p>글</p></blockquote>', [])).toBe(false);
    expect(boxesFilled('<blockquote data-box="보기"><p>글</p>', [])).toBe(false);
    expect(boxesFilled('<p>상자 없음</p>', [])).toBe(true);
    // 닫는 태그는 sql/138 mini_mock_boxes_filled 처럼 `</blockquote` 앞부분으로 찾는다 — 공백이 든 닫는 태그도 같은 판정(코덱스 r65)
    const spaced = '<p>물음</p><blockquote data-box="보기"><p>참고 자료</p></blockquote >';
    expect(boxesFilled(stemBody(spaced), [])).toBe(true);
    expect(boxGapCount([item({ stem_html: spaced })])).toBe(0);
  });

  it('보이는 글 판정은 태그·엔티티·안 보이는 글자를 걷고 본다', () => {
    expect(hasVisibleText('<span>&nbsp;\u200b</span>')).toBe(false);
    expect(hasVisibleText('<b>가</b>')).toBe(true);
  });

  it('지문은 한 번만 센다', () => {
    const passage = { id: 'p1', html: fig(1), render_mode: 'text', figure_paths: [] } as unknown as PaperItemSnapshot['passage'];
    expect(figureGapCount([item({ passage }), item({ passage })])).toBe(1);
  });

  it('쪽 그림 문항은 보지 않는다', () => {
    expect(figureGapCount([item({ render_mode: 'image', stem_html: fig(1) })])).toBe(0);
  });
});

describe('hasDuplicateChoices — sql/138 mini_mock_choices_filled 의 중복 판정(코덱스 r47)', () => {
  it('같은 글로 찍히는 선지를 잡는다', () => {
    expect(hasDuplicateChoices(['가', '가', '나', '다', '라'])).toBe(true);
    // 원본 번호가 다섯 선지에 다 남은 것(코덱스 r133)
    expect(hasDuplicateChoices(['① 가', '② 가', '③ 나', '④ 다', '⑤ 라'])).toBe(true);
    expect(hasDuplicateChoices(['<u>①</u> 가', ' ② 나', '&nbsp;③ 다', '④라', '⑤ 마'])).toBe(true);
    expect(hasDuplicateChoices(['② 가', '① 나', '③ 다', '④ 라', '⑤ 마'])).toBe(false);
    expect(hasDuplicateChoices(['가  나', '<span>가</span>\u00a0나 ', '다', '라', '마'])).toBe(true);
    expect(hasDuplicateChoices(['<u class="x">가</u>', '<u>가</u>', '다', '라', '마'])).toBe(true);
    expect(hasDuplicateChoices(['가&nbsp;나', '가 나', '다', '라', '마'])).toBe(true);
    expect(hasDuplicateChoices(['가 <br> 나', '가<br/>나', '다', '라', '마'])).toBe(true);
    expect(hasDuplicateChoices(['&quot;가&quot;', '<span>"</span>가"', '다', '라', '마'])).toBe(true);
  });
  it('모르는 엔티티가 든 선지는 견줄 수 없어 받지 않는다(코덱스 r48)', () => {
    expect(hasDuplicateChoices(['가&middot;나', '가·나', '다', '라', '마'])).toBe(true);
    // 꾸밈은 글자마다 집합으로 — 대소문자·빈 태그·겹친 차례·쪼갠 태그는 같은 모양이다(코덱스 r49)
    expect(hasDuplicateChoices(['<U>가</U>', '<u>가</u>', '다', '라', '마'])).toBe(true);
    expect(hasDuplicateChoices(['가<u></u>나', '가나', '다', '라', '마'])).toBe(true);
    expect(hasDuplicateChoices(['<u><s>가</s></u>', '<S><u>가</u></S>', '다', '라', '마'])).toBe(true);
    expect(hasDuplicateChoices(['<u>가</u><u>나</u>', '<u>가나</u>', '다', '라', '마'])).toBe(true);
    expect(hasDuplicateChoices(['가 <u> </u>나', '가 나', '다', '라', '마'])).toBe(true);
    expect(hasDuplicateChoices(['가 & 나', '다', '라', '마', '바'])).toBe(true);
  });
  it('<br> 경계가 다른 선지는 다르다 — 표 선지는 거기서 칸이 갈린다(코덱스 r48)', () => {
    expect(hasDuplicateChoices(['가<br>나 다', '가 나<br>다', '가<br>나', '가 나', '마'])).toBe(false);
    expect(hasDuplicateChoices(['가&amp;lt;', '가&lt;', '다', '라', '마'])).toBe(false);
    // 실제 줄바꿈과 엔티티로 적은 `<br>` 글자는 다르다, 밑줄 친 띄어쓰기는 보인다(코덱스 r49)
    expect(hasDuplicateChoices(['가&lt;br&gt;나', '가<br>나', '다', '라', '마'])).toBe(false);
    expect(hasDuplicateChoices(['가<u> </u>나', '가 나', '다', '라', '마'])).toBe(false);
    expect(choiceKey('가\\{나')).toBe('{}가\\\\\\{나');
    expect(choiceKey(' <br>가 <br/> 나<br> ')).toBe('{}가{br}{}나');
  });
  it('띄어쓰기만 · 밑줄 자리만 다른 선지는 다르다', () => {
    expect(hasDuplicateChoices(['할 수 있다', '할수 있다', '할 수있다', '할수있다', '할 수  없다'])).toBe(false);
    expect(hasDuplicateChoices(['<u>먹</u>었다', '먹<u>었다</u>', '먹었다', '다', '라'])).toBe(false);
  });
  it('견줄 수 없는 선지는 그 문항을 받지 않는다 — nbsp·폭 없는 글자·스스로 닫는 꾸밈·줄바꿈을 넘는 꾸밈(코덱스 r50)', () => {
    expect(choiceKey('<strong>가</strong>\u200b나')).toBeNull();
    expect(choiceKey('가&nbsp;&nbsp;나')).toBeNull();
    expect(choiceKey('가\u00a0나')).toBeNull();
    expect(choiceKey('<u/>가')).toBeNull();
    expect(choiceKey('<u>가<br>나</u>')).toBeNull();
    expect(choiceKey('<u>가</u><br>나')).toBe('{u}가{br}{}나');
    expect(hasDuplicateChoices(['가\u200b나', '나', '다', '라', '마'])).toBe(true);
    expect(hasDuplicateChoices(['<u>가<br>나</u>', '<u>가</u><br>나', '다', '라', '마'])).toBe(true);
    expect(hasDuplicateChoices(['<u/>가', '<u>가</u>', '다', '라', '마'])).toBe(true);
  });
});
