import { describe, expect, it } from 'vitest';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import { buildPaperBlocks, type PaperBlock } from './blocks';

/** 디자인(수능형·내신형)을 준 블록 — 문항 단위에만 영향을 준다 */

function snap(over: Partial<PaperItemSnapshot> = {}): PaperItemSnapshot {
  return {
    number: 1, question_type: '객관식', stem_html: '<p>물음</p>',
    choices: ['가', '나', '다', '라', '마'], answer: '1', score: 3,
    explanation_html: '', area_path: [], work_title: '', render_mode: 'text',
    image_path: '', figure_paths: [], passage: null,
    source: {
      source_type: '내신기출', title: '상현중 중간', school_name: '상현중',
      year: '2026', grade: '중2', exam_type: '중간', publisher: '',
    },
    ...over,
  };
}

const unitKinds = (blocks: readonly PaperBlock[]) =>
  blocks.flatMap((block) => (block.kind === 'problem' ? [block.units.map((unit) => unit.kind)] : []));

describe('buildPaperBlocks — 디자인', () => {
  const items = [snap(), snap({ choices: Array.from({ length: 5 }, () => '긴 선지는 세로로 한 줄씩 놓는다.') })];

  it('디자인을 안 주면 블록이 예전과 글자 그대로 같다', () => {
    const plain = buildPaperBlocks(items);
    expect(buildPaperBlocks(items, false, {})).toEqual(plain);
    expect(buildPaperBlocks(items, false, { columns: 1 })).toEqual(plain);
    expect(unitKinds(plain)[0]).toEqual(['head', 'choice', 'choice', 'choice', 'choice', 'choice']);
  });

  it('디자인을 주면 짧은 선지만 묶음 단위가 된다', () => {
    const blocks = buildPaperBlocks(items, false, { look: 'exam', columns: 2 });
    expect(unitKinds(blocks)).toEqual([
      ['head', 'choice-group'],
      ['head', 'choice', 'choice', 'choice', 'choice', 'choice'],
    ]);
  });

  it('번호 자릿수가 들여쓰기를 넓혀 같은 선지도 뒤 문항에서는 배치가 내려간다(한 줄 → 세 칸)', () => {
    const choices = ['가나', '다라', '마바', '사아', '자차'];
    const many = Array.from({ length: 100 }, () => snap({ choices }));
    const groups = buildPaperBlocks(many, false, { look: 'exam', columns: 2 })
      .flatMap((block) => (block.kind === 'problem' ? [block.units.find((unit) => unit.kind === 'choice-group')] : []));
    expect(groups[0]).toEqual({ kind: 'choice-group', layout: 'row' });
    expect(groups[99]).toEqual({ kind: 'choice-group', layout: 'grid' });
  });

  it('교사용 답·해설 조각은 디자인과 상관없이 같은 자리에 있다', () => {
    const plain = buildPaperBlocks(items, true).map((block) => block.kind);
    expect(buildPaperBlocks(items, true, { look: 'school', columns: 2 }).map((block) => block.kind)).toEqual(plain);
  });
});
