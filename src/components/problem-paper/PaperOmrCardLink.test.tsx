import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m) } }));
const opened: (string | null)[] = [];
/** 주소를 받은 뒤 옮기기 전까지의 틈 — 실제 도우미의 await 이어짐 자리(47R) */
let afterSign: () => Promise<void> = async () => {};
vi.mock('@/lib/problem-bank/open-signed', () => ({
  openSignedInNewTab: async (_key: string, sign: () => Promise<string | null>, finalize?: (u: string) => string | null) => {
    const url = await sign();
    await afterSign();
    const target = url && finalize ? finalize(url) : url;
    opened.push(target);
    return target ? 'opened' : 'failed';
  },
}));

const { default: PaperOmrCardLink, PAPER_CARD_STALE_MESSAGE, PAPER_CARD_UNVERIFIED_MESSAGE } = await import('./PaperOmrCardLink');
const { OMR_CARD_BUSY_MESSAGE } = await import('@/hooks/useOmrCardLive');
const { PAPER_EDIT_FROZEN_MESSAGE, PAPER_SYNC_PENDING_PRINT_MESSAGE } = await import('@/lib/problem-paper/paper-edit');

const CARD = { id: '00000000-0000-4000-8000-000000000030', name: '객관식 30', perSheet: 30 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30.pdf';
/** 돌고 있는 반영 대기 물음이 없는 상태 */
const QUIET = { settle: async () => false, mark: () => 0 };
const LIVE = {
  drift: null, recheck: async () => null, latestDrift: () => null, latestRead: () => null, settle: async () => false, mark: () => 0, checking: false,
  read: async () => ({ drift: null, fileUrl: URL, ownHadFileUrl: true as const }),
};

describe('PaperOmrCardLink — 문제지 판도 본다(코덱스 9R)', () => {
  beforeEach(() => { toastError.mockReset(); opened.length = 0; afterSign = async () => {}; });

  it('판이 바뀐 것을 알면 단추를 그리지 않는다', () => {
    const { container } = render(<PaperOmrCardLink card={CARD} live={LIVE} revision={{ stale: true, check: async () => true }} />);
    expect(container.innerHTML).toBe('');
  });

  it('누를 때 판이 바뀌었으면 옛 카드 PDF 를 열지 않고 알린다', async () => {
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={{ stale: false, check: async () => true }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_STALE_MESSAGE));
    expect(opened).toEqual([null]);
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it('카드 읽기가 늦는 사이 문제지가 바뀌면 옛 카드 PDF 를 열지 않는다(코덱스 10R)', async () => {
    let finishRead: (v: { drift: null; fileUrl: string; ownHadFileUrl: true }) => void = () => {};
    let edited = false;
    const checks: boolean[] = [];
    const slowLive = { ...LIVE, read: () => new Promise<{ drift: null; fileUrl: string; ownHadFileUrl: true }>((r) => { finishRead = r; }) };
    const check = async () => { checks.push(edited); return edited; };
    render(<PaperOmrCardLink card={CARD} live={slowLive} revision={{ stale: false, check }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await Promise.resolve();
    expect(checks).toEqual([]);        // 카드를 읽기 전에는 판을 보지 않는다
    edited = true;                     // 읽는 사이 다른 탭이 카드를 바꿨다
    finishRead({ drift: null, fileUrl: URL, ownHadFileUrl: true });
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_STALE_MESSAGE));
    expect(checks).toEqual([true]);
    expect(opened).toEqual([null]);
  });

  it('판 확인을 기다리는 사이 도착한 카드 없어짐을 보고 열지 않는다(코덱스 11R)', async () => {
    let gone = false;
    let finishCheck: (v: boolean) => void = () => {};
    const live = { ...LIVE, latestRead: () => (gone ? { drift: { kind: 'missing' as const }, fileUrl: null } : null) };
    const check = () => new Promise<boolean>((r) => { finishCheck = r; });
    render(<PaperOmrCardLink card={CARD} live={live} revision={{ stale: false, check }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(finishCheck).not.toBe(undefined));
    await Promise.resolve();
    gone = true;                       // 창으로 돌아올 때의 읽기가 '카드 없어짐' 을 가져왔다
    finishCheck(false);
    await waitFor(() => expect(opened).toEqual([null]));
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError.mock.calls[0][0]).not.toBe(PAPER_CARD_STALE_MESSAGE);
  });

  it('판 확인을 기다리는 사이 같은 칸 수의 새 파일이 읽혔으면 새 주소를 연다(코덱스 13R)', async () => {
    const NEW_URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30-v2.pdf';
    let replaced = false;
    let finishCheck: (v: boolean) => void = () => {};
    const live = { ...LIVE, latestRead: () => (replaced ? { drift: null, fileUrl: NEW_URL } : null) };
    const check = () => new Promise<boolean>((r) => { finishCheck = r; });
    render(<PaperOmrCardLink card={CARD} live={live} revision={{ stale: false, check }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(finishCheck).not.toBe(undefined));
    await Promise.resolve();
    replaced = true;                   // 창으로 돌아올 때의 읽기가 바뀐 파일을 가져왔다(칸 수는 그대로)
    finishCheck(false);
    await waitFor(() => expect(opened).toEqual([NEW_URL]));
    expect(toastError).not.toHaveBeenCalled();
  });

  it('누를 때의 카드 읽기가 실패하면 앞서 읽어 둔 옛 주소를 열지 않는다(코덱스 14R)', async () => {
    const OLD_URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30-old.pdf';
    const live = {
      ...LIVE,
      read: async () => ({ drift: null, fileUrl: null }),
      latestRead: () => ({ drift: null, fileUrl: OLD_URL }),
    };
    render(<PaperOmrCardLink card={CARD} live={live} revision={{ stale: false, check: async () => false }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([null]));
    expect(toastError.mock.calls[0][0]).toMatch(/카드 파일을 찾지 못했어요/);
  });

  it('누를 때의 읽기가 주소를 받았으면 열기 바로 앞의 가장 새 주소를 연다 — 돌려받은 주소가 비었어도(코덱스 45R)', async () => {
    const NEW_URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30-new.pdf';
    const live = {
      ...LIVE,
      read: async () => ({ drift: null, fileUrl: null, ownHadFileUrl: true as const }),   // 뒤 읽기가 잠깐 파일 없음을 봤다
      latestRead: () => ({ drift: null, fileUrl: NEW_URL }),                              // 판을 보는 사이 새 파일이 읽혔다
    };
    render(<PaperOmrCardLink card={CARD} live={live} revision={{ stale: false, check: async () => false }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([NEW_URL]));
    expect(toastError).not.toHaveBeenCalled();
  });

  it('판 확인은 그대로였어도 그사이 판 감시가 바뀜을 확인했으면 열지 않는다(코덱스 46R)', async () => {
    let stale = false;
    const live = { ...LIVE, latestRead: () => { stale = true; return { drift: null, fileUrl: URL }; } };   // 리더 확인 중 감시가 바뀜을 잡았다
    render(<PaperOmrCardLink card={CARD} live={live} revision={{ stale: false, check: async () => false, staleNow: () => stale }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([null]));
    expect(toastError.mock.calls[0][0]).toMatch(/다른 곳에서|바뀌었/);
  });

  it('주소를 받은 뒤 탭을 옮기기 전에 판 감시가 바뀜을 확인해도 열지 않는다(코덱스 47R)', async () => {
    let stale = false;
    afterSign = async () => { stale = true; };   // 도우미가 주소를 기다린 뒤 이어지는 사이 1분 감시가 바뀜을 잡았다
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={{ stale: false, check: async () => false, staleNow: () => stale }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([null]));
    expect(toastError).toHaveBeenCalledWith(PAPER_CARD_STALE_MESSAGE);
  });

  it('누를 때의 읽기가 실패해도 앞서 알던 어긋남은 알린다', async () => {
    const live = {
      ...LIVE,
      read: async () => ({ drift: null, fileUrl: null }),
      latestRead: () => ({ drift: { kind: 'missing' as const }, fileUrl: null }),
    };
    render(<PaperOmrCardLink card={CARD} live={live} revision={{ stale: false, check: async () => false }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([null]));
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError.mock.calls[0][0]).not.toMatch(/카드 파일을 찾지 못했어요/);
  });

  it('판 확인을 기다리는 사이 시작한 카드 읽기가 끝날 때까지 기다리고 판을 다시 본다(코덱스 16R)', async () => {
    let finishFocus: () => void = () => {};
    let gone = false;
    let pendingReads = 0;
    let checks = 0;
    const live = {
      ...LIVE,
      latestRead: () => (gone ? { drift: { kind: 'missing' as const }, fileUrl: null } : { drift: null, fileUrl: URL }),
      settle: async () => {
        if (pendingReads === 0) return false;
        await new Promise<void>((r) => { finishFocus = () => { gone = true; pendingReads = 0; r(); }; });
        return true;
      },
    };
    const check = async () => { checks += 1; if (checks === 1) pendingReads = 1; return false; };
    render(<PaperOmrCardLink card={CARD} live={live} revision={{ stale: false, check }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(checks).toBe(1));
    await Promise.resolve();
    expect(opened).toEqual([]);          // 창 복귀 읽기가 도는 동안은 열지 않는다
    finishFocus();                       // 그 읽기가 '카드 없어짐' 을 가져왔다
    await waitFor(() => expect(opened).toEqual([null]));
    expect(checks).toBe(2);
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError.mock.calls[0][0]).not.toMatch(/카드 파일을 찾지 못했어요/);
  });

  it('누를 때의 카드 읽기가 기한을 넘기면 판을 보지 않고 \'확인하는 중\' 으로 멈춘다(코덱스 18R)', async () => {
    const check = vi.fn(async () => false);
    const live = { ...LIVE, read: async () => ({ drift: null, fileUrl: null, busy: true as const }) };
    render(<PaperOmrCardLink card={CARD} live={live} revision={{ stale: false, check }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([null]));
    expect(check).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalledWith(OMR_CARD_BUSY_MESSAGE);
  });

  it('판을 확인하지 못했으면(\'unavailable\') 열지 않고 다시 누르라고 알린다(코덱스 21R)', async () => {
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={{ stale: false, check: async () => 'unavailable' as const }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_UNVERIFIED_MESSAGE));
    expect(opened).toEqual([null]);
  });

  it('반영 대기를 알면 단추 대신 알리고, 누를 때 반영 대기면 열지 않는다(코덱스 23·25R)', async () => {
    const known = render(<PaperOmrCardLink card={CARD} live={LIVE} revision={{ stale: false, check: async () => false }}
      hold={{ ...QUIET, hold: 'frozen', current: () => 'frozen', check: async () => 'frozen' as const }} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe(PAPER_EDIT_FROZEN_MESSAGE);
    known.unmount();
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={{ stale: false, check: async () => false }}
      hold={{ ...QUIET, hold: null, current: () => null, check: async () => 'pending' as const }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE));
    expect(opened).toEqual([null]);
  });

  it('반영 대기는 카드 읽기·판 확인보다 먼저 묻는다 — 그 뒤에 바뀐 판을 놓치지 않는다(코덱스 24R)', async () => {
    const order: string[] = [];
    let finishHold: (v: null) => void = () => {};
    let edited = false;
    const live = { ...LIVE, read: async () => { order.push('read'); return { drift: null, fileUrl: URL, ownHadFileUrl: true as const }; } };
    const check = async () => { order.push('revision'); return edited; };
    // 첫 물음만 붙잡는다 — 판 확인 뒤의 마지막 물음(코덱스 61·63R)은 바로 답한다
    const holdCheck = () => {
      order.push('hold');
      return order.length === 1 ? new Promise<null>((r) => { finishHold = r; }) : Promise.resolve(null);
    };
    render(<PaperOmrCardLink card={CARD} live={live} revision={{ stale: false, check }}
      hold={{ ...QUIET, hold: null, current: () => null, check: holdCheck }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(order).toEqual(['hold']));
    edited = true;                       // 반영 대기를 묻는 사이 다른 탭이 카드를 바꿨다
    finishHold(null);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_STALE_MESSAGE));
    expect(order).toEqual(['hold', 'read', 'revision']);   // 판이 바뀌어 마지막 상태 물음(코덱스 61·63R)까지 가지 않는다
    expect(opened).toEqual([null]);
  });

  it('반영 대기를 묻지 못하면(기한·실패) 열지 않고 다시 누르라고 알린다(코덱스 24R)', async () => {
    const read = vi.fn(LIVE.read);
    render(<PaperOmrCardLink card={CARD} live={{ ...LIVE, read }} revision={{ stale: false, check: async () => false }}
      hold={{ ...QUIET, hold: null, current: () => null, check: async () => 'unavailable' as const }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_CARD_UNVERIFIED_MESSAGE));
    expect(opened).toEqual([null]);
    expect(read).not.toHaveBeenCalled();
  });

  it('확인을 기다리는 사이 반영 대기를 알게 되면 열기 바로 앞에서 멈춘다(코덱스 25R)', async () => {
    let latest: 'pending' | null = null;
    const check = async () => { latest = 'pending'; return false; };   // 판 확인 사이 툴바가 반영 대기를 알렸다
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={{ stale: false, check }}
      hold={{ ...QUIET, hold: null, current: () => latest, check: async () => null }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE));
    expect(opened).toEqual([null]);
  });

  it('판 확인 사이 시작한 반영 대기 물음(창 복귀)이 끝날 때까지 기다리고, 반영 대기면 열지 않는다(코덱스 32R)', async () => {
    let latest: 'pending' | null = null;
    let finishSync: (v: boolean) => void = () => {};
    let waiting = false;
    const settle = vi.fn<() => Promise<boolean>>()
      .mockImplementationOnce(() => { waiting = true; return new Promise<boolean>((r) => { finishSync = r; }); })
      .mockImplementation(async () => false);                        // 다시 본 뒤에는 돌고 있는 물음이 없다
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={{ stale: false, check: async () => false }}
      hold={{ hold: null, current: () => latest, check: async () => null, settle, mark: () => 0 }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(waiting).toBe(true));
    expect(opened).toEqual([]);                                      // 판은 '그대로' 지만 아직 열지 않는다
    latest = 'pending';                                              // 다른 탭의 저장으로 생긴 반영 대기를 가져왔다
    finishSync(true);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(PAPER_SYNC_PENDING_PRINT_MESSAGE));
    expect(opened).toEqual([null]);
  });

  it('판이 그대로면 연다', async () => {
    render(<PaperOmrCardLink card={CARD} live={LIVE} revision={{ stale: false, check: async () => false }} />);
    fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
    await waitFor(() => expect(opened).toEqual([URL]));
    expect(toastError).not.toHaveBeenCalled();
  });
});
