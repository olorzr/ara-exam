/** 기한을 넘겨 기다리기를 그만뒀다 — 서버가 이미 처리했을 수 있다 */
export class DeadlineError extends Error {
  constructor() {
    super('deadline');
    this.name = 'DeadlineError';
  }
}

/**
 * 요청 하나를 기한까지만 기다린다. 신호만으로는 부족하다 — 세션 조회·응답 읽기가 멈추면 fetch 에 신호가 닿지 않아,
 * 기다림 자체를 끝낸다(paper-identity 와 같은 까닭). 기한이 지나면 요청도 끊는다.
 * @param ms - 기한(밀리초)
 * @param run - 세션 조회부터 본문 읽기까지 한 묶음
 * @returns `run` 의 값. 기한을 넘기면 `DeadlineError` 로 던진다
 */
export async function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new DeadlineError());
      controller.abort();
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
