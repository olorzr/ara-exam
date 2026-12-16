import { describe, expect, it } from 'vitest';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import { choiceCellsMatchHeader, stemBody } from './choice-table';
import { figureGapCount } from './figure-gaps';

/** 두 칸을 줄로 이은 선지 — 은행의 실제 꼴 */
const PAIRS = ['가 — 나', '다 — 라', '마 — 바', '사 — 아', '자 — 차'];
/** 시험에 필요한 칸만 채운 스냅샷 */
function item(over: Partial<PaperItemSnapshot>): PaperItemSnapshot {
  return {
    stem_html: '<p>발문</p>', choices: ['1', '2', '3', '4', '5'], render_mode: 'text', figure_paths: [], passage: null,
    ...over,
  } as PaperItemSnapshot;
}

/** 한 음절을 첫소리와 나머지로 풀고 사이에 빈 태그를 끼운다 */
const splitSyllable = (c: string) => c.normalize('NFD').replace(/^./u, '$&<span></span>');

describe('표 선지의 칸과 열 머리글(코덱스 r113)', () => {
  const ok = choiceCellsMatchHeader;
  it('한 선지에 칸이 통째로 빠지면 거짓 — 인쇄기가 표를 포기하고 빠진 채 찍는다', () => {
    const stem = '<p>알맞은 것은?</p><p>㉠ ㉡</p>';
    expect(ok(stem, ['가<br>나', '다<br>라', '마<br>바', '사<br>아', '자<br/>차'])).toBe(true);
    expect(ok(stem, ['가<br>나', '다', '마<br>바', '사<br>아', '자<br>차'])).toBe(false);
    expect(ok(stem, Array(5).fill('가<br>나<br>다'))).toBe(false);
    expect(figureGapCount([item({ stem_html: stem, choices: ['가<br>나', '다', '마<br>바', '사<br>아', '자<br>차'] })])).toBe(1);
  });
  it('나뉜 선지가 없으면 ` — ` 로 이었거나 줄글이 머리글 기호를 모두 불러야 한다 — 아니면 다섯 선지에서 같은 열이 빠졌다', () => {
    const two = '<p>물음</p><p>㉠ ㉡</p>';
    expect(ok(two, ['가', '다', '마', '바', '사'])).toBe(false);
    expect(ok(two, ['가 — 나', '다 — 라', '마 — 바', '사 — 아', '자 — 차'])).toBe(true);
    expect(ok(two, ['가 — 나', '다 — ', '마 — 바', '사 — 아', '자 — 차'])).toBe(false);
    expect(ok(two, ['㉠은 가', '㉡은 나', '㉠과 ㉡', '㉠', '㉡'])).toBe(true);
    expect(ok(two, Array(5).fill('㉠은 가'))).toBe(false);
    // 표지만 남은 칸·속성값 속 기호는 내용이 아니다(코덱스 r114)
    const pair = '<p>물음</p><p>㉮ ㉯</p>';
    expect(ok(pair, Array(5).fill('<u>㉮</u> 설명 — <u>㉯</u> 예'))).toBe(true);
    expect(ok(pair, Array(5).fill('<u>㉮</u> 설명 — <u>㉯</u>'))).toBe(false);
    expect(ok('<p>물음</p><p>A B</p>', Array(5).fill('<span style="background-color:#ABC">설명</span>'))).toBe(false);
  });
  it('머리글이 표면 첫 줄의 열 수와 꼭 같아야 한다 — 은행의 실제 꼴', () => {
    const table = (rows: string) => `<p>물음</p><table><tbody>${rows}</tbody></table>`;
    const two = table('<tr><th><u>[A]</u></th><th>[B]</th></tr>');
    expect(ok(two, PAIRS)).toBe(true);
    expect(ok(two, ['가', '다', '마', '바', '사'])).toBe(false);
    expect(ok(two, ['가 — 나 — 다', ...PAIRS.slice(1)])).toBe(false);
    expect(ok(table('<tr><th>Ⓐ</th><th>Ⓑ</th><th>Ⓐ</th><th>Ⓑ</th></tr>'), PAIRS)).toBe(true);
    expect(ok(table('<tr><th rowspan="2">문장</th><th colspan="2">주체</th></tr><tr><th>조사</th><th>어휘</th></tr>'), Array(5).fill('㉠ — ○ — ✕'))).toBe(true);
    // <thead> 를 칸으로 읽지 않는다 — 첫 칸의 colspan 을 놓쳤다(코덱스 r114)
    const three = '<p>물음</p><table><thead><tr><th colspan="2">질문 분석</th><th>답변 전략</th></tr></thead></table>';
    expect(ok(three, Array(5).fill('가 — 나 — 다'))).toBe(true);
    expect(ok(three, PAIRS)).toBe(false);
    // 물음이 지워지고 머리글 표만 남은 발문(코덱스 r114)
    expect(figureGapCount([item({ stem_html: '<table><tr><th>원인</th><th>결과</th></tr></table>', choices: PAIRS })])).toBe(1);
    expect(figureGapCount([item({ stem_html: two, choices: PAIRS })])).toBe(0);
    expect(ok(table('<tr><th>표제</th></tr><tr><th>부제</th></tr>'), ['가', '다', '마', '바', '사'])).toBe(true);
    expect(ok(table('<tr><th>㉠</th><td>본문</td></tr>'), ['가', '다', '마', '바', '사'])).toBe(true);
  });
  it('표지만 남은 칸은 빈 칸 — 머리글이 표든 문단이든, 줄표로 잇든 줄바꿈으로 나누든 같다', () => {
    const table = '<p>물음</p><table><tbody><tr><th><u>[A]</u></th><th>[B]</th></tr></tbody></table>';
    const circled = '<p>물음</p><table><tr><th>Ⓐ</th><th>Ⓑ</th><th>Ⓐ</th><th>Ⓑ</th></tr></table>';
    for (const bad of ['가 — [B]', '가<br>[B]', '가<br>[<u>B</u>]&nbsp;:', '[A] — 나', '가<br>', '가 — &nbsp;']) {
      expect(ok(table, [bad, ...PAIRS.slice(1)]), bad).toBe(false);
    }
    for (const good of ['[A] 가 — [B] 나', '[A]: 가<br>[B]: 나', '가<br>나', 'A형 — B형']) {
      expect(ok(table, [good, ...PAIRS.slice(1)]), good).toBe(true);
    }
    expect(ok(circled, ['가 — Ⓑ', ...PAIRS.slice(1)])).toBe(false);
    expect(ok('<p>물음</p><p>㉠ ㉡</p>', Array(5).fill('㉠ 가<br>㉡'))).toBe(false);
    expect(ok('<p>물음</p><p>㉠ ㉡</p>', Array(5).fill('㉠ 가<br>㉡ 나'))).toBe(true);
    expect(ok('<p>물음</p><p>㉮ ㉯</p>', Array(5).fill('<u>㉮</u> 설명<br><u>㉯</u>:'))).toBe(false);
  });
  it('열 이름 몇 개가 겹칠 뿐이면 열 수를 줄이지 않는다 — 묶음이 통째로 되풀이될 때만 한 묶음으로 본다', () => {
    const head = (names: string[]) => `<p>물음</p><table><tr>${names.map((n) => `<th>${n}</th>`).join('')}</tr></table>`;
    const three = Array(5).fill('가 — 나 — 다');
    for (const names of [['구분', '의미', '의미'], ['Ⓐ', 'Ⓑ', 'Ⓐ'], ['&lt;', '&gt;', '뜻'], ['', '', '뜻']]) {
      expect(ok(head(names), PAIRS), names.join()).toBe(false);
      expect(ok(head(names), three), names.join()).toBe(true);
    }
    expect(ok(head(['Ⓐ', 'Ⓐ', 'Ⓑ', 'Ⓑ']), PAIRS)).toBe(false);
    expect(ok(head(['가', '나', '나', '가', '나', '나']), Array(5).fill('1 — 2 — 3'))).toBe(true);
    expect(ok(head(['가', '나', '나', '가', '나', '나']), PAIRS)).toBe(false);
    expect(ok(head(['뜻', '뜻']), PAIRS)).toBe(true);
    expect(ok(head(['뜻', '뜻', '뜻', '뜻']), PAIRS)).toBe(false);
    expect(ok(head(['', '뜻', '', '뜻']), PAIRS)).toBe(false);
    expect(ok(head(['Ⓐ', 'Ⓑ', 'Ⓒ', 'Ⓐ', 'Ⓑ', 'Ⓒ']), three)).toBe(true);
  });
  it('표 뒤에 편집기가 붙인 빈 문단이 있어도 머리글을 찾는다(코덱스 r115)', () => {
    const table = '<table><tr><th>원인</th><th>결과</th></tr></table>';
    for (const tail of ['<p></p>', '<p><br></p><p>&nbsp;</p>\n', '<p class="a"><strong> </strong></p>']) {
      expect(stemBody(table + tail), tail).toBe('');
      expect(stemBody(`<p>물음</p><p>㉠ ㉡</p>${tail}`), tail).toBe('<p>물음</p>');
      expect(ok(`<p>물음</p>${table}${tail}`, Array(5).fill('가')), tail).toBe(false);
      expect(ok(`<p>물음</p>${table}${tail}`, PAIRS), tail).toBe(true);
    }
    expect(stemBody(`<p>물음</p><blockquote><p>글</p>${table}<p></p></blockquote><p></p>`)).toBe('<p>물음</p><blockquote><p>글</p></blockquote>');
    expect(stemBody('<p>가</p><p></p><p>나</p>')).toBe('<p>가</p><p></p><p>나</p>');
  });
  it('밑줄·굵기를 넣은 머리글 문단도 머리글이다(코덱스 r116)', () => {
    for (const head of ['<p><u>㉠</u>　<u>㉡</u></p><p><br></p>', '<p><strong>㉠</strong>&nbsp;&nbsp;㉡</p>', '<p><span style="a">㉠ ㉡</span></p>']) {
      expect(stemBody(`<p>물음</p>${head}`), head).toBe('<p>물음</p>');
      expect(ok(`<p>물음</p>${head}`, ['값', '값 하나<br>값 둘', '가', '나', '다']), head).toBe(false);
      expect(ok(`<p>물음</p>${head}`, PAIRS), head).toBe(true);
    }
    for (const plain of ['<p>물음</p><p>A &gt; B</p>', '<p>물음</p><p><u>㉠</u>은 것은?</p>', '<p>㉠ ㉡<br>A C B</p>',
      // 기호 하나는 상자 끝의 빈칸 표시다 — 은행의 실제 꼴
      '<p>물음</p><blockquote><p>글</p><p>㉮ <u>　　　</u></p></blockquote>', '<p>물음</p><blockquote><p><code>㉠</code></p></blockquote>']) {
      expect(stemBody(plain)).toBe(plain);
    }
  });
  it('밑줄 답칸은 머리글도 빈 문단도 아니다 — 지우지 않는다(코덱스 r117)', () => {
    const blanks = ['<p>물음</p><p>㉠　㉡</p><p><u>　　</u></p>', '<p>물음</p><p>㉠ <u>　　</u> ㉡ <u>　　</u></p>', '<p>물음</p><p><u>　㉠　</u> <code>　㉡　</code></p>', '<p>물음</p><p>A <u>&nbsp;&nbsp;</u> B</p>',
      // 답칸의 전각 공백이 뒤에 있어도, 배경색으로 칸을 만들어도 같다(코덱스 r118)
      '<p>물음</p><p><u>㉠　　</u> <code>㉡　　</code></p>', '<p>물음</p><p>㉠ <span style="background-color:#ddd">　</span> ㉡</p>',
      '<p>물음</p><p>㉠　㉡</p><p><span style="background-color:#ddd">　　</span></p>', '<p>물음</p><p>㉠　㉡</p><p><s>　　</s></p>',
      // 밑줄·취소선이 겹친 답칸, 비어도 테두리가 찍히는 네모(코덱스 r120)
      '<p>물음</p><p><u><s>㉠</s>&nbsp;</u>　㉡</p>', '<p>물음</p><p>㉠ ㉡</p><p><code></code></p>', '<p>물음</p><p>㉠ ㉡ <code></code></p>', '<p>물음</p><p>㉠ ㉡ <code><u></u></code></p>', '<p>물음</p><p><code>㉠</code> <code>㉡</code></p>', '<p>물음</p><p>㉠ <code>㉡</p>',
      // 문단 뒤에 물음이 날글자로 이어진다(코덱스 r121)
      '<p>㉠ ㉡</p>두 진술 중 적절한 것은?', '<blockquote><p>㉠ ㉡</p></blockquote>적절한 것은?',
      // nbsp 로 띄운 답칸·꾸밈 태그가 겹친 배경색 칸(코덱스 r119)
      '<p>물음</p><p><code>㉠&nbsp;&nbsp;</code> ㉡</p>', '<p>물음</p><p>㉠ ㉡ <span style="background-color: #ff0"><strong>　　</strong></span></p>',
      '<p>물음</p><p><strong style="background-color: #ff0"><em>㉠</em>　　</strong> ㉡</p>', '<p>물음</p><p><span style="background-color: #ff0">㉠ <u>　</u> ㉡</span></p>'];
    for (const stem of blanks) {
      expect(stemBody(stem)).toBe(stem);
      expect(ok(stem, ['가<br>나', '다', '마', '바', '사'])).toBe(true);
    }
    expect(stemBody('<p>물음</p><p><u>㉠　㉡</u></p>')).toBe('<p>물음</p>');
    expect(stemBody('<p>물음</p><p>㉠　㉡</p><p><u></u></p>')).toBe('<p>물음</p>');
  });
  it('상자 안 머리글 뒤에 줄바꿈이 있어도 찾는다(코덱스 r117)', () => {
    const table = '<table><tr><th>원인</th><th>결과</th></tr></table>';
    for (const head of ['<p>㉠　㉡</p>', table]) {
      const stem = `<p>물음</p><blockquote><p>자료</p>${head}\n<p><br></p>\n</blockquote>\n<p></p>`;
      expect(stemBody(stem)).toBe('<p>물음</p><blockquote><p>자료</p></blockquote>');
      expect(ok(stem, Array(5).fill('가'))).toBe(false);
      expect(ok(stem, PAIRS)).toBe(true);
    }
  });
  it('영문 낱말 속 글자는 열 기호가 아니다(코덱스 r115)', () => {
    const stem = '<p>물음</p><p>A B</p>';
    expect(ok(stem, Array(5).fill('ABO식 혈액형이다'))).toBe(false);
    expect(ok(stem, ['A는 가', '[B]가 나', 'A와 B', 'A', '글 B'])).toBe(true);
  });
  it('줄표로 나눈 칸 안에서 줄을 바꾼 선지는 맞는 표 선지다 — 은행의 실제 꼴(코덱스 r129 에서 확인)', () => {
    const head = '<p>물음</p><table><tbody><tr><th><u>㉠</u></th><th><u>㉡</u></th><th><u>㉢</u></th></tr></tbody></table>';
    expect(ok(head, ['살아가다 — 받아 가다 — 닮아 가다<br>또는<br>닮아가다', ...Array(4).fill('살아가다 — 받아 가다<br>또는<br>받아가다 — 닮아 가다')])).toBe(true);
  });
  it('머리글이 없으면 보지 않는다', () => {
    expect(ok('<p>물음</p>', ['가<br>나', '다', '마', '바', '사'])).toBe(true);
  });
  it('질문 분석·답변 전략은 구간까지 세 칸, ㉮ ㉯ 는 칸마다 표지가 있어야 한다', () => {
    expect(ok('<p>질문 분석 답변 전략</p>', Array(5).fill('가<br>나<br>다'))).toBe(true);
    expect(ok('<p>질문 분석 답변 전략</p>', Array(5).fill('가<br>나'))).toBe(false);
    // 열 이름만 남은 칸은 빈 칸, 줄글은 이름을 불러도 표 선지가 아니다(코덱스 r158)
    expect(ok('<p>질문 분석 답변 전략</p>', Array(5).fill('구간 1~2<br>질문 분석: 전제를 확인함<br>답변 전략: 예를 듦'))).toBe(true);
    for (const bad of ['1~2<br>전제를 확인함<br>답변 전략:', '1~2 — 전제를 확인함 — 답변 전략', '구간<br>가<br>나', '구간의 질문분석과 답변전략이 맞다',
      '1~2<br>전제를 확인함<br>답변 전략:'.normalize('NFD'),
      // 한 음절 사이에 태그가 끼었다(코덱스 r161)
      `1~2<br>전제를 확인함<br>답${splitSyllable('변')} 전략:`]) {
      expect(ok('<p>질문 분석 답변 전략</p>', Array(5).fill(bad)), bad).toBe(false);
      expect(ok('<p>질문 분석 답변 전략</p>'.normalize('NFD'), Array(5).fill(bad)), bad).toBe(false);
      expect(ok(`<p>질문 분석 답${splitSyllable('변')} 전략</p>`, Array(5).fill(bad)), bad).toBe(false);
    }
    expect(ok('<p>㉮ ㉯</p>', Array(5).fill('<u>㉮</u> 가<br><u>㉯</u> 나'))).toBe(true);
    expect(ok('<p>㉮ ㉯</p>', [...Array(4).fill('<u>㉮</u> 가<br><u>㉯</u> 나'), '가<br>나'])).toBe(false);
  });
});
