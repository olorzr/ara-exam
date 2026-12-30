'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import PaperBrokenImagesNotice from '@/components/problem-paper/PaperBrokenImagesNotice';
import PaperLookFontsPending from '@/components/problem-paper/PaperLookFontsPending';
import ProblemPaperView from '@/components/problem-paper/ProblemPaperView';
import { useCoverFontsReady } from '@/hooks/useCoverFontsReady';
import { useDocumentImages } from '@/hooks/useDocumentImages';
import { useImagesReady } from '@/hooks/useImagesReady';
import { useLookFonts } from '@/hooks/useLookFonts';
import { useSignedImageUrls } from '@/hooks/useSignedImageUrls';
import { miniMockPrintDefaults } from '@/lib/mini-mock/editions';
import type { WrongBookVolume } from '@/lib/mini-mock/wrong-book';
import type { BookletDuplex } from '@/lib/print/booklet';
import { imagePathsOf } from '@/lib/problem-paper/blocks';
import { coverYearOf } from '@/lib/problem-paper/cover-text';

/** 그림 서명·그림 한 장을 기다리는 기한 */
const IMAGE_TIMEOUT_MS = 30_000;

/** 회차 문제지와 같은 모양 — 수능형 */
const DESIGN = miniMockPrintDefaults(true)?.design ?? 'exam';

interface WrongBookStackProps {
  volumes: readonly WrongBookVolume[];
  imageUrls: Map<string, string>;
  duplex: BookletDuplex;
  withCover: boolean;
  fontFallback: boolean;
  /** 모든 권의 쪽 배정이 끝나고 문서의 그림까지 다 왔는가 · 문서에서 못 뜬 그림 주소 · 지금 이 순간의 답 */
  onSettled: (settled: boolean, failed: readonly string[], settledNow: () => boolean) => void;
}

/** 그린 권들의 상태 */
interface SettledBooks { key: string; ok: boolean; failed: readonly string[]; settledNow: () => boolean }
const NOT_SETTLED: SettledBooks = { key: '', ok: false, failed: [], settledNow: () => false };

/** 권을 차례로 그린다 — 부르는 쪽이 `key` 로 새로 마운트한다(쪼갠 자리는 되돌릴 수 없다) */
function WrongBookStack({ volumes, imageUrls, duplex, withCover, fontFallback, onSettled }: WrongBookStackProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [laidOut, setLaidOut] = useState<ReadonlySet<string>>(() => new Set());
  const allLaidOut = volumes.every((v) => laidOut.has(v.student.id));
  const { settled, failed, recheck, settledNow } = useDocumentImages(rootRef, 0, allLaidOut, IMAGE_TIMEOUT_MS);
  // 권마다 안정된 함수 — 렌더마다 새것이면 엔진이 배치를 또 알린다
  const handlers = useMemo(() => new Map(volumes.map((v) => [v.student.id, () => {
    setLaidOut((prev) => (prev.has(v.student.id) ? prev : new Set(prev).add(v.student.id)));
    recheck();
  }])), [volumes, recheck]);

  useEffect(() => { onSettled(allLaidOut && settled, failed, settledNow); }, [onSettled, allLaidOut, settled, failed, settledNow]);

  return (
    <div ref={rootRef} className="wrong-book-stack">
      {volumes.map((v) => (
        <section key={v.student.id} aria-label={`${v.student.name} 오답 모음집`}>
          <h2 className="mb-2 mt-6 text-sm font-semibold" data-no-print>
            {v.student.name} · {v.entries.length}문항
          </h2>
          <ProblemPaperView
            paper={v.paper} items={v.items} imageUrls={imageUrls} design={DESIGN} fontFallback={fontFallback}
            trimWorks booklet bookletDuplex={duplex} cover={withCover ? v.cover : null} onLayout={handlers.get(v.student.id)}
          />
        </section>
      ))}
    </div>
  );
}

/**
 * 인쇄해도 되는가 — 그림·글꼴·쪽 배정이 모두 끝났을 때 참. `readyNow` 는 단추를 누른 순간 다시 묻는다
 * (쪽을 다시 나눠 그림 요소가 새로 생긴 직후에는 앞의 '준비됨' 이 아직 화면에 남아 있다)
 */
export type PrintReadyHandler = (ready: boolean, readyNow: () => boolean) => void;

interface WrongBookPrintProps {
  volumes: readonly WrongBookVolume[];
  duplex: BookletDuplex;
  withCover: boolean;
  onReadyChange: PrintReadyHandler;
}

/**
 * 학생용 오답 모음집 여러 권 — 중철 책자를 학생마다 한 권씩 이어 그린다(권마다 새 장에서 시작한다).
 *
 * 다 준비되기 전에는 통째로 `data-no-print` 다 — Cmd/Ctrl+P 로 그림·글꼴이 빠진 책이 나가지 않게.
 * @param props - 권들과 인쇄 선택
 * @returns 인쇄 문서
 */
export default function WrongBookPrint({ volumes, duplex, withCover, onReadyChange }: WrongBookPrintProps) {
  // 묻는 작품만 싣는 판정은 권마다 다르다 — 한 권에서 뺀 그림이 다른 권에는 필요할 수 있어 권마다 모은다
  const paths = useMemo(() => [...new Set(volumes.flatMap((v) => imagePathsOf(v.items, { trimWorks: true })))], [volumes]);
  const images = useSignedImageUrls(paths, IMAGE_TIMEOUT_MS);
  const loaded = useImagesReady(useMemo(() => [...images.urls.values()], [images.urls]), IMAGE_TIMEOUT_MS, images.attempt);
  const imagesReady = !images.loading && !loaded.loading;

  // 표지 글자는 권마다 이름이 다르다 — 모든 이름을 이은 표지 하나로 글꼴 조각을 한 번에 청한다
  const coverForFonts = useMemo(() => (withCover && volumes.length > 0 ? {
    ...volumes[0].cover,
    title: volumes.map((v) => v.cover.title).join(' '), subtitle: volumes.map((v) => v.cover.subtitle).join('\n'),
  } : null), [withCover, volumes]);
  const coverFontsReady = useCoverFontsReady(coverForFonts, {
    paperTitle: '', year: coverYearOf(volumes[0]?.paper.created_at), teacher: '',
  });

  const base = `${volumes.map((v) => v.student.id).join(',')}|${withCover}|${images.attempt}`;
  const fonts = useLookFonts(DESIGN, imagesReady && coverFontsReady ? base : null);
  const viewKey = `${base}${fonts.fallback ? '|fallback' : ''}`;
  const [settled, setSettled] = useState<SettledBooks>(NOT_SETTLED);
  const handleSettled = useCallback((ok: boolean, failed: readonly string[], settledNow: () => boolean) => {
    setSettled((prev) => (prev.key === viewKey && prev.ok === ok && prev.settledNow === settledNow
      && prev.failed.join('|') === failed.join('|') ? prev : { key: viewKey, ok, failed, settledNow }));
  }, [viewKey]);
  // 미리 받기와 문서가 같은 그림을 함께 놓칠 수 있다 — 주소로 묶어 한 번만 센다
  const brokenUrls = new Set([...loaded.failed, ...(settled.key === viewKey ? settled.failed : [])]);
  const broken = images.missing.length + brokenUrls.size;
  const drawn = imagesReady && coverFontsReady && fonts.sheetsReady;
  const ready = drawn && fonts.ready && broken === 0 && settled.key === viewKey && settled.ok;

  const readyRef = useRef(ready);
  useLayoutEffect(() => {
    readyRef.current = ready;
    return () => { readyRef.current = false; };
  }, [ready]);
  const { settledNow } = settled;
  useEffect(() => {
    const readyNow = () => readyRef.current && settledNow();
    onReadyChange(ready, readyNow);
    return () => onReadyChange(false, readyNow);
  }, [onReadyChange, ready, settledNow]);

  return (
    <div data-no-print={ready ? undefined : true}>
      {imagesReady && broken > 0 && <PaperBrokenImagesNotice count={broken} onRetry={images.reload} />}
      {!drawn ? <PaperLookFontsPending /> : (
        <WrongBookStack
          key={viewKey} volumes={volumes} imageUrls={images.urls} duplex={duplex} withCover={withCover}
          fontFallback={fonts.fallback} onSettled={handleSettled}
        />
      )}
    </div>
  );
}
