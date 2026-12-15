'use client';

import { useAuth } from '@/lib/auth-context';
import { isAdminEmail } from '@/lib/constants';

/** 원장 여부 — 화면에서 원장만 쓰는 단추를 가를 때 */
export interface OwnerAccess {
  /** 로그인 상태를 아직 읽는 중 */
  checking: boolean;
  /** 원장 계정인가 */
  isOwner: boolean;
}

/**
 * 지금 사용자가 원장인가 — **보내지 않는다**(`useDirectorGate` 와 다르다).
 *
 * 선생님도 쓰는 화면에서 원장 몫만 가를 때 쓴다 — 오류 신고 처리 단추, 문제 만들기의 작품 전문 후보·탭
 * (작품 전문 · 개념은 원장 전용 창고다, sql/142).
 * 화면 판정은 보조다 — 권위는 DB 정책(원장 이메일 RLS)이다.
 * @returns 원장 여부
 */
export function useOwnerAccess(): OwnerAccess {
  const { user, loading } = useAuth();
  return { checking: loading, isOwner: isAdminEmail(user?.email) };
}
