import { describe, expect, it } from 'vitest';
import { add, cmp, dec, HALF, mul, sub, ZERO } from './exact-decimal';

describe('exact-decimal — PostgreSQL numeric 과 같은 답', () => {
  it('부동소수 오차가 없다 — 122.8 − 1.4 = 121.4', () => {
    expect(122.8 - 1.4).not.toBe(121.4);
    expect(cmp(sub(dec(122.8), dec(1.4)), dec(121.4))).toBe(0);
    expect(cmp(add(dec(0.1), dec(0.2)), dec(0.3))).toBe(0);
  });

  it('지수 표기 · 음수 · 정수', () => {
    expect(dec(1e-7)).toEqual({ c: BigInt(1), e: -7 });
    expect(dec(-2.5)).toEqual({ c: BigInt(-25), e: -1 });
    expect(dec(1.5e21)).toEqual({ c: BigInt(15), e: 20 });
    expect(cmp(dec(300), dec(299.9999999))).toBe(1);
  });

  it('곱하기 · 절반 · 견주기', () => {
    expect(cmp(mul(dec(4), dec(6.6)), dec(26.4))).toBe(0);
    expect(cmp(mul(dec(2.8), HALF), dec(1.4))).toBe(0);
    expect(cmp(sub(dec(0.9999995), dec(1)), ZERO)).toBe(-1);
    expect(cmp(dec(0), ZERO)).toBe(0);
  });
});
