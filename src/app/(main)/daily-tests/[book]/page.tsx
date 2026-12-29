'use client';

import { useParams } from 'next/navigation';
import DailyTestBookScreen from '@/components/daily-test/DailyTestBookScreen';
import { PageTitle } from '@/components/magazine';
import { Card, CardContent } from '@/components/ui/card';
import { findDailyTestBook } from '@/lib/daily-test';

/**
 * 자체교재 한 권의 주차·회차별 테스트지 (`/daily-tests/[book]`, 2026-12-29).
 * 테스트지와 정답을 골라 같은 화면에서 보고 인쇄한다. 성적은 학원 시스템의 주간 테스트에 적는다.
 */
export default function DailyTestBookPage() {
  const params = useParams<{ book: string }>();
  const book = findDailyTestBook(params?.book ?? '');

  // 책을 옮기면 앞 책에서 고른 주차가 남지 않게 새로 띄운다
  if (book) return <DailyTestBookScreen key={book.slug} book={book} />;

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
