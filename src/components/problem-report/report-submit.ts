import { toast } from 'sonner';
import { notifyProblemReport } from '@/lib/problem-report/notify-client';
import { ReportSubmitError } from '@/lib/problem-report/queries';

/**
 * 저장됐는지 모르는 실패인가 — 서버가 오류 코드로 답했으면 RPC(한 트랜잭션)가 되돌렸으니 저장되지 않았다.
 * 코드 없이 끊긴 것(연결·응답 유실)만 결과를 모른다(Stop 게이트·코덱스 38R).
 * @param e - 저장 실패
 * @returns 결과를 모르면 true
 */
export function isUnknownOutcome(e: unknown): boolean {
  return !(e instanceof ReportSubmitError && e.code !== '');
}

/**
 * 저장된 신고를 원장에게 알리고 결과를 띄운다(저장이 먼저, 알림은 그 뒤 — 알림이 실패해도 신고는 남는다).
 * @param id - 신고 id
 * @param earlier - 앞서 결과를 몰랐던 저장이 실은 들어가 있었다
 */
export async function announceReport(id: string, earlier = false): Promise<void> {
  const notified = await notifyProblemReport(id);
  const head = earlier ? '앞에서 보낸 신고가 저장돼 있었어요(그 뒤 고친 내용은 저장되지 않았어요). ' : '신고했어요. ';
  if (notified === 'reached') toast.success(`${head}원장님께 알렸어요.`);
  else toast.warning(`${earlier ? head : '신고는 저장됐어요. '}원장님께 알림은 못 보냈어요(오류 신고 목록에 남아 있어요).`);
}
