import type { Passage, Problem, ProblemSource } from './problem-bank';

/**
 * 비공개 보관함 타입 (sql/147_private_vault.sql 미러).
 *
 * 보관함 표(`exam.vault_*`)는 문제 은행 표와 칸이 같고 출처 유형만 다르다. **원장만 읽는다**(RLS) — 다른 계정은 0행이다.
 */

/** 보관함 출처의 종류 — `vault_sources` 의 CHECK 와 같아야 한다 */
export type VaultSourceType = '평가문제집' | '자습서' | '출판사 문제';

/** 보관함 출처 한 건 */
export type VaultSource = Omit<ProblemSource, 'source_type'> & { source_type: VaultSourceType };

/** 보관함 화면 목록에 필요한 만큼만 */
export type VaultSourceHead = Pick<
  VaultSource, 'id' | 'source_type' | 'title' | 'year' | 'grade' | 'semester' | 'publisher' | 'textbook'
> & {
  /** 딸린 문항 수 */
  problemCount: number;
};

/** 보관함 문항 하나를 지문과 함께 본 것 */
export interface VaultDetail {
  problem: Problem;
  source: VaultSource;
  passage: Passage | null;
  /** 같은 지문에 딸린 문항들(자기 자신 포함, 번호순). 지문이 없으면 자기 하나뿐 */
  siblings: Problem[];
}
