'use client';

import { useParams } from 'next/navigation';
import DailyTestWeekList from '@/components/daily-test/DailyTestWeekList';
import { PageTitle } from '@/components/magazine';
import SignedFileButton from '@/components/problem-sets/SignedFileButton';
import { Card, CardContent } from '@/components/ui/card';
import { dailyTestPath, findDailyTestBook } from '@/lib/daily-test';

/**
 * 자체교재 한 권의 주차별 테스트지 (`/daily-tests/[book]`, 2026-12-29).
 * 테스트지와 정답 PDF 를 눌러 새 탭으로 열고 그대로 인쇄한다. 성적은 학원 시스템의 주간 테스트에 적는다.
 */
export default function DailyTestBookPage() {
  const params = useParams<{ book: string }>();
  const book = findDailyTestBook(params?.book ?? '');

  if (!book) {
    return (
      <div className="space-y-4">
        <div className="border-b-2 border-ink pb-3"><PageTitle eyebrow="DAILY TEST">데일리 테스트</PageTitle></div>
        <Card>
          <CardContent className="py-12 text-center text-sm text-gray-500">
            없는 교재예요. 왼쪽 메뉴의 데일리 테스트에서 교재를 골라 주세요.
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="border-b-2 border-ink pb-3">
        <PageTitle eyebrow="DAILY TEST">{book.title}</PageTitle>
        <p className="mt-1 text-sm text-gray-500">
          주차를 골라 누르면 새 탭에 PDF 가 열려요. 그대로 인쇄하면 돼요.
        </p>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <SignedFileButton path={dailyTestPath(book, 'all', 'test')}>전체 테스트지 PDF</SignedFileButton>
          <SignedFileButton path={dailyTestPath(book, 'all', 'answer')}>전체 정답 PDF</SignedFileButton>
        </div>
      </div>
      <DailyTestWeekList book={book} />
    </div>
  );
}
