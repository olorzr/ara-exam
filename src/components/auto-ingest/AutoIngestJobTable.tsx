import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { examLabel, stateLabel, type AutoIngestListItem } from '@/lib/auto-ingest/review-view';
import type { AutoIngestState } from '@/lib/auto-ingest/types';

type BadgeVariant = 'warn' | 'info' | 'muted';

const STATE_VARIANT: Partial<Record<AutoIngestState, BadgeVariant>> = { 확인대기: 'warn', 진행중: 'info', 대기: 'muted' };

const DATE_FMT = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' });

const dateText = (iso: string | null) => {
  const t = iso === null ? Number.NaN : Date.parse(iso);
  return Number.isFinite(t) ? DATE_FMT.format(t) : '—';
};

interface AutoIngestJobTableProps {
  jobs: readonly AutoIngestListItem[];
  /** 원장이 보면 남의 작업에 '다른 선생님' 표시 */
  showOwner: boolean;
}

/**
 * 사진 전사 작업 표 — 학교·시험·상태·올린 날·기한. '확인대기' 는 초안 화면으로 가는 링크.
 * @param props - 작업들·주인 표시 여부
 * @returns 표
 */
export default function AutoIngestJobTable({ jobs, showOwner }: AutoIngestJobTableProps) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
      <table className="w-full text-sm">
        <caption className="sr-only">사진 전사 작업 목록</caption>
        <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs text-gray-600">
          <tr>
            <th scope="col" className="px-3 py-2">학교</th>
            <th scope="col" className="px-3 py-2">시험</th>
            <th scope="col" className="px-3 py-2">상태</th>
            <th scope="col" className="px-3 py-2">올린 날</th>
            <th scope="col" className="px-3 py-2">확인 기한</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => {
            const exam = examLabel({ ...job, schoolName: null });
            return (
              <tr key={job.id} className="border-b border-gray-100 last:border-0">
                <th scope="row" className="px-3 py-2 text-left font-medium">
                  {job.schoolName ?? '—'}
                  {showOwner && !job.mine && <span className="ml-1 text-xs font-normal text-gray-500">(다른 선생님)</span>}
                </th>
                <td className="px-3 py-2">
                  {job.status === '확인대기' ? (
                    <Link href={`/problems/auto-ingest/${job.id}`} className="font-medium text-primary underline-offset-2 hover:underline">
                      {exam} <span className="sr-only">초안 확인하기</span>
                    </Link>
                  ) : exam}
                </td>
                <td className="px-3 py-2"><Badge variant={STATE_VARIANT[job.status] ?? 'muted'}>{stateLabel(job.status)}</Badge></td>
                <td className="px-3 py-2 text-gray-600">{dateText(job.createdAt)}</td>
                <td className="px-3 py-2 text-gray-600">{job.status === '확인대기' ? dateText(job.expiresAt) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
