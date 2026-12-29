import { PaperList } from '@/components/magazine';
import { DAILY_TEST_KIND_LABEL, type DailyTestBook, type DailyTestKind, type DailyTestPick } from '@/lib/daily-test';
import DailyTestPickButton from './DailyTestPickButton';

const KINDS: readonly DailyTestKind[] = ['test', 'answer'];

interface DailyTestWeekListProps {
  book: DailyTestBook;
  /** 지금 보고 있는 파일 */
  picked: DailyTestPick | null;
  onPick: (pick: DailyTestPick) => void;
}

/** 주차·회차별 테스트지 목록 — 줄마다 테스트지·정답을 골라 같은 화면에서 본다 */
export default function DailyTestWeekList({ book, picked, onPick }: DailyTestWeekListProps) {
  return (
    <PaperList as="ol" aria-label={`${book.title} ${book.unit}차별 테스트지`}>
      {book.weeks.map((week) => (
        <li key={week.no} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-2.5">
          <p className="min-w-0 text-[15px] font-semibold break-keep text-ink">{week.no}{book.unit} · {week.topic}</p>
          <div className="ml-auto flex shrink-0 gap-2">
            {KINDS.map((kind) => (
              <DailyTestPickButton key={kind} pick={{ part: week.no, kind }} picked={picked} onPick={onPick}>
                <span><span className="sr-only">{week.no}{book.unit}</span> {DAILY_TEST_KIND_LABEL[kind]}</span>
              </DailyTestPickButton>
            ))}
          </div>
        </li>
      ))}
    </PaperList>
  );
}
