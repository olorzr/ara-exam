import { describe, expect, it } from 'vitest';
import { parseJobRow, parseReadyCard, parseSuspects, parseSweepCounts, parseTransition } from './job-row';
import { sampleDraft, sampleJobRow } from './test-fixtures';

describe('parseJobRow', () => {
  it('snake_case 행을 낙타 표기로 읽는다', () => {
    const job = parseJobRow(sampleJobRow({ draft: sampleDraft(), draft_rev: 2, batches: { b1: { x: 1 } } }));
    expect(job).toMatchObject({ schoolName: '검증중학교', year: 2025, semester: 1, status: '진행중', draftRev: 2, draftInvalid: false });
    expect(job?.draft?.problems).toHaveLength(1);
    expect(job?.batches).toEqual({ b1: { x: 1 } });
  });

  it('초안이 틀렸으면 draft null + draftInvalid', () => {
    const job = parseJobRow(sampleJobRow({ draft: { version: 9 } }));
    expect(job).toMatchObject({ draft: null, draftInvalid: true });
  });

  it('출처가 작업 정체와 다르면 틀린 초안이다', () => {
    const draft = sampleDraft();
    draft.source.grade = '중3';
    expect(parseJobRow(sampleJobRow({ draft }))?.draftInvalid).toBe(true);
  });

  it('건너뜀 행은 정체 칸이 비어도 읽힌다', () => {
    const job = parseJobRow(sampleJobRow({ status: '건너뜀', skip_reason: 'no_year', year: null, school_name: null }));
    expect(job).toMatchObject({ status: '건너뜀', skipReason: 'no_year' });
    expect(job?.year).toBeUndefined();
  });

  it('id·주인·상태가 틀리면 null, 모르는 사유는 null 로', () => {
    expect(parseJobRow(sampleJobRow({ status: 'done' }))).toBeNull();
    expect(parseJobRow(sampleJobRow({ owner_id: 1 }))).toBeNull();
    expect(parseJobRow('x')).toBeNull();
    expect(parseJobRow(sampleJobRow({ skip_reason: 'weird' }))?.skipReason).toBeNull();
  });

  it('취소의 까닭은 photo_changed·analysis_gone 만 읽고 그 밖·없음은 null(코덱스 27R·29R)', () => {
    expect(parseJobRow(sampleJobRow({ status: '취소', cancel_reason: 'photo_changed' }))?.cancelReason).toBe('photo_changed');
    expect(parseJobRow(sampleJobRow({ status: '취소', cancel_reason: 'analysis_gone' }))?.cancelReason).toBe('analysis_gone');
    expect(parseJobRow(sampleJobRow({ status: '취소', cancel_reason: 'other' }))?.cancelReason).toBeNull();
    expect(parseJobRow(sampleJobRow())?.cancelReason).toBeNull();
  });

  it('경고는 모양이 맞는 것만 남긴다', () => {
    const job = parseJobRow(sampleJobRow({ warnings: [{ code: 'a', level: 'warn', message: 'm' }, { code: 'B!' }] }));
    expect(job?.warnings).toEqual([{ code: 'a', level: 'warn', message: 'm' }]);
  });
});

describe('parseReadyCard', () => {
  const card = { status: '확인대기', owner_id: 'o', school_name: '검증중학교', year: 2025, grade: '중2', semester: 1,
    exam_type: '중간', problems: 2, passages: 1, warnings: 0 };

  it('관리자센터 카드 모양으로 읽는다', () => {
    expect(parseReadyCard(card)).toMatchObject({ ownerId: 'o', schoolName: '검증중학교', problems: 2 });
  });

  it('범위 밖이면 null', () => {
    expect(parseReadyCard({ ...card, problems: 1001 })).toBeNull();
    expect(parseReadyCard({ ...card, semester: 3 })).toBeNull();
    expect(parseReadyCard({ ...card, status: '??' })).toBeNull();
  });
});

describe('작은 응답들', () => {
  it('parseTransition', () => {
    expect(parseTransition({ ok: true, status: '건너뜀', reason: 'already_in_bank' })).toEqual({ status: '건너뜀', reason: 'already_in_bank' });
    expect(parseTransition({ status: '대기', reason: null })).toEqual({ status: '대기', reason: null });
    expect(parseTransition({ status: '대기', reason: 'weird' })).toBeNull();
  });

  it('parseSweepCounts', () => {
    expect(parseSweepCounts({ canceled: 1, expired: 0, retried: 2, failed: 0 })).toEqual({ canceled: 1, expired: 0, retried: 2, failed: 0 });
    expect(parseSweepCounts({ canceled: 1 })).toBeNull();
  });

  it('parseSuspects 는 못 읽으면 빈 목록', () => {
    expect(parseSuspects('[{"title":"a","similar":"b","author":"","reason":"r"}]')).toHaveLength(1);
    expect(parseSuspects('not json')).toEqual([]);
    expect(parseSuspects('{"title":"a"}')).toEqual([]);
    expect(parseSuspects(null)).toEqual([]);
  });
});
