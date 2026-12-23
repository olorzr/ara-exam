'use client';

import { createContext, useContext, useEffect } from 'react';
import { useCommitField, type CommitField, type CommitFieldStatus } from './useCommitField';

/** 확인 화면이 칸들에 주는 것 — 되돌림 차례와 상태 알리기 */
export interface ReviewFieldScope {
  /** 고친 것 되돌리기·다시 불러오기마다 오른다(칸이 치던 글을 버린다) */
  epoch: number;
  /** 칸 상태 알리기(clean 이면 목록에서 뺀다) */
  report: (id: string, status: CommitFieldStatus) => void;
}

const NOOP_SCOPE: ReviewFieldScope = { epoch: 0, report: () => {} };

/** 확인 화면 칸 범위(없으면 알리지 않는다) */
export const ReviewFieldContext = createContext<ReviewFieldScope>(NOOP_SCOPE);

/**
 * 확인 화면의 고치기 칸 — useCommitField + 화면에 상태 알리기(치는 중·틀린 값이면 넣기를 잠근다).
 * @param id - 칸 id(화면 안에서 유일)
 * @param initial - 처음 값
 * @param commit - 넘기기(받아들였으면 true)
 * @returns 칸 상태와 이벤트
 */
export function useReviewField(id: string, initial: string, commit: (value: string) => boolean): CommitField {
  const { epoch, report } = useContext(ReviewFieldContext);
  const field = useCommitField(initial, commit, epoch);
  const { status } = field;
  useEffect(() => { report(id, status); }, [id, status, report]);
  useEffect(() => () => report(id, 'clean'), [id, report]);
  return field;
}
