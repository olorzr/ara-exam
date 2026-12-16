import { describe, it, expect } from 'vitest';
import {
  knownStateOf, listBehindPreview, previewBehindList, rememberConfirm, rememberGenerated, rememberPreview, rememberRedraw,
  withMissingSets, withNewerPreviews,
} from './preview-behind';

const row = (revision: number, status: 'draft' | 'confirmed', id = 's1') => ({ id, revision, status });

describe('previewBehindList', () => {
  it('목록이 더 높은 판이면 뒤처졌다', () => {
    expect(previewBehindList(row(3, 'draft'), row(2, 'draft'))).toBe(true);
  });
  it('판이 같아도 목록은 확정·미리보기는 초안이면 뒤처졌다', () => {
    expect(previewBehindList(row(2, 'confirmed'), row(2, 'draft'))).toBe(true);
  });
  it('같은 판·같은 상태, 또는 미리보기가 더 새것이면 그대로', () => {
    expect(previewBehindList(row(2, 'draft'), row(2, 'draft'))).toBe(false);
    expect(previewBehindList(row(2, 'draft'), row(3, 'confirmed'))).toBe(false);
  });
  it('다른 회차이거나 한쪽이 없으면 판단하지 않는다', () => {
    expect(previewBehindList(row(9, 'confirmed', 's2'), row(1, 'draft'))).toBe(false);
    expect(previewBehindList(undefined, row(1, 'draft'))).toBe(false);
    expect(previewBehindList(row(1, 'draft'), null)).toBe(false);
  });
});

describe('listBehindPreview', () => {
  it('미리보기가 더 높은 판이거나 미리보기만 확정이면 목록이 뒤처졌다', () => {
    expect(listBehindPreview(row(2, 'draft'), row(3, 'draft'))).toBe(true);
    expect(listBehindPreview(row(2, 'draft'), row(2, 'confirmed'))).toBe(true);
  });
  it('같거나 목록이 더 새것이면 그대로, 한쪽이 없거나 다른 회차면 판단하지 않는다', () => {
    expect(listBehindPreview(row(2, 'draft'), row(2, 'draft'))).toBe(false);
    expect(listBehindPreview(row(3, 'confirmed'), row(2, 'draft'))).toBe(false);
    expect(listBehindPreview(undefined, row(2, 'confirmed'))).toBe(false);
    expect(listBehindPreview(row(1, 'draft', 's2'), row(2, 'confirmed'))).toBe(false);
  });
});

describe('rememberPreview · withNewerPreviews', () => {
  const summary = (id: string, revision: number, status: 'draft' | 'confirmed') => ({
    id, year: 2027, round: 1, status, revision, confirmedBy: null, confirmedAt: null, autoConfirmed: false,
  });
  const full = (id: string, revision: number, status: 'draft' | 'confirmed') => ({
    ...summary(id, revision, status), token: null, groups: [], papers: [],
  });
  it('미리보기가 더 새 판이면 그 행만 기억한 상태로 바꾼다 — 다른 회차로 옮겨 가도 남는다', () => {
    const sets = [summary('s1', 2, 'draft'), summary('s2', 1, 'draft')];
    let seen = rememberPreview({}, { ...full('s1', 3, 'confirmed'), confirmedBy: 'u1' });
    seen = rememberPreview(seen, full('s2', 1, 'draft'));
    const out = withNewerPreviews(sets, seen);
    expect(out[0]).toEqual({ ...summary('s1', 3, 'confirmed'), confirmedBy: 'u1' });
    expect(out[1]).toBe(sets[1]);
  });
  it('더 옛 판을 다시 읽어도 기억은 그대로이고, 바뀌지 않으면 같은 객체다', () => {
    const seen = rememberPreview({}, full('s1', 3, 'confirmed'));
    expect(rememberPreview(seen, full('s1', 2, 'draft'))).toBe(seen);
    expect(rememberPreview(seen, full('s1', 3, 'confirmed'))).toBe(seen);
    expect(rememberPreview(seen, null)).toBe(seen);
    expect(withNewerPreviews([summary('s1', 2, 'draft')], seen)[0].status).toBe('confirmed');
  });
  it('목록이 같거나 더 새것이면 목록 그대로', () => {
    const sets = [summary('s1', 3, 'confirmed')];
    expect(withNewerPreviews(sets, rememberPreview({}, full('s1', 2, 'draft')))).toBe(sets);
    expect(withNewerPreviews(sets, {})).toBe(sets);
    expect(withNewerPreviews(sets, rememberPreview({}, full('s9', 9, 'confirmed')))).toBe(sets);
  });
});

describe('rememberGenerated · withMissingSets — 뽑은 뒤 목록 읽기만 실패(코덱스 r150)', () => {
  const summary = (id: string, year: number, round: number, revision = 1) => ({
    id, year, round, status: 'draft' as const, revision, confirmedBy: null, confirmedAt: null, autoConfirmed: false,
  });
  it('목록에 없는 회차를 서버 차례로 끼워 넣는다', () => {
    const sets = [summary('s5', 2028, 1), summary('s3', 2027, 3)];
    const seen = rememberGenerated({}, 's4', 2027, 4);
    expect(withMissingSets(sets, seen).map((s) => s.id)).toEqual(['s5', 's4', 's3']);
    expect(withMissingSets([...sets, summary('s4', 2027, 4)], seen)).toHaveLength(3);
    expect(withMissingSets(sets, {})).toBe(sets);
    // 서버 목록이 꽉 찼고 더 옛 회차면 끼워 넣지 않는다(코덱스 r153)
    const full = Array.from({ length: 120 }, (_, i) => summary(`f${i}`, 2030, 120 - i));
    expect(withMissingSets(full, seen).map((s) => s.id)).toEqual(full.map((s) => s.id));
    // 미리보기를 읽은 뒤에도 남고, 열어 보기만 한 지난 회차는 채우지 않는다(코덱스 r152)
    expect(withMissingSets(sets, rememberPreview(seen, summary('s4', 2027, 4, 2)))[1]).toMatchObject({ id: 's4', revision: 2 });
    expect(withMissingSets(sets, rememberPreview({}, summary('s0', 2027, 1)))).toBe(sets);
  });
  it('뒤에 읽은 목록·미리보기의 판이 이긴다', () => {
    const seen = rememberGenerated({}, 's4', 2027, 4);
    const row = { ...summary('s4', 2027, 4), status: 'confirmed' as const };
    expect(withNewerPreviews([row], seen)[0]).toBe(row);
    expect(rememberPreview(seen, summary('s4', 2027, 4)).s4.revision).toBe(1);
    const known = rememberPreview({}, summary('s4', 2027, 4, 3));
    expect(rememberGenerated(known, 's4', 2027, 4)).toBe(known);
  });
});

describe('rememberConfirm', () => {
  const summary = {
    id: 's1', year: 2027, round: 1, status: 'draft' as const, revision: 2,
    confirmedBy: null, confirmedAt: null, autoConfirmed: false,
  };
  it('확정 응답의 판을 확정으로 기억해 목록의 초안 행을 덮는다', () => {
    const seen = rememberConfirm({}, summary, { already: false, revision: 3 });
    expect(seen.s1).toMatchObject({ status: 'confirmed', revision: 3 });
    expect(withNewerPreviews([summary], seen)[0]).toMatchObject({ status: 'confirmed', revision: 3 });
  });
  it('이미 확정됨 응답도 그 판으로 기억한다', () => {
    expect(rememberConfirm({}, summary, { already: true, revision: 2 }).s1).toMatchObject({ status: 'confirmed', revision: 2 });
  });
  it('판 번호를 못 읽거나 더 옛 판이면 그대로', () => {
    const seen = {};
    expect(rememberConfirm(seen, summary, null)).toBe(seen);
    expect(rememberConfirm(seen, summary, { revision: '3' })).toBe(seen);
    expect(rememberConfirm(seen, summary, { revision: 1 })).toBe(seen);
  });
});

describe('knownStateOf', () => {
  const summary = (id: string, revision: number, status: 'draft' | 'confirmed') => ({
    id, year: 2027, round: 1, status, revision, confirmedBy: null, confirmedAt: null, autoConfirmed: false,
  });
  it('목록 행이 있으면 그 행', () => {
    const sets = [summary('s1', 2, 'draft')];
    expect(knownStateOf(sets, { s1: summary('s1', 3, 'confirmed') }, 's1')).toBe(sets[0]);
  });
  it('목록에 행이 없으면 기억한 판 — 목록 없이 확정한 회차도 미리보기를 감춘다', () => {
    const seen = rememberConfirm(rememberPreview({}, summary('s1', 2, 'draft')), summary('s1', 2, 'draft'), { revision: 2 });
    const known = knownStateOf([], seen, 's1');
    expect(known).toMatchObject({ status: 'confirmed', revision: 2 });
    expect(previewBehindList(known, summary('s1', 2, 'draft'))).toBe(true);
  });
  it('고른 회차가 없거나 아무것도 모르면 undefined', () => {
    expect(knownStateOf([], {}, null)).toBeUndefined();
    expect(knownStateOf([], {}, 's9')).toBeUndefined();
  });
});

describe('rememberRedraw', () => {
  const summary = (id: string, revision: number, status: 'draft' | 'confirmed') => ({
    id, year: 2027, round: 1, status, revision, confirmedBy: null, confirmedAt: null, autoConfirmed: false,
  });
  it('바꿔 뽑기 응답의 새 판을 바로 기억해 옛 미리보기를 뒤처진 것으로 만든다', () => {
    const draft = summary('s1', 2, 'draft');
    const seen = rememberRedraw({}, draft, 3);
    expect(seen.s1).toMatchObject({ status: 'draft', revision: 3 });
    expect(previewBehindList(knownStateOf([], seen, 's1'), draft)).toBe(true);
  });

  it('판 번호가 정수가 아니거나 더 높지 않으면 그대로', () => {
    const seen = {};
    const draft = summary('s1', 2, 'draft');
    expect(rememberRedraw(seen, draft, 2)).toBe(seen);
    expect(rememberRedraw(seen, draft, '3')).toBe(seen);
    expect(rememberRedraw(seen, draft, null)).toBe(seen);
    expect(rememberRedraw(seen, draft, 2.5)).toBe(seen);
  });
});
