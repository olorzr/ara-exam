import type { DailyTestBook } from './catalog';
import type { DailyTestKind, DailyTestPart } from './paths';

/** 화면에서 고른 파일 하나 */
export interface DailyTestPick {
  part: DailyTestPart;
  kind: DailyTestKind;
}

/** 파일 종류의 화면 이름 */
export const DAILY_TEST_KIND_LABEL: Record<DailyTestKind, string> = { test: '테스트지', answer: '정답' };

/**
 * 고른 파일의 화면 이름
 * @param book - 데일리 테스트 책
 * @param pick - 고른 파일
 * @returns 예: `3주 테스트지 · 모양과 촉감`, `전체 정답 · 20주`(단원마다 보는 책은 주 대신 회)
 */
export function dailyTestPickLabel(book: Pick<DailyTestBook, 'weeks' | 'unit'>, { part, kind }: DailyTestPick): string {
  const name = DAILY_TEST_KIND_LABEL[kind];
  if (part === 'all') return `전체 ${name} · ${book.weeks.length}${book.unit}`;
  const topic = book.weeks.find((week) => week.no === part)?.topic;
  return topic ? `${part}${book.unit} ${name} · ${topic}` : `${part}${book.unit} ${name}`;
}
