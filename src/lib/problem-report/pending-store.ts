import type { ReportInput } from './queries';

/**
 * 결과를 모르는 신고 저장의 브라우저 보관(localStorage) — 로그인이 풀려 창이 닫혀도 같은 계정이 같은 대상을 다시 열면 되살린다(코덱스 51R).
 * **요청 번호마다 한 칸**이다 — 두 탭이 같은 대상을 열어 각자 끊기면 서로 덮지 않고, 확정된 것만 지운다(53R).
 * 24시간 지난 칸은 읽지 않고, 훅이 열릴 때마다 지운다(신고 내용이 브라우저에 오래 남지 않게, 53R). 저장소를 못 쓰면 조용히 넘어간다.
 */

/** 보관 기한 — 그보다 오래되면 버린다(원장 알림·목록으로 이미 확인했을 일) */
export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
const PREFIX = 'ara-report-pending:';

/** 남은 저장 하나 — 보낸 내용 · 보낸 계정 · 무엇을 보냈는지 보여 줄 글(문제지 번호 등, 52R) */
export interface PendingEntry {
  input: ReportInput;
  userId: string | null;
  label?: string;
}

interface StoredEntry extends PendingEntry { at: number }

/** 칸 이름 — 계정·대상(scope) + 요청 번호 */
function keyOf(scope: string, requestId: string): string {
  return `${PREFIX}${scope}:${requestId}`;
}

/** 읽은 칸이 쓸 만한가(모양 · 기한) */
function parse(raw: string | null): StoredEntry | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoredEntry>;
    const ok = v && typeof v.at === 'number' && Date.now() - v.at < PENDING_TTL_MS
      && typeof v.input?.category === 'string' && typeof v.input?.requestId === 'string';
    return ok ? (v as StoredEntry) : null;
  } catch {
    return null;
  }
}

/** 이 저장소의 칸 이름들(못 읽으면 빈 목록) */
function ownKeys(): string[] {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    return keys;
  } catch {
    return [];
  }
}

/**
 * 이 계정·대상의 남은 저장 — 여럿이면 가장 오래된 것부터(먼저 끊긴 것을 먼저 확정한다).
 * @param scope - `계정:대상`
 * @returns 남은 저장(없으면 null)
 */
export function loadPending(scope: string): PendingEntry | null {
  const found = ownKeys()
    .filter((k) => k.startsWith(`${PREFIX}${scope}:`))
    .map((k) => { try { return parse(window.localStorage.getItem(k)); } catch { return null; } })
    .filter((e): e is StoredEntry => e !== null)
    .sort((a, b) => a.at - b.at);
  const first = found[0];
  return first ? { input: first.input, userId: first.userId, ...(first.label ? { label: first.label } : {}) } : null;
}

/**
 * 남은 저장을 보관한다(그 요청 번호 칸).
 * @param scope - `계정:대상`
 * @param entry - 남은 저장
 */
export function savePending(scope: string, entry: PendingEntry): void {
  const requestId = entry.input.requestId;
  if (!requestId) return;
  try { window.localStorage.setItem(keyOf(scope, requestId), JSON.stringify({ ...entry, at: Date.now() })); } catch { /* 보관 못 함 */ }
}

/**
 * 확정된 저장의 칸만 지운다.
 * @param scope - `계정:대상`
 * @param requestId - 요청 번호
 */
export function clearPending(scope: string, requestId: string | undefined): void {
  if (!requestId) return;
  try { window.localStorage.removeItem(keyOf(scope, requestId)); } catch { /* 지우지 못함 */ }
}

/**
 * 이 저장소의 칸이 남아 있나(보관 성공 확인용).
 * @param scope - `계정:대상`
 * @param requestId - 요청 번호
 * @returns 보관돼 있으면 true
 */
export function hasPending(scope: string, requestId: string | undefined): boolean {
  if (!requestId) return false;
  try { return parse(window.localStorage.getItem(keyOf(scope, requestId))) !== null; } catch { return false; }
}

/** 기한이 지났거나 모양이 틀린 칸을 모두 지운다(다시 안 여는 대상의 칸까지) */
export function prunePending(): void {
  for (const k of ownKeys()) {
    try { if (!parse(window.localStorage.getItem(k))) window.localStorage.removeItem(k); } catch { /* 넘어간다 */ }
  }
}
