import type { VaultSourceHead } from '@/types/vault';

/**
 * 보관함 화면의 고르기 (순수 함수) — 학년·학기 › 교과서 › 책 종류. 소단원은 출처 하나하나가 이미 소단원이라 목록으로 보인다.
 */

/** 지금 고른 것. '' 는 전체 */
export interface VaultPick {
  term: string;
  textbook: string;
  type: string;
}

/** 아무것도 안 고른 상태 */
export const EMPTY_VAULT_PICK: VaultPick = { term: '', textbook: '', type: '' };

/**
 * 출처의 학년·학기 이름.
 * @param head - 출처 머리
 * @returns '중2 1학기' (학기가 없으면 '고2')
 */
export function vaultTerm(head: Pick<VaultSourceHead, 'grade' | 'semester'>): string {
  return [head.grade, head.semester].filter(Boolean).join(' ');
}

/** 학년 차례 — 중등이 먼저다(가나다순이면 고등이 앞에 온다) */
function termRank(term: string): string {
  return `${term.startsWith('중') ? 0 : 1}${term}`;
}

/**
 * 고른 조건에 맞는 출처와, 칸마다 고를 수 있는 값.
 * 위 칸을 고르면 아래 칸의 값이 좁아진다. 아래 칸은 위 칸의 값을 좁히지 않는다.
 * @param heads - 출처 전부
 * @param pick - 지금 고른 것
 * @returns 맞는 출처와 칸마다의 값
 */
export function browseVault(heads: VaultSourceHead[], pick: VaultPick): {
  sources: VaultSourceHead[]; terms: string[]; textbooks: string[]; types: string[];
} {
  const inTerm = heads.filter((h) => !pick.term || vaultTerm(h) === pick.term);
  const inBook = inTerm.filter((h) => !pick.textbook || h.textbook === pick.textbook);
  const unique = (values: string[]) => [...new Set(values.filter(Boolean))];
  return {
    sources: inBook.filter((h) => !pick.type || h.source_type === pick.type),
    terms: unique(heads.map(vaultTerm)).sort((a, b) => termRank(a).localeCompare(termRank(b), 'ko')),
    textbooks: unique(inTerm.map((h) => h.textbook)).sort((a, b) => a.localeCompare(b, 'ko')),
    types: unique(inBook.map((h) => h.source_type)).sort((a, b) => a.localeCompare(b, 'ko')),
  };
}
