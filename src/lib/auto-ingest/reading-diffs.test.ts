import { describe, expect, it } from 'vitest';
import type { PassageDraft, ProblemDraft } from '@/lib/problem-ocr/merge';
import { passageDiff, problemDiff, readingDiffWarnings } from './reading-diffs';
import { sampleDraft } from './test-fixtures';

const WHOLE = { freeStart: false, freeEnd: false };
const draft = sampleDraft();
const q = draft.problems[0];
const reading = (stem_html: string, choices = q.choices, question_type = '객관식') => ({ stem_html, choices, question_type } as unknown as ProblemDraft);
const warn = (owner: ProblemDraft, other: ProblemDraft, html = owner.stem_html) => readingDiffWarnings(
  [{ id: q.id, ...problemDiff(owner, other, WHOLE) }],
  { ...draft, problems: [{ ...q, html, choices: owner.choices }] },
);

describe('reading-diffs', () => {
  it('두 읽기를 함께 보이고 막지 않는다', () => {
    const [w, ...rest] = warn(reading('<p>나는 산을 오른다</p>'), reading('<p>나는 강을 오른다</p>'));
    expect(rest).toEqual([]);
    expect(w).toMatchObject({ code: 'reading_conflict', level: 'warn', target: { id: q.id } });
    expect(w.message).toContain('산을');
    expect(w.message).toContain('강을');
  });

  it('교정이 다른 읽기 쪽으로 고친 곳은 알리지 않는다', () => {
    expect(warn(reading('<p>나는 산을 오른다</p>'), reading('<p>나는 강을 오른다</p>'), '<p>나는 강을 오른다</p>')).toEqual([]);
  });

  it('유형·선지 수·선지 글·표 차이를 말한다', () => {
    const say = (other: ProblemDraft) => warn(reading('<p>물음</p>', ['가', '나']), other).map((w) => w.message).join('\n');
    expect(say(reading('<p>물음</p>', ['가', '나'], '주관식'))).toContain('주관식');
    expect(say(reading('<p>물음</p>', ['가', '나', '다']))).toContain('2개와 3개');
    expect(say(reading('<p>물음</p>', ['가', '라']))).toContain('②');
    expect(say(reading('<table><tbody><tr><td>물음</td></tr></tbody></table>', ['가', '나']))).toContain('표');
    expect(say(reading('<p>물음</p>', ['① 가', '② 나']))).toBe('');
  });

  it('뜻을 바꾸는 글자는 알린다 — 다른 번호로 시작하는 선지·부등호', () => {
    expect(warn(reading('<p>물음</p>', ['②와 ③', '나']), reading('<p>물음</p>', ['①와 ③', '나']))).toHaveLength(1);
    expect(warn(reading('<p>a &lt; b인 경우는?</p>'), reading('<p>a &gt; b인 경우는?</p>'))).toHaveLength(1);
  });

  it('교정이 고친 글이 다른 문장에 원래 있던 글이면 풀린 것으로 보지 않는다', () => {
    const line = (first: string) => `<p>언제나 바람은 높은 ${first}에서 불어온다. 첫 번째. 언제나 바람은 높은 강에서 불어온다.</p>`;
    expect(warn(reading(line('산')), reading(line('강')), line('들'))).toHaveLength(1);
    expect(warn(reading(line('산')), reading(line('강')), line('강'))).toEqual([]);
    expect(warn(reading('<p>끝말</p>'), reading('<p>끝말입니다</p>'), '<p>끝말입니다</p>')).toEqual([]);
  });

  it('교정이 다른 문장을 다른 읽기의 글로 바꿔도 그 자리가 다르면 알린다', () => {
    const two = (a: string, b: string) => `<p>언제나 바람은 높은 ${a}에서 불어온다. 첫 번째. 언제나 바람은 높은 ${b}에서 불어온다.</p>`;
    expect(warn(reading(two('산', '들')), reading(two('강', '들')), two('밭', '강'))).toHaveLength(1);
    expect(warn(reading(two('산', '들')), reading(two('강', '들')), two('강', '들'))).toEqual([]);
  });

  it('한 읽기가 발문·선지를 통째로 못 읽었으면 알린다', () => {
    expect(warn(reading('<p>알맞은 것은?</p>'), reading(''))[0].message).toContain('(못 읽음)');
    expect(warn(reading('<p>물음</p>', ['가', '나']), reading('<p>물음</p>', ['가', '']))).toHaveLength(1);
  });

  it('자료를 가리키는 ① 이 한쪽에만 있으면 알리고, 선지 자신의 번호는 떼고 본다', () => {
    expect(warn(reading('<p>물음</p>', ['에 쓰인 표현과 같다', '나']), reading('<p>물음</p>', ['①에 쓰인 표현과 같다', '나']))).toHaveLength(1);
    expect(warn(reading('<p>물음</p>', ['이 글의 표현', '나']), reading('<p>물음</p>', ['① 이 글의 표현', '②나']))).toEqual([]);
  });

  it('네모 표시가 한쪽에만 있으면 알린다', () => {
    expect(warn(reading('<p>네모로 표시한 말은? 도망치다.</p>'), reading('<p>네모로 표시한 말은? <code>도망치다</code>.</p>'))[0].message).toContain('네모');
  });

  it('표의 자료 행만 문단으로 풀려도 알린다', () => {
    const p = (html: string) => ({ html } as unknown as PassageDraft);
    const row = (...c: string[]) => `<tr>${c.map((x) => `<td>${x}</td>`).join('')}</tr>`;
    const head = row('항목', '가', '나');
    const whole = { freeStart: false, freeEnd: false };
    expect(passageDiff(p(`<table>${head}</table><p>응답 수 7 12</p>`), p(`<table>${head}${row('응답 수', '7', '12')}</table>`), whole).notes).toHaveLength(1);
  });

  it('표 수가 같아도 같은 글이 한쪽만 표 안이면 알린다', () => {
    const table = (t: string) => `<table><tbody><tr><td>${t}</td></tr></tbody></table>`;
    const p = (html: string) => ({ html } as unknown as PassageDraft);
    expect(passageDiff(p(`${table('앞글')}<p>시간거리</p>`), p(table('시간거리')), { freeStart: true, freeEnd: false }).notes).toHaveLength(1);
  });

  it('한 읽기에만 있는 선지의 글을 보인다', () => {
    expect(warn(reading('<p>물음</p>', ['가', '나']), reading('<p>물음</p>', ['가', '나', '마지막']))[0].message).toContain("③ '마지막'");
  });

  it('일부만 본 읽기라도 표를 더 읽었으면 알린다 — 못 본 쪽의 표는 알리지 않는다', () => {
    const table = '<table><tbody><tr><td>글</td></tr></tbody></table>';
    const p = (html: string) => ({ html } as unknown as PassageDraft);
    const part = { freeStart: true, freeEnd: false };
    expect(passageDiff(p('<p>앞</p><p>글</p>'), p(table), part).notes).toHaveLength(1);
    expect(passageDiff(p(`${table}<p>글</p>`), p('<p>글</p>'), part).notes).toEqual([]);
  });

  it('곳이 많으면 셋까지 보이고 나머지는 수로, 초안에 없는 자리는 내지 않는다', () => {
    const far = '가운데글은모두같습니다';
    const line = (c: string) => `<p>${[1, 2, 3, 4, 5].map((n) => `${c}${n}${far}`).join('')}</p>`;
    expect(warn(reading(line('산')), reading(line('강')))[0].message).toContain('외 2곳');
    expect(readingDiffWarnings([{ id: 'gone', texts: [], notes: ['메모'] }], draft)).toEqual([]);
  });
});
