import { afterEach, describe, expect, it, vi } from 'vitest';

let signal: AbortSignal | null = null;
let respond: (v: unknown) => void = () => {};
let liveRow: unknown = null;
vi.mock('@/lib/supabase-public', () => ({
  publicDb: () => ({
    from: () => ({
      select: () => ({
        eq: () => {
          const one = { maybeSingle: async () => ({ data: liveRow, error: null }), abortSignal: () => one };
          return one;
        },
        order: () => ({
          abortSignal: (s: AbortSignal) => {
            signal = s;
            return new Promise((r) => { respond = r; });
          },
        }),
      }),
    }),
  }),
}));

const { fetchOmrCardLive, fetchOmrCardOptions, OMR_CARD_LIST_TIMEOUT_MS } = await import('./omr-cards');

describe('fetchOmrCardOptions — 목록 읽기 기한(코덱스 19R)', () => {
  afterEach(() => { vi.useRealTimers(); signal = null; });

  it('요청이 멈추면 기한 뒤 요청을 끊고 \'못 읽음\' 으로 끝난다', async () => {
    vi.useFakeTimers();
    let got: unknown = 'pending';
    const p = fetchOmrCardOptions().then((r) => { got = r; });
    await vi.advanceTimersByTimeAsync(OMR_CARD_LIST_TIMEOUT_MS - 1);
    expect(got).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(got).toEqual({ options: [], failed: true });
    expect(signal?.aborted).toBe(true);
  });

  it('기한 안에 오면 그 결과(0행은 실패가 아니다)', async () => {
    const p = fetchOmrCardOptions();
    respond({ data: [], error: null });
    expect(await p).toEqual({ options: [], failed: false });
    expect(signal?.aborted).toBe(false);
  });
});

describe('fetchOmrCardLive — 인쇄 파일 주소(코덱스 31R)', () => {
  it.each([
    ['https://x.supabase.co/storage/v1/object/public/omr/c30.pdf', 'https://x.supabase.co/storage/v1/object/public/omr/c30.pdf'],
    ['https://', null],
    ['https:///omr/c30.pdf', null],
    ['http://x.supabase.co/c30.pdf', null],
    ['javascript:alert(1)', null],
    ['https://\t/example.com/card.pdf', null],
    ['https://\n/example.com/card.pdf', null],
    ['https://x.supabase.co/a b.pdf', null],
    ['https://user@x.supabase.co/c.pdf', null],
    ['https://cdn.example.com\\card.pdf', null],
    ['https://cdn.example.com:443/card.pdf', 'https://cdn.example.com:443/card.pdf'],
    ['https://cdn.example.com:8443/card.pdf', 'https://cdn.example.com:8443/card.pdf'],
    // 포트는 숫자로 견준다 — SQL 이 받는 앞의 0 붙은 포트(코덱스 74R), 빈 포트·범위 밖은 거절
    ['https://cdn.example.com:08443/card.pdf', 'https://cdn.example.com:08443/card.pdf'],
    ['https://cdn.example.com:0443/card.pdf', 'https://cdn.example.com:0443/card.pdf'],
    ['https://cdn.example.com:/card.pdf', null],
    ['https://cdn.example.com:99999/card.pdf', null],
    ['https://CDN.Example.com:8443/card.pdf', 'https://CDN.Example.com:8443/card.pdf'],
    // 빈 DNS 조각(코덱스 34R) — 끝의 점 하나는 된다
    ['https://./card.pdf', null],
    ['https://a..b/card.pdf', null],
    ['https://.example.com/card.pdf', null],
    ['https://cdn.example.com./card.pdf', 'https://cdn.example.com./card.pdf'],
    // 조각의 글자·길이·하이픈 자리(코덱스 57R)
    ['https://a!.b/card.pdf', null],
    ['https://a_b.example.com/card.pdf', null],
    ['https://-cdn.example.com/card.pdf', null],
    ['https://cdn-.example.com/card.pdf', null],
    [`https://${'a'.repeat(64)}.example.com/card.pdf`, null],
    [`https://${'a'.repeat(63)}.example.com/card.pdf`, `https://${'a'.repeat(63)}.example.com/card.pdf`],
    [`https://${Array(64).fill('abc').join('.')}.com/card.pdf`, null],
    ['https://my-cdn.example.com/card.pdf', 'https://my-cdn.example.com/card.pdf'],
    [42, null],
  ])('%s → %s', async (url, expected) => {
    liveRow = { id: 'c', name: '객관식 30', file_url: url };
    const got = await fetchOmrCardLive('c');
    expect(got && !got.missing ? got.fileUrl : 'missing').toBe(expected);
  });
});
