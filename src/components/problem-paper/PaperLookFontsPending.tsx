/**
 * 고른 디자인(수능형·내신형)의 글꼴 스타일시트를 받는 동안 문서 자리에 그리는 안내 — **인쇄물에도 찍힌다**.
 *
 * 스타일시트가 붙기 전에 문서를 그리면 쪼개기가 대체 글꼴로 잘라 되돌리지 못한다(`useLookFonts`, 코덱스 1R). 그래서 그동안은
 * 문서 대신 이 안내만 그린다. 인쇄 단추는 잠기지만 Cmd/Ctrl+P 는 단추를 건너뛰므로 빈 종이 대신 이 말이 나와야 한다.
 * 받는 데 시간 상한(8초)을 넘기면 대체 글꼴로라도 문서를 그린다(fail-open).
 * @returns 안내 한 줄
 */
export default function PaperLookFontsPending() {
  return (
    <div role="status" className="flex items-center gap-2 rounded-md border border-gray-200 bg-white p-3 text-sm text-gray-700">
      <span className="h-4 w-4 flex-none animate-spin rounded-full border-b-2 border-primary" aria-hidden="true" />
      <p className="min-w-0 flex-1">고른 디자인의 글꼴을 받는 중이에요. 잠시 뒤에 문제지가 그려지면 인쇄해 주세요.</p>
    </div>
  );
}
