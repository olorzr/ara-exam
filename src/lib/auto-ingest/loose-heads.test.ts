import { describe, expect, it } from 'vitest';
import type { OcrItem } from '@/lib/problem-ocr/schema';
import { looseHeads, withSharedLabels } from './loose-heads';
import type { OwnerBatch } from './owner-checks';

const passage = (html: string, o: Partial<OcrItem> = {}): OcrItem => ({ kind: 'passage', ref: html, page: 3, label: null, html, ...o } as OcrItem);
const batch = (...items: OcrItem[]): OwnerBatch => ({ draft: { items, warnings: [] }, pages: [3] });

describe('looseHeads', () => {
  it('띄어쓰기·한 글자 오독은 같은 앞글, 다른 글·다른 쪽은 다른 앞글', () => {
    const a = passage('<p>아버지가방에 들어가신다.</p>');
    const b = passage('<p>아버지가 방에 들어가신다.</p>');
    const c = passage('<p>어머니는 부엌에서 나오신다.</p>');
    const d = passage('<p>아버지가 방에 들어가신댜.</p>');
    const head = looseHeads([batch(a), batch(b, c), batch(d)]);
    expect(head(b)).toBe(head(a));
    expect(head(d)).toBe(head(a));
    expect(head(c)).not.toBe(head(a));
  });

  it('한 묶음 안의 닮은 둘은 합치지 않는다', () => {
    const one = passage('<p>다음은 학생이 쓴 글의 초고이다. 가</p>');
    const two = passage('<p>다음은 학생이 쓴 글의 초고이다. 나</p>');
    const head = looseHeads([batch(one, two)]);
    expect(head(one)).not.toBe(head(two));
  });
});

describe('withSharedLabels', () => {
  const labels = (list: OwnerBatch[]) => withSharedLabels(list).map((b) => b.draft.items.map((it) => it.label));
  it('한 묶음만 읽은 머리글을 같은 글의 다른 묶음에도 준다', () => {
    const html = '<p>같은 지문입니다.</p>';
    expect(labels([batch(passage(html, { label: '지문 A' })), batch(passage(html))])).toEqual([['지문 A'], ['지문 A']]);
  });

  it('번호만 읽은 묶음에는 같은 번호의 더 자세한 머리글을 준다 — 번호가 다르면 그대로', () => {
    const html = '<p>같은 지문입니다.</p>';
    const full = '[1~2] 다음은 학생의 초고이다.';
    expect(labels([batch(passage(html, { label: '1~2' })), batch(passage(html, { label: full }))])).toEqual([[full], [full]]);
    expect(labels([batch(passage(html, { label: '3~4' })), batch(passage(html, { label: full }))])).toEqual([['3~4'], [full]]);
  });

  it('다른 글·다른 쪽·이름이 둘인 자리·빈 글에는 주지 않는다', () => {
    const named = (html: string, label: string) => passage(html, { label });
    expect(labels([batch(named('<p>가나다라</p>', 'A')), batch(passage('<p>마바사아</p>'))])[1]).toEqual([null]);
    expect(labels([batch(named('<p>가나다라</p>', 'A')), batch(passage('<p>가나다라</p>', { page: 4 }))])[1]).toEqual([null]);
    expect(labels([batch(named('<p>가나다라</p>', 'A'), named('<p>가나다라</p>', 'B')), batch(passage('<p>가나다라</p>'))])[1]).toEqual([null]);
    expect(labels([batch(named('', 'A')), batch(passage(''))])[1]).toEqual([null]);
  });
});
