'use client';

import { useEffect, useState } from 'react';
import ProblemDetailDialog from '@/components/problem-bank/ProblemDetailDialog';
import { Badge } from '@/components/ui/badge';
import { OptionSelect, type SelectOption } from '@/components/ui/option-select';
import { excerptHtml } from '@/lib/html-excerpt';
import { browseVault, EMPTY_VAULT_PICK, type VaultPick } from '@/lib/vault/browse';
import { fetchVaultProblems, fetchVaultSourceHeads } from '@/lib/vault/queries';
import type { Problem } from '@/types/problem-bank';
import type { VaultSourceHead } from '@/types/vault';

/** '전체' 의 값 — 선택 칸은 빈 글자를 값으로 못 쓴다 */
const ALL = '__all__';
/** 목록에 보여 줄 발문 길이 */
const EXCERPT_LENGTH = 90;

const withAll = (label: string, values: string[]): SelectOption[] => [
  { value: ALL, label }, ...values.map((v) => ({ value: v, label: v })),
];

/**
 * 보관함 훑기 — 학년·학기 › 교과서 › 책 종류로 좁히고, 단원(출처)을 누르면 그 문항이 나온다. 문항을 누르면 상세 창이 열린다.
 * @returns 보관함 본문
 */
export default function VaultBrowser() {
  const [heads, setHeads] = useState<VaultSourceHead[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pick, setPick] = useState<VaultPick>(EMPTY_VAULT_PICK);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [problemId, setProblemId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchVaultSourceHeads()
      .then((rows) => { if (alive) setHeads(rows); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);

  if (failed) return <p className="py-10 text-center text-sm text-gray-500">보관함을 불러오지 못했어요. 새로고침해 주세요.</p>;
  if (!heads) return <p className="py-10 text-center text-sm text-gray-400">불러오는 중…</p>;

  const { sources, terms, textbooks, types } = browseVault(heads, pick);
  const total = sources.reduce((sum, s) => sum + s.problemCount, 0);
  const choose = (next: VaultPick) => { setPick(next); setSourceId(null); };
  const read = (value: string) => (value === ALL ? '' : value);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {/* 위 칸을 바꾸면 아래 칸은 푼다 — 남겨 두면 그 학기에 없는 교과서가 걸려 0건이 된다 */}
        <OptionSelect
          ariaLabel="학년 · 학기" value={pick.term || ALL} options={withAll('학년 · 학기 전체', terms)}
          onChange={(v) => choose({ term: read(v), textbook: '', type: '' })}
        />
        <OptionSelect
          ariaLabel="교과서" value={pick.textbook || ALL} options={withAll('교과서 전체', textbooks)}
          onChange={(v) => choose({ ...pick, textbook: read(v), type: '' })}
        />
        <OptionSelect
          ariaLabel="책 종류" value={pick.type || ALL} options={withAll('책 종류 전체', types)}
          onChange={(v) => choose({ ...pick, type: read(v) })}
        />
        <span className="text-xs text-gray-500">{sources.length.toLocaleString()}단원 · {total.toLocaleString()}문항</span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <ul aria-label="단원" className="max-h-[70vh] divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
          {sources.map((s) => (
            <li key={s.id}>
              <button
                type="button" onClick={() => setSourceId(s.id)} aria-current={s.id === sourceId}
                className={`block w-full px-3 py-2 text-left text-sm ${s.id === sourceId ? 'bg-accent-soft font-bold text-ink' : 'hover:bg-gray-50'}`}
              >
                {s.title} <span className="text-xs font-normal text-gray-400">{s.problemCount}</span>
              </button>
            </li>
          ))}
        </ul>
        {sourceId
          ? <VaultProblemList key={sourceId} sourceId={sourceId} onOpen={setProblemId} />
          : <p className="py-10 text-center text-sm text-gray-400">단원을 누르면 문항이 나와요.</p>}
      </div>

      <ProblemDetailDialog problemId={problemId} vault onClose={() => setProblemId(null)} />
    </div>
  );
}

/** 단원 하나의 문항 줄 — `key` 로 마운트되므로 단원이 바뀌면 처음부터 읽는다 */
function VaultProblemList({ sourceId, onOpen }: { sourceId: string; onOpen: (id: string) => void }) {
  const [rows, setRows] = useState<Problem[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchVaultProblems(sourceId)
      .then((data) => { if (alive) setRows(data); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [sourceId]);

  if (failed) return <p className="py-10 text-center text-sm text-gray-500">문항을 불러오지 못했어요.</p>;
  if (!rows) return <p className="py-10 text-center text-sm text-gray-400">불러오는 중…</p>;
  return (
    <ul aria-label="문항" className="divide-y divide-gray-100 rounded-lg border border-gray-200">
      {rows.map((q) => (
        <li key={q.id}>
          <button type="button" onClick={() => onOpen(q.id)} className="block w-full space-y-0.5 px-3 py-2 text-left hover:bg-gray-50">
            <span className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
              <Badge variant="outline">{q.question_type}</Badge>
              <span>{q.number ?? '?'}번</span>
              {q.work_titles.map((title) => <span key={title}>· {title}</span>)}
            </span>
            <span className="block text-sm text-gray-900">{excerptHtml(q.stem_html, EXCERPT_LENGTH) || '글 없이 그림만 있는 문항'}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
