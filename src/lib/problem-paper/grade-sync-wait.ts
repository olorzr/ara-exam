import { requestGradeSync, type GradeSyncResponse } from '@/lib/grade-sync-client';

/**
 * 문제지 성적 등록을 **기다리는** 세 곳(만들기 저장 · 고치기 저장 · '학원 성적에 등록' 단추)의 기한과, 끝난 등록을
 * 열린 보기 화면에 알리는 신호(코덱스 37·38·39R).
 *
 * 세션 조회·요청·응답 읽기가 멈추면 기다리는 화면이 끝없이 묶인다 — 만들기·고치기는 이미 저장된 문제지로 못 넘어가고,
 * 단추는 그 화면이 살아 있는 동안 '보내는 중' 으로 잠겼다. 그래서 `GRADE_SYNC_WAIT_MS` 를 넘기면 '확인 못 함' 으로 돌아간다.
 * 요청 자체는 끊지 않는다(keepalive 면 화면을 떠나도 간다) — 끝나면 `notifyPaperSyncSettled` 로 그 문제지를 연 보기 화면이
 * 반영 대기를 다시 묻는다(코덱스 38R — 늦게 성공해도 창을 오가기 전까지 '반영 대기' 로 막혀 있었다. 39R — 기한 안에 끝나도
 * 울린다: 보내던 화면을 떠났다 다시 연 화면은 보내기 전 값을 읽었을 수 있다).
 */

/** 등록을 기다리는 최대 시간 */
export const GRADE_SYNC_WAIT_MS = 15_000;
/** 기한을 넘겼다 */
export const GRADE_SYNC_TIMED_OUT = Symbol('grade-sync-timed-out');

type SyncReply = GradeSyncResponse | undefined | null;

const listeners = new Set<(paperId: string) => void>();

/**
 * 그 문제지의 등록이 끝났다고 알린다 — 그 문제지를 연 보기 화면이 반영 대기를 다시 묻는다.
 * @param paperId - 문제지 id
 */
export function notifyPaperSyncSettled(paperId: string): void {
  for (const listener of [...listeners]) listener(paperId);
}

/**
 * 늦게 끝난 등록 신호를 듣는다.
 * @param listener - 끝난 문제지 id 를 받는 함수
 * @returns 듣기를 그만두는 함수
 */
export function onPaperSyncSettled(listener: (paperId: string) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * 문제지 성적 등록을 기한 안에서 기다린다. 요청이 끝나면(기한 안이든 뒤든, 성공·실패 모두) `notifyPaperSyncSettled` 를 울린다.
 * @param body - 발신 라우트 본문(`paperId` 필수, `revision` 선택)
 * @param options - `keepalive` — 화면을 떠나도 요청이 살게
 * @returns 응답(`requestGradeSync` 와 같다) 또는 `GRADE_SYNC_TIMED_OUT`
 */
export async function requestPaperSyncWithin(
  body: { paperId: string } & Record<string, string>,
  options: { keepalive?: boolean } = {},
): Promise<SyncReply | typeof GRADE_SYNC_TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const request = requestGradeSync('/api/sync-paper-to-grades', body, options);
  // 끝나면(기한 안이든 뒤든, 성공·실패 모두) 그 문제지를 연 보기 화면이 다시 묻는다 — 보내던 화면을 떠났다 같은 문제지를 다시
  // 열었으면 새 화면은 보내기 전 '반영 대기' 를 읽었을 수 있다(코덱스 39R). requestGradeSync 는 던지지 않는다(실패는 undefined)
  void request.then(() => notifyPaperSyncSettled(body.paperId));
  const timeout = new Promise<typeof GRADE_SYNC_TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(GRADE_SYNC_TIMED_OUT), GRADE_SYNC_WAIT_MS);
  });
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
