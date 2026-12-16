'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { BookletDuplex } from '@/lib/print/booklet';
import type { PaperDesign } from '@/lib/problem-paper/paper-look';
import { miniMockPrintDefaults } from '@/lib/mini-mock/editions';
import {
  designFromSearch, readBookletDuplex, readPaperDesign, readPaperPrintLayout, readPaperTrimWorks,
  subscribePaperDesign, subscribePaperTrimWorks, trimFromSearch, writeBookletDuplex, writePaperDesign, writePaperPrintLayout, writePaperTrimWorks,
  type PaperPrintLayout,
} from '@/lib/problem-paper/print-layout-pref';

/**
 * 문제지 인쇄 화면의 기억해 두는 선택 넷 — 인쇄 방식(낱장·중철), 중철의 양면 넘김 방향(짧은 쪽·긴 쪽),
 * '복합 지문은 묻는 작품만 인쇄', 시험지 디자인(기본·수능형·내신형).
 *
 * 처음 값은 lazy 초기화로 읽는다 — 효과에서 읽으면 `react-hooks/set-state-in-effect` 에 걸리고,
 * 이 앱은 로그인 게이트 때문에 페이지 내용이 서버에서 그려지지 않아 수화가 어긋날 자리도 없다.
 *
 * 디자인·'묻는 작품만' 은 차례대로 정한다: 이 화면에서 고른 값 → 주소(`?design=exam&trim=1`) → 문제지가 정한 값
 * (확정한 미니 모의고사 문제지 — 문제지 id 로 물은 답, `miniMockPrintDefaults`, 어느 목록에서 열어도 같게, 코덱스 r36·r38) → 브라우저에 기억한 값.
 * 주소는 `useSearchParams()` 로 읽는다 — `window.location` 은 링크로 넘어온 첫 렌더 때 아직 출발 화면의 주소다.
 * 다른 탭이 바꾼 '묻는 작품만'·디자인은 기억한 값만 바꾼다 — 주소·문제지가 정한 화면은 그 값을 지킨다(코덱스 r36).
 * 정한 것이 없는 화면은 다른 탭을 따라간다(코덱스 r31).
 * 문제지를 다 읽었는데 미니 모의고사인지 못 물었으면(`null`) 주소가 둘 다 정하지 않은 한 `identityBlocked` — 인쇄를 잠그고
 * 다시 묻거나 그대로 인쇄할지 고르게 한다(`skipIdentity`). 모른 채 기억한 설정으로 인쇄하면 여는 길마다 다른 시험지가 나간다(코덱스 r66)
 * @param isMiniMock - 확정한 미니 모의고사 문제지인가(`usePaperLoad` 의 `miniMock`, 아직 다 안 읽었으면 undefined, 못 물었으면 null)
 * @returns 지금 값과 바꾸는 함수(바꾸면 브라우저에 남긴다)
 */
export function usePaperPrintPrefs(isMiniMock?: boolean | null) {
  const search = useSearchParams().toString();
  const [identitySkipped, setIdentitySkipped] = useState(false);
  const skipIdentity = useCallback(() => setIdentitySkipped(true), []);
  const identityBlocked = isMiniMock === null && !identitySkipped
    && (designFromSearch(search) === null || trimFromSearch(search) === null);
  const paperDefaults = miniMockPrintDefaults(isMiniMock);
  const fixedDesign = designFromSearch(search) ?? paperDefaults?.design ?? null;
  const fixedTrim = trimFromSearch(search) ?? paperDefaults?.trim ?? null;
  const [printLayout, setPrintLayout] = useState<PaperPrintLayout>(readPaperPrintLayout);
  const [bookletDuplex, setBookletDuplex] = useState<BookletDuplex>(readBookletDuplex);
  const [storedTrim, setStoredTrim] = useState<boolean>(readPaperTrimWorks);
  const [storedDesign, setStoredDesign] = useState<PaperDesign>(readPaperDesign);
  const [chosenTrim, setChosenTrim] = useState<boolean | null>(null);
  const [chosenDesign, setChosenDesign] = useState<PaperDesign | null>(null);
  /** 주소·문제지가 '묻는 작품만'·디자인을 정했는가 — 다른 탭의 바꿈을 받을 때 본다 */
  const trimFixedRef = useRef(fixedTrim !== null);
  const designFixedRef = useRef(fixedDesign !== null);
  useEffect(() => { trimFixedRef.current = fixedTrim !== null; }, [fixedTrim]);
  useEffect(() => { designFixedRef.current = fixedDesign !== null; }, [fixedDesign]);
  useEffect(() => subscribePaperTrimWorks((on) => {
    setStoredTrim(on);
    if (!trimFixedRef.current) setChosenTrim(null);
  }), []);
  // 디자인도 같은 규칙 — 정한 것이 없는 화면은 다른 탭을 따라가고, 주소·문제지가 정한 화면은 지금 선택을 지킨다(코덱스 r37)
  useEffect(() => subscribePaperDesign((next) => {
    setStoredDesign(next);
    if (!designFixedRef.current) setChosenDesign(null);
  }), []);

  const changePrintLayout = useCallback((next: PaperPrintLayout) => {
    setPrintLayout(next);
    writePaperPrintLayout(next);
  }, []);

  const changeBookletDuplex = useCallback((next: BookletDuplex) => {
    setBookletDuplex(next);
    writeBookletDuplex(next);
  }, []);

  const changeTrimWorks = useCallback((on: boolean) => {
    setChosenTrim(on);
    writePaperTrimWorks(on);
  }, []);

  const changeDesign = useCallback((next: PaperDesign) => {
    setChosenDesign(next);
    writePaperDesign(next);
  }, []);

  return {
    printLayout, changePrintLayout, bookletDuplex, changeBookletDuplex,
    trimWorks: chosenTrim ?? fixedTrim ?? storedTrim, changeTrimWorks,
    design: chosenDesign ?? fixedDesign ?? storedDesign, changeDesign,
    identityBlocked, skipIdentity,
  };
}
