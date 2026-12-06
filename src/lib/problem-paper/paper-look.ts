/**
 * 문제지 보기 화면에서 고르는 시험지 디자인 (순수 값·함수).
 *
 * 원장 결정(2026-12-05): 디자인은 **바꾸는 것이 아니라 고르는 것**이고, 만들 때가 아니라 **보기 화면에서** 고른다.
 * `기본`(지금 디자인) / `수능형` / `내신형`. 문제지 저장 설정이 아니라 그 컴퓨터에 기억하는 보기 방법이다
 * (`print-layout-pref.ts`).
 *
 * 그리는 코드는 `look?: PaperLook` 하나만 받는다 — **안 넘기면 DOM 이 글자 그대로 예전과 같다**
 * (기본 디자인·책 내지·기출 공유 사이트 사본이 불변). 새 모양은 전부 `.pb-look` 범위의 CSS 다(styles/paper-look*.css).
 */

/** 새 모양 — 수능형(`exam`) · 내신형(`school`). 기본 디자인은 look 이 없다 */
export type PaperLook = 'exam' | 'school';

/** 보기 화면에서 고르는 값 */
export type PaperDesign = 'classic' | PaperLook;

/** 처음 값 — 지금 디자인 그대로 */
export const DEFAULT_PAPER_DESIGN: PaperDesign = 'classic';

/** 단추 차례 */
export const PAPER_DESIGNS: readonly PaperDesign[] = ['classic', 'exam', 'school'];

/** 단추 이름 */
export const PAPER_DESIGN_LABELS: Record<PaperDesign, string> = {
  classic: '기본',
  exam: '수능형',
  school: '내신형',
};

/**
 * 디자인 값인가.
 * @param value - 검사할 값
 * @returns 알려진 값이면 true
 */
export function isPaperDesign(value: string): value is PaperDesign {
  return (PAPER_DESIGNS as readonly string[]).includes(value);
}

/**
 * 고른 디자인의 새 모양 — 기본 디자인이면 없다(그리는 쪽이 예전 길로 간다).
 * @param design - 고른 디자인
 * @returns `exam`·`school` 또는 undefined
 */
export function lookOf(design: PaperDesign | undefined): PaperLook | undefined {
  return design === 'exam' || design === 'school' ? design : undefined;
}

/**
 * 낱장·측정 컨테이너에 붙일 범위 클래스.
 * @param look - 새 모양 (없으면 빈 글자)
 * @param fallback - 디자인 글꼴을 시간 안에 못 받아 대체 글꼴로 그리는가(`useLookFonts` 의 `fallback`)
 * @returns `pb-look pb-look--exam` 꼴
 */
export function lookClassName(look: PaperLook | undefined, fallback = false): string {
  if (!look) return '';
  return fallback ? `pb-look pb-look--${look} pb-look--fallback` : `pb-look pb-look--${look}`;
}

/**
 * 디자인마다 다른 문항 수치 — **CSS 변수와 같은 값**이다(paper-look-exam.css · paper-look-school.css).
 * 선지를 한 줄·세 칸으로 놓을 수 있는지 어림할 때 쓴다(`choice-layout.ts`). 값을 바꾸면 CSS 도 함께 고칠 것
 * (styles/paper-look.test.ts 가 CSS 글자와 대조한다).
 */
export interface LookMetrics {
  /** 선지 글자 크기(px) */
  choiceFontPx: number;
  /** 번호 칸 폭(px) — 한 자리 · 두 자리 · 세 자리 번호 */
  numWidthPx: readonly [number, number, number];
  /** 번호 칸과 발문 사이(px) */
  numGapPx: number;
  /** 선지 기호 칸 폭(px, 기호 + 글자 사이 틈까지) */
  glyphCellPx: number;
  /** 세 칸 배치를 쓰는가(수능형만 — 내신 시안은 한 줄 아니면 세로다) */
  allowsGrid: boolean;
}

/** 디자인별 수치 */
export const LOOK_METRICS: Record<PaperLook, LookMetrics> = {
  exam: { choiceFontPx: 14, numWidthPx: [18, 25, 34], numGapPx: 6, glyphCellPx: 22, allowsGrid: true },
  school: { choiceFontPx: 13.5, numWidthPx: [15, 22, 30], numGapPx: 5, glyphCellPx: 21, allowsGrid: false },
};

/** 세 자리 번호부터는 같은 폭 */
const MAX_DIGIT_CLASS = 3;

/**
 * 번호의 자릿수 갈래(1·2·3) — 들여쓰기가 번호 칸 폭을 따라간다.
 * @param number - 문항 번호
 * @returns 1(한 자리) · 2(두 자리) · 3(세 자리 이상)
 */
export function lookDigits(number: number): 1 | 2 | 3 {
  const digits = String(Math.max(0, Math.trunc(number))).length;
  return Math.min(MAX_DIGIT_CLASS, Math.max(1, digits)) as 1 | 2 | 3;
}

/**
 * 문항 뿌리에 붙일 자릿수 클래스 — 두 자리부터만 붙는다(한 자리는 기본값).
 * @param number - 문항 번호
 * @returns `pb-q--d2`·`pb-q--d3` 또는 빈 글자
 */
export function lookDigitClass(number: number): string {
  const digits = lookDigits(number);
  return digits === 1 ? '' : `pb-q--d${digits}`;
}

/**
 * 선지·해설이 들여 쓰이는 폭(px) = 번호 칸 + 틈.
 * @param look - 새 모양
 * @param number - 문항 번호
 * @returns 들여쓰기 폭
 */
export function lookIndentPx(look: PaperLook, number: number): number {
  const metrics = LOOK_METRICS[look];
  return metrics.numWidthPx[lookDigits(number) - 1] + metrics.numGapPx;
}

/** 기본 디자인의 번호 자릿수 — `01` */
const CLASSIC_NUMBER_DIGITS = 2;

/**
 * 문항 번호 표기 — 기본 디자인은 `01`, 새 디자인은 `1.` (글 문항과 그림 문항이 같은 표기를 쓴다).
 * @param number - 문항 번호
 * @param look - 새 모양 (없으면 기본 디자인)
 * @returns 찍을 글자
 */
export function questionNumberText(number: number, look?: PaperLook): string {
  return look ? `${number}.` : String(number).padStart(CLASSIC_NUMBER_DIGITS, '0');
}

/** 채운 선지 기호 — 교사용 정답 표시(색만으로 알리지 않는다: 채운 기호 + '정답' 글자) */
const FILLED_CHOICE_GLYPHS = ['❶', '❷', '❸', '❹', '❺'] as const;

/**
 * 정답 선지의 채운 기호. 다섯을 넘으면 `(n)` — `choiceGlyph` 와 같은 규칙.
 * @param index - 0부터 센 선지 자리
 * @returns `❸` 꼴
 */
export function filledChoiceGlyph(index: number): string {
  return FILLED_CHOICE_GLYPHS[index] ?? `(${index + 1})`;
}

/** 빈 선지 기호 — 채운 기호와 같은 차례 */
const OUTLINE_CHOICE_GLYPHS = ['①', '②', '③', '④', '⑤'] as const;

/**
 * 글 속의 선지 기호(①~⑤)를 채운 기호(❶~❺)로 — 교사용 정답 줄('정답 ❸')이 선지의 채운 기호와 같은 모양이게.
 * 다른 글자는 그대로다(`①, ③` → `❶, ❸`).
 * @param text - 정답 표기
 * @returns 기호만 바꾼 글
 */
export function fillChoiceGlyphs(text: string): string {
  return [...text]
    .map((char) => {
      const index = (OUTLINE_CHOICE_GLYPHS as readonly string[]).indexOf(char);
      return index < 0 ? char : FILLED_CHOICE_GLYPHS[index];
    })
    .join('');
}

/** jsdelivr 의 @fontsource 주소 머리 — CSP(style-src·font-src)가 이미 허용한다(globals.css 의 글꼴과 같은 곳) */
const FONT_CDN = 'https://cdn.jsdelivr.net/npm/@fontsource';

/** 한 글꼴의 굵기별 CSS 주소 */
function fontSheets(pkg: string, weights: readonly number[]): string[] {
  return weights.map((weight) => `${FONT_CDN}/${pkg}/${weight}.css`);
}

/**
 * 디자인 글꼴의 스타일시트 주소 — **그 디자인을 골랐을 때만** 붙인다(`useLookFonts`).
 * 전부 합치면 CSS 만 700KB 라 globals.css 에 넣으면 모든 화면이 느려진다. 버전은 못박는다(있는지 확인함, 2026-12-05).
 */
export const LOOK_FONT_STYLESHEETS: Record<PaperLook, readonly string[]> = {
  exam: [
    ...fontSheets('nanum-myeongjo@5.3.0', [400, 700, 800]),
    ...fontSheets('noto-sans-kr@5.3.1', [400, 500, 700, 900]),
    // 나눔명조에 없는 원문자·한자는 본명조가 맡는다 — 400·900 은 globals.css(표지 글꼴)가 이미 받는다.
    // ⚠️ 본명조 700 을 여기서 붙이지 말 것(코덱스 1R) — 전역 'Noto Serif KR' 에 굵기가 하나 늘어, 이 디자인을 한 번
    //    고른 뒤로는 다른 화면(작품 전문 원문·책등)의 굵은 명조가 900 대신 700 으로 찍힌다(이름을 따로 등록할 길이 없다 —
    //    CSP connect-src 가 jsdelivr 를 안 연다). 그래서 굵은 발문 속 원문자·한자는 900 으로 찍힌다(폭은 같다, 받아들임)
  ],
  school: fontSheets('nanum-gothic@5.3.0', [400, 700, 800]),
};

/**
 * 대체 글꼴 문서(`pb-look--fallback`)가 쓰는 웹 글꼴 — 옛한글 블록과 옛 글자 안전망뿐이다(globals.css, 같은 출처).
 * 나머지는 기기 글꼴이라 그 문서의 쪼개기·인쇄는 이 글꼴만 기다린다(코덱스 11R)
 */
const FALLBACK_WEB_FAMILIES = new Set([
  'Nanum Barun Gothic YetHangul', 'Nanum Barun Gothic YetHangul Text', 'Nanum Myeongjo YetHangul',
]);

/**
 * 대체 글꼴 문서가 기다릴 글꼴인가 — `usePaperSplit` 의 `fontFilter`·`useLookFonts` 가 쓴다(모듈 함수라 참조가 안정적이다)
 * @param face - 목록의 글꼴
 * @returns 옛한글 글꼴이면 true
 */
export function isLookFallbackFace(face: FontFace): boolean {
  return FALLBACK_WEB_FAMILIES.has(unquotedFamily(face));
}

/** 디자인 스타일시트(`LOOK_FONT_STYLESHEETS`)가 등록하는 글꼴 이름 — 본명조는 전역(globals.css) 글꼴이라 뺀다 */
const LOOK_WEB_FAMILIES: Record<PaperLook, ReadonlySet<string>> = {
  exam: new Set(['Nanum Myeongjo', 'Noto Sans KR']),
  school: new Set(['Nanum Gothic']),
};

/**
 * 그 디자인의 글꼴인가 — 조각 하나라도 못 받으면 디자인째 대체 글꼴로 바꾼다(`useLookFonts`, 코덱스 16·17R). 디자인마다
 * 가른다: 바꾸는 순간에는 앞 디자인의 시트가 아직 켜져 그 실패가 목록에 남아 있다. 함수는 디자인마다 하나(참조가 안정적이다)
 */
export const isLookDesignFace: Record<PaperLook, (face: FontFace) => boolean> = {
  exam: (face) => LOOK_WEB_FAMILIES.exam.has(unquotedFamily(face)),
  school: (face) => LOOK_WEB_FAMILIES.school.has(unquotedFamily(face)),
};

/** 따옴표를 뗀 글꼴 이름 — 브라우저마다 `family` 에 따옴표를 붙이기도 한다 */
function unquotedFamily(face: FontFace): string {
  return face.family.replace(/^["']|["']$/g, '');
}
