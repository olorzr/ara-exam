'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { authFetch } from '@/lib/auth-fetch';
import { MINI_MOCK_MESSAGES, MINI_MOCK_UNCONFIRMED_MESSAGE } from '@/lib/mini-mock/errors';
import { parseMiniMockPreview, parseMiniMockSummary, type MiniMockPreview, type MiniMockSetSummary } from '@/lib/mini-mock/preview';
import { isMiniMockActionData, type MiniMockAction } from '@/lib/mini-mock/request';
import { withDeadline } from '@/lib/with-deadline';

/** 요청 하나를 기다리는 기한 — DB 문장 시한(8초)보다 넉넉히 길어, 넘기면 응답이 유실된 것이다(코덱스 r96) */
export const MINI_MOCK_REQUEST_TIMEOUT_MS = 20_000;

/** 동작 결과 — 실패면 보일 문구 */
export type MiniMockActionResult = { ok: true; data: unknown } | { ok: false; message: string };

/**
 * 미니 모의고사 라우트에 동작 하나를 보낸다.
 * @param action - 뽑기·바꿔 뽑기·확인
 * @returns 결과 — 실패면 라우트가 만든 문구(없으면 공용 문구). 기한 안에 답이 없거나, 응답이 끊기거나, 라우트의 응답
 *   모양(`ok` · 동작마다의 `data`)이 아니면 서버가 이미 커밋했을 수 있어 '결과 모름' 으로 알린다(코덱스 r97)
 */
export async function postMiniMockAction(action: MiniMockAction): Promise<MiniMockActionResult> {
  try {
    const { res, body } = await withDeadline(MINI_MOCK_REQUEST_TIMEOUT_MS, async (signal) => {
      const reply = await authFetch('/api/mini-mock', { method: 'POST', body: JSON.stringify(action), signal });
      // 401 은 처리하기 전의 거절이라 본문을 못 읽어도 로그인 안내다
      return { res: reply, body: reply.status === 401 ? null : (await reply.json()) as unknown };
    });
    const parsed = (body && typeof body === 'object' ? body : {}) as { ok?: unknown; data?: unknown; message?: unknown };
    if (res.ok && parsed.ok === true && isMiniMockActionData(action, parsed.data)) return { ok: true, data: parsed.data };
    if (res.status === 401) return { ok: false, message: '로그인이 만료됐어요. 새로고침해 주세요.' };
    if (parsed.ok !== false) return { ok: false, message: MINI_MOCK_UNCONFIRMED_MESSAGE };
    return { ok: false, message: typeof parsed.message === 'string' ? parsed.message : MINI_MOCK_MESSAGES.failed };
  } catch {
    return { ok: false, message: MINI_MOCK_UNCONFIRMED_MESSAGE };
  }
}

/** 목록 상태 */
export interface MiniMockSetsState {
  sets: MiniMockSetSummary[];
  loading: boolean;
  failed: boolean;
  /** 목록을 한 번이라도 읽었는가 — 그 전에는 다음 회차 제안이 '1회' 로 잘못 나온다(코덱스 26R) */
  loaded: boolean;
  reload: () => Promise<void>;
}

/**
 * 회차 목록. 겹친 읽기는 마지막으로 시작한 것만 반영한다(늦게 온 옛 목록이 새 목록을 덮지 않게).
 * @returns 목록·불러오는 중·실패·다시 읽기
 */
export function useMiniMockSets(): MiniMockSetsState {
  const [sets, setSets] = useState<MiniMockSetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const genRef = useRef(0);

  const reload = useCallback(async () => {
    const gen = ++genRef.current;
    setLoading(true);
    try {
      const { res, body } = await withDeadline(MINI_MOCK_REQUEST_TIMEOUT_MS, async (signal) => {
        const reply = await authFetch('/api/mini-mock', { signal });
        return { res: reply, body: (await reply.json().catch(() => null)) as { ok?: unknown; sets?: unknown } | null };
      });
      if (!res.ok || body?.ok !== true || !Array.isArray(body.sets)) throw new Error('list');
      // 라우트가 이미 camelCase 로 바꿔 보낸다 — 다시 읽기만 한다
      const next = body.sets.map(parseMiniMockSummary).filter((s): s is MiniMockSetSummary => s !== null);
      if (gen !== genRef.current) return;
      setSets(next);
      setFailed(false);
      setLoaded(true);
    } catch {
      if (gen === genRef.current) setFailed(true);
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  return { sets, loading, failed, loaded, reload };
}

/** 한 회차 상태 */
export interface MiniMockSetState {
  preview: MiniMockPreview | null;
  loading: boolean;
  failed: boolean;
  reload: () => Promise<void>;
  /** 다시 읽되 실패하면 보던 미리보기를 남긴다 — 그림 [다시 시도]에 곁들인 읽기가 잠깐 실패해 미리보기를 지우지 않게 */
  reloadKeeping: () => void;
}

/**
 * 한 회차 미리보기. id 가 바뀌면 새로 읽고, 늦게 온 옛 응답은 버린다.
 * @param setId - 회차 id (없으면 비운다)
 * @returns 미리보기·불러오는 중·실패·다시 읽기
 */
export function useMiniMockSet(setId: string | null): MiniMockSetState {
  const [preview, setPreview] = useState<MiniMockPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  /** 읽기 차례와, 실패해도 보던 미리보기를 남길지 */
  const [request, setRequest] = useState({ n: 0, keep: false });
  // 회차를 옮기면 '남기기' 를 거둔다 — 다른 회차에 갔다 돌아온 뒤의 보통 읽기는 실패하면 감춘다(코덱스 r112)
  const [selected, setSelected] = useState(setId);
  if (selected !== setId) {
    setSelected(setId);
    setRequest(({ n }) => ({ n: n + 1, keep: false }));
  }

  useEffect(() => {
    if (!setId) { setPreview(null); setFailed(false); return; }
    let alive = true;
    setLoading(true);
    const fail = () => {
      setPreview((prev) => (request.keep && prev?.id === setId ? prev : null));
      setFailed(true);
    };
    (async () => {
      try {
        const { res, body } = await withDeadline(MINI_MOCK_REQUEST_TIMEOUT_MS, async (signal) => {
          const reply = await authFetch(`/api/mini-mock/${setId}`, { signal });
          return { res: reply, body: (await reply.json().catch(() => null)) as { ok?: unknown; preview?: unknown } | null };
        });
        const parsed = res.ok && body?.ok === true ? parseMiniMockPreview(body.preview) : null;
        if (!alive) return;
        // 다른 회차의 응답이면 못 읽은 것이다 — 페이지가 버리기만 하면 불러오는 중으로 남는다(코덱스 r103)
        const matching = parsed?.id === setId ? parsed : null;
        if (matching === null) { fail(); return; }
        setPreview(matching);
        setFailed(false);
      } catch {
        if (alive) fail();
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [setId, request]);

  const reload = useCallback(async () => { setRequest(({ n }) => ({ n: n + 1, keep: false })); }, []);
  const reloadKeeping = useCallback(() => { setRequest(({ n }) => ({ n: n + 1, keep: true })); }, []);
  return { preview, loading, failed, reload, reloadKeeping };
}

/**
 * 창으로 돌아올 때(포커스·탭이 다시 보임) 다시 읽는다 — 다른 선생님이 바꿔 뽑거나 확정했거나 아침 브리핑이
 * 자동 확정한 것을 열어 둔 화면이 옛 판으로 들고 있지 않게(코덱스 15R).
 * @param reload - 다시 읽기(목록·미리보기)
 */
export function useReloadOnReturn(reload: () => void): void {
  const reloadRef = useRef(reload);
  useEffect(() => { reloadRef.current = reload; }, [reload]);
  useEffect(() => {
    const onFocus = () => reloadRef.current();
    const onVisible = () => { if (document.visibilityState === 'visible') reloadRef.current(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
}
