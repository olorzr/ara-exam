'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { PageTitle } from '@/components/magazine';
import AutoIngestJobTable from '@/components/auto-ingest/AutoIngestJobTable';
import { useAutoIngestList } from '@/hooks/useAutoIngestList';
import { reviewErrorMessage } from '@/lib/auto-ingest/review-view';

/**
 * 사진 전사 확인 목록 (`/problems/auto-ingest`, 2026-12-23).
 *
 * 관리자센터 내신 분석에 올린 시험지 사진으로 서버가 만든 기출 초안이 여기 모인다. 선생님은 자기 것, 원장님은 모두 본다.
 * '확인 기다림' 줄을 누르면 사진과 초안을 나란히 보고 고친 뒤 문제은행에 넣는다(넣기 전에는 은행에 아무것도 없다).
 */
export default function AutoIngestListPage() {
  const { jobs, isAdmin, loading, error, reload } = useAutoIngestList();

  return (
    <div className="mx-auto max-w-[1080px] space-y-4">
      <div className="border-b-2 border-ink pb-3">
        <PageTitle eyebrow="PROBLEM BANK">사진 전사 확인</PageTitle>
        <p className="mt-1 text-sm text-gray-500">
          관리자센터 내신 분석에 올린 시험지 사진으로 기출 초안을 만들어 두었어요. 확인하고 넣어야 문제은행에 들어가요.
          확인 기한은 만든 날부터 30일이에요.{' '}
          <Link href="/problems/sources" className="underline underline-offset-2">기출 시험지 목록으로</Link>
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-12" role="status" aria-label="불러오는 중">
          <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
        </div>
      ) : error ? (
        <Card>
          <CardContent className="space-y-3 py-12 text-center text-sm text-gray-600">
            <p role="alert">{reviewErrorMessage(error)}</p>
            <Button type="button" variant="outline" size="sm" onClick={reload}>다시 읽기</Button>
          </CardContent>
        </Card>
      ) : jobs.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-gray-500">
            확인할 초안이 없어요. 내신 분석에 시험지 사진을 올리면 차례가 될 때 초안이 여기 생겨요.
          </CardContent>
        </Card>
      ) : (
        <AutoIngestJobTable jobs={jobs} showOwner={isAdmin} />
      )}
    </div>
  );
}
