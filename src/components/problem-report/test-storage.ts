/**
 * 테스트용 메모리 localStorage — 신고 창은 결과를 모르는 저장을 브라우저에 보관하므로(pending-store) 테스트마다 새로 깔아
 * 앞 테스트의 남은 저장이 다음 테스트로 새지 않게 한다(코덱스 58R).
 * @returns 되돌리기
 */
export function installMemoryStorage(): () => void {
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
  const mem = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      get length() { return mem.size; },
      key: (i: number) => [...mem.keys()][i] ?? null,
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
      removeItem: (k: string) => { mem.delete(k); },
      clear: () => { mem.clear(); },
    },
  });
  return () => { if (original) Object.defineProperty(window, 'localStorage', original); };
}
