'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fetchPaperRevision, fetchProblemRevisions } from '@/lib/problem-report/queries';
import { seenKeys, seenToken, type ProblemSeen, type ReportTarget } from '@/lib/problem-report/report-target';

/**
 * 신고 창을 열 때 화면이 본 판이 아직 지금 판인가.
 * - `checking`: 읽는 중
 * - `fresh`: 같다 · 견줄 판이 없다(문제지 번호판은 창이 따로 본다)
 * - `stale`: 저장 항목의 문제지가 다른 곳에서 고쳐졌다 — RPC 가 반드시 거절하므로 창이 먼저 막는다
 * - `changed`: 카드·상세 창을 띄운 뒤 문항·출처·(본 화면이면) 지문이 고쳐졌다 — 신고는 지금 문항을 굳히므로 알리기만 한다(이미 고쳐진 오류일 수 있다)
 * - `gone`: 카드를 띄운 뒤 문항이 지워졌다 — 신고할 문항이 없어 RPC 가 거절하므로 막는다
 * - `unknown`: 못 읽었다 — 막지 않는다(서버가 판을 다시 본다)
 */
export type ReportFreshness = 'checking' | 'fresh' | 'stale' | 'changed' | 'gone' | 'unknown';

/** 판 확인 기한 — 넘으면 못 읽은 것으로 보고 막지 않는다(멈춘 요청이 신고 단추를 영영 잠그지 않게, 코덱스 11R) */
export const FRESHNESS_TIMEOUT_MS = 5000;

/** 한 번 읽은 판 — 견줄 글과(문항이면) 그 판들 자체 */
interface ProbeRead {
  token: string;
  /** 문항 신고면 화면이 본 칸만 고른 판들 — RPC 에 싣는다(sql/118) */
  raw?: ProblemSeen;
  /** 문항 신고면 지금 출처 id */
  sourceId?: string;
}

interface Probe {
  /** 대상이 없으면(지워짐) null */
  load: () => Promise<ProbeRead | null>;
  seen: string;
  /** 판이 다를 때 */
  onDiff: ReportFreshness;
  /** 대상이 없을 때(지워짐) */
  onMissing: ReportFreshness;
  key: string;
}

/** 견줄 것 — 대상 종류마다 하나 */
function probeOf(target: ReportTarget): Probe | null {
  if (target.kind === 'paperItem') {
    const { paperId, revision } = target;
    const load = async () => { const now = await fetchPaperRevision(paperId); return now === null ? null : { token: now }; };
    return { load, seen: revision, onDiff: 'stale', onMissing: 'stale', key: `paper:${paperId}:${revision}` };
  }
  if (target.kind === 'problem' && target.seen) {
    const { problemId, seen } = target;
    const keys = seenKeys(seen);
    const token = seenToken(seen, keys);
    // 화면이 본 칸만 견준다 — 카드는 지문을 안 보여 줘, 지문만 고쳐졌다고 '본 것과 다르다' 하지 않는다
    const load = async () => {
      const now = await fetchProblemRevisions(problemId);
      if (!now) return null;
      const raw: ProblemSeen = { problem: now.problem };
      if (keys.includes('source')) raw.source = now.source;
      if (keys.includes('passage')) raw.passage = now.passage ?? null;
      return { token: seenToken(now, keys), raw, sourceId: now.sourceId };
    };
    return { load, seen: token, onDiff: 'changed', onMissing: 'gone', key: `problem:${problemId}:${token}` };
  }
  return null;
}

/** 읽은 판 → 상태 */
function judge(probe: Probe, read: ProbeRead | null): ReportFreshness {
  if (read === null) return probe.onMissing;
  return read.token === probe.seen ? 'fresh' : probe.onDiff;
}

/** 확인한 판(없으면 null) */
export type AckSnapshot = { now: string | null; raw?: ProblemSeen } | null;

/** 보내기 직전 확인의 결과 */
export type RecheckOutcome = 'ok' | 'moved' | 'unverified';

/** 보내기 직전 확인 — `seen` 은 `ok` 이고 판을 읽었을 때 그 판들(RPC 가 같은 판인지 다시 본다, sql/118) */
export interface RecheckResult {
  outcome: RecheckOutcome;
  seen?: ProblemSeen;
  /** `unverified` 인데 거절된 신고 뒤라 판을 읽어야만 보낼 수 있다(다시 눌러도 그대로 보내지 않는다) */
  needsRead?: boolean;
}

/** 판 상태와 다시 확인 */
export interface ReportFreshnessView {
  value: ReportFreshness;
  /**
   * 신고를 보내기 직전에 한 번 더 견준다(코덱스 14R — 창을 연 뒤 고쳐진 것은 열 때 확인으로 모른다). `acknowledge` 를 끄면(거절 뒤
   * 자동 다시 읽기) 바뀐 것을 화면에 띄우기만 하고 '확인한 판' 은 바꾸지 않는다(43R).
   * @returns `moved` = 창이 아직 보여 주지 않은 새 바뀜, `unverified` = 이번에 처음 확인하지 못함(안내를 띄운다, 18R),
   *   `ok` = 보내도 된다(안 바뀜 · 이미 보여 준 바뀜 · 이미 알린 '확인 못 함'). `ok` 가 아니면 보내지 말고 안내를 보게 한다
   */
  recheck: (acknowledge?: boolean, ackAtClick?: AckSnapshot) => Promise<RecheckResult>;
  /** 누른 순간의 확인한 판 — 누름 처리가 다른 것을 기다리는 사이(계정 읽기) 바뀌지 않게 먼저 잡아 `recheck` 에 넘긴다(47R) */
  clickAck: () => AckSnapshot;
  /**
   * 판을 실은 신고가 거절됐다 — 판을 한 번 제대로 읽을 때까지는 판 없이 보내지 않는다(다시 확인을 못 읽어도 `ok` 를 주지 않는다, 24R).
   * 거절된 그 판을 판 없이 다시 보내면 선생님이 바뀐 것을 못 본 채 저장된다
   */
  markConflict: () => void;
  /** 바뀜을 보여 주는 동안 그 지금 판(아니면 '') — 미리보기 같은 것을 새로 읽을 열쇠로 쓴다 */
  changedAt: string;
  /** 보내기 직전 확인을 못 읽었다 — 확인된 상태(바뀜 등)는 그대로 두고 따로 알린다(21R) */
  unverified: boolean;
  /** 판을 실은 신고가 거절된 뒤 다시 읽기도 못 했다 — 판을 읽어야만 보낼 수 있다(창이 바로 알린다, 30R) */
  needsRead: boolean;
  /** 마지막으로 읽은 지금 출처 id(문항 신고, 못 읽었으면 undefined) */
  currentSourceId?: string;
}

/** 기한 안에 안 끝나면 거절 */
function withDeadline<T>(promise: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('timeout')), FRESHNESS_TIMEOUT_MS);
    promise.then(resolve, reject).finally(() => window.clearTimeout(timer));
  });
}

interface FreshnessResult {
  key: string;
  value: ReportFreshness;
  /** 마지막으로 읽은 지금 판(못 읽었으면 undefined) — 보내기 직전 확인이 '새 바뀜' 인지 가른다 */
  now?: string | null;
  /** 그 판들(문항 신고) */
  raw?: ProblemSeen;
  /** 읽은 순간의 출처 id(문항 신고) */
  sourceId?: string;
  /** 보내기 직전 확인을 못 읽어 그 사실을 보이는 중 */
  unverified?: boolean;
}

/**
 * 신고 창을 열 때 한 번 판을 견주고(창은 열 때마다 새로 마운트된다), 보내기 직전에 다시 견줄 수 있게 한다.
 * @param target - 신고 대상
 * @returns 판 상태와 다시 확인
 */
export function useReportFreshness(target: ReportTarget): ReportFreshnessView {
  const probe = probeOf(target);
  const key = probe?.key ?? null;
  const [result, setResult] = useState<FreshnessResult | null>(null);
  /** 화면에 **커밋된** 판 — 렌더 중에 적으면 커밋 전에 멈춘 렌더의 판을 '보여 준 것' 으로 친다(29R). 그래서 커밋 뒤에 적는다 */
  const resultRef = useRef<FreshnessResult | null>(null);
  /**
   * 선생님이 **확인한** 바뀐 판 — 처음으로 화면에 커밋된 '바뀜', 또는 보내기를 멈추고 안내한 판. 그 뒤 배경에서 또 바뀌어도(B → C) 안내 모양은
   * 같아 보이므로 이 값은 그대로다 — 보내기 직전 확인이 C 를 읽으면 다시 멈춘다(41R)
   */
  const ackRef = useRef<{ now: string | null; raw?: ProblemSeen } | null>(null);
  /** 보내기 직전 확인이 도는 중 — 그동안 화면에 뜬 바뀜은 확인한 판으로 치지 않는다(보내는 중에 뜬 안내는 한 번 더 눌러야, 15R) */
  const inflightRef = useRef(false);
  useLayoutEffect(() => {
    resultRef.current = result;
    if (result?.value === 'changed' && !ackRef.current && !inflightRef.current) {
      ackRef.current = { now: result.now ?? null, raw: result.raw };
    }
  }, [result]);
  /**
   * 읽기마다 차례 번호(시작 순)를 붙이고 **더 늦게 시작한 읽기를 반영한 뒤에는 더 일찍 시작한 읽기를 버린다**(17R — 옛 읽기가 확인된
   * 막힘을 덮지 않게). 기한을 넘긴 읽기도 늦게 오면 반영한다(22R — 버리면 그 바뀜을 끝내 못 보여 준다)
   */
  const seqRef = useRef(0);
  const appliedRef = useRef(0);
  /** 마지막으로 **도착한** 읽기 — 렌더를 거치지 않고 도착하는 순간 적는다(같은 묶음에 갱신되면 resultRef 는 아직 옛 값이다, 20R) */
  const arrivedRef = useRef<FreshnessResult | null>(null);
  /** 판을 실은 신고가 거절된 뒤 아직 판을 제대로 못 읽었다 */
  const conflictRef = useRef(false);
  /** 거절을 받은 순간까지 시작한 읽기의 마지막 차례 — 그보다 늦게 시작한 읽기만 막힘을 푼다(그 전에 시작한 늦은 응답은 거절된 판일 수 있다, 36R) */
  const conflictSeqRef = useRef(0);
  const [needsRead, setNeedsRead] = useState(false);
  /** 읽기 하나의 결과를 반영 — 더 늦게 시작한 읽기가 이미 반영됐으면 버린다 */
  const apply = (seq: number, probeKey: string, value: ReportFreshness, read: ProbeRead | null) => {
    if (seq <= appliedRef.current) return;
    appliedRef.current = seq;
    // 판을 제대로 읽었다 — 거절 뒤의 막힘을 푼다(늦게 온 읽기여도 화면에 뜨고, 다음 누름은 그 판을 실어 보낸다, 27R)
    if (read && seq > conflictSeqRef.current) { conflictRef.current = false; setNeedsRead(false); }
    const now = read?.token ?? null;
    const next: FreshnessResult = { key: probeKey, value, now, raw: read?.raw, sourceId: read?.sourceId };
    arrivedRef.current = next;
    // 같은 판을 늦게 확인했을 뿐이면 '다시 누르면 보냄' 표시를 지킨다(지우면 느린 연결에서 계속 멈춘다, 23R)
    setResult((prev) => (prev?.unverified && prev.key === probeKey && prev.now === now && prev.value === value
      ? { ...next, unverified: true } : next));
  };

  useEffect(() => {
    const current = probeOf(target);
    if (!current) return;
    let alive = true;
    const seq = ++seqRef.current;
    // 기한이 지나면 'unknown' — 그 뒤에 답이 오면 그 값으로 바꾼다(확인된 바뀜·지워짐은 여전히 막는다)
    const timer = window.setTimeout(() => {
      if (alive) setResult((prev) => (prev?.key === current.key ? prev : { key: current.key, value: 'unknown' }));
    }, FRESHNESS_TIMEOUT_MS);
    current.load()
      .then((now) => { if (alive) apply(seq, current.key, judge(current, now), now); })
      .catch(() => {
        if (alive && appliedRef.current === 0) setResult((prev) => (prev?.key === current.key ? prev : { key: current.key, value: 'unknown' }));
      })
      .finally(() => window.clearTimeout(timer));
    return () => { alive = false; window.clearTimeout(timer); };
    // 대상이 바뀌면(열쇠) 다시 견준다 — 같은 열쇠면 객체가 새로 와도 다시 읽지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const recheckInner = useCallback(async (acknowledge: boolean, given: AckSnapshot | undefined): Promise<RecheckResult> => {
    const current = probeOf(target);
    // 누른 순간의 확인한 판 — 기다리는 사이 다른 확인(거절 뒤 자동 다시 읽기)이 바꿔도 이 값으로 견준다(43·47R)
    const ackAtClick = given !== undefined ? given : ackRef.current;
    /** 멈추고 안내한 판을 확인한 판으로 둔다 — 선생님 누름일 때만(자동 다시 읽기는 아무도 안 눌렀다) */
    const acknowledgeRead = (now: string | null | undefined, raw: ProblemSeen | undefined) => {
      if (acknowledge) ackRef.current = { now: now ?? null, raw };
    };
    if (!current) return { outcome: 'ok' as const };
    // 누른 순간 화면에 보이던 판과 그때까지 도착한 읽기 — 기다리는 사이 도착한 것과 가르려고 await 전에 잡는다(15·21R)
    const prev = resultRef.current?.key === current.key ? resultRef.current : null;
    /**
     * 확인한 적 없는 바뀜 — 누르기 전에 도착했어도 아직 안 그려졌으면 새 바뀜이다(27R). 그래서 '언제 도착했나' 가 아니라
     * 선생님이 **확인한 판**(`ackRef`)과 견준다(41R)
     */
    const lateChange = (exceptNow?: string | null) => {
      const late = arrivedRef.current;
      if (!late || late.key !== current.key || late.value === 'fresh') return null;
      if (late.now === undefined || late.now === ackAtClick?.now || late.now === exceptNow) return null;
      return late;
    };
    const seq = ++seqRef.current;
    const loading = current.load();
    // 기한을 넘긴 뒤에 오면 그때 반영한다 — 다음 누름 전에 바뀜이 화면에 뜬다(22R). 기한 안에 오면 아래가 엇갈림을 먼저 본다
    let overdue = false;
    loading.then((late) => { if (overdue) apply(seq, current.key, judge(current, late), late); }).catch(() => undefined);
    let read: ProbeRead | null;
    try {
      read = await withDeadline(loading);
    } catch {
      overdue = true;
      // 다시 확인은 못 읽었어도 기다리는 사이 늦게 바뀜이 왔으면 새 바뀜이다(16·20R) — 멈추고 안내했으니 그 판을 확인한 판으로 둔다
      const lateInCatch = lateChange();
      if (lateInCatch) {
        acknowledgeRead(lateInCatch.now, lateInCatch.raw);
        return { outcome: 'moved' as const };
      }
      // 이미 '확인 못 함' 을 보이는 중이면 그대로 보낸다 — 판을 안 실어 서버 대조도 건너뛴다(선생님이 안내를 봤다).
      // 단 판을 실은 신고가 거절된 뒤라면 판을 제대로 읽기 전엔 보내지 않는다(24R)
      // 화면에 보인 판을 싣는다 — 읽어서 보여 준 판이 없으면 카드가 보여 준 판(대상의 `seen`). 그사이 바뀌었으면 RPC 가 거절한다(27·28R)
      if (!conflictRef.current && (prev?.value === 'unknown' || prev?.unverified)) {
        return { outcome: 'ok' as const, seen: ackAtClick?.raw ?? (target.kind === 'problem' ? target.seen : undefined) };
      }
      // 확인된 상태(바뀜·머리 줄)는 그대로 두고 '확인 못 함' 만 덧붙여 한 번 멈춘다(18·21R)
      setResult(prev ? { ...prev, unverified: true } : { key: current.key, value: 'unknown' });
      if (conflictRef.current) {
        setNeedsRead(true);
        return { outcome: 'unverified' as const, needsRead: true };
      }
      return { outcome: 'unverified' as const };
    }
    const now = read?.token ?? null;
    const value = judge(current, read);
    if (seq > conflictSeqRef.current) {
      conflictRef.current = false;
      setNeedsRead(false);
    }
    // 두 읽기가 엇갈렸다 — 늦게 온 열 때 확인이 다른 바뀜을 봤으면 이번 읽기로 덮지 말고 멈춘다(어느 쪽이 새것인지 모른다, 21R)
    const late = lateChange(now);
    if (late) {
      acknowledgeRead(late.now, late.raw);
      return { outcome: 'moved' as const };
    }
    apply(seq, current.key, value, read);
    // 확인한 바뀐 판(같은 지금 판)이면 그대로 보낸다 — 아니면 멈추고 안내하고, 그 판을 확인한 판으로 둔다(41R)
    if (value !== 'fresh' && now !== ackAtClick?.now) {
      acknowledgeRead(now, read?.raw);
      return { outcome: 'moved' as const };
    }
    return { outcome: 'ok' as const, seen: read?.raw };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const recheck = useCallback(async (acknowledge = true, ackAtClick?: AckSnapshot) => {
    inflightRef.current = true;
    try {
      return await recheckInner(acknowledge, ackAtClick);
    } finally {
      inflightRef.current = false;
    }
  }, [recheckInner]);

  const value: ReportFreshness = !key ? 'fresh' : result?.key === key ? result.value : 'checking';
  const changedAt = value === 'changed' && result?.now ? result.now : '';
  const unverified = Boolean(key && result?.key === key && result.unverified);
  const clickAck = useCallback((): AckSnapshot => ackRef.current, []);
  const markConflict = useCallback(() => {
    conflictRef.current = true;
    conflictSeqRef.current = seqRef.current;
  }, []);
  const currentSourceId = key && result?.key === key ? result.sourceId : undefined;
  return { value, recheck, changedAt, unverified, markConflict, needsRead, currentSourceId, clickAck };
}
