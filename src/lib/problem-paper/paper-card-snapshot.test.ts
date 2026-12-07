import { describe, expect, it } from 'vitest';
import {
  PAPER_CARD_EXAM_UNVERIFIED_MESSAGE, PAPER_CARD_MISSING_MESSAGE, PAPER_CARD_STALE_MESSAGE, PAPER_PRINT_STALE_MESSAGE,
  printSnapshotStop, serverCard,
} from './paper-card-snapshot';
import type { PaperEditState } from './paper-edit';

const VIEWED = '2026-12-06T02:30:00.123456+00:00';
const URL = 'https://x.supabase.co/storage/v1/object/public/omr/c30.pdf';
const snap = (extra: Partial<PaperEditState>): PaperEditState => ({
  reason: null, inBook: false, pending: false, frozen: false, workbook: false, ...extra,
});

describe('printSnapshotStop(코덱스 64R)', () => {
  it('문제지가 없으면 판과 상관없이 멈춘다', () => {
    expect(printSnapshotStop(undefined, true, VIEWED)).toBe(PAPER_CARD_MISSING_MESSAGE);
  });
  it('판이 같으면(표기만 달라도) 멈추지 않는다', () => {
    expect(printSnapshotStop(snap({ cardRevision: '2026-12-06 02:30:00.123456+00' }), false, VIEWED)).toBeNull();
  });
  it('판이 마이크로초라도 다르면 멈춘다', () => {
    expect(printSnapshotStop(snap({ cardRevision: '2026-12-06T02:30:00.123457+00:00' }), false, VIEWED)).toBe(PAPER_PRINT_STALE_MESSAGE);
  });
  it('판을 못 받았거나(못 물음 · 옛 RPC) 화면 판을 모르면 막지 않는다', () => {
    expect(printSnapshotStop(snap({ cardRevision: null }), false, VIEWED)).toBeNull();
    expect(printSnapshotStop(snap({}), false, VIEWED)).toBeNull();
    expect(printSnapshotStop(snap({ cardRevision: VIEWED }), false, undefined)).toBeNull();
  });
});

describe('serverCard(코덱스 63R)', () => {
  it('옛 RPC(주소 키 없음)면 null', () => expect(serverCard(snap({}), VIEWED)).toBeNull());
  it('판이 없으면 받는 시험을 못 확인함', () => {
    expect(serverCard(snap({ cardFileUrl: URL, cardRevision: null }), VIEWED)).toEqual({ refusal: PAPER_CARD_EXAM_UNVERIFIED_MESSAGE });
  });
  it('판이 다르면 거절, 같으면 주소', () => {
    expect(serverCard(snap({ cardFileUrl: URL, cardRevision: '2026-12-06T02:30:01+00:00' }), VIEWED)).toEqual({ refusal: PAPER_CARD_STALE_MESSAGE });
    expect(serverCard(snap({ cardFileUrl: URL, cardRevision: VIEWED }), VIEWED)).toEqual({ url: URL });
  });
});
