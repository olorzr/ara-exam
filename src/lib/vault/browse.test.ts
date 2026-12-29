import { describe, expect, it } from 'vitest';
import { browseVault, EMPTY_VAULT_PICK, vaultTerm } from './browse';
import type { VaultSourceHead } from '@/types/vault';

const head = (id: string, grade: string, semester: string, textbook: string, source_type: VaultSourceHead['source_type']): VaultSourceHead => ({
  id, grade, semester, textbook, source_type, title: id, year: '2026', publisher: '', problemCount: 3,
});
const heads = [
  head('a', '고2', '', '지학사', '자습서'),
  head('b', '중2', '1학기', '천재(정호웅)', '평가문제집'),
  head('c', '중2', '1학기', '동아', '출판사 문제'),
  head('d', '중1', '2학기', '동아', '평가문제집'),
];

describe('보관함 고르기', () => {
  it('학기가 없으면 학년만 쓴다', () => {
    expect(vaultTerm(heads[0])).toBe('고2');
    expect(vaultTerm(heads[1])).toBe('중2 1학기');
  });

  it('아무것도 안 고르면 전부이고, 중등이 고등보다 먼저다', () => {
    const all = browseVault(heads, EMPTY_VAULT_PICK);
    expect(all.sources).toHaveLength(4);
    expect(all.terms).toEqual(['중1 2학기', '중2 1학기', '고2']);
  });

  it('위 칸을 고르면 아래 칸의 값이 좁아진다', () => {
    const got = browseVault(heads, { term: '중2 1학기', textbook: '동아', type: '' });
    expect(got.sources.map((s) => s.id)).toEqual(['c']);
    expect(got.textbooks).toEqual(['동아', '천재(정호웅)']);
    expect(got.types).toEqual(['출판사 문제']);
  });
});
