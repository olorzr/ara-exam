import { describe, expect, it, vi } from 'vitest';
import {
  OMR_CARD_REJECTED_HINT, PaperOmrCardRejectedError, isOmrCardRejection, onOmrCardListReload, requestOmrCardListReload,
} from './omr-card-refresh';
import { paperEditError } from './paper-edit';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('omr-card-refresh', () => {
  it('카드 거절을 가른다 — PostgREST 오류의 HINT 와 고치기 저장의 오류 클래스', () => {
    expect(isOmrCardRejection({ code: '23514', hint: 'omr_card', message: 'x' })).toBe(true);
    expect(isOmrCardRejection(new PaperOmrCardRejectedError('x'))).toBe(true);
    expect(isOmrCardRejection({ code: '23514', hint: null, message: '문항은 1~200개여야 합니다' })).toBe(false);
    expect(isOmrCardRejection(new Error('x'))).toBe(false);
    expect(isOmrCardRejection(null)).toBe(false);
  });

  it('고치기 오류 변환이 카드 거절을 클래스로 옮긴다', () => {
    const e = paperEditError({ code: '23514', hint: 'omr_card', message: '고른 OMR 카드(객관식 30)를 쓸 수 없어요' });
    expect(e).toBeInstanceOf(PaperOmrCardRejectedError);
    expect(e.message).toBe('고른 OMR 카드(객관식 30)를 쓸 수 없어요');
  });

  it('신호는 듣는 동안만 닿는다', () => {
    const listener = vi.fn();
    const stop = onOmrCardListReload(listener);
    requestOmrCardListReload();
    stop();
    requestOmrCardListReload();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('HINT 는 sql/122 카드 트리거와 같은 글자다', () => {
    const sql = readFileSync(join(process.cwd(), 'sql/122_problem_paper_omr_card.sql'), 'utf8');
    expect(sql).toContain(`USING ERRCODE = 'check_violation', HINT = '${OMR_CARD_REJECTED_HINT}'`);
  });
});
