// 신호 둘 중 하나가 끊기면 끊기는 신호 — 브라우저용.
// AbortSignal.any 는 크롬 116·사파리 17.4 부터다. 서버 AI 로 옮기며 예전엔 못 쓰던 사파리 16 아이패드도
// AI 를 쓰게 됐으므로, 없으면 컨트롤러 하나로 직접 잇는다(없는 함수를 부르면 AiError 가 아닌 TypeError 가 난다).

type AnyFn = (signals: AbortSignal[]) => AbortSignal;

/**
 * 둘 중 먼저 끊기는 쪽을 따르는 신호.
 * @param a - 첫 신호
 * @param b - 둘째 신호
 * @param anyImpl - 테스트용 대역(기본: 브라우저의 AbortSignal.any, 없으면 직접 잇기)
 * @returns 합친 신호
 */
export function eitherSignal(
  a: AbortSignal,
  b: AbortSignal,
  anyImpl: AnyFn | null = (AbortSignal as { any?: AnyFn }).any?.bind(AbortSignal) ?? null,
): AbortSignal {
  if (anyImpl) return anyImpl([a, b]);
  const controller = new AbortController();
  const first = [a, b].find((s) => s.aborted);
  if (first) {
    controller.abort(first.reason);
    return controller.signal;
  }
  const stop = (source: AbortSignal) => () => {
    a.removeEventListener('abort', onA);
    b.removeEventListener('abort', onB);
    controller.abort(source.reason);
  };
  const onA = stop(a);
  const onB = stop(b);
  a.addEventListener('abort', onA, { once: true });
  b.addEventListener('abort', onB, { once: true });
  return controller.signal;
}
