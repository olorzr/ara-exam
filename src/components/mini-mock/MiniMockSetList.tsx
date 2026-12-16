'use client';

import { useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { miniMockRoundLabel } from '@/lib/mini-mock/editions';
import { MINI_MOCK_FIRST_YEAR, MINI_MOCK_LAST_YEAR, MINI_MOCK_MAX_ROUND } from '@/lib/mini-mock/next-round';
import type { MiniMockSetSummary } from '@/lib/mini-mock/preview';
import { cn } from '@/lib/utils';

interface MiniMockSetListProps {
  sets: MiniMockSetSummary[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** [이번 회차 뽑기] 처음 값 — 받는 범위 안에 남은 회차가 없거나 목록을 아직 못 읽었으면 null(칸을 비워 둔다) */
  suggestion: { year: number; round: number } | null;
  busy: boolean;
  /** 뽑기 — 성공했는지 돌려준다(성공하면 손댄 칸을 버리고 다음 회차 제안으로 돌아간다) */
  onGenerate: (year: number, round: number) => Promise<boolean>;
}

/**
 * 회차 목록과 [이번 회차 뽑기].
 *
 * 평소엔 아침 브리핑이 3주 앞 회차를 뽑아 두므로 목록에서 고르기만 하면 된다.
 * @param props - 목록·선택·뽑기
 * @returns 목록
 */
export default function MiniMockSetList({ sets, selectedId, onSelect, suggestion, busy, onGenerate }: MiniMockSetListProps) {
  const initialYear = suggestion ? String(suggestion.year) : '';
  const initialRound = suggestion ? String(suggestion.round) : '';
  const [year, setYear] = useState(initialYear);
  const [round, setRound] = useState(initialRound);
  const [edited, setEdited] = useState(false);
  // 손댄 차례 — 뽑기를 기다리는 사이 칸을 고쳤으면 성공해도 그 값을 버리지 않는다(코덱스 13R)
  const editSeq = useRef(0);
  const touch = () => { editSeq.current += 1; setEdited(true); };
  // 손대기 전에는 처음 값을 따라간다(목록이 늦게 와도 맞는 다음 회차로)
  const shownYear = edited ? year : initialYear;
  const shownRound = edited ? round : initialRound;

  return (
    <aside aria-label="미니 모의고사 회차" className="space-y-3">
      <form
        className="flex flex-wrap items-end gap-2 rounded-md border border-gray-200 bg-white p-3"
        onSubmit={(e) => {
          e.preventDefault();
          // 뽑기에 성공하면 손댄 값을 버리고 다음 회차 제안으로 돌아간다 — 목록 길이로 알아채면 목록 상한(120)에 닿은 뒤엔
          //   길이가 그대로라 칸이 방금 뽑은 회차에 머문다. 기다리는 사이 다시 고쳤으면 그 값을 지킨다
          const seq = editSeq.current;
          void onGenerate(Number(shownYear), Number(shownRound)).then((ok) => {
            if (ok && editSeq.current === seq) setEdited(false);
          });
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="mm-year">학원연도</Label>
          <Input
            id="mm-year" type="number" inputMode="numeric" min={MINI_MOCK_FIRST_YEAR} max={MINI_MOCK_LAST_YEAR} className="w-24"
            value={shownYear} onChange={(e) => { touch(); setYear(e.target.value); setRound(shownRound); }}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="mm-round">회차</Label>
          <Input
            id="mm-round" type="number" inputMode="numeric" min={1} max={MINI_MOCK_MAX_ROUND} className="w-20"
            value={shownRound} onChange={(e) => { touch(); setRound(e.target.value); setYear(shownYear); }}
          />
        </div>
        <Button type="submit" disabled={busy || shownYear === '' || shownRound === ''}>이 회차 뽑기</Button>
      </form>

      {sets.length === 0 ? (
        <p className="text-sm text-gray-500">아직 뽑은 회차가 없어요.</p>
      ) : (
        <ul className="space-y-1">
          {sets.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                aria-current={s.id === selectedId ? 'true' : undefined}
                onClick={() => onSelect(s.id)}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm',
                  s.id === selectedId ? 'border-ink bg-accent-soft' : 'border-gray-200 bg-white hover:bg-muted',
                )}
              >
                <span className="font-semibold">{miniMockRoundLabel(s.year, s.round)}</span>
                {s.status === 'confirmed' ? <Badge variant="ok">확정</Badge> : <Badge variant="warn">확인 필요</Badge>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
