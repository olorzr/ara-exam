/**
 * 뽑기·확정이 끝났을 때의 알림 문구. 응답을 기다리는 사이 다른 회차로 옮겼으면(`stayed` 거짓) 그 선택을 지키고, 대신 알림에
 * [회차 열기] 를 단다(`openId`) — 목록은 최근 회차만 담아 지난 회차는 '목록에서 열기' 가 안 된다(코덱스 r92).
 */
export interface MiniMockNotice {
  text: string;
  /** 알림의 [회차 열기] 가 여는 회차. 없으면 단추를 달지 않는다 */
  openId?: string;
}

/** 뽑기 — 그 사이 다른 곳에서 먼저 뽑았으면(`created: false`) 새로 뽑았다고 하지 않는다(코덱스 27R·28R) */
export function generatedNotice(made: { id: string; created: boolean } | null, label: string, stayed: boolean): MiniMockNotice {
  const existed = made?.created === false;
  if (stayed) return { text: existed ? '이미 뽑아 둔 회차를 열었어요.' : '회차를 뽑았어요.' };
  return { text: existed ? `${label}는 이미 뽑아 둔 회차예요.` : `${label}를 뽑았어요.`, openId: made?.id };
}

/** 확정 — `already` 는 다른 선생님·자동 확정이 먼저 확정한 경우. 다른 회차로 옮겼으면 어느 회차인지 밝힌다(코덱스 29R) */
export function confirmedNotice(setId: string, already: boolean, label: string, stayed: boolean): MiniMockNotice {
  if (!stayed) return { text: already ? `${label}는 다른 곳에서 먼저 확정됐어요.` : `${label}를 확정했어요.`, openId: setId };
  return {
    text: already
      ? '다른 곳에서 먼저 확정됐어요. 확정된 문제지를 보여 드릴게요.'
      : '확정했어요. 학년별 문제지를 열어 인쇄해 주세요.',
  };
}
