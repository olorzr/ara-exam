import { describe, expect, it } from 'vitest';
import { OCR_HTML_MAX } from '@/lib/problem-ocr/constants';
import { assembleDraft } from './assemble';
import { blockingWarnings } from './draft-edits';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { parseBatchOutput, type ParsedBatch } from './transcribe';

// 코덱스 24R 하네스가 '막는 경고 0' 으로 낸 갈래들 — 묶음 응답 → 초안까지 돌려 막히는지, 평범한 입력은 안 막히는지 본다
const PAGES = [1, 2, 3, 4, 5].map((n) => ({ n, width: 1000, height: 1400 }));
const q = {
  kind: 'problem', ref: 'Q1', page: 2, box: { column: 1, top: 0.1, bottom: 0.3 }, passage_ref: null, number: 1, label: null, works: [],
  html: '', continued: false, continues: false, question_type: '객관식', stem_html: '<p>알맞은 것은?</p>', choices: ['가', '나', '다', '라', '마'],
  answer: null, has_figure: false, figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [], essay_section: false,
};
const passage = {
  ...q, kind: 'passage', ref: 'P1', number: null, html: '<p>옛날 옛적에 호랑이가 살았다.</p>', stem_html: '', choices: [], question_type: null,
};
const FIG = '<figure data-figure="1"></figure>';
const A = { column: 1, top: 0.1, bottom: 0.25, page: 3 };
/** 확장 평면 한자 — UTF-16 두 단위, 코드 포인트 하나 */
const WIDE = '\u{20000}';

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

describe('코덱스 24R 재현 — 안 본 쪽 읽기는 늘 막는다', () => {
  it('안 본 쪽 문항의 밑줄·그림·빈 선지 칸이 다른 묶음 읽기로 빠져도 — 그 문항 자체가 막힌다', () => {
    const underlined = { ...q, page: 4, stem_html: '<p><u>ㄱ</u>에 알맞은 것은?</p>' };
    expect(blockCodes([b([1, 2, 3], [underlined]), b([3, 4, 5], [{ ...q, page: 4, stem_html: '<p>ㄱ에 알맞은 것은?</p>' }])])).toContain('item_page_unseen');
    const figured = { ...q, page: 4, stem_html: `<p>그림을 보시오.</p>${FIG}`, has_figure: true, figures: [A] };
    expect(blockCodes([b([1, 2, 3], [figured]), b([3, 4, 5], [{ ...q, page: 4, stem_html: '<p>그림을 보시오.</p>' }])])).toContain('item_page_unseen');
    const short = { ...q, page: 4, question_type: '주관식', choices: [''], stem_html: '<p>쓰시오.</p>' };
    expect(blockCodes([b([1, 2, 3], [short]), b([3, 4, 5], [{ ...short, choices: [] }])])).toContain('item_page_unseen');
  });

  it('안 본 쪽 문항의 지문 참조가 풀리지 않아도 다른 묶음이 이어 주는 것으로 넘어가지 않는다', () => {
    const lost = { ...q, page: 4, passage_ref: 'P9' };
    const linked = [{ ...passage, page: 4 }, { ...q, page: 4, passage_ref: 'P1' }];
    expect(blockCodes([b([1, 2, 3], [lost]), b([3, 4, 5], linked)])).toContain('item_page_unseen');
  });

  it('안 본 쪽 그림은 그 쪽을 본 묶음이 같은 그림을 내도 막는다', () => {
    const asked = { ...q, stem_html: `<p>그림을 보시오.</p>${FIG}`, has_figure: true, figures: [A] };
    expect(blockCodes([b([1, 2], [asked]), b([2, 3, 4], [asked])])).toContain('figure_page_unseen');
  });

  it('묶음 안 문항·그림은 그대로 지나간다', () => {
    const fig = { ...q, page: 3, stem_html: `<p>그림을 보시오.</p>${FIG}`, has_figure: true, figures: [A] };
    expect(blockCodes([b([1, 2, 3], [fig]), b([3, 4, 5], [fig])])).toEqual([]);
    expect(blockCodes([b([1, 2, 3], [passage, { ...q, passage_ref: 'P1' }])])).toEqual([]);
  });
});

describe('코덱스 24R 재현 — 잘림', () => {
  it('확장 한자로 UTF-16 상한을 넘어도 코드 포인트 상한 안이면 자르지 않는다', () => {
    const body = `<p>${WIDE.repeat(OCR_HTML_MAX - 40)}</p><p>단, 갑은 제외한다.</p>`;
    const draft = assemble([b([1, 2, 3], [{ ...q, stem_html: body }])]);
    expect(draft.problems[0].html).toContain('단, 갑은 제외한다.');
    expect(blockingWarnings(draft.warnings).map((w) => w.code)).not.toContain('body_cut');
  });

  it('주인이 아닌 읽기가 잘렸어도 막는다 — 잘린 앞부분이 주인 읽기와 같아도', () => {
    const owner = { ...q, page: 3, stem_html: `<p>${'가'.repeat(OCR_HTML_MAX - 7)}</p>` };
    const cut = { ...owner, stem_html: `${owner.stem_html}<p>단, 갑은 제외한다.</p>` };
    expect(blockCodes([b([1, 2, 3], [owner]), b([3, 4, 5], [cut])])).toContain('body_cut');
    expect(blockCodes([b([1, 2, 3], [cut]), b([3, 4, 5], [owner])])).toContain('body_cut');
  });
});

describe('코덱스 24R 재현 — 배점 표기', () => {
  it('닫는 괄호 뒤 배점을 지우면 막는다', () => {
    expect(blockCodes([b([1, 2, 3], [{ ...q, stem_html: '<p>철수의 점수 (가) [3점]</p>' }])])).toContain('content_changed');
  });

  it('물음표 뒤 줄 끝 배점·배점만 있는 줄은 지우고 지나간다 — 〈보기〉 상자가 뒤따라도', () => {
    const boxed = '<p>알맞은 것은? [3점]</p><blockquote data-box="보기"><p>ㄱ. 가</p></blockquote>';
    expect(blockCodes([b([1, 2, 3], [{ ...q, stem_html: boxed }])])).toEqual([]);
    expect(blockCodes([b([1, 2, 3], [{ ...q, stem_html: '<p>알맞은 것은？ <strong>[3점]</strong></p>' }])])).toEqual([]);
    expect(blockCodes([b([1, 2, 3], [{ ...q, stem_html: '<p>알맞은 것은?</p><p>[3점]</p>' }])])).toEqual([]);
  });
});
