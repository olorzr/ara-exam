import { describe, expect, it } from 'vitest';
import { eitherSignal } from './any-signal';

// null 로 네이티브 합성을 끈다 — undefined 면 기본값이 들어가 대체 경로를 안 탄다(코덱스 26R)
describe('eitherSignal — AbortSignal.any 가 없는 브라우저(사파리 16)', () => {
  it('둘 중 하나가 끊기면 끊기고 그 까닭을 물려받는다', () => {
    const a = new AbortController();
    const b = new AbortController();
    const s = eitherSignal(a.signal, b.signal, null);
    expect(s.aborted).toBe(false);
    b.abort('시간 초과');
    expect(s.aborted).toBe(true);
    expect(s.reason).toBe('시간 초과');
    a.abort('취소');
    expect(s.reason).toBe('시간 초과');
  });

  it('이미 끊긴 신호가 있으면 곧바로 끊긴 신호다', () => {
    const a = new AbortController();
    a.abort('취소');
    const s = eitherSignal(a.signal, new AbortController().signal, null);
    expect(s.aborted).toBe(true);
    expect(s.reason).toBe('취소');
  });

  it('브라우저에 AbortSignal.any 가 있으면 그것을 쓴다', () => {
    const a = new AbortController();
    const s = eitherSignal(a.signal, new AbortController().signal);
    a.abort();
    expect(s.aborted).toBe(true);
  });
});
