import { describe, expect, it } from 'vitest';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import {
  editionItems, groupSourceLabel, miniMockPaperCreatedAt, parseMiniMockPreview, parseMiniMockSetRow, parseMiniMockSummary, previewPaper,
  type MiniMockGroup,
} from './preview';

const SET_ID = '11111111-1111-4111-8111-111111111111';

function item(number: number, slotTag: string): PaperItemSnapshot {
  return {
    number, question_type: '객관식', stem_html: slotTag, choices: ['1', '2', '3', '4', '5'], answer: '2', score: 2,
    explanation_html: '', area_path: [], work_title: '', render_mode: 'text', image_path: '', figure_paths: [],
    passage: null,
    source: { source_type: '모의고사', title: '', school_name: '', year: '2026', grade: '고1', exam_type: '6월 학평', publisher: '교육청' },
  } as PaperItemSnapshot;
}

const group = (slot: MiniMockGroup['slot'], numbers: number[]): MiniMockGroup =>
  ({ slot, fresh: true, rejectedCount: 0, unreadable: false, items: numbers.map((n) => item(n, slot)) });

const raw = {
  id: SET_ID, year: 2027, round: 3, status: 'draft', revision: 2,
  confirmedBy: null, confirmedAt: null, autoConfirmed: false,
  groups: [
    { slot: '화작', fresh: true, rejectedCount: 1, items: [item(4, '화작')] },
    { slot: '독서', fresh: false, rejectedCount: 0, items: [item(24, '독서')] },
  ],
  editions: { 중1: ['화작', '독서', '독서2'] },
  papers: [],
  token: '0123456789abcdef0123456789abcdef',
};

describe('미리보기 읽기', () => {
  it('모양이 맞으면 읽는다', () => {
    const p = parseMiniMockPreview(raw);
    expect(p?.revision).toBe(2);
    expect(p?.token).toBe('0123456789abcdef0123456789abcdef');
    // 확정한 회차는 지문이 없다
    expect(parseMiniMockPreview({ ...raw, token: null })?.token).toBeNull();
    expect(p?.groups.map((g) => [g.slot, g.fresh, g.rejectedCount])).toEqual([['화작', true, 1], ['독서', false, 0]]);
  });

  it('모르는 자리·상태·학년이 있으면 null', () => {
    expect(parseMiniMockPreview({ ...raw, groups: [{ slot: '언어', items: [] }] })).toBeNull();
    expect(parseMiniMockPreview({ ...raw, status: 'done' })).toBeNull();
    expect(parseMiniMockPreview({ ...raw, papers: [{ grade: '고1', paperId: 'a', subtypeId: 'b' }] })).toBeNull();
    expect(parseMiniMockPreview(null)).toBeNull();
  });

  it('그릴 수 없는 스냅샷(선지에 null 등)은 그 자리만 비우고 바꿔 뽑게 남긴다', () => {
    const bad = { ...item(5, '화작'), choices: ['가', null, '다', '라', '마'] };
    const p = parseMiniMockPreview({ ...raw, groups: [{ slot: '화작', fresh: true, rejectedCount: 2, items: [bad] }, raw.groups[1]] });
    expect(p?.groups[0]).toEqual({ slot: '화작', fresh: false, rejectedCount: 2, unreadable: true, items: [] });
    expect(p?.groups[1].unreadable).toBe(false);
    const badPassage = { ...item(6, '독서'), passage: { id: 'x', html: null } };
    expect(parseMiniMockPreview({ ...raw, groups: [{ slot: '독서', fresh: true, items: [badPassage] }] })?.groups[0].unreadable).toBe(true);
  });

  it('목록 행은 snake_case 칸을 읽는다', () => {
    expect(parseMiniMockSetRow({
      id: SET_ID, year: 2027, round: 1, status: 'confirmed', revision: 3,
      confirmed_by: null, confirmed_at: '2026-12-20T01:00:00Z', auto_confirmed: true,
    })).toMatchObject({ status: 'confirmed', autoConfirmed: true, confirmedAt: '2026-12-20T01:00:00Z' });
    expect(parseMiniMockSetRow({ id: SET_ID })).toBeNull();
  });
});

describe('학년판 문항', () => {
  const groups = [group('화작', [4, 5, 6]), group('문법', [11, 12]), group('독서', [24, 25, 26, 27]),
    group('문학', [31, 32, 33]), group('독서2', [16, 17, 18])];

  it('학년판 자리 차례대로 잇는다', () => {
    expect(editionItems(groups, '중3').map((i) => i.stem_html)).toEqual(
      ['화작', '화작', '화작', '문법', '문법', '독서', '독서', '독서', '독서', '문학', '문학', '문학']);
    expect(editionItems(groups, '중1').map((i) => i.number)).toEqual([4, 5, 6, 24, 25, 26, 27, 16, 17, 18]);
    expect(editionItems(groups, '중2')).toHaveLength(10);
  });

  it('출처 한 줄', () => {
    expect(groupSourceLabel(groups[2])).toBe('2026 6월 학평 24~27번');
    expect(groupSourceLabel(group('문법', [13]))).toBe('2026 6월 학평 13번');
    expect(groupSourceLabel(group('문법', []))).toBe('');
  });
});

describe('미리보기 문제지', () => {
  const summary = { id: SET_ID, year: 2027, round: 1, status: 'draft' as const, revision: 1,
    confirmedBy: null, confirmedAt: null, autoConfirmed: false };

  it('확정 때와 같은 설정·제목', () => {
    const paper = previewPaper(summary, '중2', [item(1, 'x')]);
    expect(paper.title).toBe('미니 모의고사 27-01회 · 중2');
    expect(paper.settings).toEqual({ columns: 2, showScore: false, showSource: false, omr: false });
    expect(paper.total_questions).toBe(1);
  });

  it('만든 날짜는 지금 시각을 그 학원연도 안으로 조인다 — UTC−12 ~ +14 어디서 읽어도 같은 해', () => {
    const at = (iso: string) => miniMockPaperCreatedAt(2027, new Date(iso)).toISOString();
    expect(at('2026-12-10T03:00:00Z')).toBe('2027-01-01T12:00:00.000Z');
    expect(at('2027-04-02T05:06:07Z')).toBe('2027-04-02T05:06:07.000Z');
    expect(at('2028-01-03T00:00:00Z')).toBe('2027-12-31T00:00:00.000Z');
    expect(previewPaper(summary, '중1', []).created_at.slice(0, 4)).toBe('2027');
    for (const t of [Date.UTC(2027, 0, 1, 12), Date.UTC(2027, 11, 31)]) {
      expect(new Date(t - 12 * 3600_000).getUTCFullYear()).toBe(2027);
      expect(new Date(t + 14 * 3600_000).getUTCFullYear()).toBe(2027);
    }
  });

  it('API 목록 한 줄(camelCase)을 다시 읽는다', () => {
    expect(parseMiniMockSummary({ ...summary, autoConfirmed: true })).toEqual({ ...summary, autoConfirmed: true });
    expect(parseMiniMockSummary({ id: SET_ID })).toBeNull();
    expect(parseMiniMockSummary(null)).toBeNull();
  });
});
