import { Badge } from '@/components/ui/badge';
import type { AnswerSource } from '@/lib/auto-ingest/types';

type BadgeVariant = 'ok' | 'info' | 'warn' | 'secondary';

/** 근거마다 꼬리표 갈래와 짧은 글(색만으로 알리지 않게 글을 늘 함께) */
const LOOK: Record<AnswerSource, { variant: BadgeVariant; text: string; hint: string }> = {
  '맞은 문항의 고른 번호': { variant: 'ok', text: '채점 표시', hint: '맞은 문항에 학생이 고른 번호로 정했어요.' },
  '고쳐 적은 답': { variant: 'info', text: '고쳐 적은 답', hint: '틀린 문항 옆에 고쳐 적은 답으로 정했어요. 맞는지 봐 주세요.' },
  비움: { variant: 'warn', text: '정답 없음', hint: '사진에서 정답을 찾지 못했어요. 적어 주세요.' },
  '선생님 입력': { variant: 'secondary', text: '선생님 입력', hint: '선생님이 적은 정답이에요.' },
};

interface AnswerSourceBadgeProps {
  source: AnswerSource;
  /** 풀이 글을 이을 요소 id(정답 칸의 aria-describedby) */
  hintId?: string;
}

/**
 * 정답 근거 꼬리표 — 정답 칸 옆에 둔다.
 * @param props - 근거와 풀이 글 id
 * @returns 꼬리표 + 화면 낭독용 풀이
 */
export default function AnswerSourceBadge({ source, hintId }: AnswerSourceBadgeProps) {
  const look = LOOK[source];
  return (
    <span className="inline-flex items-center gap-1">
      <Badge variant={look.variant}>{look.text}</Badge>
      <span id={hintId} className="sr-only">{look.hint}</span>
    </span>
  );
}
