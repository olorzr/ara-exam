/**
 * 테스트용 견본 — 모양이 맞는 초안·작업 행(sql/145 검증 DO 의 견본과 같다).
 */
import type { AutoIngestDraft, JobIdentity } from './types';

/** 견본 시험 정체 */
export const SAMPLE_IDENTITY: JobIdentity = { schoolName: '검증중학교', year: 2025, grade: '중2', semester: 1, examType: '중간' };

/** 모양이 맞는 초안(부를 때마다 새 객체) */
export function sampleDraft(): AutoIngestDraft {
  return {
    version: 1,
    source: { school: '검증중학교', year: 2025, grade: '중2', semester: 1, examType: '중간', subject: null, textbook: null,
      sourceId: '00000000-0000-4000-8000-000000000001' },
    pages: [{ n: 1, width: 1000, height: 1400 }],
    passages: [{ id: '00000000-0000-4000-8000-000000000002', key: 'p1', order: 0, label: '(가)', html: '<p>지문</p>', pageNo: 1,
      areaPath: ['문학'], works: [{ label: '', title: '동백꽃', author: '김유정' }], figures: [] }],
    problems: [{ id: '00000000-0000-4000-8000-000000000003', number: 1, passageKey: 'p1', type: '객관식', html: '<p>물음</p>',
      choices: ['가', '나', '다', '라', '마'], answer: '3', answerSource: '맞은 문항의 고른 번호', points: 4.5,
      areaPath: ['문학'], pageNo: 1, figures: [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }], workTitles: ['동백꽃'] }],
    warnings: [{ code: 'check_answer', level: 'warn', message: '정답 확인', target: { kind: 'problem', label: '1번' } }],
  };
}

/** 견본 작업 id·주인(sampleJobRow 와 같다 — 가짜 올리기 행이 이 작업에 묶인다) */
export const SAMPLE_JOB_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const SAMPLE_OWNER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

/** 견본 작업 행(DB snake_case) */
export function sampleJobRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: SAMPLE_JOB_ID, analysis_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    upload_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', owner_id: SAMPLE_OWNER_ID,
    school_name: '검증중학교', year: 2025, grade: '중2', semester: 1, exam_type: '중간', subject: null, source_id: null,
    status: '진행중', skip_reason: null, cancel_reason: null, lease_until: '2026-12-23T01:00:00+00:00', lease_token: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    retry_after: null, attempts: 0, batches: {}, draft: null, draft_rev: 0, warnings: [], notified_at: null,
    confirmed_by: null, confirmed_at: null, assets_pending: false, assets_attempts: 0, assets_after: null, assets_token: null, assets_abandoned_at: null, expires_at: null,
    created_at: '2026-12-23T00:00:00+00:00', updated_at: '2026-12-23T00:00:00+00:00', ...over,
  };
}
