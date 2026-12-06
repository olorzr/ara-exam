'use client';

import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useDocumentFontsReady, useFontsReadyFor } from '@/hooks/useDocumentFontsReady';
import { useIsoLayoutEffect } from '@/hooks/useIsoLayoutEffect';
import type { FontFaceFilter } from '@/lib/print/fonts-ready';
import { fitWideTables, isMeasureCopy, type MeasuredZooms } from '@/lib/problem-paper/fit-wide-tables';

/** 답지 한 벌의 표 배율 기억 — 측정용 사본이 적고 낱장이 읽는다 — 와 그 문서가 기다릴 글꼴 */
interface FitTableScopeValue {
  store: MeasuredZooms;
  fontFilter: FontFaceFilter | null;
}
const FitTableScopeContext = createContext<FitTableScopeValue | null>(null);

/**
 * 답지 문서 하나를 감싸 표 배율 기억을 그 문서의 수명에 묶는다(코덱스 13R — 탭 전체에 두면 닫은 답지의 조각까지 남는다).
 * 감싸지 않으면 조각마다 스스로 잰다(중철 미리보기에서만 배율이 조금 다를 수 있다).
 * @param props.children - 감쌀 문서
 * @param props.fontFilter - 이 글꼴이 오면 다시 맞춘다(없으면 모든 글꼴) — 웹 글꼴을 거의 안 쓰는 문서(시험지 디자인의
 *   대체 글꼴은 옛한글 글꼴만). 전부 보면 그 문서가 안 쓰는 글꼴이 멈춰 있을 때 옛한글 글꼴이 와도 다시 안 맞춘다(코덱스 12R)
 * @returns 기억을 내려 주는 공급자
 */
export function FitTableScope({ children, fontFilter = null }: { children: ReactNode; fontFilter?: FontFaceFilter | null }) {
  const [store] = useState<MeasuredZooms>(() => new Map());
  const value = useMemo(() => ({ store, fontFilter }), [store, fontFilter]);
  return <FitTableScopeContext.Provider value={value}>{children}</FitTableScopeContext.Provider>;
}

interface FitTablesHtmlProps {
  /** 정화를 마친 HTML — 여기서 다시 정화하지 않는다 */
  html: string;
}

/**
 * 표가 든 해설 조각 — 그린 뒤 넓은 표를 단 폭에 맞춰 줄인다(`fitWideTables`, 2단 답지). 표 없는 조각에는 쓰지 않는다
 * (글꼴 감시가 조각마다 붙으면 큰 책에서 느려진다, 코덱스 13R — `AnswerKeyBlocks` 의 `PartHtml`).
 *
 * 인쇄 엔진은 측정용 사본에도 이 컴포넌트를 그리고 그 높이 변화를 감시하므로, 줄인 높이로 다시 잰다. 낱장은 측정용
 * 사본이 구한 배율을 그대로 쓴다(중철 미리보기처럼 줄여 보이는 낱장에서 따로 재면 배율이 달라진다).
 * 글꼴이 오면(폭이 바뀐다 — 감싼 문서가 고른 글꼴만 보라 하면 그것만) · 그림이 뜨면 다시 맞춘다.
 * ⚠️ `dangerouslySetInnerHTML` 객체는 메모한다 — 새 객체면 React 가 안쪽을 갈아 끼워 줄인 배율이 말없이 사라진다(0.9.72 규약).
 * @param props - HTML
 * @returns 조각 요소
 */
export default function FitTablesHtml({ html }: FitTablesHtmlProps) {
  const ref = useRef<HTMLDivElement>(null);
  const scope = useContext(FitTableScopeContext);
  const store = scope?.store;
  const fontFilter = scope?.fontFilter ?? null;
  const allReady = useDocumentFontsReady();
  const wantedReady = useFontsReadyFor(fontFilter);
  const fontsReady = fontFilter ? wantedReady : allReady;
  const inner = useMemo(() => ({ __html: html }), [html]);

  useIsoLayoutEffect(() => {
    const root = ref.current;
    if (!root || !root.querySelector('table')) return undefined;
    // 열쇠는 조각 HTML — 측정용 사본이 구한 배율을 낱장이 그대로 쓴다(fit-wide-tables.ts)
    fitWideTables(root, html, store);
    // 그림이 뜨면 다시 — 낱장은 한 프레임 미뤄 측정용 사본이 새 배율을 적은 뒤에 읽는다(어느 쪽 load 가 먼저일지 모른다)
    let frame = 0;
    const refit = isMeasureCopy(root)
      ? () => fitWideTables(root, html, store)
      : () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => fitWideTables(root, html, store)); };
    const images = Array.from(root.querySelectorAll('img'));
    images.forEach((img) => img.addEventListener('load', refit));
    return () => {
      cancelAnimationFrame(frame);
      images.forEach((img) => img.removeEventListener('load', refit));
    };
  }, [inner, html, store, fontsReady]);

  return <div ref={ref} dangerouslySetInnerHTML={inner} />;
}
