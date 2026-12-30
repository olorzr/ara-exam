'use client';

import { useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { useSimilarProblems } from '@/hooks/useSimilarProblems';
import { excerptHtml } from '@/lib/html-excerpt';
import { sourceLabelWithNumber } from '@/lib/problem-bank/source-label';
import { shapeLabel, type SimilarProblem } from '@/lib/problem-bank/similar-queries';

/** 접힌 채 보여 줄 줄 수 */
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
 * 비슷한 문제 — 유형도 꼴(묻는 것)도 같은 문항만 보인다(sql/149). 같은 작품 · 같은 문법 현상 · 같은 소단원 안에서다.
 * 이어진 문항이 없으면 아무것도 그리지 않는다 — 유형이 아직 안 붙었거나 짝이 없는 문항.
 * (원장님: "비슷한 게 없으면 냅둬도 되지만 진짜 비슷한 것만" — 내신 문항에 '같은 유형' · '같은 작품의 다른 문제' 단을 되살리지 말 것)
 * **모의고사 문항만** 아래에 '같은 유형 모의고사' 단이 하나 더 있다(sql/151) — 모의고사는 같은 글이 다시 안 나와서 원장님이 따로 정하셨다.
 */
export default function SimilarProblemsPanel({ problemId, vault = false, onOpen }: SimilarProblemsPanelProps) {
  const { list, mock, mockFailed, loading, failed } = useSimilarProblems(problemId, vault);
  if (loading) return <p className="border-t border-gray-100 pt-3 text-xs text-gray-400">비슷한 문제를 찾는 중…</p>;
  return (
    <>
      {failed && <p className="border-t border-gray-100 pt-3 text-xs text-amber-700">비슷한 문제를 불러오지 못했어요.</p>}
      {/* 문항이 바뀌면 펼친 목록도 접는다 */}
      {list.rows.length > 0 && (
        <SimilarSection title="비슷한 문제" total={list.total}>
          <SimilarRows key={problemId} rows={list.rows} total={list.total} onOpen={onOpen} />
        </SimilarSection>
      )}
      {mock.rows.length > 0 && (
        <SimilarSection title="같은 유형 모의고사" total={mock.total} note={mock.label}>
          <SimilarRows key={problemId} rows={mock.rows} total={mock.total} onOpen={onOpen} hideKind />
        </SimilarSection>
      )}
      {mockFailed && !failed && <p className="border-t border-gray-100 pt-3 text-xs text-amber-700">같은 유형 모의고사를 불러오지 못했어요.</p>}
    </>
  );
}

/** 제목 · 문항 수가 붙은 한 단 */
function SimilarSection({ title, total, note, children }: { title: string; total: number; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2 border-t border-gray-100 pt-3">
      <h3 className="text-sm font-bold text-ink">
        {title} <span className="text-xs font-normal text-gray-400">{total.toLocaleString()}문항</span>
      </h3>
      {note && <p className="text-xs text-gray-500">{note}</p>}
      {children}
    </section>
  );
}

/** 목록 — 앞의 몇 줄만 보이고 나머지는 펼쳐 본다 */
function SimilarRows({ rows, total, onOpen, hideKind = false }: {
  rows: SimilarProblem[]; total: number; onOpen: (target: DetailTarget) => void;
  /** 유형 이름을 제목에 이미 썼다 */
  hideKind?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const shown = open ? rows : rows.slice(0, FOLDED_ROWS);
  return (
    <div className="space-y-1">
      <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
        {shown.map((row) => <SimilarRow key={`${row.vault}-${row.problem_id}`} row={row} onOpen={onOpen} hideKind={hideKind} />)}
      </ul>
      {rows.length > FOLDED_ROWS && (
        <button
          type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          className="text-xs text-primary underline underline-offset-2"
        >
          {open ? '접기' : `${rows.length - FOLDED_ROWS}개 더 보기`}
        </button>
      )}
      {open && total > rows.length && <p className="text-xs text-gray-400">가까운 것부터 {rows.length}문항만 보여요.</p>}
    </div>
  );
}

/** 문항 한 줄 */
function SimilarRow({ row, onOpen, hideKind }: { row: SimilarProblem; onOpen: (target: DetailTarget) => void; hideKind: boolean }) {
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
          {!hideKind && row.kind && <span>· {row.kind}</span>}
          {row.focus.map((f) => <span key={f}>· {shapeLabel(f)}</span>)}
        </span>
        <span className="block text-sm text-gray-900">{excerptHtml(row.stem_html, EXCERPT_LENGTH) || '글 없이 그림만 있는 문항'}</span>
      </button>
    </li>
  );
}
