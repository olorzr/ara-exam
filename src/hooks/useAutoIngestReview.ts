'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { tidyContentEdit } from '@/lib/auto-ingest/content-edits';
import { applyDraftEdits, duplicateNumberProblem, type DraftEdit } from '@/lib/auto-ingest/draft-edits';
import { duplicateWorkPassage, splitWorkPassage } from '@/lib/auto-ingest/draft-schema';
import { confirmReview, discardReview, fetchReview, saveReviewEdits } from '@/lib/auto-ingest/review-client';
import { canApplyEdit, editsOverLimit, mergeEdit } from '@/lib/auto-ingest/review-edits';
import type { AutoIngestJobView } from '@/lib/auto-ingest/review-view';
import type { AutoIngestDraft, SimilarTitleSuspect } from '@/lib/auto-ingest/types';
import type { CommitFieldStatus } from './useCommitField';
import type { ReviewFieldScope } from './useReviewField';

/** 지금 하는 일 */
export type ReviewBusy = 'save' | 'confirm' | 'discard' | null;

/** 작업이 실패해 화면에 알릴 것 */
export interface ReviewNotice { code: string; suspects: SimilarTitleSuspect[] }

/** 끝난 결과 — 넣었거나 버렸다 */
export type ReviewOutcome = { kind: 'confirmed'; sourceId: string; assetsPending: boolean } | { kind: 'discarded' };

interface Saved { job: AutoIngestJobView; draft: AutoIngestDraft | null }

/** 넘기지 않았거나 틀린 칸 수 */
export interface FieldIssues { pending: number; invalid: number }

/**
 * 칸 상태 목록을 센다.
 * @param statuses - 칸 id → 상태(clean 은 들지 않는다)
 * @returns 치는 중·틀린 칸 수
 */
export function countFieldIssues(statuses: ReadonlyMap<string, CommitFieldStatus>): FieldIssues {
  let pending = 0;
  let invalid = 0;
  for (const s of statuses.values()) {
    if (s === 'pending') pending += 1;
    else if (s === 'invalid') invalid += 1;
  }
  return { pending, invalid };
}

/** 확인 화면 상태 */
export interface AutoIngestReview {
  phase: 'loading' | 'ready' | 'error';
  /** 불러오기 실패 코드 */
  loadError: string | null;
  job: AutoIngestJobView | null;
  /** 저장본 + 고친 것(미리 보기) */
  draft: AutoIngestDraft | null;
  edits: readonly DraftEdit[];
  busy: ReviewBusy;
  notice: ReviewNotice | null;
  outcome: ReviewOutcome | null;
  /** 치는 중(아직 안 넘김)·틀린 값 칸 수 — 있으면 넣기를 잠근다 */
  fieldIssues: FieldIssues;
  /** 칸들에 줄 범위(ReviewFieldContext) */
  fieldScope: ReviewFieldScope;
  /** 고친 것 더하기 — 규칙에 어긋나거나 일하는 중이면 false */
  addEdit: (edit: DraftEdit) => boolean;
  /** 고친 것 모두 버리기 */
  resetEdits: () => void;
  save: () => Promise<void>;
  confirm: () => Promise<void>;
  discard: () => Promise<void>;
  /** 다시 불러오기(고친 것·알림을 지운다) */
  reload: () => void;
}

function useSavedReview(jobId: string) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [loadedRound, setLoadedRound] = useState(-1);

  useEffect(() => {
    let alive = true;
    void fetchReview(jobId).then((res) => {
      if (!alive) return;
      setLoadedRound(round);
      if (!res.ok) {
        setLoadError(res.code);
        return;
      }
      setLoadError(null);
      setSaved({ job: res.job, draft: res.draft });
    });
    return () => { alive = false; };
  }, [jobId, round]);

  const reload = useCallback(() => setRound((r) => r + 1), []);
  const phase: AutoIngestReview['phase'] = loadedRound !== round ? 'loading' : loadError ? 'error' : 'ready';
  return { saved, setSaved, loadError, phase, reload };
}

const noticeOf = (res: { code: string; suspects?: SimilarTitleSuspect[] }): ReviewNotice =>
  ({ code: res.code, suspects: res.suspects ?? [] });

/**
 * 사진 전사 초안 확인 — 불러오기·고친 것 모으기·저장(판 번호로 겹침 막기)·넣기·버리기.
 * @param jobId - 작업 id
 * @returns 화면 상태와 동작
 */
export function useAutoIngestReview(jobId: string): AutoIngestReview {
  const { saved, setSaved, loadError, phase, reload: reloadSaved } = useSavedReview(jobId);
  const [edits, setEdits] = useState<DraftEdit[]>([]);
  const [busy, setBusy] = useState<ReviewBusy>(null);
  const [notice, setNotice] = useState<ReviewNotice | null>(null);
  const [outcome, setOutcome] = useState<ReviewOutcome | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [fieldIssues, setFieldIssues] = useState<FieldIssues>({ pending: 0, invalid: 0 });
  // 누르는 순간의 판정은 그려진 값이 아니라 지금 값으로(칸을 떠나며 넘긴 고친 것이 아직 안 그려졌을 수 있다)
  const editsRef = useRef<DraftEdit[]>([]);
  const statusRef = useRef(new Map<string, CommitFieldStatus>());

  const replaceEdits = useCallback((next: DraftEdit[]) => {
    editsRef.current = next;
    setEdits(next);
  }, []);

  const report = useCallback((id: string, status: CommitFieldStatus) => {
    const map = statusRef.current;
    if (status === 'clean') map.delete(id);
    else map.set(id, status);
    const next = countFieldIssues(map);
    setFieldIssues((cur) => (cur.pending === next.pending && cur.invalid === next.invalid ? cur : next));
  }, []);
  const fieldScope = useMemo<ReviewFieldScope>(() => ({ epoch, report }), [epoch, report]);

  const draft = useMemo(() => {
    if (!saved?.draft) return null;
    const applied = applyDraftEdits(saved.draft, edits);
    return applied.ok ? applied.draft : saved.draft;
  }, [saved, edits]);

  const addEdit = useCallback((raw: DraftEdit) => {
    const edit = tidyContentEdit(raw);
    // 다시 불러오는 동안은 받지 않는다 — 옛 판에서 고친 글이 새 판 번호로 나가 다른 탭의 고침을 덮었다
    if (busy !== null || phase === 'loading' || !saved?.draft || draft === null || !canApplyEdit(draft, edit)) return false;
    const next = mergeEdit(editsRef.current, edit, draft);
    // 바꿔 끼운 목록 전체가 저장본에 맞는지 본다 — 안 맞는 목록을 들면 미리 보기가 저장본으로 돌아가고 저장이 거절된다
    if (!applyDraftEdits(saved.draft, next).ok) return false;
    // 저장 한 번 상한을 넘기면 더 받지 않는다 — 받아 두면 저장이 통째로 거절된다. 저장하면 목록이 비어 이어서 고칠 수 있다(코덱스 13R)
    if (editsOverLimit(next)) {
      setNotice(noticeOf({ code: 'too_many_edits' }));
      return false;
    }
    replaceEdits(next);
    return true;
  }, [busy, phase, saved, draft, replaceEdits]);

  const save = useCallback(async () => {
    if (!saved || edits.length === 0 || busy !== null) return;
    // 작품명 하나에 여러 작품(· 로 이음)·한 지문에 같은 작품명 둘이면 보내지 않는다(서버도 같은 규칙으로 거절 — 코덱스 3·5R)
    if (draft !== null && splitWorkPassage(draft) !== null) {
      setNotice(noticeOf({ code: 'split_work' }));
      return;
    }
    if (draft !== null && duplicateWorkPassage(draft) !== null) {
      setNotice(noticeOf({ code: 'duplicate_work' }));
      return;
    }
    if (draft !== null && duplicateNumberProblem(draft) !== null) {
      setNotice(noticeOf({ code: 'duplicate_number' }));
      return;
    }
    setBusy('save');
    const res = await saveReviewEdits(jobId, saved.job.draftRev, edits);
    setBusy(null);
    if (!res.ok) {
      setNotice(noticeOf(res));
      return;
    }
    setNotice(null);
    replaceEdits([]);
    setSaved({ job: { ...saved.job, draftRev: res.rev }, draft: res.draft });
  }, [jobId, saved, edits, busy, draft, setSaved, replaceEdits]);

  const confirm = useCallback(async () => {
    if (!saved || phase === 'loading' || editsRef.current.length > 0 || statusRef.current.size > 0 || busy !== null) return;
    setBusy('confirm');
    const res = await confirmReview(jobId, saved.job.draftRev);
    setBusy(null);
    if (!res.ok) {
      setNotice(noticeOf(res));
      return;
    }
    setNotice(null);
    setOutcome({ kind: 'confirmed', sourceId: res.sourceId, assetsPending: res.assetsPending });
  }, [jobId, saved, busy, phase]);

  const discard = useCallback(async () => {
    if (busy !== null) return;
    setBusy('discard');
    const res = await discardReview(jobId);
    setBusy(null);
    if (!res.ok) {
      setNotice(noticeOf(res));
      return;
    }
    setNotice(null);
    setOutcome({ kind: 'discarded' });
  }, [jobId, busy]);

  const reload = useCallback(() => {
    replaceEdits([]);
    setEpoch((e) => e + 1);
    setNotice(null);
    reloadSaved();
  }, [reloadSaved, replaceEdits]);

  const resetEdits = useCallback(() => {
    replaceEdits([]);
    setEpoch((e) => e + 1);
  }, [replaceEdits]);

  return {
    phase, loadError, job: saved?.job ?? null, draft, edits, busy, notice, outcome, fieldIssues, fieldScope,
    addEdit, resetEdits, save, confirm, discard, reload,
  };
}
