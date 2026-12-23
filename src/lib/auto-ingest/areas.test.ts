import { describe, expect, it } from 'vitest';
import { AREA_PATHS, AREA_TREE, buildAreaTree, isKnownArea } from './areas';

describe('영역 목록', () => {
  it('22개이고 트리 뿌리는 셋', () => {
    expect(AREA_PATHS).toHaveLength(22);
    expect(AREA_TREE.map((n) => n.name)).toEqual(['문학', '화법과 언어', '독서와 작문']);
  });

  it('트리 깊이와 잎', () => {
    const reading = AREA_TREE[2].children.find((n) => n.name === '독서');
    expect(reading?.children.map((n) => n.name)).toEqual(['인문', '사회', '과학', '기술', '예술']);
    expect(buildAreaTree(['가', '가 > 나'])).toEqual([{ id: '가', name: '가', children: [{ id: '가 > 나', name: '나', children: [] }] }]);
  });

  it('목록에 있는 경로만 안다', () => {
    expect(isKnownArea(['문학', '운문 문학', '현대 시'])).toBe(true);
    expect(isKnownArea([])).toBe(true);
    expect(isKnownArea(['문학', '현대시'])).toBe(false);
  });
});
