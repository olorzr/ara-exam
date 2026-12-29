'use client';

import { PageTitle } from '@/components/magazine';
import VaultBrowser from '@/components/vault/VaultBrowser';
import { useDirectorGate } from '@/hooks/useDirectorGate';

/**
 * 비공개 보관함 (`/problems/vault`) — 평가문제집 · 자습서 · 출판사 문제.
 *
 * **원장 전용**이다(2026-12-29 원장님 "남들은 안 보이게"). 화면 문지기는 보조이고 권위는 DB 정책(sql/147)이다.
 * ⚠️ 문지기를 목록보다 먼저 둔다 — 원장이 아닌데 조회부터 나가지 않게.
 * @returns 보관함 화면 (확인 중이거나 원장이 아니면 스피너)
 */
export default function VaultPage() {
  const { checking, allowed } = useDirectorGate();
  if (checking || !allowed) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <div className="border-b-2 border-ink pb-3">
        <PageTitle eyebrow="PRIVATE VAULT">비공개 보관함</PageTitle>
        <p className="mt-1 text-sm text-gray-500">
          평가문제집 · 자습서 · 출판사 문제예요. 원장님 계정에서만 보이고, 문항을 열면 비슷한 기출이 함께 나와요.
        </p>
      </div>
      <VaultBrowser />
    </div>
  );
}
