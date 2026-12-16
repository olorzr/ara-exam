import type { MiniMockIdentity } from '@/hooks/useMiniMockIdentity';

/** 상태마다 보일 말 — 보통 문제지는 말하지 않는다 */
const MESSAGES: Record<Exclude<MiniMockIdentity, 'regular'>, string> = {
  checking: '미니 모의고사 문제지인지 확인하는 중이에요. 미니 모의고사라면 문항과 순서는 바꿀 수 없어요.',
  unknown: '미니 모의고사 문제지인지 확인하지 못했어요. 미니 모의고사라면 문항이나 순서를 바꿔도 저장되지 않아요.',
  miniMock: '확정한 미니 모의고사 문제지예요. 제목과 인쇄 설정은 바꿀 수 있지만, 문항을 넣고 빼거나 순서·지문을 바꾸면 저장되지 않아요 — 학원 시스템에 등록된 정답과 어긋나서예요.',
};

/**
 * 고치기 화면 안내 — 확정한 미니 모의고사 문제지는 문항을 고쳐도 저장이 거절된다(sql/138 트리거, HINT `mini_mock`).
 * 다 고친 뒤에야 알지 않게 먼저 알린다(코덱스 r154·r155). 막는 것은 서버다
 * @param props - 판별 상태
 * @returns 안내(보통 문제지면 없음)
 */
export default function MiniMockEditNotice({ identity }: { identity: MiniMockIdentity }) {
  if (identity === 'regular') return null;
  return (
    <p role="status" className="mb-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{MESSAGES[identity]}</p>
  );
}
