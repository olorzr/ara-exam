'use client';

import { useEffect, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import SignedFileButton from '@/components/problem-sets/SignedFileButton';
import { Button } from '@/components/ui/button';
import { usePdfPrintPages } from '@/hooks/usePdfPrintPages';

/** 목록과 미리보기가 나란히 서는 폭(Tailwind `lg`) — 이보다 좁으면 미리보기가 목록 위에 온다 */
const SIDE_BY_SIDE = '(min-width: 1024px)';

interface DailyTestViewerProps {
  /** 버킷 기준 경로. 파일이 바뀌면 부르는 쪽이 `key` 로 새로 띄운다 */
  path: string;
  /** 화면 이름 — 예: `3주 테스트지 · 모양과 촉감` */
  label: string;
}

/**
 * 고른 테스트지를 같은 화면에서 보고 바로 인쇄한다(2026-12-29 원장님 "새창이 아니라 저기에서 보이게").
 * 보이는 그림을 그대로 A4 한 장씩 찍는다 — 다 그리기 전에는 단추를 잠그고, Cmd/Ctrl+P 로도 일부만 찍히지 않게 안내만 찍는다.
 * 인쇄 배치는 `styles/daily-test-print.css`.
 */
export default function DailyTestViewer({ path, label }: DailyTestViewerProps) {
  const { pages, total, done, failed, reload } = usePdfPrintPages(path);
  // 그림 주소 → 브라우저가 펼쳤는가(true) · 못 펼쳤는가(false)
  const [shown, setShown] = useState<ReadonlyMap<string, boolean>>(new Map());
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!window.matchMedia(SIDE_BY_SIDE).matches) box.current?.scrollIntoView({ block: 'start' });
  }, []);

  const mark = (src: string, ok: boolean) => setShown((prev) => new Map(prev).set(src, ok));
  const broken = failed || pages.some((src) => shown.get(src) === false);
  const ready = done && pages.every((src) => shown.get(src) === true);

  return (
    <section
      ref={box}
      aria-label={label}
      className="daily-test-viewer scroll-mt-16 rounded-lg border border-gray-200 bg-card lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto"
    >
      <div
        data-no-print
        className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-gray-200 bg-card px-4 py-3 lg:sticky lg:top-0 lg:z-10"
      >
        <h2 className="min-w-0 flex-1 text-[15px] font-bold break-keep text-ink">{label}</h2>
        <span className="text-xs"><SignedFileButton path={path}>새 탭에서 열기</SignedFileButton></span>
        <Button type="button" size="sm" disabled={!ready} onClick={() => window.print()}>
          <Printer className="mr-1 h-4 w-4" aria-hidden="true" />
          인쇄
        </Button>
        <div aria-live="polite" className="w-full text-sm text-gray-500 empty:hidden">
          {broken ? (
            <p className="text-amber-700">
              테스트지를 다 불러오지 못했어요.{' '}
              <button type="button" onClick={reload} className="font-semibold underline underline-offset-2">다시 불러오기</button>
            </p>
          ) : !ready && (
            <p>{total > 1 ? `불러오는 중… ${pages.length}/${total}쪽` : '불러오는 중…'}</p>
          )}
        </div>
      </div>

      {!ready && <p className="daily-test-wait">테스트지를 아직 다 불러오지 못했어요. 화면에서 다 보인 뒤 다시 인쇄해 주세요.</p>}
      <div data-no-print={ready ? undefined : true} className="daily-test-pages">
        {pages.map((src, index) => (
          // pdf.js 가 그린 blob 그림이라 next/image 대상이 아니다
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={src}
            src={src}
            alt={total > 1 ? `${label} ${index + 1}쪽` : label}
            onLoad={() => mark(src, true)}
            onError={() => mark(src, false)}
            className="daily-test-page"
          />
        ))}
      </div>
    </section>
  );
}
