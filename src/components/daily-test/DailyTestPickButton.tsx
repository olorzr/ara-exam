import type { ReactNode } from 'react';
import { FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { DailyTestPick } from '@/lib/daily-test';

interface DailyTestPickButtonProps {
  pick: DailyTestPick;
  /** 지금 보고 있는 파일 */
  picked: DailyTestPick | null;
  onPick: (pick: DailyTestPick) => void;
  children: ReactNode;
}

/** 테스트지·정답을 같은 화면에 펼치는 단추. 보고 있는 것은 칠해서 표시한다 */
export default function DailyTestPickButton({ pick, picked, onPick, children }: DailyTestPickButtonProps) {
  const active = picked?.part === pick.part && picked.kind === pick.kind;
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onPick(pick)}
      className={cn(
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-sm font-semibold',
        active ? 'bg-ink text-white' : 'text-ink underline underline-offset-2 hover:bg-ink/5',
      )}
    >
      <FileText className="h-4 w-4" aria-hidden="true" />
      {children}
    </button>
  );
}
