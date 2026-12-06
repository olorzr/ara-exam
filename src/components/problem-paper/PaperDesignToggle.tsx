'use client';

import { Button } from '@/components/ui/button';
import { PAPER_DESIGNS, PAPER_DESIGN_LABELS, type PaperDesign } from '@/lib/problem-paper/paper-look';

interface PaperDesignToggleProps {
  value: PaperDesign;
  onChange: (next: PaperDesign) => void;
}

/** 단추에 마우스를 올리면 뜨는 설명 */
const HINTS: Record<PaperDesign, string> = {
  classic: '지금까지 쓰던 디자인이에요',
  exam: '수능 시험지처럼 — 명조 본문, 큰 제목, 성명·수험번호 칸',
  school: '학교 내신 시험지처럼 — 표 머리, 쪽 테두리, 고딕 본문',
};

/**
 * 시험지 디자인 고르기 — 기본 / 수능형 / 내신형.
 *
 * 문제지를 만들 때가 아니라 **보는 곳에서** 고른다(2026-12-05 원장 결정 — "바꾸는 게 아니라 선택").
 * 문제지·교사용·답지에 함께 걸리고, 고른 값은 호출부가 그 컴퓨터에 기억한다(`print-layout-pref.ts`).
 * 고른 쪽은 `aria-pressed` 로 알린다(색만으로 알리지 않는다).
 */
export default function PaperDesignToggle({ value, onChange }: PaperDesignToggleProps) {
  return (
    <div role="group" aria-label="시험지 디자인" className="inline-flex gap-1">
      {PAPER_DESIGNS.map((design) => (
        <Button
          key={design}
          type="button"
          size="sm"
          variant={value === design ? 'default' : 'outline'}
          aria-pressed={value === design}
          title={HINTS[design]}
          onClick={() => onChange(design)}
        >
          {PAPER_DESIGN_LABELS[design]}
        </Button>
      ))}
    </div>
  );
}
