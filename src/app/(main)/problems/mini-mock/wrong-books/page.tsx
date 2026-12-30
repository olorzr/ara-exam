'use client';

import { useState } from 'react';
import Link from 'next/link';
import { PageTitle } from '@/components/magazine';
import WrongBookScreen from '@/components/mini-mock/WrongBookScreen';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useWrongBook, type WrongBookPick } from '@/hooks/useWrongBook';

/**
 * 미니 모의고사 오답 모음집 (`/problems/mini-mock/wrong-books`, 2026-12-30, sql/152).
 *
 * 4회마다 학생별로 틀린 문항만 모아 중철 책으로 뽑는다. 틀린 번호는 관리자센터 클리닉에서 넣은 성적이다.
 */
export default function WrongBooksPage() {
  const [pick, setPick] = useState<WrongBookPick>(null);
  const { book, loading, failed, reload } = useWrongBook(pick);
  return (
    <div className="space-y-4">
      <div className="border-b-2 border-ink pb-3" data-no-print>
        <PageTitle eyebrow="DAILY TEST">오답 모음집</PageTitle>
        <p className="mt-1 text-sm text-gray-500">
          미니 모의고사 4회마다 학생이 틀린 문항만 모아 다시 풀 책을 만들어요.{' '}
          <Link href="/problems/mini-mock" className="text-primary underline underline-offset-2">미니 모의고사로</Link>
        </p>
      </div>
      {loading && (
        <div className="flex justify-center py-12"><div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" /></div>
      )}
      {failed && (
        <Card><CardContent className="space-y-3 py-12 text-center text-sm text-gray-500">
          <p>오답 모음집을 불러오지 못했어요.</p>
          <Button type="button" variant="outline" size="sm" onClick={reload}>다시 시도</Button>
        </CardContent></Card>
      )}
      {book && <WrongBookScreen book={book} onPick={(year, from) => setPick({ year, from })} onReload={reload} />}
    </div>
  );
}
