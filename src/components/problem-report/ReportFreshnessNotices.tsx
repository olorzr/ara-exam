'use client';

import type { ReportFreshness } from '@/hooks/useReportFreshness';
import type { ReportTarget } from '@/lib/problem-report/report-target';

interface ReportFreshnessNoticesProps {
  target: ReportTarget;
  freshness: ReportFreshness;
  /** 보내기 직전 확인을 못 읽었다 */
  unverified: boolean;
  /** 판을 실은 신고가 거절된 뒤 다시 읽기도 못 했다 — 판을 읽어야만 보낼 수 있다(30R) */
  needsRead?: boolean;
  /** 판 확인이 읽은 지금 출처 id — 문항이 다른 출처로 옮겨졌을 수 있어 카드의 출처보다 먼저 쓴다(32R) */
  currentSourceId?: string;
}

/**
 * 지금 문항을 볼 곳 — 지금 출처를 알면 지문 본문까지 보이는 원본 대조 화면, 아니면 문항 편집 화면(26·32R).
 * 바뀜을 보여 줄 때는 판 확인이 읽은 지금 출처만 쓴다(카드의 출처는 옮겨지기 전일 수 있다)
 */
function currentProblemHref(target: Extract<ReportTarget, { kind: 'problem' }>, sourceId: string | undefined): string {
  return sourceId
    ? `/problems/sources/${sourceId}?item=${target.problemId}`
    : `/problems/edit/${target.problemId}`;
}

/**
 * 신고 창의 판 견주기 안내 — 문제지가 바뀜·문항이 지워짐(막는다) · 확인 못 함 · 고쳐짐(알린다).
 * 판 견주기는 창을 연 뒤에 끝나므로 안내 구역을 늘 붙여 두어 초점을 옮기지 않고 읽히게 한다(코덱스 6R).
 * @param props - 대상 · 판 상태 · 확인 못 함
 * @returns 안내 구역
 */
export default function ReportFreshnessNotices({
  target, freshness, unverified, needsRead = false, currentSourceId,
}: ReportFreshnessNoticesProps) {
  return (
    <div aria-live="polite" className="space-y-2">
      {freshness === 'stale' && (
        <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
          이 문제지가 다른 곳에서 바뀌었어요. 화면을 새로 고친 뒤 다시 신고해 주세요.
        </p>
      )}
      {freshness === 'gone' && (
        <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
          화면을 띄운 뒤 이 문항이 지워졌어요(다시 올라왔을 수 있어요). 화면을 새로 고친 뒤 다시 찾아 신고해 주세요.
        </p>
      )}
      {/* 못 읽었거나 기한을 넘겼으면 막지 않되 말없이 넘어가지 않는다(Stop 게이트) */}
      {needsRead && (
        <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
          신고가 거절됐는데 바뀐 내용을 아직 읽지 못했어요. 지금 판을 읽어야 보낼 수 있어요 — 연결을 확인하고 다시 눌러 주세요.
        </p>
      )}
      {!needsRead && (freshness === 'unknown' || unverified) && (
        <p className="rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-600">
          {target.kind === 'paperItem'
            ? '이 문제지가 그사이 바뀌었는지 확인하지 못했어요. 신고에는 문제지에 담긴 모습이 남고, 다른 곳에서 바뀌었으면 신고가 거절돼요.'
            : '그사이 문항이 바뀌었는지 확인하지 못했어요. 신고에는 지금 내용이 남아요 — 원본 쪽과 함께 한 번 확인해 주세요.'}
        </p>
      )}
      {freshness === 'changed' && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
          화면을 띄운 뒤 이 문항(출처·지문 포함)이 고쳐졌어요. 신고에는 지금 내용이 남아요 — 오류가 아직 있는지 확인해 주세요.
          {target.kind === 'problem' && (
            <>
              {' '}
              {/* 새 탭 — 이 창을 닫지 않아 쓰던 글이 남는다(25R) */}
              <a href={currentProblemHref(target, currentSourceId)} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
                지금 문항·지문 보기(새 탭)
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
