import { beforeEach, describe, expect, it, vi } from 'vitest';

let row: unknown = null;
let failure: unknown = null;
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    schema: () => ({
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: failure }) }) }) }),
    }),
  },
}));

const { checkOmrCardCapacity } = await import('./omr-card-server');

/** 네 모서리 — 중심이 tl→tr→br→bl 볼록 사각형(코덱스 6R) */
const MARKERS = [
  { id: 'tl', x: 6, y: 8, size: 2.5 }, { id: 'tr', x: 288, y: 8, size: 2.5 },
  { id: 'br', x: 288, y: 198, size: 2.5 }, { id: 'bl', x: 6, y: 198, size: 2.5 },
];
const LAYOUT = (questions: number, student: Record<string, unknown> | null = {}) => ({
  page_size: { width: 297, height: 210 },
  alignment_markers: MARKERS,
  ...(student ? {
    student_number_grid: {
      digits: 4, options: 10, bubble_radius: 1, first_bubble: { x: 19.6, y: 114.5 }, col_step: 7.2, row_step: 8.8, ...student,
    },
  } : {}),
  answer_grid: {
    questions, options: 5, bubble_radius: 1,
    groups: [{ from: 1, to: questions, first_bubble: { x: 105, y: 27 }, col_step: 6.6, row_step: 2.5 }],
  },
});
const TEMPLATE = (layout: unknown) => ({
  id: 'c60', code: null, name: '객관식 60', sort_order: 1, layout, layout_version: 1, generated_spec: null, file_url: null,
});
const CARD = { id: 'c60', name: '객관식 60', perSheet: 60 };

beforeEach(() => {
  row = null;
  failure = null;
});

describe('checkOmrCardCapacity — 성적 등록 직전 칸 수 대조', () => {
  it('칸 수가 같으면 통과', async () => {
    row = TEMPLATE(LAYOUT(60));
    expect(await checkOmrCardCapacity(CARD)).toEqual({ status: 'ok' });
  });

  it('같은 id 의 칸 수가 바뀌었으면 어긋남(코덱스 3R)', async () => {
    row = TEMPLATE(LAYOUT(61));
    expect(await checkOmrCardCapacity(CARD)).toEqual({ status: 'changed', current: 61 });
  });

  it('스캔에 못 쓰게 된 양식은 칸 수 어긋남이 아니라 unusable — 보내기 전에 멈춘다(코덱스 4·5R)', async () => {
    row = TEMPLATE(LAYOUT(60, null));
    expect(await checkOmrCardCapacity(CARD)).toEqual({ status: 'unusable' });
    row = TEMPLATE(LAYOUT(60, { first_bubble: { x: 19.6, y: 0.5 } }));
    expect(await checkOmrCardCapacity(CARD)).toEqual({ status: 'unusable' });
    row = { ...TEMPLATE(LAYOUT(60)), layout_version: 0 };
    expect(await checkOmrCardCapacity(CARD)).toEqual({ status: 'unusable' });
  });

  it('없거나 못 읽으면 막지 않는다', async () => {
    expect(await checkOmrCardCapacity(CARD)).toEqual({ status: 'ok' });
    failure = { message: 'boom' };
    expect(await checkOmrCardCapacity(CARD)).toEqual({ status: 'ok' });
  });
});
