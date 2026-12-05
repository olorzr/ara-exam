import { describe, expect, it } from 'vitest';
import { markFootnotes } from '@/lib/problem-bank/footnotes';
import { markYetHangul, markYetHangulRuns, yetHangulClass } from './mark';

/** ᄒᆞᆫ — 첫가끝 자모로 적은 옛한글 한 음절 */
const YET = 'ᄒᆞᆫ';

describe('markYetHangul — 옛 글자가 든 가장 안쪽 블록에만', () => {
  it('옛 글자가 든 문단에만 붙고 현대어 문단은 그대로다', () => {
    expect(markYetHangul(`<p>현대</p><p>${YET}</p>`)).toBe(`<p>현대</p><p class="yet-hangul">${YET}</p>`);
  });

  it('〈보기〉 상자가 아니라 그 안 문단에 붙는다 — 상자 말머리와 옆 문단은 앱 글꼴로 남는다', () => {
    const html = `<blockquote data-box="보기"><p>${YET}</p><p>현대</p></blockquote>`;
    expect(markYetHangul(html)).toBe(`<blockquote data-box="보기"><p class="yet-hangul">${YET}</p><p>현대</p></blockquote>`);
  });

  it.each([
    ['목록', `<ul><li>${YET}</li><li>현대</li></ul>`, `<ul><li class="yet-hangul">${YET}</li><li>현대</li></ul>`],
    ['목록 안 문단', `<ul><li><p>${YET}</p></li></ul>`, `<ul><li><p class="yet-hangul">${YET}</p></li></ul>`],
    ['표 칸', `<table><tbody><tr><td>${YET}</td><td>현대</td></tr></tbody></table>`,
      `<table><tbody><tr><td class="yet-hangul">${YET}</td><td>현대</td></tr></tbody></table>`],
    ['표 머리', `<table><thead><tr><th>${YET}</th></tr></thead></table>`, `<table><thead><tr><th class="yet-hangul">${YET}</th></tr></thead></table>`],
    ['꾸밈 태그 안', `<p>현대 <u>${YET}</u></p>`, `<p class="yet-hangul">현대 <u>${YET}</u></p>`],
  ])('%s', (_, html, expected) => {
    expect(markYetHangul(html)).toBe(expected);
  });

  it('블록 없는 날글자는 그 글자만 span 으로 감싼다 — 그릇에 걸면 상자 전체가 바뀐다', () => {
    expect(markYetHangul(`<blockquote data-box="보기">${YET} 글</blockquote>`))
      .toBe(`<blockquote data-box="보기"><span class="yet-hangul">${YET} 글</span></blockquote>`);
    expect(markYetHangul(`${YET}<p>현대</p>`)).toBe(`<span class="yet-hangul">${YET}</span><p>현대</p>`);
    expect(markYetHangul(`<blockquote><u>${YET}</u></blockquote>`))
      .toBe(`<blockquote><u><span class="yet-hangul">${YET}</span></u></blockquote>`);
  });

  it('두 번 돌려도 같다', () => {
    for (const html of [`<p>${YET}</p>`, `<blockquote>${YET}</blockquote>`, `<p><u>${YET}</u> ${YET}</p>`]) {
      const once = markYetHangul(html);
      expect(markYetHangul(once)).toBe(once);
    }
  });

  it('이미 있는 클래스를 지우지 않는다', () => {
    expect(markYetHangul(`<p class="pb-note">${YET}</p>`)).toBe(`<p class="pb-note yet-hangul">${YET}</p>`);
  });

  it('방점·한양 PUA 도 옛 글자로 본다', () => {
    expect(markYetHangul('<p>나〮랏</p>')).toContain('class="yet-hangul"');
    expect(markYetHangul('<p></p>')).toContain('class="yet-hangul"');
  });

  it.each([
    ['현대 글', '<p>현대 국어</p>'],
    ['자모로 갈린 현대 글(NFD)', `<p>${'한글'.normalize('NFD')}</p>`],
    ['낱자 ㆍ 를 설명하는 글', '<p>ㆍ의 소실에 대한 설명은?</p>'],
    ['빈 글', ''],
  ])('%s 는 들어온 글자 그대로다', (_, html) => {
    expect(markYetHangul(html)).toBe(html);
  });

  it('각주 표시 뒤에 불러야 각주가 새로 만든 문단에도 붙는다 — 차례를 고정한다', () => {
    const html = `<p>시구 ${YET}<br>*${YET}: 풀이</p>`;
    expect(markYetHangul(markFootnotes(html)))
      .toBe(`<p class="yet-hangul">시구 ${YET}</p><p class="pb-note yet-hangul">*${YET}: 풀이</p>`);
    expect(markFootnotes(markYetHangul(html))).not.toContain('pb-note yet-hangul');
  });
});

describe('yetHangulClass', () => {
  it('옛 글자가 있을 때만 클래스를 내준다', () => {
    expect(yetHangulClass(YET)).toBe('yet-hangul');
    expect(yetHangulClass('가')).toBeUndefined();
    expect(yetHangulClass('')).toBeUndefined();
  });
});

describe('markYetHangulRuns — 옛 글자 덩이에만(설명문 지문)', () => {
  it('옛 글자 덩이만 감싸고 따옴표·조사·문단은 그대로다', () => {
    expect(markYetHangulRuns(`<p>중세의 ‘${YET}’은 관형사형</p>`))
      .toBe(`<p>중세의 ‘<span class="yet-hangul">${YET}</span>’은 관형사형</p>`);
  });

  it('문장 끝 마침표는 덩이 밖에 남는다 — 인쇄 쪽 나누기가 직계 글자에서 문장 끝을 찾는다(코덱스 1R)', () => {
    expect(markYetHangulRuns(`<p>예는 ${YET}. 다음 문장</p>`))
      .toBe(`<p>예는 <span class="yet-hangul">${YET}</span>. 다음 문장</p>`);
  });

  it('완성형 음절에 붙은 옛 받침·방점은 앞 음절과 함께 싼다 — 글꼴이 갈리면 한 글자가 깨진다', () => {
    expect(markYetHangulRuns('<p>中\uB4C0\u11F0國</p>')).toBe('<p>中<span class="yet-hangul">\uB4C0\u11F0</span>國</p>');
    expect(markYetHangulRuns(`<p>나${YET}</p>`)).toBe(`<p>나<span class="yet-hangul">${YET}</span></p>`);
  });

  it('초성으로 끝난 덩이는 뒤 완성형 음절까지 싼다 — 옛 겹초성 \'ᄇ사\'(코덱스 3R)', () => {
    const bsa = '\u1107\uC0AC';
    expect(markYetHangulRuns(`<p>예 ${bsa}리는</p>`)).toBe(`<p>예 <span class="yet-hangul">${bsa}</span>리는</p>`);
  });

  it('자모로 갈린 현대 음절은 옛 글꼴에 넣지 않고, 방점은 제 음절과 함께다(코덱스 4R)', () => {
    const geul = '\uAE00'.normalize('NFD');
    expect(markYetHangulRuns(`<p>${YET}${geul}</p>`)).toBe(`<p><span class="yet-hangul">${YET}</span>${geul}</p>`);
    const bsaTone = '\u1107\uC0AC\u302E';
    expect(markYetHangulRuns(`<p>${bsaTone}리</p>`)).toBe(`<p><span class="yet-hangul">${bsaTone}</span>리</p>`);
  });

  it('완성형 뒤의 옛 중성·종성은 그 글자와 한 덩이다 — 글자 하나를 두 글꼴로 가르지 않는다(코덱스 5R)', () => {
    const gaAraeN = '\uAC00\u119E\u11AB';
    expect(markYetHangulRuns(`<p>${gaAraeN} 말</p>`)).toBe(`<p><span class="yet-hangul">${gaAraeN}</span> 말</p>`);
  });

  it('꾸밈 태그로 갈린 글자도 한 음절로 본다 — 받침만 옛 글꼴이 되지 않게(코덱스 6R)', () => {
    const araeN = '\u119E\u11AB';
    expect(markYetHangulRuns(`<p>설명 <span>가</span>${araeN} 예</p>`))
      .toBe(`<p>설명 <span><span class="yet-hangul">가</span></span><span class="yet-hangul">${araeN}</span> 예</p>`);
    // 화면엔 현대 '간' — 손대지 않는다
    expect(markYetHangulRuns(`<p>${YET} <span>가</span>\u11AB글</p>`))
      .toBe(`<p><span class="yet-hangul">${YET}</span> <span>가</span>\u11AB글</p>`);
    // 줄바꿈·문단 너머로는 잇지 않는다
    expect(markYetHangulRuns(`<p>가<br>${araeN}</p>`)).toBe(`<p>가<br><span class="yet-hangul">${araeN}</span></p>`);
  });

  it('꾸밈 태그 안도 감싸고, 이미 표시된 자리는 다시 감싸지 않는다', () => {
    expect(markYetHangulRuns(`<p><u>${YET} 글</u></p>`)).toBe(`<p><u><span class="yet-hangul">${YET}</span> 글</u></p>`);
    const marked = `<p><span class="yet-hangul">${YET}</span></p>`;
    expect(markYetHangulRuns(marked)).toBe(marked);
  });

  it('옛 글자가 없으면 들어온 글자 그대로다 — 자모로 갈린 현대 글자(NFD)도', () => {
    expect(markYetHangulRuns('<p>현대 국어</p>')).toBe('<p>현대 국어</p>');
    const nfd = `<p>${'한글'.normalize('NFD')}</p>`;
    expect(markYetHangulRuns(nfd)).toBe(nfd);
  });
});
