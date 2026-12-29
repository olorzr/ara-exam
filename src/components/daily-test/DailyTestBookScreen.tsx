'use client';

import { useState } from 'react';
import { PageTitle } from '@/components/magazine';
import {
  DAILY_TEST_KIND_LABEL, dailyTestPath, dailyTestPickLabel, type DailyTestBook, type DailyTestPick,
} from '@/lib/daily-test';
import DailyTestPickButton from './DailyTestPickButton';
import DailyTestViewer from './DailyTestViewer';
import DailyTestWeekList from './DailyTestWeekList';

interface DailyTestBookScreenProps {
  book: DailyTestBook;
}

/** 책 한 권의 화면 — 왼쪽에서 주차·회차를 고르면 오른쪽에 테스트지가 펼쳐진다(좁은 화면은 위아래) */
export default function DailyTestBookScreen({ book }: DailyTestBookScreenProps) {
  const [picked, setPicked] = useState<DailyTestPick | null>(null);
  const path = picked && dailyTestPath(book, picked.part, picked.kind);
  // 펼친 것이 있으면 종이에는 테스트지만 찍는다
  const noPrint = picked ? true : undefined;

  return (
    <div className="space-y-4">
      <div data-no-print={noPrint} className="border-b-2 border-ink pb-3">
        <PageTitle eyebrow="DAILY TEST">{book.title}</PageTitle>
        <p className="mt-1 text-sm text-gray-500">
          테스트지나 정답을 누르면 이 화면에 바로 보여요. [인쇄]를 누르면 그대로 뽑혀요.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {(['test', 'answer'] as const).map((kind) => (
            <DailyTestPickButton key={kind} pick={{ part: 'all', kind }} picked={picked} onPick={setPicked}>
              전체 {DAILY_TEST_KIND_LABEL[kind]}
            </DailyTestPickButton>
          ))}
        </div>
      </div>

      <div className="daily-test-layout grid items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]">
        <div data-no-print={noPrint} className="min-w-0 max-lg:order-2">
          <DailyTestWeekList book={book} picked={picked} onPick={setPicked} />
        </div>
        {picked && path ? (
          <DailyTestViewer key={path} path={path} label={dailyTestPickLabel(book, picked)} />
        ) : (
          <p className="rounded-lg border border-dashed border-gray-300 px-4 py-24 text-center text-sm break-keep text-gray-500 max-lg:hidden">
            {book.unit}차의 테스트지나 정답을 누르면 여기에 보여요.
          </p>
        )}
      </div>
    </div>
  );
}
