import { AlertTriangle, Ban, Info } from 'lucide-react';
import type { AutoIngestWarning, WarningLevel } from '@/lib/auto-ingest/types';

/** 단계마다 글·아이콘·색(색만으로 알리지 않게 글을 앞에 붙인다) */
export const WARNING_LOOK: Record<WarningLevel, { label: string; className: string; Icon: typeof Info }> = {
  block: { label: '넣기 막음', className: 'border-red-300 bg-red-50 text-red-800', Icon: Ban },
  warn: { label: '확인', className: 'border-amber-300 bg-amber-50 text-amber-900', Icon: AlertTriangle },
  info: { label: '참고', className: 'border-sky-200 bg-sky-50 text-sky-900', Icon: Info },
};

interface ItemWarningsProps {
  warnings: readonly AutoIngestWarning[];
  /** 대상 이름을 앞에 붙일까(전체 목록) */
  showTarget?: boolean;
}

/**
 * 경고 목록 — 지문·문항 카드 안이나 전체 목록에 쓴다.
 * @param props - 경고들
 * @returns 목록(없으면 아무것도 그리지 않는다)
 */
export default function ItemWarnings({ warnings, showTarget = false }: ItemWarningsProps) {
  if (warnings.length === 0) return null;
  return (
    <ul className="space-y-1">
      {warnings.map((w, i) => {
        const look = WARNING_LOOK[w.level];
        return (
          <li key={`${w.code}-${i}`} className={`flex items-start gap-2 rounded border px-2 py-1 text-xs ${look.className}`}>
            <look.Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              <strong className="mr-1">[{look.label}]</strong>
              {showTarget && w.target && <span className="mr-1 font-medium">{w.target.label} ·</span>}
              {w.message}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
