import { supabase } from '@/lib/supabase';
import type { Problem } from '@/types/problem-bank';
import type { VaultDetail, VaultSourceHead } from '@/types/vault';

/**
 * 비공개 보관함 읽기 — 표가 아니라 원장 확인 함수(sql/148)로만 읽는다. 표를 직접 읽게 하면 행 수 추정이 샌다.
 * 원장 계정이 아니면 함수가 빈 값을 준다 — 여기서 따로 막지 않는다.
 * 앱은 보관함에 쓰지 않는다. 정본은 원장님 맥의 정리 파일이고 적재기가 올린다.
 */

/** 보관함 그림 버킷 — 비공개, 원장만 서명할 수 있다 */
export const VAULT_BUCKET = 'exam-vault';

/**
 * 보관함 출처 전부의 머리 (문항이 있는 것만).
 * @returns 출처 목록 — 제목순. 원장이 아니면 빈 목록
 */
export async function fetchVaultSourceHeads(): Promise<VaultSourceHead[]> {
  const { data, error } = await supabase.rpc('vault_source_heads');
  if (error) throw error;
  return (data ?? []) as VaultSourceHead[];
}

/**
 * 출처 하나의 문항 전부 (원본 쪽·번호 순).
 * @param sourceId - 보관함 출처 id
 * @returns 문항 목록
 */
export async function fetchVaultProblems(sourceId: string): Promise<Problem[]> {
  const { data, error } = await supabase.rpc('vault_source_problems', { p_source_id: sourceId });
  if (error) throw error;
  return (data ?? []) as Problem[];
}

/**
 * 보관함 문항 하나를 지문·형제 문항까지 읽는다 (상세 창).
 * @param id - 보관함 문항 id
 * @returns 문항·출처·지문·형제. 없거나 볼 수 없으면 null
 */
export async function fetchVaultDetail(id: string): Promise<VaultDetail | null> {
  const { data, error } = await supabase.rpc('vault_problem_detail', { p_problem_id: id });
  if (error) throw error;
  return (data ?? null) as VaultDetail | null;
}
