import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { buildPaperBlocks } from '@/lib/problem-paper/blocks';
import type { PaperItemSnapshot, PaperSettings } from '@/types/problem-bank';
import { renderPaperBlocks } from './PaperPrintBlocks';

/**
 * 고른 OMR 카드의 칸 수로 새 답안지 구분 줄을 끼운다(0.9.110) — 카드 없는 옛 문제지는 예전 그대로 90문항마다.
 * (PaperPrintBlocks.test.tsx 가 300줄을 넘어 이 기능의 경우만 따로 둔다)
 */

const SETTINGS: PaperSettings = { columns: 2, showScore: false, showSource: true, omr: true };

function snapshot(number: number): PaperItemSnapshot {
  return {
    number,
    question_type: '객관식',
    stem_html: '<p>다음 글의 갈래는?</p>',
    choices: ['소설', '시', '수필', '희곡', '극'],
    answer: '1',
    score: null,
    explanation_html: '',
    area_path: [],
    work_title: '',
    render_mode: 'text',
    image_path: '',
    figure_paths: [],
    passage: null,
    source: {
      source_type: '내신기출', title: '', school_name: '상현중학교', year: '2026', grade: '중2',
      semester: '1학기', exam_type: '중간', publisher: '',
    },
  };
}

const many = (n: number) => Array.from({ length: n }, (_, i) => snapshot(i + 1));

function breaksOf(count: number, omrSheetCount: number, omrPerSheet?: number): string[] {
  const nodes = renderPaperBlocks({
    blocks: buildPaperBlocks(many(count), false), settings: SETTINGS, imageUrls: new Map(), omrSheetCount, omrPerSheet,
  });
  const container = render(<div>{nodes}</div>).container;
  return [...container.querySelectorAll('.mc-sheet-break')].map((b) => b.textContent ?? '');
}

describe('OMR 카드 칸 수와 구분 줄', () => {
  it('나눠 준 장 수를 넘는 자리에는 구분 줄이 없다(객관식이 101번까지, 60칸 카드 두 장 — 코덱스 1R)', () => {
    const breaks = breaksOf(150, 2, 60);
    expect(breaks).toHaveLength(1);
    expect(breaks[0]).toContain('2장째');
  });

  it('카드 없는 옛 문제지는 장 수와 상관없이 예전처럼 90문항마다 끼운다(코덱스 2R)', () => {
    expect(breaksOf(190, 2)).toHaveLength(2);
  });
});
