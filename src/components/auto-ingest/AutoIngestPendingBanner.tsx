'use client';

import Link from 'next/link';
import { Camera } from 'lucide-react';
import { myPendingJobs, useAutoIngestList } from '@/hooks/useAutoIngestList';

/**
 * 기출 시험지 목록 위 띠 — 내가 확인할 사진 전사 초안이 있으면 그 수와 링크.
 * 없거나 못 읽으면 아무것도 그리지 않는다(목록 화면을 막지 않는다).
 * @returns 띠 또는 null
 */
export default function AutoIngestPendingBanner() {
  const { jobs, loading, error } = useAutoIngestList();
  const pending = myPendingJobs(jobs);
  if (loading || error || pending.length === 0) return null;
  return (
    <aside
      aria-label="확인할 사진 전사 초안"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <Camera className="size-4 shrink-0" aria-hidden="true" />
      <p>
        내신 분석 사진으로 만든 기출 초안 <strong>{pending.length}개</strong>가 확인을 기다려요.
      </p>
      <Link href="/problems/auto-ingest" className="font-bold underline underline-offset-2">확인하러 가기</Link>
    </aside>
  );
}
