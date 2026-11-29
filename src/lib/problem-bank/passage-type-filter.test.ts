import { describe, expect, it } from 'vitest';
import { applyPassageType, COMPOSITE_MIN_WORKS, withCompositeEmbed } from './passage-type-filter';

/** 건 조건을 기록하는 가짜 빌더 */
function recorder() {
  const calls: string[] = [];
  const chain = {
    is(column: string, value: null) { calls.push(`${column}=is.${value}`); return chain; },
    not(column: string, operator: string, value: null) { calls.push(`${column}=not.${operator}.${value}`); return chain; },
  };
  return { chain, calls };
}

describe('passage-type-filter', () => {
  it('복합 지문은 작품 2편 이상이다', () => {
    expect(COMPOSITE_MIN_WORKS).toBe(2);
  });

  it('지문 없는 문항만 → passage_id is null', () => {
    const { chain, calls } = recorder();
    applyPassageType(chain, { no_passage: true });
    expect(calls).toEqual(['passage_id=is.null']);
  });

  it('⚠️ 복합 빼기 → 두 번째 작품이 있는 지문만 임베드에 남기고, 임베드가 빈 문항만(반조인 두 조건 모두)', () => {
    const { chain, calls } = recorder();
    applyPassageType(chain, { no_composite: true });
    expect(calls).toEqual(['composite_passage.works->1=not.is.null', 'composite_passage=is.null']);
  });

  it('꺼져 있으면 아무것도 안 건다 · select 도 글자 그대로', () => {
    const { chain, calls } = recorder();
    applyPassageType(chain, {});
    expect(calls).toEqual([]);
    expect(withCompositeEmbed('id', {})).toBe('id');
    expect(withCompositeEmbed('id', { no_composite: true })).toBe('id, composite_passage:passages!left(id)');
  });
});
