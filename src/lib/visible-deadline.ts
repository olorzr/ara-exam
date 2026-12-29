import { DeadlineError } from './with-deadline';

const TICK_MS = 1_000;

/**
 * 화면이 **보이는 동안의 시간만** 세는 기한. 뒤에 둔 탭은 브라우저가 그리기를 쉬게 해, 보통 기한이면 멀쩡한 일이 실패가 된다.
 * @param ms - 보이는 채로 기다릴 시간(밀리초, 1초 단위로 센다)
 * @param work - 기다릴 일
 * @returns `work` 의 값. 기한을 넘기면 `DeadlineError` 로 던진다(일 자체는 부른 쪽이 거둔다)
 */
export async function withVisibleDeadline<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setInterval> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    let waited = 0;
    timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      waited += TICK_MS;
      if (waited >= ms) reject(new DeadlineError());
    }, TICK_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearInterval(timer);
  }
}
