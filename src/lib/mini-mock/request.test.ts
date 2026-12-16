import { describe, expect, it } from 'vitest';
import { miniMockFailureOf } from './errors';
import { suggestNextRound } from './next-round';
import { isMiniMockActionData, parseMiniMockAction, parseMiniMockGenerated } from './request';

const SET_ID = '11111111-1111-4111-8111-111111111111';

describe('라우트 본문', () => {
  it('뽑기 — 연도 2027~2099 · 회차 1~60', () => {
    expect(parseMiniMockAction({ action: 'generate', year: 2027, round: 1 })).toEqual({ action: 'generate', year: 2027, round: 1 });
    expect(parseMiniMockAction({ action: 'generate', year: 2026, round: 1 })).toBeNull();
    expect(parseMiniMockAction({ action: 'generate', year: 2027, round: 61 })).toBeNull();
    expect(parseMiniMockAction({ action: 'generate', year: '2027', round: 1 })).toBeNull();
  });

  it('바꿔 뽑기 — 자리 하나 또는 전체(null)', () => {
    expect(parseMiniMockAction({ action: 'redraw', setId: SET_ID, slot: '독서2', revision: 3 }))
      .toEqual({ action: 'redraw', setId: SET_ID, slot: '독서2', revision: 3, token: null });
    expect(parseMiniMockAction({ action: 'redraw', setId: SET_ID, slot: null, revision: 3 })?.action).toBe('redraw');
    expect(parseMiniMockAction({ action: 'redraw', setId: SET_ID, revision: 3 })).toBeNull();
    // INT 를 넘는 판 번호는 RPC 가 500 으로 깨진다(코덱스 25R)
    expect(parseMiniMockAction({ action: 'redraw', setId: SET_ID, slot: null, revision: 2147483647 })?.action).toBe('redraw');
    expect(parseMiniMockAction({ action: 'redraw', setId: SET_ID, slot: null, revision: 2147483648 })).toBeNull();
    expect(parseMiniMockAction({ action: 'redraw', setId: SET_ID, slot: '언어', revision: 3 })).toBeNull();
    // 보던 미리보기 지문(코덱스 r41) — 모양이 맞으면 싣고, 틀리면 거절
    const tok = 'abcdef0123456789abcdef0123456789';
    expect(parseMiniMockAction({ action: 'redraw', setId: SET_ID, slot: null, revision: 3, token: tok }))
      .toEqual({ action: 'redraw', setId: SET_ID, slot: null, revision: 3, token: tok });
    expect(parseMiniMockAction({ action: 'redraw', setId: SET_ID, slot: null, revision: 3, token: 'xyz' })).toBeNull();
    expect(parseMiniMockAction({ action: 'redraw', setId: SET_ID, slot: null, revision: 3, token: 7 })).toBeNull();
  });

  it('확인 — 판 번호가 있어야 한다', () => {
    const token = '0123456789abcdef0123456789abcdef';
    expect(parseMiniMockAction({ action: 'confirm', setId: SET_ID, revision: 1, token }))
      .toEqual({ action: 'confirm', setId: SET_ID, revision: 1, token });
    // 확인한 화면의 지문 없이 확정하지 않는다
    expect(parseMiniMockAction({ action: 'confirm', setId: SET_ID, revision: 1 })).toBeNull();
    expect(parseMiniMockAction({ action: 'confirm', setId: SET_ID, revision: 1, token: 'XYZ' })).toBeNull();
    expect(parseMiniMockAction({ action: 'confirm', setId: SET_ID })).toBeNull();
    expect(parseMiniMockAction({ action: 'confirm', setId: 'x', revision: 1 })).toBeNull();
    expect(parseMiniMockAction({ action: 'delete', setId: SET_ID, revision: 1 })).toBeNull();
  });
});

describe('RPC 거절 읽기', () => {
  it('HINT 로 사유·상태를 고른다', () => {
    expect(miniMockFailureOf({ hint: 'conflict' })).toMatchObject({ reason: 'conflict', status: 409 });
    expect(miniMockFailureOf({ hint: 'not_found' }).status).toBe(404);
    expect(miniMockFailureOf({ hint: 'stale', details: '독서, 문학' }).message).toContain('(독서, 문학)');
  });

  it('모르는 오류는 failed(500)', () => {
    expect(miniMockFailureOf({ message: 'boom' })).toMatchObject({ reason: 'failed', status: 500 });
    expect(miniMockFailureOf({ hint: 'mini_mock' }).reason).toBe('failed');
  });
});

describe('다음 회차 처음 값', () => {
  it('아직 없으면 학원연도 첫 회 — 1월 1일이 든 주부터 다음 해', () => {
    expect(suggestNextRound([], '2026-12-30')).toEqual({ year: 2027, round: 1 });
    expect(suggestNextRound([], '2026-11-20')).toEqual({ year: 2027, round: 1 });
    expect(suggestNextRound([], '2028-03-08')).toEqual({ year: 2028, round: 1 });
    expect(suggestNextRound([], '2027-12-01')).toEqual({ year: 2027, round: 1 });
  });

  it('가장 최근 학원연도의 다음 회차', () => {
    expect(suggestNextRound([{ year: 2027, round: 1 }, { year: 2027, round: 4 }], '2027-02-10'))
      .toEqual({ year: 2027, round: 5 });
    // 2028-01-01 은 토요일 → 2027-12-29(수)부터 2028 학원연도
    expect(suggestNextRound([{ year: 2027, round: 40 }], '2027-12-29')).toEqual({ year: 2028, round: 1 });
    expect(suggestNextRound([{ year: 2027, round: 40 }], '2027-12-28')).toEqual({ year: 2027, round: 41 });
  });
});

describe('parseMiniMockGenerated', () => {
  it('id 와 새로 뽑았는지를 읽는다', () => {
    const id = 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE';
    expect(parseMiniMockGenerated({ id, created: true })).toEqual({ id: id.toLowerCase(), created: true });
    expect(parseMiniMockGenerated({ id, created: false })).toEqual({ id: id.toLowerCase(), created: false });
  });
  it('예전 판(UUID 글자)·모양이 틀린 값은 null', () => {
    expect(parseMiniMockGenerated('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')).toBeNull();
    expect(parseMiniMockGenerated({ id: 'x', created: true })).toBeNull();
    expect(parseMiniMockGenerated({ id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', created: 'true' })).toBeNull();
    expect(parseMiniMockGenerated(null)).toBeNull();
  });
});

describe('성공 응답의 data 모양(코덱스 r98)', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  it('동작마다 맞는 모양만 성공이다', () => {
    const generate = { action: 'generate', year: 2027, round: 1 } as const;
    expect(isMiniMockActionData(generate, { id, created: false })).toBe(true);
    expect(isMiniMockActionData(generate, null)).toBe(false);
    const redraw = { action: 'redraw', setId: id, slot: null, revision: 2, token: null } as const;
    expect([3, 2, '3', null].map((data) => isMiniMockActionData(redraw, data))).toEqual([true, false, false, false]);
    expect(isMiniMockActionData({ ...redraw, revision: 2 ** 31 - 1 }, 2 ** 31)).toBe(false);
    const confirm = { action: 'confirm', setId: id, revision: 2, token: 't' } as const;
    expect(isMiniMockActionData(confirm, { already: false, revision: 3 })).toBe(true);
    expect(isMiniMockActionData(confirm, { already: true, revision: 5 })).toBe(true);
    expect(isMiniMockActionData(confirm, { already: true, revision: 2 })).toBe(true);
    for (const bad of [
      null, { already: true }, { revision: 3 }, { already: false, revision: 2 }, { already: false, revision: 100 },
      { already: true, revision: 1 }, { already: true, revision: 2 ** 31 },
    ]) {
      expect(isMiniMockActionData(confirm, bad)).toBe(false);
    }
  });
});
