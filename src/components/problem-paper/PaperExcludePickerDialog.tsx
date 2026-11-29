'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { OwnerScopeTabs } from '@/components/ui/owner-scope-tabs';
import { useCreatorNames } from '@/hooks/useCreatorNames';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useAuth } from '@/lib/auth-context';
import type { OwnerScope } from '@/lib/owner-scope';
import type { ExcludedPaper } from '@/lib/problem-bank/filters';
import { PAPER_EXCLUDE_MAX } from '@/lib/problem-bank/paper-exclusions';
import { fetchPapers, PAPER_LIST_LIMIT } from '@/lib/problem-paper/paper-list';
import type { ProblemPaper } from '@/types/problem-bank';
import PaperPickMeta from './PaperPickMeta';

/** 검색어를 이만큼 멈춘 뒤에 묻는다 */
const SEARCH_DEBOUNCE_MS = 300;

/** 계정이 바뀐 뒤의 체크 씨앗 — 렌더마다 새 배열을 만들지 않게 */
const NO_PAPERS: readonly ExcludedPaper[] = [];

/** 디바운스할 값에서 차례와 찾는 말을 가르는 글자 — 칠 수 없는 글자다 */
const TURN_SEPARATOR = '\u0000';

/** 아래 단추 — 글자가 커져도 창 폭 안에서 띄어쓰기로 꺾인다 */
const FOOTER_BUTTON = 'h-auto min-h-8 max-w-full whitespace-normal break-keep';

/** 찾기 칸 이름 — 제목과 만든 선생님 이름으로 서버에서 찾는다(paper-search.ts) */
const SEARCH_LABEL = '제목 · 선생님 이름으로 찾기';

interface PaperExcludePickerDialogProps {
  open: boolean;
  /** 지금 빼고 있는 문제지 — 체크된 채로 열린다 */
  selected: readonly ExcludedPaper[];
  /**
   * 목록에서 숨길 문제지 — 고치기 화면의 그 문제지 자신. 고르면 그 문제지에 지금 담긴 문항(방금 뺀 것까지)이
   * 아카이브에서 사라져 다시 담을 수 없다('다른 문제지' 빼기는 저장된 담김을 본다, sql/97).
   */
  hidePaperId?: string;
  onClose: () => void;
  /** 고른 문제지로 통째로 바꾼다(아무것도 안 고르면 빈 배열) */
  onApply: (papers: ExcludedPaper[]) => void;
}

/**
 * 담긴 문항을 뺄 문제지 고르기 창 — '내가 만든 것 / 다른 선생님이 만든 것' 탭에서 여럿을 체크해 '빼기' 로 한 번에 정한다.
 *
 * 원장님(2026-11-29): "본인 꺼 위주로 문항을 뺄 테니까 본인 / 다른 선생님 이런 식으로". 목록은 문제지 목록 화면과 **같은
 * 조회**(`fetchPapers` — 만든 사람은 서버에서 거르고, 찾는 말은 제목·선생님 이름)다. 탭을 받아 온 뒤 브라우저에서 나누면
 * 200개 상한에 걸린 목록이 반쪽이 된다(owner-scope.ts). 첫 탭은 내 것이다.
 * 고를 때마다 목록을 다시 읽으면 창 뒤가 계속 바뀌어서, 체크해 두고 '빼기' 로 한 번에 정한다.
 */
export default function PaperExcludePickerDialog({ open, selected, hidePaperId, onClose, onApply }: PaperExcludePickerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      {/* 가로 스크롤 금지 — 줄 글은 꺾이고(PaperPickMeta) 창 몸체(grid)의 칸도 min-w-0 이다 */}
      <DialogContent className="max-h-[85vh] overflow-x-hidden overflow-y-auto sm:max-w-lg">
        <DialogTitle className="text-base">담긴 문항을 뺄 문제지</DialogTitle>
        {/* 창을 열 때마다 처음부터 — 취소한 체크가 다음에 남으면 안 된다 */}
        {open && <AccountScopedBody selected={selected} hidePaperId={hidePaperId} onClose={onClose} onApply={onApply} />}
      </DialogContent>
    </Dialog>
  );
}

/**
 * 계정마다 몸체를 새로 마운트한다 — 창을 연 채 계정이 바뀌면 앞 계정의 목록과 그 목록에서 한 체크까지 버린다(정지 게이트).
 * 체크 씨앗(`selected`)은 **창을 연 계정**의 것이라, 연 뒤 계정이 바뀌면 빈 채로 시작한다 — 앞 계정이 고른 빼기를 되살려
 * 다시 적용하지 않게(정지 게이트). 창이 열릴 때만 마운트되므로 첫 상태가 곧 연 계정이다.
 */
function AccountScopedBody(props: Omit<PaperExcludePickerDialogProps, 'open'>) {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const [openedBy] = useState(userId);
  return <PickerBody key={userId} {...props} selected={openedBy === userId ? props.selected : NO_PAPERS} />;
}

/** 읽어 둔 목록 — 어느 탭·어느 찾는 말의 것인지와 함께 든다. `papers` 가 null 이면 못 읽었다 */
interface LoadedPapers {
  key: string;
  papers: ProblemPaper[] | null;
}

function PickerBody({ selected, hidePaperId, onClose, onApply }: Omit<PaperExcludePickerDialogProps, 'open'>) {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const [scope, setScope] = useState<OwnerScope>('mine');
  const [search, setSearch] = useState('');
  // 탭을 누르거나 글자를 칠 때마다 차례가 오른다 — 열쇠에 넣어, 같은 탭·같은 말로 **돌아왔을 때** 앞서 읽어 둔 목록이
  // 다시 읽는 동안 그대로 고를 수 있게 남지 않게 한다(그 사이 지워진 문제지를 고를 수 있었다, 코덱스 1R).
  // 찾는 말의 차례는 말과 함께 디바운스한다 — 글자마다 다시 읽지 않게
  const [tabTurn, setTabTurn] = useState(0);
  const [typeTurn, setTypeTurn] = useState(0);
  const settled = useDebouncedValue(`${typeTurn}${TURN_SEPARATOR}${search.trim()}`, SEARCH_DEBOUNCE_MS);
  const query = settled.slice(settled.indexOf(TURN_SEPARATOR) + 1);
  // 계정도 열쇠에 — 창을 연 채 계정이 바뀌면 앞 계정의 '내가 만든 것' 이 남지 않게(코덱스 4R)
  const key = `${userId}:${scope}:${tabTurn}:${settled}`;
  // '맞는 문제지가 없어요' 는 못 읽었을 때 거짓말이 된다 — 실패는 null 로 든다
  const [loaded, setLoaded] = useState<LoadedPapers | null>(null);
  // 지도로 든다 — 탭·검색으로 목록이 바뀌어도 앞에서 체크한 문제지가 풀리면 안 된다
  const [picked, setPicked] = useState(() => new Map(selected.map((paper) => [paper.id, paper])));

  // 친 글자가 아직 가라앉지 않았으면(디바운스 중) 읽는 중으로 본다 — 앞 목록을 그 사이 고를 수 있게 남기지 않는다(코덱스 2R)
  const typing = settled.slice(0, settled.indexOf(TURN_SEPARATOR)) !== String(typeTurn);

  useEffect(() => {
    // 치는 중에는 묻지 않는다 — 그 사이 탭을 바꾸면 옛 찾는 말로 묻고, 그 실패가 지금 말의 오류처럼 뜬다(코덱스 9R)
    if (!userId || typing) return;
    let alive = true;
    fetchPapers(scope, userId, query)
      .then((papers) => { if (alive) setLoaded({ key, papers: papers.filter((p) => p.id !== hidePaperId) }); })
      .catch((e) => {
        if (!alive) return;
        toast.error(e instanceof Error && e.message ? e.message : '문제지를 불러오지 못했어요.');
        setLoaded({ key, papers: null });
      });
    return () => { alive = false; };
  }, [key, scope, userId, query, hidePaperId, typing]);

  const current = !typing && loaded?.key === key ? loaded : null;
  const names = useCreatorNames(scope === 'others' && current?.papers ? current.papers.map((p) => p.user_id) : []);

  const toggle = ({ id, title, total_questions }: ProblemPaper) => {
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.delete(id)) return next;
      // 칸을 잠가도 여기서 한 번 더 본다 — 두 번 빠르게 누르면 잠기기 전의 칸이 눌린다
      if (next.size >= PAPER_EXCLUDE_MAX) return prev;
      next.set(id, { id, title, total_questions });
      return next;
    });
  };

  const full = picked.size >= PAPER_EXCLUDE_MAX;

  return (
    <div className="min-w-0 space-y-3">
      <Input
        value={search} placeholder={SEARCH_LABEL} aria-label={SEARCH_LABEL}
        onChange={(e) => { setSearch(e.target.value); setTypeTurn((n) => n + 1); }}
      />
      <OwnerScopeTabs wrap value={scope} onChange={(next) => { setScope(next); setTabTurn((n) => n + 1); }}>
        {current === null ? (
          <div className="flex justify-center py-8">
            <div className="h-6 w-6 animate-spin rounded-full border-b-2 border-primary" />
          </div>
        ) : current.papers === null ? (
          <p className="py-6 text-center text-sm text-gray-500">문제지를 불러오지 못했어요.</p>
        ) : current.papers.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">맞는 문제지가 없어요.</p>
        ) : (
          <ul className="mt-2 max-h-[50vh] space-y-1 overflow-x-hidden overflow-y-auto">
            {current.papers.map((paper) => (
              <li key={paper.id}>
                <label className="flex cursor-pointer items-start gap-2 rounded-md border border-gray-200 p-2.5 hover:bg-gray-50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                  <input
                    type="checkbox" checked={picked.has(paper.id)} onChange={() => toggle(paper)}
                    // 체크된 칸은 상한에 닿아도 풀 수 있어야 한다
                    disabled={full && !picked.has(paper.id)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[color:var(--primary)]"
                  />
                  <PaperPickMeta paper={paper} creator={scope === 'others' ? names.get(paper.user_id) : undefined} />
                </label>
              </li>
            ))}
          </ul>
        )}
      </OwnerScopeTabs>
      {current?.papers && current.papers.length >= PAPER_LIST_LIMIT && (
        <p className="text-xs text-gray-400">최근 {PAPER_LIST_LIMIT}개만 보여요 — 제목이나 선생님 이름으로 찾아 주세요.</p>
      )}
      {full && <p className="text-xs text-gray-500">한 번에 {PAPER_EXCLUDE_MAX}개까지 고를 수 있어요.</p>}
      {/* 좁은 화면·큰 글자에서는 단추가 줄을 바꾼다 — 가로 넘침을 막은 창 안에서 '취소' 가 잘리지 않게(코덱스 15R) */}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onClose} className={FOOTER_BUTTON}>취소</Button>
        <Button type="button" size="sm" onClick={() => onApply([...picked.values()])} className={FOOTER_BUTTON}>
          {picked.size > 0 ? `${picked.size}개 문제지의 문항 빼기` : '빼지 않기'}
        </Button>
      </div>
    </div>
  );
}
