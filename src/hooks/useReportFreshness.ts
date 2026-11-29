'use client';

import { useEffect, useState } from 'react';
import { fetchPaperRevision, fetchProblemRevisions } from '@/lib/problem-report/queries';
import { seenKeys, seenToken, type ReportTarget } from '@/lib/problem-report/report-target';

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

interface Probe {
  load: () => Promise<string | null>;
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
    return { load: () => fetchPaperRevision(paperId), seen: revision, onDiff: 'stale', onMissing: 'stale', key: `paper:${paperId}:${revision}` };
  }
  if (target.kind === 'problem' && target.seen) {
    const { problemId, seen } = target;
    const keys = seenKeys(seen);
    const token = seenToken(seen, keys);
    // 화면이 본 칸만 견준다 — 카드는 지문을 안 보여 줘, 지문만 고쳐졌다고 '본 것과 다르다' 하지 않는다
    const load = async () => {
      const now = await fetchProblemRevisions(problemId);
      return now ? seenToken(now, keys) : null;
    };
    return { load, seen: token, onDiff: 'changed', onMissing: 'gone', key: `problem:${problemId}:${token}` };
  }
  return null;
}

/** 읽은 판 → 상태 */
function judge(probe: Probe, now: string | null): ReportFreshness {
  if (now === null) return probe.onMissing;
  return now === probe.seen ? 'fresh' : probe.onDiff;
}

/**
 * 신고 창을 열 때 한 번 판을 견준다(창은 열 때마다 새로 마운트된다).
 * @param target - 신고 대상
 * @returns 판 상태
 */
export function useReportFreshness(target: ReportTarget): ReportFreshness {
  const probe = probeOf(target);
  const key = probe?.key ?? null;
  const [result, setResult] = useState<{ key: string; value: ReportFreshness } | null>(null);
  useEffect(() => {
    const current = probeOf(target);
    if (!current) return;
    let alive = true;
    // 기한이 지나면 'unknown' — 그 뒤에 답이 오면 그 값으로 바꾼다(확인된 바뀜·지워짐은 여전히 막는다)
    const timer = window.setTimeout(() => {
      if (alive) setResult((prev) => (prev?.key === current.key ? prev : { key: current.key, value: 'unknown' }));
    }, FRESHNESS_TIMEOUT_MS);
    current.load()
      .then((now) => { if (alive) setResult({ key: current.key, value: judge(current, now) }); })
      .catch(() => { if (alive) setResult({ key: current.key, value: 'unknown' }); })
      .finally(() => window.clearTimeout(timer));
    return () => { alive = false; window.clearTimeout(timer); };
    // 대상이 바뀌면(열쇠) 다시 견준다 — 같은 열쇠면 객체가 새로 와도 다시 읽지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return 'fresh';
  return result?.key === key ? result.value : 'checking';
}
