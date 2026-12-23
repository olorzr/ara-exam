import { describe, expect, it } from 'vitest';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 23R 하네스가 '막는 경고 0' 으로 낸 갈래들 — 묶음 응답 → 초안까지 돌려 막히는지, 평범한 입력은 안 막히는지 본다
const PAGES = [1, 2, 3, 4, 5].map((n) => ({ n, width: 1000, height: 1400 }));
const q = {
  kind: 'problem', ref: 'Q1', page: 2, box: { column: 1, top: 0.1, bottom: 0.3 }, passage_ref: null, number: 1, label: null, works: [],
  html: '', continued: false, continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'],
  answer: null, has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false,
};
const FIG = '<figure data-figure="1"></figure>';
const A = { column: 1, top: 0.1, bottom: 0.25, page: 3 };
const LONGER = '<p>단, 갑은 제외한다. 알맞은 것은?</p>';

function b(pages: number[], items: unknown[]): ParsedBatch {
  const parsed = parseBatchOutput({ pages, raw: JSON.stringify({ items, warnings: [], marks: [], name_boxes: [] }) });
  if (!parsed) throw new Error('견본 묶음을 못 읽음');
  return parsed;
}

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String((seq += 1)).padStart(12, '0')}`;
const assemble = (batches: ParsedBatch[]) =>
  assembleDraft({ identity: SAMPLE_IDENTITY, subject: null, textbook: null, pages: PAGES, batches, proof: null, newId }).draft;
const blockCodes = (batches: ParsedBatch[]) => blockingWarnings(assemble(batches).warnings).map((w) => w.code);

describe('코덱스 23R 재현 — 안 본 쪽·주인 아닌 읽기도 대조 근거', () => {
  it('안 본 쪽 읽기는 글이 같든 다르든 막는다 — 본 쪽끼리 다른 발문은 대조로 막는다(코덱스 24R)', () => {
    expect(blockCodes([b([1, 2, 3], [{ ...q, page: 4, stem_html: LONGER }]), b([3, 4, 5], [{ ...q, page: 3 }])])).toContain('item_page_unseen');
    expect(blockCodes([b([1, 2, 3], [{ ...q, page: 4 }]), b([3, 4, 5], [{ ...q, page: 4 }])])).toContain('item_page_unseen');
    expect(blockCodes([b([1, 2, 3], [{ ...q, page: 3 }]), b([3, 4, 5], [{ ...q, page: 3, stem_html: LONGER }])])).toContain('reading_conflict');
    // 본 쪽에서 같은 글이면 막지 않는다
    expect(blockCodes([b([1, 2, 3], [{ ...q, page: 3 }]), b([3, 4, 5], [{ ...q, page: 3 }])])).toEqual([]);
  });

  it('주인이 아닌 읽기가 가리킨 지문을 못 찾으면 막는다', () => {
    expect(blockCodes([b([1, 2, 3], [q]), b([2, 3, 4], [{ ...q, passage_ref: 'P9' }])])).toContain('passage_link_lost');
  });

  it('안 본 쪽 그림은 글 속 자리와 상관없이 막는다 — 본 쪽 그림의 자리가 다르면 대조로 막는다(코덱스 24R)', () => {
    const at = (html: string) => ({ ...q, stem_html: html, has_figure: true, figures: [A] });
    const mid = `<p>자료 A</p>${FIG}<p>자료 B</p>`;
    const end = `<p>자료 A</p><p>자료 B</p>${FIG}`;
    expect(blockCodes([b([1, 2], [at(mid)]), b([2, 3, 4], [at(mid)])])).toContain('figure_page_unseen');
    expect(blockCodes([b([1, 2, 3], [at(mid)]), b([2, 3, 4], [at(end)])])).toContain('reading_conflict');
    expect(blockCodes([b([1, 2, 3], [at(mid)]), b([2, 3, 4], [at(mid)])])).toEqual([]);
  });

  it('그림 번호를 글자 참조로 적어 한 그림이 두 자리에 있으면 막는다', () => {
    const stem = `<p>자료 A</p><figure data-figure="&#49;"></figure><p>자료 B</p>${FIG}`;
    expect(blockCodes([b([1, 2, 3], [{ ...q, stem_html: stem, has_figure: true, figures: [A] }])])).toContain('figure_misplaced');
  });
});

describe('코덱스 23R 재현 — 다듬기가 지우는 글', () => {
  it('허용 목록 밖 상자 말머리(〈활동지〉)가 〈보기〉로 바뀌면 막는다 — 말머리 없는 발문 상자·〈보기〉는 그대로', () => {
    const box = (label: string) => `<p>〈활동지〉를 참고할 때 알맞은 것은?</p><blockquote${label}><p>활동의 조건이다.</p></blockquote>`;
    expect(blockCodes([b([1, 2, 3], [{ ...q, stem_html: box(' data-box="활동지"') }])])).toContain('content_changed');
    expect(blockCodes([b([1, 2, 3], [{ ...q, stem_html: box('') }])])).toEqual([]);
    expect(blockCodes([b([1, 2, 3], [{ ...q, stem_html: box(' data-box="〈보기〉"') }])])).toEqual([]);
  });

  it('줄 가운데(꾸밈 글 앞) 배점 표기가 지워지면 막는다 — 물음 끝 배점은 그대로 지운다', () => {
    expect(blockCodes([b([1, 2, 3], [{ ...q, stem_html: '<p>다음을 읽으시오.</p><p>[3점]<strong>을 받은 학생</strong>은?</p>' }])])).toContain('content_changed');
    expect(blockCodes([b([1, 2, 3], [{ ...q, stem_html: '<p>알맞은 것은? [3점]</p><blockquote><p>가</p></blockquote>' }])])).toEqual([]);
  });

  it('보이지 않는 선지(빈 span)는 막는다', () => {
    expect(blockCodes([b([1, 2, 3], [{ ...q, choices: ['<span></span>', '나', '다', '라', '마'] }])])).toContain('choice_unread');
  });
});
