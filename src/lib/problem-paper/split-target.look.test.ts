import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import { buildPaperBlocks } from './blocks';
import { splitTargetOf } from './split-target';

/**
 * 수능형·내신형 문항 재기 — 선지 묶음 앞에서 자른 뒤 조각의 윗여백(코덱스 18R).
 * 단위 요소의 자리를 직접 정해 잰다(인쇄 흉내는 여백을 모른다).
 */

const snap: PaperItemSnapshot = {
  number: 1, question_type: '객관식', stem_html: '<p>물음</p>', choices: ['가', '나', '다', '라', '마'], answer: '1',
  score: null, explanation_html: '<p>풀이</p>', area_path: [], work_title: '', render_mode: 'text', image_path: '',
  figure_paths: [], passage: null,
  source: { source_type: '내신기출', title: '', school_name: '성수고', year: '2026', grade: '고1', exam_type: '중간', publisher: '' },
};

afterEach(() => vi.restoreAllMocks());

describe('문항 재기 — 선지 묶음 앞의 뒤 조각 윗여백', () => {
  it('묶음 위 여백은 높이 차에 이미 들었으니 한 번만 센다 — 뒤 조각 = 위 안쪽 여백 + 묶음 위 여백 + 묶음·답', () => {
    const block = buildPaperBlocks([snap], true, { look: 'exam', columns: 2 }).find((b) => b.kind === 'problem');
    if (block?.kind !== 'problem') throw new Error('문항 블록이 없다');
    expect(block.units.map((unit) => unit.kind)).toEqual(['head', 'choice-group', 'answer']);

    // 머리 0~100 · (위 여백 10) · 묶음 110~130 · 답 130~280, 문항 위 안쪽 여백 6
    const root = document.createElement('div');
    const question = document.createElement('div');
    question.className = 'pb-q';
    question.style.paddingTop = '6px';
    const rects = [[0, 100], [110, 130], [130, 280]];
    const units = rects.map(() => {
      const el = document.createElement('div');
      el.setAttribute('data-q-unit', '');
      question.appendChild(el);
      return el;
    });
    units[1].style.marginTop = '10px';
    root.appendChild(question);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const at = units.indexOf(this as HTMLDivElement);
      const [top, bottom] = at >= 0 ? rects[at] : [0, 300];
      return { top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });

    const m = splitTargetOf(block)?.measure(root);
    // 자리 0 = 묶음 앞(최후의 자리)
    expect(m?.lastResortCuts).toEqual([0]);
    expect(m?.grouped).toBe(true);
    expect(m?.prefixHeights[0]).toBe(100);
    // 그려진 뒤 조각: 6 + 10 + (280 − 110) = 186 = continuationTop + (280 − 100)
    expect(m?.continuationTop[0]).toBe(6);
    expect((m?.continuationTop[0] ?? 0) + (m?.totalHeight ?? 0) - (m?.prefixHeights[0] ?? 0)).toBe(186);
  });
});
