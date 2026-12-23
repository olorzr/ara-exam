/** 코덱스 9R(0.9.119) 회귀 — 출전만 남은 작품 · 붙은 자료 번호 · 주인에게만 있는 그림 */
import { expect, it } from 'vitest';
import type { ProblemDraft } from '@/lib/problem-ocr/merge';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { photoBase } from './owner-readings';
import type { OwnerBatch } from './owner-checks';
import { missingParts } from './photo-labels';
import { problemDiff } from './reading-diffs';

const item = (o: Partial<OcrItem>): OcrItem => ({
  kind: 'problem', ref: 'Q1', page: 3, box: null, passage_ref: null, number: 1, label: null, works: [], html: '', continued: false, continues: false,
  question_type: '객관식', stem_html: '<p>그림을 보고 답하시오.</p>', choices: ['가', '나'], answer: null, score: null, work_titles: [], area_path: [], unit_path: [], grammar_paths: [], figures: [], ...o,
} as unknown as OcrItem);
const batch = (pages: number[], ...items: OcrItem[]): OwnerBatch => ({ draft: { items, warnings: [] }, pages });
const notes = (...batches: OwnerBatch[]) => { let n = 0; return photoBase(batches, () => `id-${(n += 1)}`).diffs.flatMap((d) => d.notes).join(); };

it('빈칸이나 출전만 남은 작품은 빠진 것이다', () => {
  const label = '[1~2] 다음 (가), (나)를 읽고';
  const head = '<p>(가) 바람이 분다. 살아야겠다. 저 언덕을 넘어 봄이 온다고 했다. 꽃이 피고 새가 울었다.</p>';
  expect(missingParts(label, `${head}<p>(나)&nbsp;</p>`)).toEqual(['(나)']);
  expect(missingParts(label, `${head}<p>(나)</p><p>- 김소월, 「진달래꽃」</p>`)).toEqual(['(나)']);
  expect(missingParts(label, `${head}<p>- 윤동주, 「바람」</p><p>(나)</p><p>나 보기가 역겨워 가실 때에는 말없이 고이 보내 드리오리다 영변에 약산 진달래꽃 아름 따다</p><p>- 김소월, 「진달래꽃」</p>`)).toEqual([]);
});

it('①에나타난 의 번호는 자료 번호다', () => {
  const q = (...choices: string[]) => ({ stem_html: '<p>물음</p>', choices, question_type: '객관식' } as unknown as ProblemDraft);
  const n = (a: string, b: string) => problemDiff(q(a, '나', '다'), q(b, '②나', '③다'), { freeStart: false, freeEnd: false }).texts.length;
  expect([n('에나타난 심리', '①에나타난 심리'), n('에너지를 쓴다', '①에너지를 쓴다')]).toEqual([1, 0]);
});

it('다른 묶음도 본 쪽인데 주인에게만 있는 그림은 알린다 — 못 본 쪽의 그림은 조용하다', () => {
  const fig = (page: number, y: number) => ({ page, column: 'left', top: y, bottom: y + 0.2 });
  const [a, b, later] = [fig(3, 0.1), fig(3, 0.6), fig(4, 0.1)];
  const one = (...figures: unknown[]) => item({ figures, has_figure: true } as unknown as Partial<OcrItem>);
  expect(notes(batch([1, 2, 3], one(a, b)), batch([3, 4, 5], one(a)))).toContain('그림');
  expect(notes(batch([1, 2, 3], one(a, b)), batch([3, 4, 5], one(a, b)))).not.toContain('그림');
  expect(notes(batch([3, 4, 5], one(a, later)), batch([1, 2, 3], one(a)))).not.toContain('그림');
});
