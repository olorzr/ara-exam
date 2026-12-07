import { describe, expect, it } from 'vitest';
import { sameInstant, toMicros } from './same-instant';

describe('sameInstant', () => {
  it('같은 순간의 다른 표기는 같다', () => {
    expect(sameInstant('2026-12-05T13:00:00.123+00:00', '2026-12-05 22:00:00.123+09')).toBe(true);
    expect(sameInstant('2026-12-05T13:00:00+00:00', '2026-12-05T13:00:00.000000+00:00')).toBe(true);
  });

  it('같은 밀리초 안의 다른 마이크로초는 다르다(코덱스 47R)', () => {
    expect(sameInstant('2026-12-05T13:00:00.123001+00:00', '2026-12-05T13:00:00.123999+00:00')).toBe(false);
  });

  it('못 읽는 글자는 같은 글자일 때만 같다', () => {
    expect(toMicros('아무 글자')).toBeNull();
    expect(sameInstant('아무 글자', '아무 글자')).toBe(true);
    expect(sameInstant('아무 글자', '2026-12-05T13:00:00+00:00')).toBe(false);
  });
});
