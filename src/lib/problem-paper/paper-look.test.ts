import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAPER_DESIGN, LOOK_FONT_STYLESHEETS, LOOK_METRICS, PAPER_DESIGNS, PAPER_DESIGN_LABELS,
  fillChoiceGlyphs, filledChoiceGlyph, isPaperDesign, lookClassName, lookDigitClass, lookDigits, lookIndentPx, lookOf,
  isLookDesignFace, isLookFallbackFace, questionNumberText,
  type PaperLook,
} from './paper-look';

describe('paper-look', () => {
  it('처음 값은 기본 디자인이고 단추는 기본·수능형·내신형 차례다', () => {
    expect(DEFAULT_PAPER_DESIGN).toBe('classic');
    expect(PAPER_DESIGNS.map((d) => PAPER_DESIGN_LABELS[d])).toEqual(['기본', '수능형', '내신형']);
  });

  it('아는 값만 디자인으로 받는다', () => {
    expect(isPaperDesign('exam')).toBe(true);
    expect(isPaperDesign('school')).toBe(true);
    expect(isPaperDesign('classic')).toBe(true);
    expect(isPaperDesign('suneung')).toBe(false);
    expect(isPaperDesign('')).toBe(false);
  });

  it('기본 디자인은 look 이 없다 — 그리는 쪽이 예전 길로 간다', () => {
    expect(lookOf('classic')).toBeUndefined();
    expect(lookOf(undefined)).toBeUndefined();
    expect(lookOf('exam')).toBe('exam');
    expect(lookOf('school')).toBe('school');
    expect(lookClassName(undefined)).toBe('');
    expect(lookClassName('exam')).toBe('pb-look pb-look--exam');
    expect(lookClassName('school')).toBe('pb-look pb-look--school');
    expect(lookClassName('exam', true)).toBe('pb-look pb-look--exam pb-look--fallback');
    expect(lookClassName(undefined, true)).toBe('');
  });

  it('자릿수 갈래는 세 자리에서 멈춘다', () => {
    expect([1, 9, 10, 99, 100, 1234].map(lookDigits)).toEqual([1, 1, 2, 2, 3, 3]);
    expect(lookDigitClass(7)).toBe('');
    expect(lookDigitClass(12)).toBe('pb-q--d2');
    expect(lookDigitClass(166)).toBe('pb-q--d3');
  });

  it('들여쓰기는 번호 칸 + 틈 — 시안의 한 자리 값(수능형 24px · 내신형 20px)과 같다', () => {
    expect(lookIndentPx('exam', 1)).toBe(24);
    expect(lookIndentPx('school', 1)).toBe(20);
    expect(lookIndentPx('exam', 10)).toBeGreaterThan(lookIndentPx('exam', 9));
    expect(lookIndentPx('school', 100)).toBeGreaterThan(lookIndentPx('school', 99));
  });

  it('세 칸 배치는 수능형만 쓴다', () => {
    expect(LOOK_METRICS.exam.allowsGrid).toBe(true);
    expect(LOOK_METRICS.school.allowsGrid).toBe(false);
  });

  it('번호 표기 — 기본 디자인은 두 자리 01, 새 디자인은 1.', () => {
    expect(questionNumberText(3)).toBe('03');
    expect(questionNumberText(12)).toBe('12');
    expect(questionNumberText(120)).toBe('120');
    expect(questionNumberText(3, 'exam')).toBe('3.');
    expect(questionNumberText(120, 'school')).toBe('120.');
  });

  it('채운 기호는 다섯까지, 그 뒤는 (n)', () => {
    expect([0, 2, 4].map(filledChoiceGlyph)).toEqual(['❶', '❸', '❺']);
    expect(filledChoiceGlyph(5)).toBe('(6)');
  });

  it('정답 표기의 선지 기호만 채운다 — 다른 글자는 그대로', () => {
    expect(fillChoiceGlyphs('③')).toBe('❸');
    expect(fillChoiceGlyphs('①, ⑤')).toBe('❶, ❺');
    expect(fillChoiceGlyphs('① 또는 ②')).toBe('❶ 또는 ❷');
    expect(fillChoiceGlyphs('미입력')).toBe('미입력');
    expect(fillChoiceGlyphs('(6)')).toBe('(6)');
  });

  it('글꼴 주소는 버전을 못박은 jsdelivr @fontsource 다 — CSP 가 허용하는 곳', () => {
    const all = [...LOOK_FONT_STYLESHEETS.exam, ...LOOK_FONT_STYLESHEETS.school];
    expect(all).toHaveLength(10);
    for (const href of all) {
      expect(href).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/npm\/@fontsource\/[a-z-]+@\d+\.\d+\.\d+\/\d{3}\.css$/);
    }
    expect(LOOK_FONT_STYLESHEETS.school.every((href) => href.includes('nanum-gothic@'))).toBe(true);
  });

  it('수능형은 본명조 굵기를 따로 받지 않는다 — 전역 글꼴 이름이라 다른 화면까지 바뀐다', () => {
    // 전역 본명조에 굵기를 더하지 않는다 — 다른 화면의 굵은 명조가 바뀐다(코덱스 1R)
    expect(LOOK_FONT_STYLESHEETS.exam.some((href) => href.includes('noto-serif-kr'))).toBe(false);
  });
});

describe('isLookFallbackFace — 대체 글꼴 문서가 기다릴 글꼴', () => {
  const face = (family: string) => ({ family }) as FontFace;
  it('옛한글 글꼴 셋만 — 따옴표가 붙어 와도(크롬은 띄어쓴 이름을 따옴표로 준다) 같다', () => {
    expect(isLookFallbackFace(face('"Nanum Barun Gothic YetHangul"'))).toBe(true);
    expect(isLookFallbackFace(face('Nanum Barun Gothic YetHangul Text'))).toBe(true);
    expect(isLookFallbackFace(face("'Nanum Myeongjo YetHangul'"))).toBe(true);
    expect(isLookFallbackFace(face('"Pretendard Variable"'))).toBe(false);
    expect(isLookFallbackFace(face('"Nanum Myeongjo"'))).toBe(false);
    expect(isLookFallbackFace(face('"Noto Serif KR"'))).toBe(false);
  });
});

const LOOKS = Object.keys(LOOK_FONT_STYLESHEETS) as PaperLook[];

describe('isLookDesignFace — 못 받으면 디자인째 대체 글꼴로 바꿀 글꼴(코덱스 16·17R)', () => {
  const face = (family: string) => ({ family }) as FontFace;
  /** @fontsource 주소의 꾸러미 이름 → 그 CSS 가 등록하는 글꼴 이름(nanum-myeongjo → Nanum Myeongjo, noto-sans-kr → Noto Sans KR) */
  const familyOfSheet = (href: string) => (/@fontsource\/([a-z-]+)@/.exec(href)?.[1] ?? '')
    .split('-').map((word) => (word === 'kr' ? 'KR' : word[0].toUpperCase() + word.slice(1))).join(' ');

  it('디자인마다 제 스타일시트가 등록하는 글꼴만 — 따옴표가 붙어 와도 같다', () => {
    LOOKS.forEach((look) => {
      const own = new Set(LOOK_FONT_STYLESHEETS[look].map(familyOfSheet));
      own.forEach((family) => expect(isLookDesignFace[look](face(`"${family}"`))).toBe(true));
      LOOKS.filter((other) => other !== look).forEach((other) => {
        LOOK_FONT_STYLESHEETS[other].map(familyOfSheet).forEach((family) => {
          expect(isLookDesignFace[look](face(family))).toBe(false);
        });
      });
    });
  });

  it('화면 글꼴·전역 본명조·옛한글 글꼴은 아니다', () => {
    ['"Pretendard Variable"', '"Noto Serif KR"', '"Nanum Myeongjo YetHangul"'].forEach((family) => {
      LOOKS.forEach((look) => expect(isLookDesignFace[look](face(family))).toBe(false));
    });
  });
});
