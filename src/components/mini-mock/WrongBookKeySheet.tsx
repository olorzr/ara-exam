'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { A4Document, CompactPageHeader } from '@/components/print';
import ExamPrintHeader from '@/components/exam/ExamPrintHeader';
import PaperPreviewScroll from '@/components/problem-paper/PaperPreviewScroll';
import { useDocumentFontsReady } from '@/hooks/useDocumentFontsReady';
import { useDocumentImages } from '@/hooks/useDocumentImages';
import { formatAnswer } from '@/lib/problem-paper/answers';
import type { WrongBookVolume } from '@/lib/mini-mock/wrong-book';
import type { PrintReadyHandler } from './WrongBookPrint';

/** 로고·글꼴을 기다리는 기한 — 넘기면 연다(모양만 바뀌고 정답은 그대로 나간다) */
const READY_TIMEOUT_MS = 8_000;

interface WrongBookKeySheetProps {
  volumes: readonly WrongBookVolume[];
  /** 묶음 이름 — `27년 1~4회` */
  label: string;
  onReadyChange: PrintReadyHandler;
}

/** 학생 한 명의 정답 칸 — 책 번호 · 정답 · 원래 회차와 번호 */
function StudentAnswers({ volume }: { volume: WrongBookVolume }) {
  const { student, entries } = volume;
  return (
    <div className="wrong-key">
      <p className="wrong-key__name">
        <b>{student.name}</b>
        <span>{[student.grade, ...student.classNames.slice(0, 1), `${entries.length}문항`].join(' · ')}</span>
      </p>
      <ol className="wrong-key__grid">
        {entries.map((entry, i) => (
          <li key={entry.label} className="wrong-key__cell">
            <span className="wrong-key__no">{i + 1}</span>
            <span className="wrong-key__answer">
              {formatAnswer(entry.snapshot.question_type, entry.snapshot.answer, entry.snapshot.choices.length)}
            </span>
            <span className="wrong-key__from">{entry.label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * 선생님용 정답표 — A4 낱장, 학생마다 한 덩어리. 책과 같은 차례·같은 번호다(같은 `entries` 로 그린다).
 *
 * 해설은 싣지 않는다 — 회차 문제지의 교사용 판에 있다. 쪽 배정·로고·글꼴이 다 오기 전에는 `data-no-print` 다.
 * @param props - 책들과 묶음 이름, 인쇄 준비 알림
 * @returns 인쇄 문서
 */
export default function WrongBookKeySheet({ volumes, label, onReadyChange }: WrongBookKeySheetProps) {
  const title = `오답 모음집 ${label} 정답표 (선생님용)`;
  const blocks = useMemo(() => volumes.map((v) => <StudentAnswers key={v.student.id} volume={v} />), [volumes]);
  const rootRef = useRef<HTMLDivElement>(null);
  const [laidOut, setLaidOut] = useState(false);
  const { settled, failed, recheck, settledNow } = useDocumentImages(rootRef, 0, laidOut, READY_TIMEOUT_MS);
  const handleLayout = useCallback(() => { setLaidOut(true); recheck(); }, [recheck]);
  const fontsReady = useDocumentFontsReady();
  const [fontsLate, setFontsLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setFontsLate(true), READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);
  // 정답표의 그림은 로고뿐이다 — 못 받았으면 로고 없이 연다
  const noLogo = failed.length > 0;
  const ready = laidOut && (settled || noLogo) && (fontsReady || fontsLate);
  useEffect(() => {
    const readyNow = () => ready && (noLogo || settledNow());
    onReadyChange(ready, readyNow);
    return () => onReadyChange(false, readyNow);
  }, [onReadyChange, ready, noLogo, settledNow]);

  return (
    <div ref={rootRef} data-no-print={ready ? undefined : true}>
      <PaperPreviewScroll>
        <A4Document
          onLayout={handleLayout}
          blocks={blocks}
          firstPageHeader={<ExamPrintHeader title={title} />}
          laterPageHeader={<CompactPageHeader title={title} />}
        />
      </PaperPreviewScroll>
    </div>
  );
}
