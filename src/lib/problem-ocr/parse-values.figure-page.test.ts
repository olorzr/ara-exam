import { describe, expect, it } from 'vitest';
import { codePointLength, figureNeed, figureUnseen, isOverLength, parseFigure, str } from './parse-values';

const box = { column: 1, top: 0.1, bottom: 0.3 };
const pages = new Set([1, 2]);

describe('그림 쪽 — 코덱스 21R', () => {
  it('사진 경로는 안 본 쪽을 적은 그림을 다른 쪽으로 떨어뜨리지 않는다', () => {
    expect(parseFigure({ ...box, page: 3 }, pages, 2)?.page).toBe(2);
    expect(parseFigure({ ...box, page: 3 }, pages, 2, true)).toBeNull();
    expect(parseFigure({ ...box, page: 1 }, pages, 2, true)?.page).toBe(1);
    expect(parseFigure(box, pages, 2, true)?.page).toBe(2);
  });

  it('안 본 쪽은 따로 적고, 기대 그림도 그 쪽으로 센다', () => {
    const raw = { figures: [{ ...box, page: 3 }, { ...box, page: 1 }, { ...box, page: 3 }], has_figure: true };
    // 코덱스 24R: 안 본 쪽은 쪽 번호만 남긴다 — 그런 그림은 자리·앞뒤 글과 상관없이 늘 막는다
    expect(figureUnseen(raw, pages)).toEqual([3]);
    expect(figureUnseen({ figures: [{ page: 4, column: 9 }] }, pages)).toEqual([4]);
    expect(figureNeed(raw, pages, 2)).toEqual([3, 1, 3]);
    expect(figureUnseen({ figures: [box] }, pages)).toEqual([]);
  });
});

describe('글 길이 — 코드 포인트(코덱스 24R)', () => {
  it('확장 평면 글자 하나를 한 자로 세고, 그 단위로 자른다', () => {
    const wide = '\u{20000}';
    expect(codePointLength(wide.repeat(3))).toBe(3);
    expect(str(` ${wide.repeat(3)}가 `, 3)).toBe(wide.repeat(3));
    expect(str(wide.repeat(3), 3)).toBe(wide.repeat(3));
    expect(isOverLength(wide.repeat(3), 3)).toBe(false);
    expect(isOverLength(wide.repeat(4), 3)).toBe(true);
    expect(str(3, 5)).toBe('');
  });
});
