import { MINI_MOCK_LIST_LIMIT } from './next-round';
import type { MiniMockSetSummary } from './preview';

type SetRevision = Pick<MiniMockSetSummary, 'id' | 'revision' | 'status'>;

/**
 * 같은 회차의 두 읽기 중 `ahead` 가 `behind` 보다 새 판인가 — 판 번호가 더 높거나, 판이 같아도 `ahead` 만 확정
 * @param ahead - 더 새것인지 볼 쪽
 * @param behind - 견줄 쪽
 * @returns 둘 다 있고 같은 회차이며 `ahead` 가 새것이면 true
 */
function newerRead(ahead: SetRevision | null | undefined, behind: SetRevision | null | undefined): boolean {
  if (!ahead || !behind || ahead.id !== behind.id) return false;
  if (ahead.revision > behind.revision) return true;
  return ahead.status === 'confirmed' && behind.status !== 'confirmed';
}

/**
 * 목록이 미리보기보다 새 판을 읽었는가 — 두 조회가 따로라, 미리보기가 초안을 읽은 뒤 다른 곳에서 확정되고 목록이 그 뒤에
 * 읽으면 왼쪽은 '확정', 오른쪽은 초안과 [확인 완료] 가 남는다(코덱스 R16). 그때 화면은 옛 미리보기를 감추고 다시 읽는다.
 * @param listed - 목록의 같은 회차 행(없으면 판단하지 않는다)
 * @param preview - 지금 미리보기(같은 회차일 때만)
 * @returns 목록이 더 높은 판이거나, 목록은 확정인데 미리보기는 초안이면 true
 */
export function previewBehindList(listed: SetRevision | undefined, preview: SetRevision | null): boolean {
  return newerRead(listed, preview);
}

/**
 * 미리보기가 목록보다 새 판을 읽었는가 — 위와 반대 순서(목록이 초안을 읽은 뒤 확정되고 미리보기가 그 뒤에 읽음)면 왼쪽에
 * '확인 필요' 가 남는다(코덱스 R17). 그때 화면은 목록을 다시 읽는다.
 * @param listed - 목록의 같은 회차 행
 * @param preview - 지금 미리보기
 * @returns 미리보기가 더 높은 판이거나, 미리보기는 확정인데 목록은 초안이면 true
 */
export function listBehindPreview(listed: SetRevision | undefined, preview: SetRevision | null): boolean {
  return newerRead(preview, listed);
}

/** 미리보기에서 목록 행 칸만 뗀다 */
function summaryOf(preview: MiniMockSetSummary): MiniMockSetSummary {
  const { id, year, round, status, revision, confirmedBy, confirmedAt, autoConfirmed } = preview;
  return { id, year, round, status, revision, confirmedBy, confirmedAt, autoConfirmed };
}

/** 회차마다 미리보기로 읽은 가장 새 판. `made` = 이 화면에서 새로 뽑은 회차(목록에 없으면 채워 보인다) */
export type SeenPreviews = Readonly<Record<string, MiniMockSetSummary & { made?: true }>>;

/**
 * 미리보기로 읽은 판을 회차마다 기억한다 — 더 새 판일 때만 바꾼다(옛 판을 다시 읽어도 기억은 그대로).
 * @param seen - 지금까지 기억한 것
 * @param preview - 방금 미리보기(없으면 그대로)
 * @returns 바뀐 것이 없으면 `seen` 그 객체(렌더 중 상태 맞추기에서 같은 값으로 멈추게)
 */
export function rememberPreview(seen: SeenPreviews, preview: MiniMockSetSummary | null): SeenPreviews {
  if (!preview) return seen;
  const known = seen[preview.id];
  if (known && !newerRead(preview, known)) return seen;
  return { ...seen, [preview.id]: known?.made ? { ...summaryOf(preview), made: true } : summaryOf(preview) };
}

/**
 * 방금 **새로** 뽑은 회차를 기억한다 — 뒤이은 목록 읽기만 실패해도 왼쪽에 그 회차가 보이고 다음 회차를 제안하게(코덱스 r150).
 * 판 번호는 모르니 0 으로 적어 목록·미리보기가 읽은 어느 판이든 이것을 덮는다.
 * @param seen - 지금까지 기억한 것
 * @param id - 뽑기 응답의 회차 id
 * @param year - 요청한 학원연도
 * @param round - 요청한 회차
 * @returns 이미 아는 회차면 `seen` 그대로
 */
export function rememberGenerated(seen: SeenPreviews, id: string, year: number, round: number): SeenPreviews {
  if (seen[id]) return seen;
  return {
    ...seen,
    [id]: { id, year, round, status: 'draft', revision: 0, confirmedBy: null, confirmedAt: null, autoConfirmed: false, made: true },
  };
}

/**
 * 읽은 목록에 없는 회차 가운데 **이 화면에서 새로 뽑은 것만** 기억에서 채운다 — 회차는 지워지지 않으니 목록이 뽑기보다 먼저 읽힌
 * 것이다(코덱스 r150). 열어 보기만 한 회차는 서버 목록의 개수 제한 밖일 수 있어 채우지 않는다(코덱스 r152)
 * @param sets - 읽은 목록(`withNewerPreviews` 를 거친 것)
 * @param seen - 회차마다 기억한 판
 * @returns 연도·회차 내림차순(서버 차례)으로 서버와 같은 개수까지(코덱스 r153). 채울 것이 없으면 `sets` 그 배열
 */
export function withMissingSets(sets: MiniMockSetSummary[], seen: SeenPreviews): MiniMockSetSummary[] {
  const known = new Set(sets.map((s) => s.id));
  const missing = Object.values(seen).filter((s) => s.made && !known.has(s.id));
  if (missing.length === 0) return sets;
  return [...sets, ...missing].sort((a, b) => b.year - a.year || b.round - a.round).slice(0, MINI_MOCK_LIST_LIMIT);
}

/**
 * 목록에 미리보기로 읽은 더 새 판을 덧씌운다 — 목록 다시 읽기가 실패해도, 다른 회차로 옮겨 가도 이미 확정을 읽은 회차에
 * '확인 필요' 가 남지 않게(코덱스 18·19R). 목록이 같거나 더 새 판이면 목록 그대로다.
 * @param sets - 목록
 * @param seen - 회차마다 미리보기로 읽은 가장 새 판(`rememberPreview`)
 * @returns 기억보다 옛 판인 행만 기억한 상태로 바꾼 목록(바뀐 행이 없으면 `sets` 그 배열)
 */
export function withNewerPreviews(sets: MiniMockSetSummary[], seen: SeenPreviews): MiniMockSetSummary[] {
  let next: MiniMockSetSummary[] | null = null;
  sets.forEach((row, at) => {
    const known = seen[row.id];
    if (!known || !listBehindPreview(row, known)) return;
    next ??= sets.slice();
    next[at] = known;
  });
  return next ?? sets;
}

/**
 * 오른쪽 미리보기를 견줄 '지금 아는 가장 새 상태' — 보이는 목록의 행, 목록에 그 회차 행이 없으면(목록 읽기 실패·
 * `?set=` 으로 연 회차) 회차마다 기억한 판(확정 응답 포함). 목록 행이 있어야만 견주면 목록을 못 읽은 채 확정한 회차의
 * 오른쪽에 초안과 [확인 완료] 가 남았다(코덱스 22R).
 * @param shownSets - 왼쪽이 보이는 목록(`withNewerPreviews` 를 거친 것)
 * @param seen - 회차마다 기억한 판
 * @param id - 고른 회차(없으면 undefined)
 * @returns 견줄 상태(모르면 undefined)
 */
export function knownStateOf(
  shownSets: MiniMockSetSummary[], seen: SeenPreviews, id: string | null,
): MiniMockSetSummary | undefined {
  if (!id) return undefined;
  return shownSets.find((s) => s.id === id) ?? seen[id];
}

/**
 * 확정 응답을 바로 기억한다 — 확정 뒤 다시 읽기가 실패해도 왼쪽 목록에 '확인 필요' 가 남지 않게(코덱스 R20).
 * 응답의 판 번호(확정한 판 또는 이미 확정된 판)를 확정으로 적는다. 누가·언제는 다시 읽을 때 채워진다.
 * @param seen - 지금까지 기억한 것
 * @param preview - 확정을 누른 미리보기
 * @param data - 확정 응답(`{ already, revision }`)
 * @returns 판 번호를 못 읽으면 `seen` 그대로
 */
export function rememberConfirm(seen: SeenPreviews, preview: MiniMockSetSummary, data: unknown): SeenPreviews {
  const revision = typeof data === 'object' && data !== null ? (data as { revision?: unknown }).revision : undefined;
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < preview.revision) return seen;
  return rememberPreview(seen, {
    ...summaryOf(preview), status: 'confirmed', revision, confirmedBy: null, confirmedAt: null, autoConfirmed: false,
  });
}

/**
 * 바꿔 뽑기 응답의 새 판 번호를 바로 기억한다 — 다시 읽기를 기다리는 사이 옛 판 미리보기와 그 단추가 남으면, 이어
 * 누른 바꿔 뽑기·확인이 판 충돌로 거절된다(코덱스 23R). 기억한 판이 미리보기보다 높으면 화면이 옛 미리보기를 감춘다.
 * @param seen - 지금까지 기억한 것
 * @param preview - 바꿔 뽑기를 누른 미리보기
 * @param data - 바꿔 뽑기 응답(새 판 번호)
 * @returns 판 번호가 미리보기보다 높은 정수일 때만 기억을 바꾼다
 */
export function rememberRedraw(seen: SeenPreviews, preview: MiniMockSetSummary, data: unknown): SeenPreviews {
  if (typeof data !== 'number' || !Number.isInteger(data) || data <= preview.revision) return seen;
  return rememberPreview(seen, { ...summaryOf(preview), status: 'draft', revision: data });
}
