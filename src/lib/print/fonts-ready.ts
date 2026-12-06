/** 기다릴 글꼴을 고르는 함수 — 참이면 그 글꼴을 기다린다 */
export type FontFaceFilter = (face: FontFace) => boolean;

/**
 * 지금 받는 중인 웹폰트들.
 *
 * 전체 상태(`document.fonts.status`)만 보지 않고 목록의 글꼴 하나하나를 본다 — 크롬은 응답이 멈춘 글꼴의 스타일시트를
 * 꺼도(`link.disabled`) 그 글꼴이 목록에서 빠진 뒤에도 전체 상태를 'loading' 으로 남긴다. 전체 상태만 보면 쓰지 않는
 * 디자인 글꼴(수능형·내신형, `useLookFonts`)이 기본 디자인·책 내지의 쪼개기를 영영 막는다.
 * @returns 받는 중인 글꼴(없으면 빈 배열). 받는 중인데 목록을 훑을 수 없는 환경이면 null
 */
export function loadingFontFaces(): FontFace[] | null {
  if (typeof document === 'undefined') return [];
  const fonts: FontFaceSet | undefined = document.fonts;
  if (!fonts || fonts.status !== 'loading') return [];
  if (typeof fonts.forEach !== 'function') return null;
  const loading: FontFace[] = [];
  fonts.forEach((face) => {
    if (face.status === 'loading') loading.push(face);
  });
  return loading;
}

/**
 * 웹폰트 로딩이 끝났는가 (지원하지 않는 환경이면 끝난 것으로 본다).
 *
 * 글꼴이 늦게 오면 글자 폭과 줄 수가 달라져, 폴백 글꼴로 재서 쪼갠 조각은 다시 쪼개야 한다.
 * 개념지 표(`useConceptSheetBlocks`)와 문제지 쪼개기(`usePaperSplit`)가 같은 판정을 쓴다.
 * @param wanted - 이 글꼴들만 본다(없으면 전부) — 웹 글꼴을 거의 안 쓰는 문서가 제가 쓰는 글꼴만 기다릴 때
 * @returns 끝났으면 true
 */
export function areFontsReady(wanted?: FontFaceFilter): boolean {
  const loading = loadingFontFaces();
  return loading !== null && !loading.some((face) => !wanted || wanted(face));
}
