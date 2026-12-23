import { describe, expect, it } from 'vitest';
import { AUTO_INGEST_ACTION_CODES } from './rpc';
import { parseJobRow } from './job-row';
import { sampleJobRow } from './test-fixtures';
import {
  REVIEW_HTTP_STATUS, ROUTE_ERROR_CODES, assetsMessage, assetsStateOf, examLabel, reviewErrorMessage, reviewHttpStatus, stateLabel,
  noDraftMessage, toJobView,
} from './review-view';
import { ASSETS_MAX_ATTEMPTS, AUTO_INGEST_STATES } from './types';

describe('REVIEW_HTTP_STATUS', () => {
  it('RPC 거절 코드·라우트 코드가 모두 상태를 가진다', () => {
    for (const code of [...AUTO_INGEST_ACTION_CODES, ...ROUTE_ERROR_CODES]) {
      expect(REVIEW_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
    expect(reviewHttpStatus('similar_title')).toBe(409);
    expect(reviewHttpStatus('stale_rev')).toBe(409);
    expect(reviewHttpStatus('forbidden')).toBe(403);
    expect(reviewHttpStatus('missing_function')).toBe(503);
    expect(reviewHttpStatus('duplicate_work')).toBe(422);
    expect(reviewErrorMessage('duplicate_work')).toContain('같은 작품명이 둘');
    expect(reviewHttpStatus('split_work')).toBe(422);
    expect(reviewErrorMessage('split_work')).toContain('작품명 하나에 여러 작품을 넣을 수 없어요');
    expect(reviewHttpStatus('too_many_edits')).toBe(422);
    expect(reviewErrorMessage('too_many_edits')).toContain('먼저 [고친 것 저장]');
    expect(reviewHttpStatus('assets_publishing')).toBe(409);
    expect(reviewErrorMessage('assets_publishing')).toContain('같은 시험의 그림을 아직 올리는 중이에요');
    // 코덱스 26R — 사진 칸이 비거나 바뀌어 닫힌 작업은 410
    expect(reviewHttpStatus('photo_changed')).toBe(410);
    expect(reviewErrorMessage('photo_changed')).toContain('이 초안은 닫혔어요');
  });
});

describe('assetsStateOf · assetsMessage', () => {
  it('끝났으면 null, 남았으면 pending, 다섯 번 다 쓰고 임대도 끝났을 때만 stuck, 포기했으면 abandoned', () => {
    const NOW = Date.parse('2026-12-23T00:00:00Z');
    const base = { assetsAfter: null, assetsAbandonedAt: null };
    expect(assetsStateOf({ ...base, assetsPending: false, assetsAttempts: 9 }, NOW)).toBeNull();
    expect(assetsStateOf({ ...base, assetsPending: true, assetsAttempts: ASSETS_MAX_ATTEMPTS - 1 }, NOW)).toBe('pending');
    expect(assetsStateOf({ ...base, assetsPending: true, assetsAttempts: ASSETS_MAX_ATTEMPTS }, NOW)).toBe('stuck');
    // 다섯째 시도의 임대가 아직 살아 있으면 올리는 중(코덱스 5R)
    const live = { ...base, assetsPending: true, assetsAttempts: ASSETS_MAX_ATTEMPTS, assetsAfter: '2026-12-23T00:10:00Z' };
    expect(assetsStateOf(live, NOW)).toBe('pending');
    expect(assetsStateOf({ ...live, assetsAfter: '2026-12-22T23:50:00Z' }, NOW)).toBe('stuck');
    expect(assetsStateOf({ ...base, assetsPending: false, assetsAttempts: 5, assetsAbandonedAt: '2026-12-22T00:00:00Z' }, NOW))
      .toBe('abandoned');
    expect(assetsMessage('abandoned')).toContain('멈췄어요');
    expect(assetsMessage(null)).toBeNull();
    expect(assetsMessage('pending')).toContain('곧 채워져요');
    expect(assetsMessage('stuck')).toContain('원장님');
  });
});

describe('reviewErrorMessage', () => {
  it('아는 코드는 그 글, 모르는 코드는 일반 글', () => {
    expect(reviewErrorMessage('stale_rev')).toContain('다른 곳에서');
    expect(reviewErrorMessage('???')).toBe(reviewErrorMessage('failed'));
    expect(reviewErrorMessage(undefined)).toBe(reviewErrorMessage('failed'));
  });
});

describe('toJobView', () => {
  it('임대 토큰·묶음 결과를 싣지 않는다', () => {
    const job = parseJobRow(sampleJobRow({ batches: { names: { boxes: [] } } }));
    if (!job) throw new Error('견본이 틀렸다');
    const view = toJobView(job, job.ownerId);
    expect(view.mine).toBe(true);
    expect(JSON.stringify(view)).not.toContain('eeeeeeee');
    expect(Object.keys(view)).not.toContain('batches');
    expect(toJobView(job, 'other').mine).toBe(false);
    expect(view.assets).toBeNull();
    const pending = parseJobRow(sampleJobRow({ status: '완료', assets_pending: true, assets_attempts: 1 }));
    expect(pending && toJobView(pending, 'x').assets).toBe('pending');
  });
});

describe('examLabel · stateLabel', () => {
  it('비어 있는 칸은 건너뛴다', () => {
    expect(examLabel({ schoolName: '검증중학교', year: 2025, grade: '중2', semester: 1, examType: '중간', subject: null }))
      .toBe('2025 검증중학교 중2 1학기 중간');
    expect(examLabel({ schoolName: null, year: null, grade: null, semester: null, examType: null, subject: null }))
      .toBe('시험 정보 없음');
  });
  it('상태마다 글이 있다', () => {
    for (const s of AUTO_INGEST_STATES) expect(stateLabel(s)).not.toBe('');
  });
  it('초안이 없을 때는 상태마다 다른 안내(닫힌 작업에 "모양이 어긋남" 을 보이지 않는다)', () => {
    expect(noDraftMessage('확인대기')).toContain('모양이 어긋나');
    expect(noDraftMessage('진행중')).toContain('만드는 중');
    expect(noDraftMessage('취소')).toBe("이 작업은 '취소됨' 상태라 볼 초안이 없어요.");
    for (const s of AUTO_INGEST_STATES.filter((x) => x !== '확인대기')) expect(noDraftMessage(s)).not.toContain('모양이 어긋나');
  });
});
