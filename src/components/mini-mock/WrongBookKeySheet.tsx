'use client';

import { useMemo } from 'react';
import { A4Document, CompactPageHeader } from '@/components/print';
import ExamPrintHeader from '@/components/exam/ExamPrintHeader';
import PaperPreviewScroll from '@/components/problem-paper/PaperPreviewScroll';
import { formatAnswer } from '@/lib/problem-paper/answers';
import type { WrongBookVolume } from '@/lib/mini-mock/wrong-book';

interface WrongBookKeySheetProps {
  volumes: readonly WrongBookVolume[];
  /** 묶음 이름 — `27년 1~4회` */
  label: string;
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
          <li key={`${entry.round}-${entry.no}`} className="wrong-key__cell">
            <span className="wrong-key__no">{i + 1}</span>
            <span className="wrong-key__answer">
              {formatAnswer(entry.snapshot.question_type, entry.snapshot.answer, entry.snapshot.choices.length)}
            </span>
            <span className="wrong-key__from">{entry.round}회 {entry.no}번</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * 선생님용 정답표 — A4 낱장, 학생마다 한 덩어리. 책과 같은 차례·같은 번호다(같은 `entries` 로 그린다).
 *
 * 해설은 싣지 않는다 — 회차 문제지의 교사용 판에 있다.
 * @param props - 책들과 묶음 이름
 * @returns 인쇄 문서
 */
export default function WrongBookKeySheet({ volumes, label }: WrongBookKeySheetProps) {
  const title = `오답 모음집 ${label} 정답표 (선생님용)`;
  const blocks = useMemo(() => volumes.map((v) => <StudentAnswers key={v.student.id} volume={v} />), [volumes]);
  return (
    <PaperPreviewScroll>
      <A4Document
        blocks={blocks}
        firstPageHeader={<ExamPrintHeader title={title} />}
        laterPageHeader={<CompactPageHeader title={title} />}
      />
    </PaperPreviewScroll>
  );
}
