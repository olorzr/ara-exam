import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import type { MiniMockPreview } from '@/lib/mini-mock/preview';
import MiniMockEditionPreview from './MiniMockEditionPreview';

/** 화면이 읽는 자원 상태 — 테스트가 바꾸고 다시 그린다 */
const resources = vi.hoisted(() => ({
  imagesLoading: false, missing: [] as string[],
  urls: new Map<string, string>(), checking: false, failed: [] as string[],
}));
/** 마운트된 문서마다 하나 — 배치 완료 알리기 */
const documents = vi.hoisted(() => ({ layouts: [] as (() => void)[], urls: new Map<string, string>() }));

vi.mock('@/hooks/useSignedImageUrls', () => ({
  useSignedImageUrls: () => ({ urls: resources.urls, loading: resources.imagesLoading, missing: resources.missing, attempt: 0, reload: vi.fn() }),
}));
vi.mock('@/hooks/useImagesReady', () => ({ useImagesReady: () => ({ loading: resources.checking, failed: resources.failed }) }));
/** 문서 안 그림 — 배치 테스트에서는 다 온 것으로 */
const inDocument = vi.hoisted(() => ({ settled: true, failed: [] as string[] }));
vi.mock('@/hooks/useDocumentImages', () => ({ useDocumentImages: () => ({ ...inDocument, recheck: () => {}, settledNow: () => inDocument.settled }) }));
vi.mock('@/hooks/useLookFonts', () => ({ useLookFonts: () => ({ ready: true, sheetsReady: true, fallback: false }) }));
vi.mock('@/components/problem-paper/ProblemPaperView', async () => {
  const { useEffect } = await import('react');
  return {
    default: function FakeDocument({ onLayout, imageUrls }: { onLayout: () => void; imageUrls: Map<string, string> }) {
      // 마운트할 때 한 번 — 그 문서가 처음 받은 알리기를 쥔다
      // eslint-disable-next-line react-hooks/exhaustive-deps
      useEffect(() => { documents.layouts.push(onLayout); }, []);
      useEffect(() => { documents.urls = imageUrls; }, [imageUrls]);
      return null;
    },
  };
});

const PREVIEW: MiniMockPreview = {
  id: 'a', year: 2027, round: 1, status: 'draft', revision: 1, confirmedBy: null, confirmedAt: null, autoConfirmed: false,
  token: 't', groups: [], papers: [],
};

const onRefresh = vi.fn();

describe('학년판 미리보기 — 준비됨은 지금 문서의 배치가 끝난 뒤', () => {
  beforeEach(() => { Object.assign(resources, { imagesLoading: false, missing: [], urls: new Map(), checking: false, failed: [] }); documents.layouts.length = 0; Object.assign(inDocument, { settled: true, failed: [] }); });

  it('문서에는 받아 본 그림만 준다 — 확인 중이면 하나도, 끝나면 성공한 것만(코덱스 r102)', () => {
    Object.assign(resources, { urls: new Map([['a', 'u/a'], ['b', 'u/b']]), checking: true });
    const view = () => (
      <MiniMockEditionPreview preview={PREVIEW} grade="중3" onGradeChange={vi.fn()} onReadyChange={vi.fn()} onRefresh={onRefresh} />
    );
    const { rerender } = render(view());
    expect(documents.urls.size).toBe(0);
    Object.assign(resources, { checking: false, failed: ['u/b'] });
    rerender(view());
    expect([...documents.urls.keys()]).toEqual(['a']);
  });

  it('문서의 그림이 아직이거나 실패하면 배치가 끝나도 열지 않는다(코덱스 r105)', () => {
    const onReady = vi.fn();
    const view = () => (
      <MiniMockEditionPreview preview={PREVIEW} grade="중3" onGradeChange={vi.fn()} onReadyChange={onReady} onRefresh={onRefresh} />
    );
    inDocument.settled = false;
    const { rerender, queryByRole } = render(view());
    act(() => documents.layouts[0]());
    expect(onReady.mock.lastCall?.[1]).toBe(false);
    expect(queryByRole('button', { name: /다시/ })).toBeNull();
    inDocument.failed = ['u/x'];
    rerender(view());
    expect(onReady.mock.lastCall?.[1]).toBe(false);
    expect(queryByRole('button', { name: /다시/ })).not.toBeNull();
    // 연 뒤에 파일이 지워졌을 수 있다 — 그림과 함께 회차도 다시 읽는다
    act(() => queryByRole('button', { name: /다시/ })?.click());
    expect(onRefresh).toHaveBeenCalledTimes(1);
    Object.assign(inDocument, { settled: true, failed: [] });
    rerender(view());
    expect(onReady.mock.lastCall?.[1]).toBe(true);
    // 다시 그리기 전이라도 누른 순간의 답은 문서를 따른다
    const readyNow = onReady.mock.lastCall?.[2] as () => boolean;
    expect(readyNow()).toBe(true);
    inDocument.settled = false;
    expect(readyNow()).toBe(false);
  });

  it('다시 읽어 문제 은행에서 바뀐 자리로 드러나면 [다시 시도]를 거둔다(코덱스 r111)', () => {
    resources.missing = ['gone.jpg'];
    const item = { render_mode: 'text', stem_html: '<p>가</p>', choices: [], figure_paths: ['gone.jpg'], passage: null };
    const view = (fresh: boolean) => (
      <MiniMockEditionPreview
        preview={{ ...PREVIEW, groups: [{ slot: '문법', fresh, rejectedCount: 0, items: [item] }] } as unknown as MiniMockPreview}
        grade="중3" onGradeChange={vi.fn()} onReadyChange={vi.fn()} onRefresh={onRefresh}
      />
    );
    const { rerender, queryByRole } = render(view(true));
    expect(queryByRole('button', { name: /다시/ })).not.toBeNull();
    rerender(view(false));
    expect(queryByRole('button', { name: /다시/ })).toBeNull();
    // 미리 받기는 됐는데 문서에서만 실패한 그림도 같다(코덱스 r112)
    Object.assign(resources, { missing: [], urls: new Map([['gone.jpg', 'u/gone']]) });
    inDocument.failed = ['u/gone'];
    rerender(view(false));
    expect(queryByRole('button', { name: /다시/ })).toBeNull();
    rerender(view(true));
    expect(queryByRole('button', { name: /다시/ })).not.toBeNull();
  });

  it('그림을 다시 받아 같은 열쇠로 돌아와도 앞 문서의 배치 완료를 쓰지 않는다(코덱스 r97)', () => {
    resources.missing = ['p.jpg'];
    const onReady = vi.fn();
    const view = () => (
      <MiniMockEditionPreview preview={PREVIEW} grade="중3" onGradeChange={vi.fn()} onReadyChange={onReady} onRefresh={onRefresh} />
    );
    const { rerender } = render(view());
    const lastReady = () => onReady.mock.lastCall?.[1];

    act(() => documents.layouts[0]());
    expect(lastReady()).toBe(false); // 깨진 그림이 남았다

    resources.imagesLoading = true; resources.missing = [];
    rerender(view());
    resources.imagesLoading = false;
    rerender(view());
    expect(documents.layouts).toHaveLength(3); // 문서를 새로 마운트했다
    expect(lastReady()).toBe(false);

    act(() => documents.layouts[0]()); // 떠난 문서의 늦은 알림도 세지 않는다
    expect(lastReady()).toBe(false);
    act(() => documents.layouts[2]());
    expect(lastReady()).toBe(true);
    act(() => documents.layouts[0]()); // 새 문서가 끝난 뒤에 와도 되돌리지 않는다(코덱스 r98)
    expect(lastReady()).toBe(true);
  });
});
