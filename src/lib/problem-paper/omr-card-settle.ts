/**
 * OMR 카드 읽기를 기다리는 기한과 판 확인 순서 — `useOmrCardLive`(읽기)·`usePaperOmrGuard`(인쇄)·`PaperOmrCardLink`('카드 PDF')가
 * 같이 쓴다. 훅 파일 300줄 상한으로 뗐다(코덱스 27R).
 */

/** 돌고 있는 카드 읽기를 기다리는 기한 — 멈춘 요청 하나가 인쇄·'카드 PDF' 를 끝없이 붙잡지 않게(코덱스 17R) */
export const OMR_CARD_SETTLE_TIMEOUT_MS = 8000;

/** 판 확인을 되풀이하는 상한 — 넘으면 '카드를 확인하는 중' 으로 멈춘다(창 복귀가 끝없이 읽기를 시작해도 돌지 않게) */
const SETTLE_ROUNDS_MAX = 5;

/** 카드 확인이 끝나지 않아 멈출 때의 안내 */
export const OMR_CARD_BUSY_MESSAGE = 'OMR 카드를 아직 확인하는 중이에요. 잠시 뒤 다시 눌러 주세요.';

/** 굳힌 카드를 처음 읽는 동안 문제지·교사용 대신 찍는 안내(코덱스 27R) */
export const OMR_CARD_CHECKING_MESSAGE = 'OMR 카드가 그대로인지 확인하는 중이에요. 잠시 뒤 인쇄해 주세요.';
/** 카드를 고른 문제지를 툴바 확인 없이(Cmd/Ctrl+P) 인쇄했다 — 그 인쇄물에 찍힌다(코덱스 57R) */
export const OMR_CARD_TOOLBAR_PRINT_MESSAGE =
  'OMR 카드를 고른 문제지는 카드가 그대로인지 확인한 뒤 인쇄해요. 화면 위 \'인쇄\' 단추를 눌러 주세요.';

/** 한 동작의 기한 — 내 읽기와 뒤 읽기 기다리기가 같은 기한을 쓴다(코덱스 18R — 내 읽기가 멈추면 기한이 시작도 안 했다) */
export interface OmrCardDeadline {
  promise: Promise<'timeout'>;
  clear: () => void;
}

/**
 * 카드 읽기 기한을 하나 건다.
 * @param ms - 기한(ms, 기본 `OMR_CARD_SETTLE_TIMEOUT_MS`) — 공용 기한의 남은 몫을 넘길 때(코덱스 100R)
 * @returns 기한(그 시간 뒤 'timeout') · 거두기
 */
export function makeOmrCardDeadline(ms: number = OMR_CARD_SETTLE_TIMEOUT_MS): OmrCardDeadline {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<'timeout'>((res) => { timer = setTimeout(() => res('timeout'), Math.max(0, ms)); });
  return { promise, clear: () => clearTimeout(timer) };
}

/** 마지막 상태 물음을 되풀이하는 상한 — 기다림이 매번 새 읽기를 반영해도 끝나게(코덱스 99R) */
export const FINAL_ASK_ROUNDS = 3;

/**
 * 마지막 상태 물음 뒤 더 새 읽기 기다리기가 끝났을 때 그 물음을 다시 할지(코덱스 99R) — 물음이 받는 시험을 확인한 뒤 카드 읽기를
 * 기다리는 사이 관리자센터가 시험을 지우면, 카드 읽기가 같은 결과를 가져와도 앞의 '깨끗' 한 답으로 인쇄하거나 PDF 를 열었다.
 * 기다리며 무엇이든 반영했으면 다시 묻는다 — 마지막 물음이 정말 마지막이 될 때까지. 인쇄 직전 확인 · '카드 PDF' 가 같이 쓴다.
 * ⚠️ 기한은 하나다 — **다시 물은 뒤에는** 'done' 을 돌려주기 전에도 본다(코덱스 100R: 기한 직전에 시작한 다시 묻기가 제 기한을
 * 새로 받아 8초 뒤에 허락했다). 첫 물음에서 아무것도 반영하지 않았으면 예전처럼 끝이다(못 물은 물음은 막지 않는다, 24R). 물음 사이에 끝난 카드 읽기는 부르는 쪽이 물음 **앞에서** 잡은 차례로 `settleNewerWithin` 에 넘긴다.
 * @param waited - 기다리며 더 새 결과를 반영했나(`settleNewerWithin` 의 true)
 * @param round - 지금까지 물은 횟수 − 1
 * @param startedAt - 첫 마지막 물음을 시작한 시각(ms) — 거기서부터 `OMR_CARD_SETTLE_TIMEOUT_MS` 가 한 기한이다
 * @returns 다시 묻기 'again' · 끝 'done' · 횟수나 기한을 넘김 'busy'('OMR 카드를 아직 확인하는 중')
 */
export function askHoldAgain(waited: boolean, round: number, startedAt: number): 'again' | 'done' | 'busy' {
  if (!waited && round === 0) return 'done'; // 첫 물음 하나 — 멈춘 물음(제 기한 8초)이 인쇄를 막지 않는다(24R)
  if (Date.now() - startedAt >= OMR_CARD_SETTLE_TIMEOUT_MS) return 'busy';
  if (!waited) return 'done';
  return round + 1 >= FINAL_ASK_ROUNDS ? 'busy' : 'again';
}

/**
 * 마지막 상태 물음 하나 — 다시 묻는 바퀴(round > 0)는 공용 기한의 남은 몫과 겨룬다(코덱스 101R: 7초에 끝난 첫 물음 뒤 다시 물은
 * 요청이 멈추면 제 기한 8초까지 인쇄·'카드 PDF' 를 붙잡았다). 첫 물음은 예전 그대로 제 기한이다(못 물으면 아는 값, 24R).
 * @param ask - 상태 물음
 * @param round - 지금까지 물은 횟수 − 1
 * @param until - 공용 기한의 끝 시각(ms)
 * @returns 물음의 답, 다시 묻는 바퀴가 기한을 넘기면 'timeout'
 */
export async function finalAsk<T>(ask: () => Promise<T>, round: number, until: number): Promise<T | 'timeout'> {
  if (round === 0) return ask();
  const deadline = makeOmrCardDeadline(until - Date.now());
  try {
    return await Promise.race([ask(), deadline.promise]);
  } finally {
    deadline.clear();
  }
}

/** 마지막 물음 고리가 `settleNewerWithin` 에 넘기는 것 — 물음 앞에서 잡은 차례 · 공용 기한(코덱스 100R) */
export interface SettleWithinOptions {
  /** 첫 바퀴에 쓸 읽기마다의 차례(빈 칸은 그 순간의 `mark()`) — 물음을 기다리는 사이 끝난 읽기도 '반영함' 으로 센다 */
  since?: readonly (number | undefined)[];
  /** 공용 기한의 끝 시각(ms) — 없으면 지금부터 `OMR_CARD_SETTLE_TIMEOUT_MS` */
  until?: number;
}

/** 부르는 쪽이 기다림을 그만두게 하는 신호 — 끊기면 'aborted'(신호가 없으면 끝나지 않는다) */
function abortWatch(signal?: AbortSignal): { promise: Promise<'aborted'>; clear: () => void } {
  let clear = () => {};
  const promise = new Promise<'aborted'>((res) => {
    if (!signal) return;
    if (signal.aborted) { res('aborted'); return; }
    const done = () => res('aborted');
    signal.addEventListener('abort', done, { once: true });
    clear = () => signal.removeEventListener('abort', done);
  });
  return { promise, clear };
}

/**
 * 기다림만 끊는다 — 신호가 오면 곧바로 'aborted'(요청은 계속 돌고 결과는 제 훅이 반영한다). 인쇄 확인이 답지로 바꾸는
 * 커밋에서 멈춘 상태 물음을 기다리지 않게(코덱스 71R)
 * @param work - 기다릴 일
 * @param signal - 끊는 신호
 * @returns 일의 결과, 또는 끊겼으면 'aborted'
 */
export async function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T | 'aborted'> {
  const cut = abortWatch(signal);
  try {
    return await Promise.race([work, cut.promise]);
  } finally {
    cut.clear();
  }
}

/**
 * 문제지 판 확인 — 그 사이 시작한 카드 읽기가 있으면 끝날 때까지 기다리고 판을 **다시** 본다(코덱스 16R).
 * 판 확인을 기다리는 동안 창 복귀 읽기가 시작돼 아직 돌면, 그 읽기가 '카드 없어짐' 을 가져오기 전에 끝난 옛 결과로
 * 열거나 인쇄했다. 판을 보는 **사이에 끝난** 더 새 결과도 판을 다시 보게 한다(`mark` 를 판 확인 앞에 잡는다, 코덱스 18R —
 * 옛 판을 읽은 뒤 다른 탭이 카드를 바꾸고 그 사이 끝난 읽기가 옛 카드를 확인하면 아무것도 안 돌아 옛 카드로 통과했다).
 * 돌고 있는 읽기도, 그 사이 끝난 읽기도 없으면 끝난다. 판을 확인하지 못해도(`'unavailable'`) 뒤 카드 읽기는 똑같이 기다린다
 * — 그 결과(없어짐·기한)를 건너뛰지 않게(코덱스 22R). 끝까지 못 확인했으면 '그대로' 로 읽지 않고 그 값을 돌려준다(21R).
 * @param settle - `OmrCardLiveState.settle`
 * @param checkRevision - 판 확인(바뀌었으면 true, 확인하지 못했으면 'unavailable', 기한을 넘겼으면 'busy')
 * @param mark - `OmrCardLiveState.mark`(없으면 돌고 있는 읽기만 본다)
 * @returns 판이 바뀜 true · 그대로 false · 판을 확인하지 못함 'unavailable' · 상한까지 읽기가 이어지거나 기한을 넘김 'busy'
 */
export async function revisionAfterCardReads(
  settle: (since?: number) => Promise<boolean | 'timeout'>,
  checkRevision: () => Promise<boolean | 'unavailable' | 'busy'>,
  mark?: () => number,
): Promise<boolean | 'busy' | 'unavailable'> {
  for (let round = 0; round < SETTLE_ROUNDS_MAX; round += 1) {
    const since = mark?.();
    const changed = await checkRevision();
    if (changed === true || changed === 'busy') return changed;
    const waited = await settle(since);
    if (waited === 'timeout') return 'busy';
    if (!waited) return changed;
  }
  return 'busy';
}

/** 기다릴 읽기 하나(카드 읽기 · 반영 대기 물음) — `settle` 은 돌고 있는 읽기를 기다리고, `mark` 는 반영된 가장 새 읽기의 차례 */
export interface ReadSettler {
  /** `signal` 이 끊기면 기다리기를 그만둔다(읽기 자체는 끝까지 돈다) */
  settle: (since?: number, signal?: AbortSignal) => Promise<boolean | 'timeout'>;
  mark: () => number;
  /** 결과를 아직 바꿀 수 있는 읽기가 도는가(동기) — 미뤄진 인쇄가 타이머에서 본다(코덱스 68R). 없으면 '안 돈다' */
  pending?: () => boolean;
}

/**
 * 결과를 아직 바꿀 수 있는 읽기가 하나라도 도는가(동기) — 여는·인쇄하는 바로 앞의 마지막 확인(코덱스 69R)
 * @param settlers - 기다릴 읽기들
 * @returns 하나라도 돌면 true(`pending` 이 없는 읽기는 안 도는 것으로 본다)
 */
export function pendingOf(settlers: readonly ReadSettler[]): boolean {
  return settlers.some((s) => s.pending?.() === true);
}

/**
 * 지금 반영된 것보다 늦게 시작한 읽기(창 복귀 물음 등)가 끝날 때까지 기한 안에서 기다린다(코덱스 66R — '카드 PDF' 의 마지막
 * 상태 물음이 늦게 오는 사이 시작한 더 새 물음이 아직 돌면, 그것이 '지워짐' 을 가져오기 전에 옛 스냅샷으로 열었다).
 * 여러 읽기를 주면 **한 기한 안에서 모두** 기다린다(코덱스 67R — 상태 물음만 기다리면 같은 창 복귀의 카드 읽기가 바뀐 주소를
 * 가져오기 전에 옛 주소로 열었다. 인쇄 직전 확인도 마지막 물음 뒤 더 새 물음을 기다린다).
 * 한 바퀴로 끝내지 않는다 — 하나가 먼저 끝난 뒤 다른 하나를 기다리는 사이 그 읽기에 새 읽기(창 복귀)가 시작되면 기다림을 빠져나가
 * 옛 주소로 열었다(코덱스 68R). 같은 기한 안에서 **모두가 '기다릴 것 없음' 으로 답하는 바퀴**가 올 때까지 다시 묻는다.
 * 그 바퀴가 끝난 뒤에도 동기 `pending()` 을 한 번 더 본다 — 마지막 바퀴의 답을 모으는 마이크로태스크 사이에 시작한 읽기가
 * 기다림을 빠져나갔다(코덱스 69R). 돌면 다음 바퀴로 기다린다(답과 `pending` 이 어긋나 헛돌면 상한 뒤 'timeout' — 마이크로태스크만
 * 도는 고리는 기한 타이머가 끼어들 틈이 없다). ⚠️ 이 함수가 끝난 뒤의 마이크로태스크 틈은 부르는 쪽이 여는·인쇄하는 바로 앞에서
 * `pendingOf` 로 본다.
 * `cancel` 이 끊기면 곧바로 false 로 끝난다(코덱스 70R — 인쇄 직전 확인이 기다리는 사이 답지로 바꾸면 카드 읽기를 기다리지 않고
 * 판만 보게. 부르는 쪽이 끝난 뒤 모드를 다시 본다).
 * @param settlers - 기다릴 읽기(들)(`mark` 는 바퀴마다 부르는 그 순간 잡는다 — 첫 바퀴는 `options.since` 가 있으면 그 값)
 * @param cancel - 기다림을 그만둘 신호(선택)
 * @param options - 물음 앞에서 잡은 차례 · 공용 기한(선택, 코덱스 100R)
 * @returns 기다렸거나 그 사이 더 새 결과가 반영됨 true · 기다릴 것 없음·끊김 false · 하나라도 기한을 넘김 'timeout'
 */
export async function settleNewerWithin(
  settlers: ReadSettler | readonly ReadSettler[],
  cancel?: AbortSignal,
  options: SettleWithinOptions = {},
): Promise<boolean | 'timeout'> {
  const list: readonly ReadSettler[] = Array.isArray(settlers) ? settlers : [settlers as ReadSettler];
  const deadline = makeOmrCardDeadline(options.until === undefined ? OMR_CARD_SETTLE_TIMEOUT_MS : options.until - Date.now());
  let first = options.since;
  const cut = abortWatch(cancel);
  const stop = new AbortController();
  const rounds = async (): Promise<boolean | 'timeout'> => {
    let waited = false;
    let idle = 0;
    for (;;) {
      if (stop.signal.aborted) return 'timeout';
      const since = first;
      first = undefined;
      const got = await Promise.all(list.map((s, i) => s.settle(since?.[i] ?? s.mark(), stop.signal)));
      if (got.includes('timeout')) return 'timeout';
      if (got.some((g) => g === true)) { waited = true; idle = 0; continue; }
      if (!pendingOf(list)) return waited;
      idle += 1;
      if (idle > SETTLE_ROUNDS_MAX) return 'timeout';
    }
  };
  try {
    const got = await Promise.race([rounds(), deadline.promise, cut.promise]);
    return got === 'aborted' ? false : got;
  } finally {
    deadline.clear();
    cut.clear();
    stop.abort();
  }
}

/**
 * `revisionAfterCardReads` 를 여러 읽기에 — 판을 보는 사이 시작한 **카드 읽기와 반영 대기 물음** 어느 쪽이든 돌면 다 끝날 때까지
 * 기다리고 판을 다시 본다(코덱스 31·32R — 카드 읽기만 기다리면, 판 A 의 늦은 답이 먼저 오는 사이 다른 탭의 저장 B 로 생긴
 * 반영 대기를 가져올 물음이 아직 돌아 A 로 열거나 인쇄했다). 열 때 · 인쇄 직전 · '카드 PDF' 가 같이 쓴다.
 * ⚠️ 기다리기 전체에 **기한 하나**(`OMR_CARD_SETTLE_TIMEOUT_MS`, 첫 기다림부터)를 건다(코덱스 34R) — 물음마다 8초 기한이 있어도,
 * 연결이 끊긴 채 몇 초마다 창으로 돌아오면 앞 물음이 끝나기 전에 새 물음이 들어와 기다림이 끝나지 않았다.
 * 끝나면(기한이든 아니든) 신호를 끊어 남은 기다림 고리도 멈춘다(코덱스 35R — 누를 때마다 고리가 하나씩 남았다).
 * @param settlers - 기다릴 읽기들(OMR 문제지가 아니면 카드 읽기만)
 * @param checkRevision - 판 확인
 * @param cancel - 기다림을 그만둘 신호(선택) — 끊기면 남은 기다림·판 다시 보기를 'busy' 로 끝낸다(코덱스 70R, 답지로 바꾼 인쇄 확인)
 * @returns `revisionAfterCardReads` 와 같다(하나라도 기한이거나 기다리기 전체가 기한을 넘기면 'busy')
 */
export async function revisionAfterReads(
  settlers: readonly ReadSettler[],
  checkRevision: () => Promise<boolean | 'unavailable'>,
  cancel?: AbortSignal,
): Promise<boolean | 'busy' | 'unavailable'> {
  let since: number[] = [];
  let deadline: OmrCardDeadline | undefined;
  const stop = new AbortController();
  const cut = abortWatch(cancel);
  const mark = () => { since = settlers.map((s) => s.mark()); return 0; };
  const settle = async (): Promise<boolean | 'timeout'> => {
    deadline ??= makeOmrCardDeadline();
    const all = Promise.all(settlers.map((s, i) => s.settle(since[i], stop.signal)));
    const got = await Promise.race([all, deadline.promise, cut.promise]);
    if (got === 'timeout' || got === 'aborted') return 'timeout';
    return got.includes('timeout') ? 'timeout' : got.some((g) => g === true);
  };
  // 기한이 걸린 뒤(첫 기다림부터)의 판 다시 보기도 같은 기한 안에서 — 멈춘 판 조회가 기한을 넘겨 붙잡지 않게(코덱스 40R)
  const recheckRevision = async (): Promise<boolean | 'unavailable' | 'busy'> => {
    if (!deadline) return checkRevision();
    const got = await Promise.race([checkRevision(), deadline.promise, cut.promise]);
    return got === 'timeout' || got === 'aborted' ? 'busy' : got;
  };
  try {
    return await revisionAfterCardReads(settle, recheckRevision, mark);
  } finally {
    deadline?.clear();
    cut.clear();
    stop.abort();
  }
}
