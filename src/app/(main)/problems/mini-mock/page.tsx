'use client';

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { PageTitle } from '@/components/magazine';
import MiniMockEditionPreview, { miniMockGradeReadyKey, miniMockReadyKey } from '@/components/mini-mock/MiniMockEditionPreview';
import MiniMockReadFailed from '@/components/mini-mock/MiniMockReadFailed';
import MiniMockSetList from '@/components/mini-mock/MiniMockSetList';
import MiniMockSetPanel from '@/components/mini-mock/MiniMockSetPanel';
import { useCreatorNames } from '@/hooks/useCreatorNames';
import { locationKeyOf, useLeavingPage } from '@/hooks/useLeavingPage';
import { postMiniMockAction, useMiniMockSet, useMiniMockSets, useReloadOnReturn } from '@/hooks/useMiniMockSets';
import { useOpenFromNotice } from '@/hooks/useOpenFromNotice';
import { confirmedNotice, generatedNotice, type MiniMockNotice } from '@/lib/mini-mock/action-notice';
import { isUuid, parseMiniMockGenerated } from '@/lib/mini-mock/request';
import { MINI_MOCK_SLOT_LABELS, miniMockRoundLabel, type MiniMockGrade, type MiniMockSlot } from '@/lib/mini-mock/editions';
import { suggestNextRound } from '@/lib/mini-mock/next-round';
import {
  knownStateOf, listBehindPreview, previewBehindList, rememberConfirm, rememberGenerated, rememberPreview, rememberRedraw,
  withMissingSets, withNewerPreviews, type SeenPreviews,
} from '@/lib/mini-mock/preview-behind';

/** 확정 RPC 가 '이미 확정됨' 으로 답했는가(다른 선생님·자동 확정이 먼저) */
function isAlreadyConfirmed(data: unknown): boolean {
  return typeof data === 'object' && data !== null && (data as { already?: unknown }).already === true;
}

/** 지금 브라우저 주소(경로 + 쿼리) — 뒤로 가기는 Next 화면 전환이 끝나기 전에 이것부터 바꾼다 */
function browserLocation(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/** 한국 날짜 'YYYY-MM-DD' — 조각으로 받아 조립한다(로캘 표시 꼴은 ICU 판마다 다를 수 있다) */
function kstToday(): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function Spinner() {
  return (
    <div className="flex justify-center py-12">
      <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
    </div>
  );
}

/**
 * 화면 본체 — 주소의 `?set=` 이 고른 회차다.
 * ⚠️ 주소 읽기가 여기 있으므로 반드시 `<Suspense>` 안에 둔다.
 */
function MiniMockScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const param = searchParams.get('set');
  const list = useMiniMockSets();
  // 주소의 대문자 id 도 같은 회차다 — 목록·미리보기 id(소문자)와 견주게 접는다
  // 주소에 회차가 없으면 처음 본 첫 행을 기억해 두고 그 회차를 계속 보여 준다 — 창에 돌아와 목록을 다시 읽을 때
  //   새 회차가 맨 위에 생겨도 검토하던 회차가 바뀌지 않게(코덱스 미니모의 24R). 렌더 중에 한 번만 맞춘다
  const [firstSeenId, setFirstSeenId] = useState<string | null>(null);
  const firstRowId = list.sets[0]?.id ?? null;
  // 유효한 `?set=` 으로 들어온 동안은 채우지 않는다 — 그때 첫 행을 기억하면 뒤에 새 회차가 생긴 채 쿼리 없는 주소로
  //   돌아왔을 때 옛 첫 행이 열린다(코덱스 미니모의 25R)
  if (firstSeenId === null && firstRowId !== null && !isUuid(param)) setFirstSeenId(firstRowId);
  const selectedId = isUuid(param) ? param.toLowerCase() : firstSeenId ?? firstRowId;
  // 고르기 차례 — 누르는 순간 올린다(주소가 바뀌기 전에 끝난 뽑기가 그 고르기를 덮지 않게)
  const pickSeq = useRef(0);
  // 화면이 붙어 있는가 · 지금 주소의 회차 — 늦게 온 뽑기 응답이 떠난 화면·뒤로 가기로 바뀐 선택을 덮지 않게
  const mounted = useRef(false);
  const paramRef = useRef(param);
  useLayoutEffect(() => {
    paramRef.current = param;
  }, [param]);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // 링크를 누르면 주소가 바뀔 때까지 떠나는 중(`away`) — 그동안 뽑기·바꿔 뽑기·확정을 잠그고, 이미 보낸 뽑기는 늦게 와도 그 이동을
  //   밀어내지 않게 고르기 차례를 올린다(코덱스 r87·r89). 뽑은 회차는 목록에 남는다
  const rootRef = useRef<HTMLDivElement>(null);
  const bumpPick = useCallback(() => { pickSeq.current += 1; }, []);
  const { away, stay } = useLeavingPage(rootRef, bumpPick, locationKeyOf(pathname, searchParams));
  const current = useMiniMockSet(selectedId);
  const loaded = current.preview?.id === selectedId ? current.preview : null;
  // 목록 다시 읽기가 실패해도 미리보기가 읽은 더 새 상태로 보인다 — 회차마다 기억해서 다른 회차로 옮겨 가도(코덱스 18·19R).
  //   기억은 렌더 중에 맞춘다(더 새 판일 때만 바뀌어 같은 값에서 멈춘다)
  const [seen, setSeen] = useState<SeenPreviews>({});
  const nextSeen = rememberPreview(seen, loaded);
  if (nextSeen !== seen) setSeen(nextSeen);
  // 뽑은 뒤 목록 읽기만 실패했으면 그 회차를 기억에서 채운다(코덱스 r150) — 목록을 한 번도 못 읽었으면 채우지 않는다(목록 전부가 아니다)
  const shownSets = useMemo(() => {
    const rows = withNewerPreviews(list.sets, nextSeen);
    return list.loaded ? withMissingSets(rows, nextSeen) : rows;
  }, [list.sets, list.loaded, nextSeen]);
  // 목록이 더 새 판(다른 곳의 확정·바꿔 뽑기)을 읽었으면 옛 미리보기를 감추고 다시 읽는다 — 왼쪽 '확정' 옆에
  //   초안과 [확인 완료] 가 남지 않게(코덱스 R16). 기준은 왼쪽이 보이는 목록(`shownSets` — 확정 응답이 기억한 판 포함,
  //   코덱스 21R: 확정 직후 두 다시 읽기가 도는 동안 오른쪽에 초안이 남았다). 목록에 행이 없으면 기억한 판(22R)
  const shownListed = knownStateOf(shownSets, nextSeen, selectedId);
  const behind = previewBehindList(shownListed, loaded);
  const preview = behind ? null : loaded;
  const behindKey = behind && shownListed ? `${shownListed.id}:${shownListed.revision}:${shownListed.status}` : null;
  const { reload: reloadPreview } = current;
  useEffect(() => {
    if (behindKey) void reloadPreview();
  }, [behindKey, reloadPreview]);
  // 반대 순서 — 미리보기가 확정·더 새 판을 먼저 읽었으면 목록을 그 열쇠마다 한 번 다시 읽는다(코덱스 R17).
  //   이쪽은 서버에서 읽은 목록 그대로와 견준다(보이는 목록은 미리보기를 이미 품는다)
  const listed = list.sets.find((s) => s.id === selectedId);
  const listBehind = listBehindPreview(listed, loaded);
  const listBehindKey = listBehind && loaded ? `${loaded.id}:${loaded.revision}:${loaded.status}` : null;
  const { reload: reloadSets } = list;
  useEffect(() => {
    if (listBehindKey) void reloadSets();
  }, [listBehindKey, reloadSets]);
  const names = useCreatorNames(preview?.confirmedBy ? [preview.confirmedBy] : []);
  const [busy, setBusy] = useState(false);
  // 미리보기가 다 그려진 판(회차 id:판 번호) — 그 판일 때만 [확인 완료]를 연다
  const [readyKey, setReadyKey] = useState<string | null>(null);
  // 보던 학년판은 회차마다 기억한다 — 바꿔 뽑으면 미리보기를 새로 마운트해서 그 안에 두면 중3 으로 돌아간다
  const [gradeBySet, setGradeBySet] = useState<Record<string, MiniMockGrade>>({});
  const changeGrade = useCallback((setId: string, grade: MiniMockGrade) => {
    setGradeBySet((prev) => (prev[setId] === grade ? prev : { ...prev, [setId]: grade }));
  }, []);
  /** 미리보기가 지금도 다 그려져 있는가 — 누른 순간 묻는다(단추가 잠기기 전의 틈) */
  const previewReadyNow = useRef<() => boolean>(() => false);
  const onPreviewReady = useCallback((key: string, ready: boolean, readyNow: () => boolean) => {
    previewReadyNow.current = readyNow;
    setReadyKey((prev) => (ready ? key : prev === key ? null : prev));
  }, []);
  // 목록을 읽기 전에는 제안하지 않는다 — 빈 목록으로 그해 '1회' 를 제안하면 이미 있는 1회로 옮겨 가며 새로 뽑았다고
  //   알렸다(코덱스 26R). 직접 친 연도·회차는 그대로 낼 수 있다
  const suggestion = useMemo(
    () => (list.loaded ? suggestNextRound(shownSets, kstToday()) : null),
    [list.loaded, shownSets],
  );

  // 창으로 돌아오면 목록·미리보기를 다시 읽는다 — 다른 곳의 바꿔 뽑기·확정을 옛 판으로 들고 있지 않게
  const { reload: reloadList } = list;
  const { reload: reloadCurrent } = current;
  const refresh = useCallback(() => { void reloadList(); void reloadCurrent(); }, [reloadList, reloadCurrent]);
  useReloadOnReturn(refresh);
  // 그림 [다시 시도] — 미리보기 읽기가 잠깐 실패해도 보던 것을 남기되, 목록은 함께 읽어 다른 곳의 확정을 놓치지 않는다
  const { reloadKeeping } = current;
  const refreshKeeping = useCallback(() => { void reloadList(); reloadKeeping(); }, [reloadList, reloadKeeping]);

  // 주소가 새 회차로 바뀔 때까지 `switching` — 그동안 화면에 남은 직전 회차의 단추를 잠근다(코덱스 r85: B 를 누른 뒤 A 가 확정됐다)
  const [switching, startSwitch] = useTransition();
  const go = (id: string) => startSwitch(() => router.replace(`${pathname}?set=${id}`, { scroll: false }));
  const moving = switching || away;
  /** 옮기는 중인가 — 뒤로 가기는 화면 전환이 끝나기 전에 주소부터 바뀌어, 보이는 회차가 주소의 회차가 아니다 */
  const leaving = () => moving || window.location.pathname !== pathname
    || new URLSearchParams(window.location.search).get('set') !== param;
  // 누를 때마다 주소를 그 회차로 바꾼다 — 같은 회차여도. 주소가 A 인데 B 로의 이동이 아직 반영되기 전에 A 를 누르면,
  //   이동을 건너뛰면 늦게 반영된 B 가 마지막 선택을 덮는다(코덱스 18R). 첫 행을 보던 때도 그 회차가 주소에 남는다(R17).
  //   이미 보고 있는 회차를 다시 누르면 주소가 그대로라 새로 읽지 않으니 직접 다시 읽는다
  const select = (id: string) => {
    pickSeq.current += 1;
    stay();
    if (id === selectedId) refresh();
    go(id);
  };
  // 알림의 [회차 열기] — 지금 떠 있는 이 화면의 `select` 로 연다(이동하는 동안 잠기게). 다른 페이지에 있으면 새로 연다
  const openFromNotice = useOpenFromNotice(select, (id) => router.push(`${pathname}?set=${id}`));

  /** 동작 하나 — 잠그고 보내고, 끝나면 목록·미리보기를 다시 읽는다. 성공했는지 돌려준다 */
  const act = async (
    run: () => ReturnType<typeof postMiniMockAction>, done: string | ((data: unknown) => MiniMockNotice),
    after?: (data: unknown) => void,
  ): Promise<boolean> => {
    setBusy(true);
    const result = await run();
    setBusy(false);
    if (!result.ok) {
      toast.error(result.message);
    } else {
      const { text, openId }: MiniMockNotice = typeof done === 'string' ? { text: done } : done(result.data);
      toast.success(text, openId ? { duration: 10_000, action: { label: '회차 열기', onClick: () => openFromNotice(openId) } } : undefined);
      after?.(result.data);
    }
    await Promise.all([list.reload(), current.reload()]);
    return result.ok;
  };

  /**
   * 지금 보는 회차가 그대로인지 묻는 함수 — 요청 사이 다른 회차를 골랐으면 그 선택을 지킨다. 화면 안 고르기(pickSeq)·
   * 적용된 주소(paramRef)·실제 브라우저 주소(뒤로 가기는 화면 전환이 커밋되기 전에 주소부터 바뀐다) 셋이 모두 그대로일 때만 참
   */
  const viewGuard = () => {
    const startedAt = pickSeq.current;
    const startedParam = paramRef.current;
    const startedLocation = browserLocation();
    return () => mounted.current && pickSeq.current === startedAt && paramRef.current === startedParam
      && browserLocation() === startedLocation;
  };

  const generate = async (year: number, round: number) => {
    if (leaving()) return false;
    const unchanged = viewGuard();
    return act(
      () => postMiniMockAction({ action: 'generate', year, round }),
      (data) => generatedNotice(parseMiniMockGenerated(data), miniMockRoundLabel(year, round), unchanged()),
      (data) => {
        const made = parseMiniMockGenerated(data);
        if (made?.created) setSeen((prev) => rememberGenerated(prev, made.id, year, round)); // 이미 있던 회차는 확정됐을 수 있다(r151)
        if (made && unchanged()) go(made.id);
      },
    );
  };
  const redraw = (slot: MiniMockSlot | null) => {
    if (!preview || leaving()) return;
    void act(
      // 보던 미리보기의 지문을 싣는다 — 그 사이 다른 선생님이 그림을 고쳤으면 고친 묶음을 버리지 않고 changed 로 돌아와
      //   새 미리보기를 다시 읽는다(코덱스 r41)
      () => postMiniMockAction({ action: 'redraw', setId: preview.id, slot, revision: preview.revision, token: preview.token }),
      slot ? `${MINI_MOCK_SLOT_LABELS[slot]} 지문을 바꿨어요.` : '전체를 다시 뽑았어요.',
      // 새 판 번호를 바로 기억해 다시 읽기 전까지 옛 판의 단추를 감춘다(코덱스 23R)
      (data) => setSeen((prev) => rememberRedraw(prev, preview, data)),
    );
  };
  const confirm = () => {
    if (!preview || leaving()) return;
    const token = preview.token;
    if (!token) {
      toast.error('미리보기를 다시 불러온 뒤 눌러 주세요.');
      void current.reload();
      return;
    }
    if (!previewReadyNow.current()) { toast.error('그림을 다시 확인하고 있어요. 잠시 뒤 눌러 주세요.'); return; }
    const label = miniMockRoundLabel(preview.year, preview.round);
    if (!window.confirm(`${label}를 이대로 확정할까요? 중1·중2·중3 문제지가 만들어지고 학원 시스템에 정답이 등록돼요. 확정한 뒤에는 지문을 바꿀 수 없어요.`)) return;
    const unchanged = viewGuard();
    void act(
      () => postMiniMockAction({ action: 'confirm', setId: preview.id, revision: preview.revision, token }),
      (data) => confirmedNotice(preview.id, isAlreadyConfirmed(data), label, unchanged()),
      // 다시 읽기가 실패해도 왼쪽이 '확인 필요' 로 남지 않게 응답의 판을 바로 기억한다(코덱스 R20)
      (data) => setSeen((prev) => rememberConfirm(prev, preview, data)),
    );
  };

  return (
    <div ref={rootRef} className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <MiniMockSetList
        sets={shownSets} selectedId={selectedId} onSelect={select}
        suggestion={suggestion} busy={busy || moving} onGenerate={generate}
      />
      <div className="min-w-0 space-y-6">
        {list.failed && <Card><CardContent className="py-8 text-center text-sm text-gray-500">목록을 불러오지 못했어요. 새로고침해 주세요.</CardContent></Card>}
        {!selectedId && !list.loading && !list.failed && (
          <Card><CardContent className="py-12 text-center text-sm text-gray-500">왼쪽에서 회차를 뽑거나 골라 주세요.</CardContent></Card>
        )}
        {selectedId && (current.failed && !current.loading
          ? <MiniMockReadFailed kept={preview !== null} onRetry={refreshKeeping} /> : !preview && <Spinner />)}
        {preview && (
          <>
            <MiniMockSetPanel
              preview={preview} confirmerName={preview.confirmedBy ? names.get(preview.confirmedBy) : undefined}
              busy={busy || moving || current.loading || current.failed} onRedraw={redraw} onConfirm={confirm}
              previewReady={readyKey === miniMockGradeReadyKey(preview, gradeBySet[preview.id] ?? '중3')}
            />
            {preview.status === 'draft' && (
              <MiniMockEditionPreview
                key={miniMockReadyKey(preview)} preview={preview} onReadyChange={onPreviewReady} onRefresh={refreshKeeping}
                grade={gradeBySet[preview.id] ?? '중3'} onGradeChange={(g) => changeGrade(preview.id, g)}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * 미니 모의고사 (`/problems/mini-mock`, 2026-12-15, sql/138).
 *
 * 교육청 고1 학력평가에서 회차마다 지문 묶음을 뽑아 중1·중2·중3 판을 조립한다. 선생님 한 분이 확인하면 확정 —
 * 학년판 문제지 세 장이 생기고 학원 시스템 미니모의 탭에 회차·정답·영역이 등록된다. 시험 5일 전까지 아무도 확인하지
 * 않으면 아침 브리핑이 자동으로 확정하고 원장님께 알린다.
 */
export default function MiniMockPage() {
  return (
    <div className="space-y-4">
      <div className="border-b-2 border-ink pb-3">
        <PageTitle eyebrow="DAILY TEST">미니 모의고사</PageTitle>
        <p className="mt-1 text-sm text-gray-500">
          교육청 고1 학력평가에서 매 회차 지문을 뽑아 중1·중2·중3 판을 만들어요. 학원 시스템이 시험 3주 전에 미리 뽑아 두고 확인을
          부탁드려요. 마음에 안 드는 지문은 바꿔 뽑고, [확인 완료]를 누르면 문제지와 정답이 바로 등록돼요.{' '}
          <Link href="/problems/mini-mock/wrong-books" className="text-primary underline underline-offset-2">오답 모음집 만들기</Link>
        </p>
      </div>
      <Suspense fallback={<Spinner />}>
        <MiniMockScreen />
      </Suspense>
    </div>
  );
}
