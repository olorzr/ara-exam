import { describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/problem-report/notify-client', () => ({ notifyProblemReport: vi.fn(async () => 'reached') }));

const { isUnknownOutcome, provesNotSaved } = await import('./report-submit');
const { ReportSubmitError } = await import('@/lib/problem-report/queries');

describe('isUnknownOutcome', () => {
  it('서버가 코드로 답했으면 저장되지 않은 것, 코드 없이 끊겼거나 다른 오류면 결과를 모른다', () => {
    expect(isUnknownOutcome(new ReportSubmitError('거절', '40001'))).toBe(false);
    expect(isUnknownOutcome(new ReportSubmitError('Failed to fetch', ''))).toBe(true);
    expect(isUnknownOutcome(new Error('x'))).toBe(true);
  });

});

describe('provesNotSaved', () => {
  it('RPC 가 스스로 거절한 코드만 앞 저장이 없다는 증거다', () => {
    expect(provesNotSaved(new ReportSubmitError('충돌', '40001'))).toBe(true);
    expect(provesNotSaved(new ReportSubmitError('검사', '23514'))).toBe(true);
    expect(provesNotSaved(new ReportSubmitError('없음', 'P0002'))).toBe(true);
    expect(provesNotSaved(new ReportSubmitError('JWT expired', 'PGRST301'))).toBe(false);
    expect(provesNotSaved(new ReportSubmitError('끊김', ''))).toBe(false);
  });
});
