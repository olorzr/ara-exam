import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

// 코덱스 101R — 꼭 다시 물어야 했던 마지막 상태 물음도 공용 기한(첫 마지막 물음부터 8초) 안에서 끝나야 한다.
// 첫 마지막 물음이 7초에 끝나고 다시 물은 요청이 멈추면, 그 요청의 제 기한까지 '카드 PDF' 를 붙잡았다.
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (m: string) => toastError(m) } }));
const opened: (string | null)[] = [];
vi.mock('@/lib/problem-bank/open-signed', () => ({
  openSignedInNewTab: async (_key: string, sign: () => Promise<string | null>, finalize?: (u: string) => string | null) => {
    const url = await sign();
    const target = url && finalize ? finalize(url) : url;
    opened.push(target);
    return target ? 'opened' : 'failed';
  },
}));

const { default: PaperOmrCardLink } = await import('./PaperOmrCardLink');
const { OMR_CARD_BUSY_MESSAGE, OMR_CARD_SETTLE_TIMEOUT_MS } = await import('@/lib/problem-paper/omr-card-settle');

const CARD = { id: '00000000-0000-4000-8000-000000000030', name: '객관식 30', perSheet: 30 };
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30.pdf';
const QUIET = { settle: async () => false, mark: () => 0 };
const READ = { drift: null, fileUrl: URL, ownHadFileUrl: true as const };
const LIVE = {
  drift: null, recheck: async () => null, latestDrift: () => null, latestRead: () => null, settle: async () => false, mark: () => 0, checking: false,
  read: async () => READ,
};
const REVISION = { stale: false, check: async () => false as const };

describe('PaperOmrCardLink — 다시 묻는 마지막 물음의 기한(코덱스 101R)', () => {
  beforeEach(() => { toastError.mockReset(); opened.length = 0; });

  it('다시 묻는 마지막 물음이 멈추면 공용 기한의 남은 몫에서 멈추고 열지 않는다', async () => {
    const realNow = Date.now.bind(Date);
    let skew = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + skew);
    try {
      let checks = 0;
      let applied = 0;
      const live = { ...LIVE, mark: () => applied, settle: async (since?: number) => since !== undefined && applied > since };
      const check = () => {
        checks++;
        if (checks === 1) return Promise.resolve(null);
        if (checks === 2) {
          applied += 1;                                    // 마지막 물음이 오는 사이 카드 읽기가 끝났다 — 다시 물어야 한다
          skew = OMR_CARD_SETTLE_TIMEOUT_MS - 700;         // 그 물음은 7초쯤에 끝났다
          return Promise.resolve(null);
        }
        return new Promise<null>(() => {});                // 다시 물은 요청은 멈췄다
      };
      const began = realNow();
      render(<PaperOmrCardLink card={CARD} live={live} revision={REVISION} hold={{ ...QUIET, hold: null, current: () => null, check }} />);
      fireEvent.click(screen.getByRole('button', { name: /객관식 30/ }));
      await waitFor(() => expect(toastError).toHaveBeenCalledWith(OMR_CARD_BUSY_MESSAGE), { timeout: 4000 });
      expect(realNow() - began).toBeLessThan(4000);        // 다시 물은 요청의 제 기한(8초)을 기다리지 않는다
      expect(checks).toBe(3);
      expect(opened).toEqual([null]);
    } finally {
      clock.mockRestore();
    }
  });
});
