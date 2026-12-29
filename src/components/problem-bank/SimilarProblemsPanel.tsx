'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { useSimilarProblems } from '@/hooks/useSimilarProblems';
import { excerptHtml } from '@/lib/html-excerpt';
import { sourceLabelWithNumber } from '@/lib/problem-bank/source-label';
import type { SimilarGroup, SimilarProblem } from '@/lib/problem-bank/similar-queries';

/** 접힌 단에서 보여 줄 줄 수 */
const FOLDED_ROWS = 5;
/** 줄에 보여 줄 발문 길이 */
const EXCERPT_LENGTH = 70;

/** 상세 창이 열 문항 */
export interface DetailTarget {
  id: string;
  /** 비공개 보관함 문항인가 */
  vault: boolean;
}

interface SimilarProblemsPanelProps {
  problemId: string;
  /** 기준 문항이 보관함 문항인가 */
  vault?: boolean;
  /** 줄을 눌렀다 — 상세 창이 그 문항으로 넘어간다 */
  onOpen: (target: DetailTarget) => void;
}

/**
 * 비슷한 문제 — 같은 작품 · 같은 문법 · 같은 소단원 안에서 가까운 것부터 세 단으로 보인다(sql/148).
 * 이어진 문항이 없으면 아무것도 그리지 않는다(낱개 어휘 문항처럼 견줄 울타리가 없는 문항).
 */
export default function SimilarProblemsPanel({ problemId, vault = false, onOpen }: SimilarProblemsPanelProps) {
  const { groups, loading, failed } = useSimilarProblems(problemId, vault);
  if (loading) return <p className="border-t border-gray-100 pt-3 text-xs text-gray-400">비슷한 문제를 찾는 중…</p>;
  if (failed) return <p className="border-t border-gray-100 pt-3 text-xs text-amber-700">비슷한 문제를 불러오지 못했어요.</p>;
  if (groups.length === 0) return null;
  return (
    <section aria-label="비슷한 문제" className="space-y-3 border-t border-gray-100 pt-3">
      <h3 className="text-sm font-bold text-ink">비슷한 문제</h3>
      {/* 문항이 바뀌면 펼친 단도 접는다 */}
      {groups.map((group) => <TierList key={`${problemId}-${group.tier}`} group={group} onOpen={onOpen} />)}
    </section>
  );
}

/** 단 하나 — 앞의 몇 줄만 보이고 나머지는 펼쳐 본다 */
function TierList({ group, onOpen }: { group: SimilarGroup; onOpen: (target: DetailTarget) => void }) {
  const [open, setOpen] = useState(false);
  const rows = open ? group.rows : group.rows.slice(0, FOLDED_ROWS);
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-gray-700">
        {group.title} <span className="text-gray-400">{group.total.toLocaleString()}문항</span>
      </p>
      <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
        {rows.map((row) => <SimilarRow key={row.problem_id} row={row} onOpen={onOpen} />)}
      </ul>
      {group.rows.length > FOLDED_ROWS && (
        <button
          type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          className="text-xs text-primary underline underline-offset-2"
        >
          {open ? '접기' : `${group.rows.length - FOLDED_ROWS}개 더 보기`}
        </button>
      )}
    </div>
  );
}

/** 문항 한 줄 */
function SimilarRow({ row, onOpen }: { row: SimilarProblem; onOpen: (target: DetailTarget) => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen({ id: row.problem_id, vault: row.vault })}
        className="block w-full space-y-0.5 px-3 py-2 text-left hover:bg-gray-50"
      >
        <span className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
          <Badge variant={row.vault ? 'secondary' : 'muted'}>{row.source.source_type}</Badge>
          <span>{sourceLabelWithNumber(row.source, row.number)}</span>
          {row.kind && <span>· {row.kind}</span>}
          {row.focus.map((f) => <span key={f}>· {f}</span>)}
        </span>
        <span className="block text-sm text-gray-900">{excerptHtml(row.stem_html, EXCERPT_LENGTH) || '글 없이 그림만 있는 문항'}</span>
      </button>
    </li>
  );
}
