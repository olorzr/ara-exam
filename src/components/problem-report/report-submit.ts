import { toast } from 'sonner';
import { notifyProblemReport } from '@/lib/problem-report/notify-client';
import { ReportSubmitError } from '@/lib/problem-report/queries';

/**
 * 저장됐는지 모르는 실패인가 — **RPC 가 스스로 거절한 코드**(`provesNotSaved`)만 저장되지 않았다는 증거다. 그 밖의 오류는 코드가 있어도
 * (게이트웨이 시간 초과 등 — DB 는 커밋했을 수 있다) 결과를 모른다(Stop 게이트·코덱스 38·45R).
 * @param e - 저장 실패
 * @returns 결과를 모르면 true
 */
export function isUnknownOutcome(e: unknown): boolean {
  return !provesNotSaved(e);
}

/**
 * RPC 가 **스스로** 거절했다는 코드 — 판·상태 충돌(40001) · 검사 위반(23514) · 대상 없음(P0002). 같은 요청 번호면 RPC 는 이 검사보다 먼저
 * 이미 저장된 신고를 돌려주므로, 이 코드면 앞 저장은 들어가지 않은 것이다. 인증 만료 같은 다른 코드는 앞 저장에 대해 아무것도 말하지 않는다(39R)
 * @param e - 다시 보내기 실패
 * @returns 앞 저장이 없다고 확정되면 true
 */
export function provesNotSaved(e: unknown): boolean {
  return e instanceof ReportSubmitError && RPC_REJECTION_CODES.has(e.code);
}

const RPC_REJECTION_CODES = new Set(['40001', '23514', 'P0002']);

/**
 * 저장된 신고를 원장에게 알리고 결과를 띄운다(저장이 먼저, 알림은 그 뒤 — 알림이 실패해도 신고는 남는다).
 * @param id - 신고 id
 * @param earlier - 앞서 결과를 몰랐던 저장이 실은 들어가 있었다
 */
export async function announceReport(id: string, earlier = false): Promise<void> {
  const notified = await notifyProblemReport(id);
  // 다시 보낸 것이 이미 들어가 있던 것을 찾았는지 이번에 처음 들어갔는지는 모른다 — 앞 내용이 저장됐다는 것만 말한다(52R)
  const head = earlier ? '앞에서 보낸 신고 내용이 저장됐어요(그 뒤 고친 내용은 저장되지 않았어요). ' : '신고했어요. ';
  if (notified === 'reached') toast.success(`${head}원장님께 알렸어요.`);
  else toast.warning(`${earlier ? head : '신고는 저장됐어요. '}원장님께 알림은 못 보냈어요(오류 신고 목록에 남아 있어요).`);
}
