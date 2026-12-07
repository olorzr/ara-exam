import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m) } }));
const opened: (string | null)[] = [];
/** 주소 콜백이 끝난 뒤 · 옮기기 바로 앞의 마이크로태스크 틈(코덱스 69R) */
const gap: { run: (() => void) | null } = { run: null };
vi.mock('@/lib/problem-bank/open-signed', () => ({
  openSignedInNewTab: async (_key: string, sign: () => Promise<string | null>, finalize?: (u: string) => string | null) => {
    const url = await sign();
    gap.run?.();
    const target = url && finalize ? finalize(url) : url;
    opened.push(target);
    return target ? 'opened' : 'failed';
  },
}));

const { default: PaperOmrCardLink, PAPER_CARD_EXAM_UNVERIFIED_MESSAGE, PAPER_CARD_STALE_MESSAGE } = await import('./PaperOmrCardLink');
const { PAPER_SYNC_PENDING_PRINT_MESSAGE } = await import('@/lib/problem-paper/paper-edit');
const { PAPER_CARD_FILE_CHANGED_MESSAGE, PAPER_CARD_MISSING_MESSAGE } = await import('@/lib/problem-paper/paper-card-snapshot');
const { OMR_CARD_BUSY_MESSAGE } = await import('@/lib/problem-paper/omr-card-settle');

const CARD = { id: '00000000-0000-4000-8000-000000000030', name: '객관식 30', perSheet: 30 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30.pdf';
const QUIET = { settle: async () => false, mark: () => 0 };
const READ = { drift: null, fileUrl: URL, ownHadFileUrl: true as const };
const LIVE = {
  drift: null, recheck: async () => null, latestDrift: () => null, latestRead: () => null, settle: async () => false, mark: () => 0, checking: false,
  read: async () => READ,
};
const REVISION = { stale: false, check: async () => false as const };

describe('PaperOmrCardLink — 받는 시험(코덱스 61R)', () => {
  beforeEach(() => { toastError.mockReset(); opened.length = 0; gap.run = null; });

  it('받는 시험을 성적 쪽에 묻지 못했으면(card_unverified) 열지 않고 알린다', async () => {
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION}
      hold={{ ...QUIET, hold: null, current: () => null, check: async () => null, unverified: () => true }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_EXAM_UNVERIFIED_MESSAGE));
    expect(opened).toEqual([null]);
  });

  it('카드를 읽는 사이 받는 시험이 지워지면 열지 않는다 — 카드를 읽은 뒤 반영 대기를 다시 묻는다', async () => {
    let finishRead: (v: typeof READ) => void = () => {};
    let examGone = false;
    const asked: string[] = [];
    let reads = 0;
    // 첫 읽기만 붙잡는다 — 뒤의 읽기(포커스 새로고침 등)는 바로 답한다
    const live = { ...LIVE, read: () => (++reads === 1 ? new Promise<typeof READ>((r) => { finishRead = r; }) : Promise.resolve(READ)) };
    const check = async () => { asked.push(examGone ? 'pending' : 'clear'); return examGone ? 'pending' as const : null; };
    render(<PaperOmrCardLink card={CARD} live={live} revision={REVISION}
      hold={{ ...QUIET, hold: null, current: () => null, check }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(asked).toEqual(['clear']));
    examGone = true;                     // 관리자센터가 채점 전 시험을 지웠다 — 문제지 판도 카드도 그대로다
    finishRead(READ);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE));
    expect(asked).toEqual(['clear', 'pending']);
    expect(opened).toEqual([null]);
  });

  // 마지막 상태 물음이 받는 시험과 같은 스냅샷에서 준 주소·판(코덱스 63R)
  const VIEWED = '2026-12-06T02:30:00.123456+00:00';
  const snapHold = (snap: Record<string, unknown>) => ({
    ...QUIET, hold: null, current: () => null, check: async () => null,
    snapshot: () => ({ reason: null, inBook: false, pending: false, frozen: false, workbook: false, ...snap }),
  });

  it('카드를 읽은 뒤 PDF 가 바뀌어도 마지막 상태 물음이 같은 스냅샷에서 준 새 주소를 연다', async () => {
    const NEW_URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30-v2.pdf';
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} viewedRevision={VIEWED}
      hold={snapHold({ cardFileUrl: NEW_URL, cardRevision: '2026-12-06 02:30:00.123456+00' })} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([NEW_URL]));   // 카드 읽기의 옛 주소(URL)가 아니다
  });

  it('마지막 상태 물음의 판이 이 화면과 다르면 열지 않는다', async () => {
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} viewedRevision={VIEWED}
      hold={snapHold({ cardFileUrl: URL, cardRevision: '2026-12-06T02:30:00.123457+00:00' })} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_STALE_MESSAGE));
    expect(opened).toEqual([null]);
  });

  it('마지막 상태 물음이 주소를 못 줬으면(양식 없어짐 등) 카드 읽기의 주소로 열지 않는다', async () => {
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} viewedRevision={VIEWED}
      hold={snapHold({ cardFileUrl: null, cardRevision: VIEWED })} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([null]));
  });

  it('옛 상태 RPC(주소 키 없음)면 카드 읽기의 주소로 연다', async () => {
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} viewedRevision={VIEWED} hold={snapHold({})} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([URL]));
  });

  // 코덱스 64R — 지워진 문제지 · 마지막 물음 사이 바뀐 파일
  it('판을 확인한 뒤 마지막 상태 물음에 문제지가 없으면(지워짐) 옛 판의 스냅샷으로 열지 않는다', async () => {
    let asks = 0;
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} viewedRevision={VIEWED}
      hold={{ ...snapHold({ cardFileUrl: URL, cardRevision: VIEWED }), check: async () => { asks++; return null; }, missing: () => asks >= 2 }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_MISSING_MESSAGE));
    expect(asks).toBe(2);
    expect(opened).toEqual([null]);
  });

  it('마지막 상태 물음을 기다리는 사이 끝난 카드 읽기가 다른 주소를 봤으면 열지 않고 다시 누르게 한다', async () => {
    const NEW_URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30-v2.pdf';
    let mark = 0;
    let latest: { drift: null; fileUrl: string } | null = null;
    let asks = 0;
    const live = { ...LIVE, mark: () => mark, latestRead: () => latest };
    const check = async () => {
      if (++asks === 2) { mark = 1; latest = { drift: null, fileUrl: NEW_URL }; }   // 물음 사이 창 복귀 읽기가 새 파일을 봤다
      return null;
    };
    render(<PaperOmrCardLink card={CARD} live={live} revision={REVISION} viewedRevision={VIEWED}
      hold={{ ...snapHold({ cardFileUrl: URL, cardRevision: VIEWED }), check }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_FILE_CHANGED_MESSAGE));
    expect(opened).toEqual([null]);
  });

  it('물음 전에 읽어 둔 결과의 주소가 달라도 그 사이 끝난 읽기가 없으면 스냅샷 주소를 연다', async () => {
    const OLD_URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30-old.pdf';
    const live = { ...LIVE, mark: () => 3, latestRead: () => ({ drift: null, fileUrl: OLD_URL }) };
    render(<PaperOmrCardLink card={CARD} live={live} revision={REVISION} viewedRevision={VIEWED}
      hold={snapHold({ cardFileUrl: URL, cardRevision: VIEWED })} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([URL]));
    expect(toastError).not.toHaveBeenCalled();
  });

  it('받는 시험을 확인했으면 연다', async () => {
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION}
      hold={{ ...QUIET, hold: null, current: () => null, check: async () => null, unverified: () => false }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([URL]));
    expect(toastError).not.toHaveBeenCalled();
  });

  // 코덱스 65R — 마지막 물음 뒤 옮기기 앞까지 다른 물음(창 복귀)이 새 스냅샷을 가져왔다
  const lateHold = (early: Record<string, unknown>, late: Record<string, unknown>, lateMissing = false) => {
    let reads = 0;
    return {
      ...snapHold({}),
      snapshot: () => ({ reason: null, inBook: false, pending: false, frozen: false, workbook: false, ...(reads++ === 0 ? early : late) }),
      missing: () => lateMissing && reads > 0,
    };
  };

  it('옮기기 앞에서 가장 새 스냅샷의 주소를 연다', async () => {
    const NEW_URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30-v3.pdf';
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} viewedRevision={VIEWED}
      hold={lateHold({ cardFileUrl: URL, cardRevision: VIEWED }, { cardFileUrl: NEW_URL, cardRevision: VIEWED })} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([NEW_URL]));
  });

  it('옮기기 앞에서 문제지가 지워진 것을 알았으면 열지 않는다', async () => {
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} viewedRevision={VIEWED}
      hold={lateHold({ cardFileUrl: URL, cardRevision: VIEWED }, { cardFileUrl: URL, cardRevision: VIEWED }, true)} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_MISSING_MESSAGE));
    expect(opened).toEqual([null]);
  });

  it('옮기기 앞에서 판이 바뀐 것을 알았으면 열지 않는다', async () => {
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} viewedRevision={VIEWED}
      hold={lateHold({ cardFileUrl: URL, cardRevision: VIEWED }, { cardFileUrl: URL, cardRevision: '2026-12-06T02:30:00.123457+00:00' })} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_STALE_MESSAGE));
    expect(opened).toEqual([null]);
  });

  // 코덱스 66R — 마지막 물음이 늦게 오는 사이 시작한 더 새 물음(창 복귀)이 아직 돈다
  it.each([
    ['지워짐을 가져오면 열지 않는다', true],
    ['그대로면 연다', false],
  ] as const)('마지막 물음 뒤 더 새 물음이 끝날 때까지 기다리고 — %s', async (_label, gone) => {
    let release: (v: boolean) => void = () => {};
    let settles = 0;
    let newerDone = false;
    const settle = () => {
      settles++;
      // 다 끝난 뒤의 다음 바퀴(코덱스 68R — 기다림은 새로 반영한 것이 없을 때까지 돈다)는 기다릴 것이 없다
      return settles === 1 || newerDone ? Promise.resolve(false) : new Promise<boolean>((r) => { release = (v) => { newerDone = true; r(v); }; });
    };
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={REVISION} viewedRevision={VIEWED}
      hold={{ ...snapHold({ cardFileUrl: URL, cardRevision: VIEWED }), settle, missing: () => gone && newerDone }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(settles).toBe(2));     // 판 확인의 기다림 다음, 마지막 물음 뒤의 기다림
    await new Promise((r) => setTimeout(r, 20));
    expect(opened).toEqual([]);                       // 더 새 물음이 끝나기 전에는 열지 않는다
    release(true);
    if (gone) {
      await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_MISSING_MESSAGE));
      expect(opened).toEqual([null]);
    } else {
      await waitFor(() => expect(opened).toEqual([URL]));
    }
  });

  // 코덱스 67R — 마지막 상태 물음이 주소 A 를 먼저 가져오고, 같은 창 복귀의 카드 읽기가 바뀐 주소 B 를 아직 읽는 중
  it('마지막 물음 뒤 아직 도는 카드 읽기까지 기다리고, 그 읽기가 다른 주소를 가져오면 열지 않는다', async () => {
    const NEW_URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30-v2.pdf';
    let gate = false;
    let mark = 3;
    let latest: { drift: null; fileUrl: string } | null = null;
    let release: () => void = () => {};
    let waiting = false;
    const live = {
      ...LIVE, mark: () => mark, latestRead: () => latest,
      settle: () => {
        if (!gate || mark === 4) return Promise.resolve(false); // 새 주소를 받은 뒤의 다음 바퀴는 기다릴 것이 없다(68R)
        waiting = true;
        return new Promise<boolean>((r) => { release = () => { mark = 4; latest = { drift: null, fileUrl: NEW_URL }; r(true); }; });
      },
    };
    let checks = 0;
    const hold = { ...snapHold({ cardFileUrl: URL, cardRevision: VIEWED }), check: async () => { if (++checks === 2) gate = true; return null; } };
    render(<PaperOmrCardLink card={CARD} live={live} revision={REVISION} viewedRevision={VIEWED} hold={hold} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(waiting).toBe(true));   // 마지막 물음 뒤 카드 읽기를 기다린다
    await new Promise((r) => setTimeout(r, 20));
    expect(opened).toEqual([]);
    release();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_FILE_CHANGED_MESSAGE));
    expect(opened).toEqual([null]);
  });

  // 코덱스 99R — 마지막 물음은 받는 시험을 확인했는데, 그 뒤 카드 읽기를 기다리는 사이 시험이 지워지고 카드는 그대로 온다
  it('마지막 물음 뒤 카드 읽기를 기다렸으면 상태를 다시 묻고, 시험이 지워졌으면 열지 않는다', async () => {
    let examGone = false;
    let checks = 0;
    let release: () => void = () => {};
    let waiting = false;
    let reflected = false;
    const live = {
      ...LIVE,
      settle: () => {
        if (checks < 2 || reflected) return Promise.resolve(false);
        waiting = true;
        return new Promise<boolean>((r) => { release = () => { reflected = true; r(true); }; });   // 같은 카드 결과를 반영
      },
    };
    const check = async () => { checks++; return examGone ? 'pending' as const : null; };
    render(<PaperOmrCardLink card={CARD} live={live} revision={REVISION} hold={{ ...QUIET, hold: null, current: () => null, check }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(waiting).toBe(true));   // 마지막 물음(깨끗) 뒤 카드 읽기를 기다린다
    examGone = true;                                   // 그 사이 관리자센터가 채점 전 시험을 지웠다
    release();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE));
    expect(checks).toBe(3);
    expect(opened).toEqual([null]);
  });

  // 코덱스 100R — 마지막 물음이 도는 사이 카드 읽기가 같은 결과로 먼저 끝나면 물음 뒤의 차례로는 놓친다
  it('마지막 물음이 도는 사이 카드 읽기가 끝났으면 상태를 다시 묻고, 시험이 지워졌으면 열지 않는다(코덱스 100R)', async () => {
    let examGone = false;
    let checks = 0;
    let applied = 0;
    const live = { ...LIVE, mark: () => applied, settle: async (since?: number) => since !== undefined && applied > since };
    const check = async () => {
      checks++;
      if (checks !== 2) return examGone ? 'pending' as const : null;
      applied += 1;                       // 마지막 물음이 오는 사이 카드 읽기가 같은 결과로 끝났다
      examGone = true;                    // 물음은 깨끗한 스냅샷을 잡았고, 그 뒤 시험이 지워졌다
      return null;
    };
    render(<PaperOmrCardLink card={CARD} live={live} revision={REVISION} hold={{ ...QUIET, hold: null, current: () => null, check }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE));
    expect(checks).toBe(3);
    expect(opened).toEqual([null]);
  });

  it.each(['card', 'status'] as const)('마지막 기다림 뒤 옮기기 앞에서 %s 읽기가 새로 돌면 열지 않는다(코덱스 69R)', async (which) => {
    let cardPending = false;
    let statusPending = false;
    gap.run = () => { if (which === 'card') cardPending = true; else statusPending = true; };
    render(<PaperOmrCardLink card={CARD} live={{ ...LIVE, pending: () => cardPending }} revision={REVISION}
      hold={{ ...QUIET, hold: null, current: () => null, check: async () => null, pending: () => statusPending }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(OMR_CARD_BUSY_MESSAGE));
    expect(opened).toEqual([null]);
  });
});
