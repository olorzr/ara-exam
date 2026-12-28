import { PaperList } from '@/components/magazine';
import SignedFileButton from '@/components/problem-sets/SignedFileButton';
import { dailyTestPath, type DailyTestBook } from '@/lib/daily-test';

interface DailyTestWeekListProps {
  book: DailyTestBook;
}

/** 주차별 테스트지 목록 — 줄마다 테스트지·정답 PDF 를 새 탭으로 연다 */
export default function DailyTestWeekList({ book }: DailyTestWeekListProps) {
  return (
    <PaperList as="ol" aria-label={`${book.title} 주차별 테스트지`}>
      {book.weeks.map((week) => (
        <li key={week.no} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <p className="min-w-0 text-[15px] font-semibold break-keep text-ink">{week.no}주 · {week.topic}</p>
          <div className="ml-auto flex shrink-0 gap-5 text-sm">
            <SignedFileButton path={dailyTestPath(book, week.no, 'test')}>
              <span><span className="sr-only">{week.no}주</span> 테스트지</span>
            </SignedFileButton>
            <SignedFileButton path={dailyTestPath(book, week.no, 'answer')}>
              <span><span className="sr-only">{week.no}주</span> 정답</span>
            </SignedFileButton>
          </div>
        </li>
      ))}
    </PaperList>
  );
}
