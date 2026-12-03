import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * 실제 CSS 를 얹어 계산된 스타일로 본다(BookletStack.test.tsx 와 같은 방식). jsdom 은 배치를 못 해서 넘침 자체는
 * 못 재지만, 넘침을 막는 두 규칙이 빠지면 여기서 잡힌다. 실제 넘침은 헤드리스 크롬으로 쟀다(CLAUDE.md 0.9.68).
 */
/**
 * 긴 줄바꿈 문단을 나눈 줄 묶음(`.pb-q__unit--joined`) 사이에는 간격이 없어야 쪼개지지 않은 모양이 예전 그대로다
 * (stem-line-units.ts). 묶음이 아닌 조각 사이의 2pt(0.9.67)는 그대로여야 한다.
 */
describe('문제지 — 발문 줄 묶음 사이 간격', () => {
  let style: HTMLStyleElement;
  let host: HTMLElement;

  beforeEach(() => {
    style = document.createElement('style');
    style.textContent = readFileSync(join(process.cwd(), 'src/styles/problem-paper.css'), 'utf8');
    document.head.appendChild(style);
    host = document.createElement('div');
    host.innerHTML = `
      <div class="pb-sheet pb-sheet--paper"><div class="pb-q"><div class="pb-q__head"><div class="pb-q__stem">
        <div class="pb-q__unit" id="plain-head"><p>물음</p></div>
        <div class="pb-q__unit pb-q__unit--joined" id="joined-top"><p>줄1<br>줄2</p></div>
        <div class="pb-q__unit" id="joined-top-end"><p>줄3<br>줄4</p></div>
        <div class="pb-q__unit" id="box-a"><blockquote data-box="보기" class="pb-box-part pb-box-part--first"><p>가</p></blockquote></div>
        <div class="pb-q__unit pb-q__unit--joined" id="box-joined"><blockquote data-box="보기" class="pb-box-part"><p>줄1<br>줄2</p></blockquote></div>
        <div class="pb-q__unit" id="box-b"><blockquote data-box="보기" class="pb-box-part"><p>줄3<br>줄4</p></blockquote></div>
        <div class="pb-q__unit" id="box-end"><blockquote data-box="보기" class="pb-box-part pb-box-part--last"><p>끝</p></blockquote></div>
      </div></div></div></div>`;
    document.body.appendChild(host);
  });

  afterEach(() => {
    style.remove();
    host.remove();
  });

  const style$ = (selector: string) => {
    const el = host.querySelector(selector);
    if (!el) throw new Error(`${selector} 가 없다`);
    return getComputedStyle(el);
  };

  /**
   * 상자 밖 문단은 계산값으로 못 본다 — jsdom 은 줄임 속성(`.pb-q__stem p { margin: … }`)을 낱 속성
   * (`.pb-sheet p:last-child { margin-bottom: 0 }`)과 특이도로 견주지 못해 브라우저와 다른 값을 낸다.
   * 그래서 2pt 를 되살리는 규칙이 어느 문단에 걸리는지를 본다(브라우저에서는 그 규칙이 없으면 0 이다).
   */
  const restoreRule = () => Array.from((style.sheet as CSSStyleSheet).cssRules)
    .filter((rule): rule is CSSStyleRule => 'selectorText' in rule)
    .find((rule) => rule.selectorText.includes('.pb-q__unit:not(:last-child)') && rule.style.marginBottom === '2pt');

  it('상자 밖 — 2pt 되살림은 묶음의 문단에 걸리지 않고, 묶음이 아닌 조각에는 그대로 걸린다', () => {
    const rule = restoreRule();
    if (!rule) throw new Error('2pt 되살림 규칙이 없다');
    const matches = (selector: string) => host.querySelector(selector)?.matches(rule.selectorText);
    expect(matches('#joined-top > p')).toBe(false);
    expect(matches('#plain-head > p')).toBe(true);
    expect(matches('#joined-top-end > p')).toBe(true);
  });

  it('〈보기〉 안 — 묶음 상자는 안쪽 아래 여백이 없고, 문단 다음 문단인 조각은 2pt 다', () => {
    expect(style$('#box-joined > blockquote').paddingBottom).toBe('0px');
    expect(style$('#box-a > blockquote').paddingBottom).toBe('2pt');
    expect(style$('#box-b > blockquote').paddingBottom).toBe('2pt');
  });
});

/**
 * 겹친 상자(구역 안의 [A], 〈보기〉 안의 (가))를 문단마다 풀면 조각이 두 겹 틀이다(box-parts.ts 의 `inner`, 0.9.92).
 * 문단 사이 간격은 **안쪽 틀만** 져야 쪼개기 전과 같다 — 둘 다 지면 두 배, 바깥만 지면 [A] 세로선이 끊긴다.
 */
describe('문제지 — 겹친 상자 조각 사이 간격', () => {
  let style: HTMLStyleElement;
  let host: HTMLElement;

  beforeEach(() => {
    style = document.createElement('style');
    style.textContent = readFileSync(join(process.cwd(), 'src/styles/problem-paper.css'), 'utf8');
    document.head.appendChild(style);
    host = document.createElement('div');
    host.innerHTML = `
      <div class="pb-sheet pb-sheet--paper">
        <div class="pb-passage-part" id="p-mid"><blockquote data-box="가" class="pb-box-part pb-box-part--holds"><blockquote data-box="A" class="pb-box-part"><p>가운데</p></blockquote></blockquote></div>
        <div class="pb-passage-part" id="p-end"><blockquote data-box="가" class="pb-box-part"><blockquote data-box="A" class="pb-box-part pb-box-part--last"><p>끝</p></blockquote></blockquote></div>
        <div class="pb-passage-part pb-passage-part--continues" id="p-cont"><blockquote data-box="가" class="pb-box-part pb-box-part--holds"><blockquote data-box="A" class="pb-box-part"><p>이어짐</p></blockquote></blockquote></div>
        <div class="pb-q"><div class="pb-q__head"><div class="pb-q__stem">
          <div class="pb-q__unit"><p>물음</p></div>
          <div class="pb-q__unit" id="s-mid"><blockquote data-box="보기" class="pb-box-part pb-box-part--holds"><blockquote data-box="가" class="pb-box-part pb-box-part--first"><p>1</p></blockquote></blockquote></div>
          <div class="pb-q__unit pb-q__unit--joined" id="s-joined"><blockquote data-box="보기" class="pb-box-part pb-box-part--holds"><blockquote data-box="가" class="pb-box-part"><p>줄1<br>줄2</p></blockquote></blockquote></div>
          <div class="pb-q__unit" id="s-inner-end"><blockquote data-box="보기" class="pb-box-part"><blockquote data-box="가" class="pb-box-part pb-box-part--last"><p>줄3<br>줄4</p></blockquote></blockquote></div>
          <div class="pb-q__unit" id="s-last"><blockquote data-box="보기" class="pb-box-part pb-box-part--holds"><blockquote data-box="나" class="pb-box-part"><p>조각 끝</p></blockquote></blockquote></div>
        </div></div></div>
      </div>`;
    document.body.appendChild(host);
  });

  afterEach(() => {
    style.remove();
    host.remove();
  });

  /**
   * 계산값으로 보지 않는다 — jsdom 은 줄임 속성(`padding: 0 0 0 8px`)과 낱 속성(`padding-bottom: 3pt`)을 특이도로
   * 견주지 못하고, 같은 마크업이어도 요소 차례에 따라 다른 값을 낸다(2026-11-22 확인). 그래서 규칙이 **어느 틀에 걸리는가**를
   * 본다. 실제 높이가 쪼개기 전과 같은지는 헤드리스 크롬으로 쟀다(CLAUDE.md 0.9.92).
   */
  const ruleWith = (needle: string, prop: 'paddingBottom', value: string) => {
    const rule = Array.from((style.sheet as CSSStyleSheet).cssRules)
      .filter((r): r is CSSStyleRule => 'selectorText' in r)
      .find((r) => r.selectorText.includes(needle) && r.style[prop] === value);
    if (!rule) throw new Error(`${needle} 규칙이 없다`);
    return (selector: string) => host.querySelector(selector)?.matches(rule.selectorText) ?? null;
  };

  it('지문 — 안쪽 틀이 이어지는 동안 바깥 틀의 3pt 를 끈다(안쪽 틀은 원래 규칙의 3pt 를 그대로 진다)', () => {
    const holds = ruleWith('.pb-box-part--holds', 'paddingBottom', '0px');
    const gap = ruleWith('blockquote.pb-box-part:not(.pb-box-part--last)', 'paddingBottom', '3pt');
    expect(holds('#p-mid > blockquote')).toBe(true);
    expect(holds('#p-mid > blockquote > blockquote')).toBe(false);
    expect(gap('#p-mid > blockquote > blockquote')).toBe(true);
  });

  it('지문 — 안쪽 틀이 끝나면 바깥 틀이 예전처럼 3pt 를 진다', () => {
    const holds = ruleWith('.pb-box-part--holds', 'paddingBottom', '0px');
    const gap = ruleWith('blockquote.pb-box-part:not(.pb-box-part--last)', 'paddingBottom', '3pt');
    expect(holds('#p-end > blockquote')).toBe(false);
    expect(gap('#p-end > blockquote')).toBe(true);
  });

  it('지문 — 재서 자른 같은 문단 안에서는 두 틀 다 간격이 없다', () => {
    const cont = ruleWith('.pb-passage-part--continues', 'paddingBottom', '0px');
    expect(cont('#p-cont > blockquote')).toBe(true);
    expect(cont('#p-cont > blockquote > blockquote')).toBe(true);
  });

  it('발문 — 안쪽 문단 사이 2pt 는 안쪽 틀에만 걸린다', () => {
    const inner = ruleWith('> blockquote.pb-box-part > blockquote.pb-box-part', 'paddingBottom', '2pt');
    expect(inner('#s-mid > blockquote > blockquote')).toBe(true);
    expect(inner('#s-mid > blockquote')).toBe(false);
  });

  it('발문 — 줄 묶음(같은 문단)과 조각의 끝 단위에는 2pt 를 주지 않는다', () => {
    const inner = ruleWith('> blockquote.pb-box-part > blockquote.pb-box-part', 'paddingBottom', '2pt');
    expect(inner('#s-joined > blockquote > blockquote')).toBe(false);
    expect(inner('#s-last > blockquote > blockquote')).toBe(false);
    expect(inner('#s-inner-end > blockquote > blockquote')).toBe(false);
  });

  it('발문 — 〈보기〉 쪽 `:has()` 2pt 규칙은 두 겹 조각의 바깥 틀에 걸리지 않는다', () => {
    const has = ruleWith(':has(+ .pb-q__unit > blockquote > p:first-child)', 'paddingBottom', '2pt');
    expect(has('#s-mid > blockquote')).toBe(false);
    expect(has('#s-inner-end > blockquote')).toBe(false);
  });
});

describe('문제지 — 글이 단 밖으로 나가지 않게', () => {
  let style: HTMLStyleElement;
  let host: HTMLElement;

  beforeEach(() => {
    style = document.createElement('style');
    style.textContent = readFileSync(join(process.cwd(), 'src/styles/problem-paper.css'), 'utf8');
    document.head.appendChild(style);
    host = document.createElement('div');
    host.innerHTML = `
      <div class="pb-sheet pb-sheet--paper">
        <div class="pb-q">
          <p class="pb-q__source">출처</p>
          <div class="pb-q__head"><span class="q-num">1</span><div class="pb-q__stem"><p>물음</p></div></div>
          <table><tbody><tr><td>칸</td></tr></tbody></table>
          <table class="pb-q__paired-choices"><tbody><tr><td class="paired">칸</td></tr></tbody></table>
          <table><tbody><tr class="wide">${'<td>ㅴ</td>'.repeat(16)}</tr></tbody></table>
          <p><u class="pb-blank">　　</u></p>
        </div>
      </div>`;
    document.body.appendChild(host);
  });

  afterEach(() => {
    style.remove();
    host.remove();
  });

  const computed = (selector: string) => {
    const el = host.querySelector(selector);
    if (!el) throw new Error(`${selector} 가 없다`);
    return getComputedStyle(el);
  };

  it('발문은 안 글의 최소 폭에 밀려 늘어나지 않는다 — 〈보기〉 상자가 옆 단을 침범했다', () => {
    expect(computed('.pb-q__stem').getPropertyValue('min-width')).toMatch(/^0(px)?$/);
    expect(computed('.pb-q__stem').getPropertyValue('flex-grow')).toBe('1');
  });

  it('끊을 자리가 없는 글자열도 꺾는다 — 최소 폭을 안 바꾸는 break-word 다', () => {
    expect(computed('.pb-sheet').getPropertyValue('overflow-wrap')).toBe('break-word');
  });

  it('표 선지는 자리가 모자라면 꺾인다 — nowrap 이면 표가 단 밖으로 나간다', () => {
    expect(computed('td.paired').getPropertyValue('white-space')).not.toBe('nowrap');
    expect(computed('td.paired').getPropertyValue('overflow-wrap')).toBe('anywhere');
  });

  it('칸이 아주 많은 표만 칸 여백을 줄인다', () => {
    expect(computed('.wide td').getPropertyValue('padding-left')).toBe('1px');
    expect(computed('table:first-of-type td').getPropertyValue('padding-left')).toBe('5px');
  });

  it('빈칸은 통째로 다음 줄로 넘어간다 — 줄 끝에 걸치면 밑줄이 옆 단으로 뻗는다', () => {
    expect(computed('.pb-blank').getPropertyValue('white-space')).toBe('nowrap');
  });

  it('표 칸과 출처 줄은 제 규칙을 그대로 쓴다', () => {
    expect(computed('td').getPropertyValue('overflow-wrap')).toBe('anywhere');
    expect(computed('.pb-q__source').getPropertyValue('overflow-wrap')).toBe('anywhere');
  });
});

/** 2026-12-02 답지 — '정답' 꼬리표만 초록, 답은 본문색, 번호는 세 자리여도 한 줄 */
describe('답지 — 정답 줄 색과 번호 칸', () => {
  let style: HTMLStyleElement;
  let host: HTMLElement;

  beforeEach(() => {
    style = document.createElement('style');
    style.textContent = readFileSync(join(process.cwd(), 'src/styles/problem-paper.css'), 'utf8');
    document.head.appendChild(style);
    host = document.createElement('div');
    host.innerHTML = `
      <div class="pb-sheet">
        <div class="pb-answer-row pb-answer-row--narrow"><div class="pb-answer-cell">
          <span class="pb-answer-num" id="grid-num">166</span><span class="pb-answer-value pb-answer-value--choice">③</span>
        </div></div>
        <div class="pb-key-exp"><span class="pb-answer-num" id="exp-num">166</span><div class="pb-key-exp__body">
          <div class="pb-key-exp__answer"><span class="pb-key-exp__answer-label">정답</span><span
            class="pb-key-exp__answer-value pb-key-exp__answer-value--choice">③</span></div>
        </div></div>
      </div>`;
    document.body.appendChild(host);
  });

  afterEach(() => {
    style.remove();
    host.remove();
  });

  const computed = (selector: string) => {
    const el = host.querySelector(selector);
    if (!el) throw new Error(`${selector} 가 없다`);
    return getComputedStyle(el);
  };

  it("'정답' 꼬리표만 짙은 민트이고 정답 줄은 본문색·보통 굵기다", () => {
    expect(computed('.pb-key-exp__answer-label').getPropertyValue('color')).toBe('rgb(47, 143, 134)');
    expect(computed('.pb-key-exp__answer').getPropertyValue('color')).toBe('rgb(31, 41, 55)');
    expect(computed('.pb-key-exp__answer').getPropertyValue('font-weight')).not.toBe('700');
  });

  it("선지 기호만 키우고 '정답' 꼬리표는 크기를 따로 안 정한다", () => {
    expect(computed('.pb-key-exp__answer-value--choice').getPropertyValue('font-size')).toBe('12pt');
    expect(computed('.pb-key-exp__answer-label').getPropertyValue('font-size')).toBe('');
  });

  /** 2026-12-04 사용자: "해설 문제들끼리 너무 다닥다닥" · "빠른정답과 해설 사이에 여백" */
  it('문항 해설 끝 조각은 아래 16px, 빠른 정답 뒤 해설 띠는 위 18px 을 둔다', () => {
    expect(computed('.pb-key-exp').getPropertyValue('padding-bottom')).toBe('16px');
    host.insertAdjacentHTML('beforeend', '<div class="pb-sheet"><div class="pb-key-band--after-grid" id="band-gap"></div></div>');
    expect(computed('#band-gap').getPropertyValue('padding-top')).toBe('18px');
  });

  /** 상자로 시작하는 이어지는 조각이 단 맨 위에 오면 말머리가 잘렸다(코덱스 14R) — jsdom 은 배치를 못 해 규칙으로 본다 */
  it('상자로 시작하는 이어지는 조각은 말머리 몫의 윗여백을 둔다', () => {
    const rule = Array.from((style.sheet as CSSStyleSheet).cssRules)
      .filter((r): r is CSSStyleRule => 'selectorText' in r)
      .find((r) => r.selectorText.includes('.pb-key-exp--part:has(') && r.selectorText.includes('blockquote[data-box]'));
    expect(rule?.style.paddingTop).toBe('7px');
  });

  /** O,X·단답형 답지(1단, 수정자 없음)의 번호 칸은 예전처럼 22px 이고 긴 답 옆에서 줄어든다(코덱스 2R) */
  it('수정자 없는 격자의 번호 칸은 예전 폭 그대로 — 꺾이지만 않는다', () => {
    host.insertAdjacentHTML('beforeend', '<div class="pb-sheet"><div class="pb-answer-row"><div class="pb-answer-cell"><span class="pb-answer-num" id="plain-num">9</span></div></div></div>');
    expect(computed('#plain-num').getPropertyValue('width')).toBe('22px');
    expect(computed('#plain-num').getPropertyValue('flex-shrink')).not.toBe('0');
    expect(computed('#plain-num').getPropertyValue('white-space')).toBe('nowrap');
  });

  it('번호는 세 자리여도 줄을 바꾸지 않는다 — 빠른 정답·해설 모두', () => {
    for (const id of ['#grid-num', '#exp-num']) {
      expect(computed(id).getPropertyValue('white-space')).toBe('nowrap');
      expect(computed(id).getPropertyValue('overflow-wrap')).toBe('normal');
      expect(computed(id).getPropertyValue('flex-shrink')).toBe('0');
    }
  });
});
