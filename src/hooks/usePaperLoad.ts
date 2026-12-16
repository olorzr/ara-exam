'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { fetchCreatorNames } from '@/lib/creator-names';
import { designFromSearch, trimFromSearch } from '@/lib/problem-paper/print-layout-pref';
import { normalizePaperSettings } from '@/lib/problem-paper/settings';
import { fetchIsMiniMockPaper } from '@/lib/mini-mock/paper-identity';
import type { PaperItemSnapshot, ProblemPaper } from '@/types/problem-bank';

/** 저장된 문제지 한 장을 읽은 결과 */
export interface PaperLoadState {
  paper: ProblemPaper | null;
  items: PaperItemSnapshot[];
  /** 다 읽었는가(실패해도 true — 없는 문제지 안내를 그린다) */
  loaded: boolean;
  /** 문제지를 만든 선생님 이름 — 표지의 '선생님' 줄이 비었을 때 쓴다. 못 읽으면 '' */
  creatorName: string;
  /** 확정한 미니 모의고사 문제지인가(문제지 id 로 물은 답 — 인쇄 처음 값이 이것으로 정해진다). 못 물었으면 null(코덱스 r66) */
  miniMock: boolean | null;
}

/** 읽은 결과 + 미니 모의고사 여부를 다시 묻기(못 물었을 때 인쇄 화면의 [다시 확인]) */
export interface PaperLoad extends PaperLoadState {
  recheckMiniMock: () => void;
  /** 도는 다시 묻기를 버린다 — '이대로 인쇄' 를 고른 뒤 늦게 온 답이 디자인·'묻는 작품만' 을 바꾸지 않게(코덱스 r68) */
  dropMiniMockRecheck: () => void;
}

/** 읽는 사이 문제지가 고쳐지면 다시 읽는 횟수 */
const CONSISTENT_READ_TRIES = 3;

interface PaperRead {
  row: ProblemPaper | null;
  items: PaperItemSnapshot[];
}

/**
 * 문제지 행과 항목을 **같은 판으로** 읽는다 — 행 → 항목 → 행(판만) 차례로 읽어 판이 같을 때만 쓴다.
 *
 * ⚠️ 문제지는 만든 뒤에도 고친다(sql/103). 둘을 따로(또는 동시에) 읽으면 그 사이 고치기가 끝났을 때 고치기 전 문항과
 *    고친 뒤 설정이 섞인 문제지를 인쇄하게 된다 — 학원 성적에는 이미 새 차례의 정답표가 올라가 있다(코덱스 3R).
 *    고치기 RPC 는 항목과 함께 문제지 행을 늘 고쳐 판(updated_at)이 오르므로 판이 같으면 항목도 같다.
 */
async function readPaperConsistent(paperId: string): Promise<PaperRead> {
  for (let attempt = 0; attempt < CONSISTENT_READ_TRIES; attempt += 1) {
    const paperRes = await supabase.from('problem_papers').select('*').eq('id', paperId).maybeSingle();
    if (paperRes.error) throw paperRes.error;
    const row = paperRes.data as ProblemPaper | null;
    if (!row) return { row: null, items: [] };
    const itemRes = await supabase.from('problem_paper_items').select('order_index, snapshot')
      .eq('paper_id', paperId).order('order_index').limit(300);
    if (itemRes.error) throw itemRes.error;
    const again = await supabase.from('problem_papers').select('updated_at').eq('id', paperId).maybeSingle();
    if (again.error) throw again.error;
    if ((again.data as { updated_at?: string } | null)?.updated_at === row.updated_at) {
      return { row, items: ((itemRes.data ?? []) as { snapshot: PaperItemSnapshot }[]).map((r) => r.snapshot) };
    }
  }
  throw new Error('문제지가 방금 고쳐지는 중이었어요. 잠시 뒤 새로 고쳐 주세요.');
}

/**
 * 문제지와 항목 스냅샷, 만든 선생님 이름을 읽는다.
 *
 * 이름은 **문제지와 함께** 다 읽은 뒤에 `loaded` 를 켠다 — 표지 글꼴 준비(`useCoverFontsReady`)가 찍을 글자에
 * 이름을 담으므로, 나중에 이름이 오면 그 글자 묶음이 바뀌어 인쇄 단추가 한 번 더 잠긴다. 이름은 곁들이는
 * 정보라 못 읽어도 막지 않는다(`fetchCreatorNames` 는 실패해도 빈 지도를 준다).
 *
 * 미니 모의고사 여부도 함께 기다리지만, 주소가 디자인·'묻는 작품만' 을 둘 다 정했으면 답이 화면을 바꾸지 않으므로 기다리지
 * 않고 먼저 연 뒤(`miniMock: null`) 받아 둔다 — 판별이 느릴 때 확정 회차의 [문제지 열기]가 멈춰 있지 않게(코덱스 r107).
 * @param paperId - 문제지 id
 * @returns 읽은 결과
 */
export function usePaperLoad(paperId: string): PaperLoad {
  const [state, setState] = useState<PaperLoadState>({ paper: null, items: [], loaded: false, creatorName: '', miniMock: false });
  /** 미니 모의고사 다시 묻기의 차례 — 가장 늦게 시작한 물음의 답만 반영한다(코덱스 r67: 앞 물음의 늦은 null 이 뒤의 답을 덮었다) */
  const recheckSeq = useRef(0);
  const search = useSearchParams().toString();
  const lookFixed = designFromSearch(search) !== null && trimFromSearch(search) !== null;
  /** 읽기 시작할 때만 본다 — 주소의 설정이 바뀌었다고 문제지를 다시 읽지 않는다 */
  const lookFixedRef = useRef(lookFixed);
  useEffect(() => { lookFixedRef.current = lookFixed; }, [lookFixed]);

  const recheckMiniMock = useCallback(() => {
    recheckSeq.current += 1;
    const seq = recheckSeq.current;
    void fetchIsMiniMockPaper(paperId).then((miniMock) => {
      if (seq !== recheckSeq.current) return;
      // DB 는 uuid 를 소문자로 돌려준다 — 주소의 대문자 id 로 연 화면도 같은 문제지다(코덱스 r76)
      setState((prev) => (prev.paper?.id.toLowerCase() === paperId.toLowerCase() ? { ...prev, miniMock } : prev));
    });
  }, [paperId]);

  useEffect(() => {
    let alive = true;
    recheckSeq.current += 1;   // 다른 문제지로 옮기면 앞 문제지의 다시 묻기는 버린다
    (async () => {
      const askLater = lookFixedRef.current;
      // 문제지 id 만 있으면 되니 읽기와 함께 묻는다 — 판별이 느려도 읽는 시간에 더해지지 않게(코덱스 r109). 실패는 null 로 온다
      const identity = askLater ? null : fetchIsMiniMockPaper(paperId);
      let next: PaperLoadState = { paper: null, items: [], loaded: true, creatorName: '', miniMock: false };
      try {
        const { row, items } = await readPaperConsistent(paperId);
        // 미니 모의고사 여부도 **함께 읽은 뒤에** loaded — 먼저 열면 기억한 디자인으로 쪼갠 문서가 잠깐 그려진다
        const [names, miniMock] = row
          ? await Promise.all([fetchCreatorNames([row.user_id]), identity])
          : [new Map<string, string>(), false];
        next = {
          paper: row ? { ...row, settings: normalizePaperSettings(row.settings) } : null,
          items,
          loaded: true,
          creatorName: row ? names.get(row.user_id) ?? '' : '',
          miniMock,
        };
      } catch (e) {
        if (alive) toast.error(e instanceof Error ? e.message : '불러오지 못했어요.');
      }
      if (!alive) return;
      setState(next);
      if (askLater && next.paper) recheckMiniMock();
    })();
    return () => { alive = false; };
  }, [paperId, recheckMiniMock]);

  const dropMiniMockRecheck = useCallback(() => { recheckSeq.current += 1; }, []);

  return { ...state, recheckMiniMock, dropMiniMockRecheck };
}
