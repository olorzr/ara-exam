'use client';

import { useCallback, useEffect, useState } from 'react';
import { openPdfSource, type OpenPdf } from '@/lib/pdf/pdfPages';
import { renderPrintPage } from '@/lib/pdf/pdfPrintImage';
import { signProblemFile } from '@/lib/problem-bank/storage';
import { eitherSignal } from '@/lib/ai/any-signal';
import { withVisibleDeadline } from '@/lib/visible-deadline';
import { withDeadline } from '@/lib/with-deadline';

/** 서명부터 파일을 다 받아 열 때까지의 기한 — 넘기면 [다시 불러오기]를 낸다 */
const LOAD_TIMEOUT_MS = 45_000;
/** 한 쪽을 그리는 기한(화면이 보이는 동안만 센다) — 보통 0.2초다. 그리다 그림 해독 부품을 받는 요청이 멈출 수 있다 */
const PAGE_TIMEOUT_MS = 30_000;

/**
 * 파일을 **다 받은 뒤** 연다. 주소째 pdf.js 에 넘기면 쪽을 그리는 도중에도 내려받아, 연결이 멈추면 끝없이 기다린다.
 * @param path - 버킷 기준 경로
 * @param stopped - 기한이 지났거나 화면을 떠났는가. 그 뒤에 열린 문서는 여기서 닫는다
 * @param signal - 내려받기를 끊는 신호
 */
async function loadPdf(path: string, stopped: () => boolean, signal: AbortSignal): Promise<OpenPdf> {
  const url = await signProblemFile(path);
  if (!url) throw new Error('서명하지 못했어요.');
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`내려받지 못했어요(${res.status}).`);
  const doc = await openPdfSource({ kind: 'file', file: new File([await res.blob()], 'test.pdf') });
  if (stopped()) {
    doc.pdf.destroy();
    throw new Error('그만뒀어요.');
  }
  return doc;
}

/** 인쇄용으로 그린 PDF */
export interface PdfPrintPages {
  /** 지금까지 그린 쪽 그림 주소(`blob:`), 앞쪽부터 */
  pages: string[];
  /** 전체 쪽 수 — 아직 모르면 0 */
  total: number;
  /** 모든 쪽을 다 그렸는가 */
  done: boolean;
  /** 끝까지 그리지 못했는가 */
  failed: boolean;
  /** 처음부터 다시 */
  reload: () => void;
}

const NOTHING = { pages: [] as string[], total: 0, failed: false };

/**
 * 저장소의 PDF 를 쪽마다 인쇄용 그림으로 그려 차례로 내놓는다.
 *
 * PDF 를 화면에 바로 끼우지 않는 까닭은 `usePdfUrlPages` 와 같다 — CSP 가 iframe·object 를 막는다. 그쪽은 읽기용(12쪽까지 ·
 * 작은 JPEG)이고, 여기는 그대로 종이에 찍으므로 모든 쪽을 300dpi 로 그린다. 그림은 `blob:` 주소라 파일을 바꾸거나 화면을
 * 떠나면 놓아준다.
 * @param path - 버킷 기준 경로
 * @returns 그린 쪽들과 상태
 */
export function usePdfPrintPages(path: string): PdfPrintPages {
  const [attempt, setAttempt] = useState(0);
  const key = `${path}#${attempt}`;
  const [stored, setStored] = useState({ key: '', ...NOTHING });

  useEffect(() => {
    let alive = true;
    const leave = new AbortController();
    const made: string[] = [];
    const show = (total: number, failed = false) => {
      if (alive) setStored({ key, pages: [...made], total, failed });
    };

    const draw = async () => {
      const doc = await withDeadline(LOAD_TIMEOUT_MS, (late) => (
        loadPdf(path, () => !alive || late.aborted, eitherSignal(late, leave.signal))
      ));
      try {
        show(doc.numPages);
        for (let page = 1; page <= doc.numPages && alive; page += 1) {
          const blob = await withVisibleDeadline(PAGE_TIMEOUT_MS, renderPrintPage(doc, page));
          if (!alive) return;
          made.push(URL.createObjectURL(blob));
          show(doc.numPages);
        }
      } finally {
        doc.pdf.destroy();
      }
    };
    draw().catch(() => show(0, true));

    return () => {
      alive = false;
      leave.abort();
      made.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [path, key]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const { pages, total, failed } = stored.key === key ? stored : NOTHING;
  return { pages, total, failed, done: !failed && total > 0 && pages.length === total, reload };
}
