import { authFetch } from '@/lib/auth-fetch';

/** 미니 모의고사 문제지인지 묻는 기한 — 넘기면 '모름'(null) */
export const MINI_MOCK_PAPER_CHECK_TIMEOUT_MS = 8000;

/** 라우트 응답에서 판별값을 꺼낸다 — 모양이 어긋나면 null(모름) */
function miniMockOf(body: unknown): boolean | null {
  if (typeof body !== 'object' || body === null) return null;
  const rec = body as Record<string, unknown>;
  return rec.ok === true && typeof rec.miniMock === 'boolean' ? rec.miniMock : null;
}

/**
 * 이 문제지가 확정한 미니 모의고사 문제지인가 — 문제지 **id** 로 묻는다(`/api/mini-mock/paper/[id]` →
 * sql/138 `exam.is_mini_mock_paper`, service_role 전용 — 브라우저 롤에 열지 않는다, 코덱스 r41).
 *
 * 제목으로 가르면 제목을 고친 문제지는 여는 길에 따라 다르게 인쇄됐다(코덱스 r38).
 * 못 묻거나 기한을 넘기면 null(모름) — `false` 와 가른다: 보통 문제지로 여기면 목록에서 연 미니 모의고사가 브라우저에 기억한
 * 설정으로 인쇄된다(코덱스 r66). 문제지는 열고, 인쇄 화면이 다시 묻거나 그대로 인쇄할지 고르게 한다(`usePaperPrintPrefs`).
 * 기한이 지나면 요청도 끊는다(멈춘 요청이 쌓이지 않게, 코덱스 r40). 기다림 자체는 `Promise.race` 로 끝낸다 —
 * 보내기 전 세션 조회에서 멈추면 신호가 닿을 곳이 없다(facets.ts 와 같은 수법).
 * @param paperId - 문제지 id
 * @returns 미니 모의고사 문제지면 true, 아니면 false, 모르면 null
 */
export async function fetchIsMiniMockPaper(paperId: string): Promise<boolean | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, MINI_MOCK_PAPER_CHECK_TIMEOUT_MS);
  });
  const ask = (async () => {
    try {
      const res = await authFetch(`/api/mini-mock/paper/${encodeURIComponent(paperId)}`, {
        signal: controller.signal,
      });
      if (!res.ok) return null;
      return miniMockOf(await res.json());
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([ask, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
