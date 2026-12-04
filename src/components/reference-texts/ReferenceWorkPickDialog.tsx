'use client';

import { useCallback, useRef, useState } from 'react';
import { Library } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { fetchWorkFacets, type WorkFacet } from '@/lib/problem-bank/facets';
import WorkPickBody, { type PickedWork } from './WorkPickBody';

interface ReferenceWorkPickDialogProps {
  onPick: (work: PickedWork) => void;
}

/** 작품 전문은 평가문제집에서 옮겨 적은 작품도 고른다 — 문제 은행의 숨김과 상관없다(2026-11-05) */
const fetchEveryWork = () => fetchWorkFacets(true);

/**
 * '작품 고르기' 단추와 문제 은행 작품 창.
 *
 * 고르면 제목·지은이 칸이 채워지고 창이 닫힌다. 칸은 그대로 손으로 고칠 수 있다 —
 * 문제 은행에 아직 없는 작품도 올릴 수 있어야 한다.
 * 작품 목록은 **열 때마다** 다시 묻는다 — 탭 캐시(5분)가 있어 대개 요청이 없고, 서버 캐시는 뒤에서 갱신되므로(sql/121)
 *    처음 읽은 값을 계속 들고 있으면 창을 다시 열어도 새 작품이 안 든다(코덱스 sql/121 3R). 다시 읽는 동안·실패해도
 *    읽어 둔 목록은 그대로 보인다(실패 안내는 목록이 없을 때만).
 * @param props - 고른 작품 콜백
 * @returns 단추와 창
 */
export default function ReferenceWorkPickDialog({ onPick }: ReferenceWorkPickDialogProps) {
  const [open, setOpen] = useState(false);
  const [facets, setFacets] = useState<WorkFacet[] | null>(null);
  const [failed, setFailed] = useState(false);
  /** 늦게 온 옛 응답이 새 응답을 덮지 않게 — 마지막으로 시작한 읽기만 반영한다 */
  const seqRef = useRef(0);

  const load = useCallback(() => {
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    setFailed(false);
    fetchEveryWork()
      .then((next) => { if (seqRef.current === seq) setFacets(next); })
      .catch(() => { if (seqRef.current === seq) setFailed(true); });
  }, []);

  const openDialog = () => {
    load();
    setOpen(true);
  };

  const pick = (work: PickedWork) => {
    onPick(work);
    setOpen(false);
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={openDialog}>
        <Library className="h-3.5 w-3.5" />
        <span className="ml-1">문제 은행에서 작품 고르기</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogTitle className="text-base">작품 고르기</DialogTitle>
          <DialogDescription>
            문제 은행에 쌓인 작품에서 고르면 기출과 같은 표기로 제목·지은이가 들어가요.
          </DialogDescription>
          <WorkPickBody facets={facets} failed={failed && !facets} onRetry={load} onPick={pick} />
        </DialogContent>
      </Dialog>
    </>
  );
}
