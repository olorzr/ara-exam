import { describe, expect, it } from 'vitest';
import {
  adviseOmrCard, describeOmrAdvice, normalizeOmrCard, omrCardSheets, toOmrCardOptions, toPaperOmrCard,
  type OmrTemplateRow,
} from './omr-card-advice';

/** 네 모서리 — 중심이 tl→tr→br→bl 볼록 사각형(코덱스 6R) */
const MARKERS = [
  { id: 'tl', x: 6, y: 8, size: 2.5 }, { id: 'tr', x: 288, y: 8, size: 2.5 },
  { id: 'br', x: 288, y: 198, size: 2.5 }, { id: 'bl', x: 6, y: 198, size: 2.5 },
];
const GROUP = (from: number, to: number, x = 105) => ({ from, to, first_bubble: { x, y: 27 }, col_step: 6.6, row_step: 6 });
/** 실제 카드처럼 25문항씩 옆으로 — 모든 칸이 쪽 안에 있어야 쓸 수 있다(코덱스 5R) */
const GROUPS = (questions: number) => Array.from({ length: Math.ceil(questions / 25) }, (_, k) =>
  GROUP(k * 25 + 1, Math.min(questions, (k + 1) * 25), 105 + k * 45));
const LAYOUT = (questions: number, extra: Record<string, unknown> = {}) => ({
  page_size: { width: 297, height: 210 },
  alignment_markers: MARKERS,
  student_number_grid: { digits: 4, options: 10, bubble_radius: 1, first_bubble: { x: 19.6, y: 114.5 }, col_step: 7.2, row_step: 8.8 },
  answer_grid: { questions, options: 5, bubble_radius: 1, groups: GROUPS(questions) },
  ...extra,
});
const SPEC = (mc: number, over: Record<string, unknown> = {}) => ({
  kind: 'omr-card', mc, subjective: 0, studentNumber: true, options: 5, ...over,
});
let seq = 0;
function row(name: string, questions: number, over: Partial<OmrTemplateRow> = {}): OmrTemplateRow {
  seq += 1;
  const hex = seq.toString(16).padStart(12, '0');
  return {
    id: `00000000-0000-4000-8000-${hex}`,
    code: null,
    name,
    sort_order: seq,
    layout: LAYOUT(questions),
    layout_version: 1,
    generated_spec: SPEC(questions),
    file_url: 'https://example.test/card.pdf',
    ...over,
  };
}

/** 운영 양식 목록(2026-12-05)의 모양 */
const ACADEMY = [20, 30, 40, 45, 50, 60, 70, 80, 90, 100].map((n) => row(`객관식 ${n}`, n));
const ROWS: OmrTemplateRow[] = [
  ...ACADEMY,
  row('객관식 30 + 주관식 10', 30, { generated_spec: SPEC(30, { subjective: 10 }) }),
  row('객관식 45 (신입생 테스트용)', 45, {
    generated_spec: SPEC(45, { studentNumber: false }),
    layout: (() => { const l = LAYOUT(45) as Record<string, unknown>; delete l.student_number_grid; return l; })(),
  }),
  row('객관식 45 (옛 양식 · 중등 레벨테스트)', 45, { generated_spec: null, layout_version: 2 }),
  row('객관식 90 (A)', 90, { code: 'MC90A', generated_spec: null, layout_version: 2 }),
];

describe('toOmrCardOptions', () => {
  const options = toOmrCardOptions(ROWS);

  it('학원 카드 10종 + 90A 만 남기고, 90A 는 직접 고르기 전용이다', () => {
    expect(options.map((o) => o.name)).toEqual([...ACADEMY.map((r) => r.name), '객관식 90 (A)']);
    expect(options.filter((o) => o.advisable)).toHaveLength(10);
    expect(options.at(-1)).toMatchObject({ advisable: false, perSheet: 90 });
  });

  it('칸 수는 인식 좌표의 문항 수다', () => {
    expect(options.find((o) => o.name === '객관식 45')?.perSheet).toBe(45);
  });

  it('스캔에 못 쓰는 양식은 뺀다 — 표식 셋 · 보기 넷 · 좌표 판 0 · 출결번호 칸 없음', () => {
    const broken = [
      row('표식 셋', 30, { layout: LAYOUT(30, { alignment_markers: MARKERS.slice(0, 3) }) }),
      row('빈 표식', 30, { layout: LAYOUT(30, { alignment_markers: [{}, {}, {}, {}] }) }),
      row('보기 넷', 30, { layout: LAYOUT(30, { answer_grid: { questions: 30, options: 4, bubble_radius: 1, groups: [GROUP(1, 30)] } }) }),
      row('판 0', 30, { layout_version: 0 }),
      row('번호 칸 없음', 30, { layout: { ...LAYOUT(30), student_number_grid: null } }),
    ];
    expect(toOmrCardOptions(broken)).toEqual([]);
  });

  it('생성 정보가 다섯 지선다여도 인식 좌표가 여섯 칸으로 보정됐으면 후보가 아니다(코덱스 3R)', () => {
    const six = row('객관식 30', 30, {
      layout: LAYOUT(30, { answer_grid: { questions: 30, options: 6, bubble_radius: 1, groups: [GROUP(1, 30)] } }),
    });
    expect(toOmrCardOptions([six])).toEqual([]);
  });

  it('인쇄된 칸 수(mc)와 인식 좌표의 칸 수가 다르면 후보가 아니다 — 종이에 없는 칸을 스캐너가 찾는다(코덱스 7R)', () => {
    expect(toOmrCardOptions([row('객관식 60', 61, { generated_spec: SPEC(60) })])).toEqual([]);
    expect(toOmrCardOptions([row('객관식 60', 60)]).map((o) => o.perSheet)).toEqual([60]);
  });

  it('출결번호 보기가 열 칸이 아니면(숫자 9 를 못 읽는다) 뺀다(코덱스 3R)', () => {
    const nine = row('객관식 30', 30, {
      layout: { ...LAYOUT(30), student_number_grid: { ...LAYOUT(30).student_number_grid, options: 9 } },
    });
    expect(toOmrCardOptions([nine])).toEqual([]);
  });

  it('90A 는 생성 정보가 추천 조건에 맞아도 추천하지 않는다 — 코드가 먼저다(코덱스 1R)', () => {
    const legacy = row('객관식 90 (A)', 90, { code: 'MC90A', generated_spec: SPEC(90) });
    const [only] = toOmrCardOptions([legacy]);
    expect(only).toMatchObject({ advisable: false });
    expect(adviseOmrCard([only], 80)).toBeNull();
  });

  it('관리자센터 차례(sort_order)를 따른다', () => {
    const reversed = toOmrCardOptions([...ROWS].reverse());
    expect(reversed.map((o) => o.name)).toEqual(options.map((o) => o.name));
  });
});

describe('adviseOmrCard', () => {
  const options = toOmrCardOptions(ROWS);
  const cases: [number, string, number][] = [
    [1, '객관식 20', 1], [20, '객관식 20', 1], [21, '객관식 30', 1], [28, '객관식 30', 1],
    [45, '객관식 45', 1], [46, '객관식 50', 1], [90, '객관식 90', 1], [91, '객관식 100', 1],
    [100, '객관식 100', 1], [101, '객관식 60', 2], [120, '객관식 60', 2], [200, '객관식 100', 2],
  ];
  it.each(cases)('객관식 마지막 %i번 → %s %i장', (last, name, sheets) => {
    const advice = adviseOmrCard(options, last);
    expect(advice?.card.name).toBe(name);
    expect(advice?.sheets).toBe(sheets);
  });

  it('90A 는 추천하지 않는다(같은 칸 수의 학원 카드가 있어도, 없어도)', () => {
    const only90A = options.filter((o) => !o.advisable);
    expect(adviseOmrCard(only90A, 30)).toBeNull();
  });

  it('객관식이 없거나 목록이 비면 null', () => {
    expect(adviseOmrCard(options, 0)).toBeNull();
    expect(adviseOmrCard([], 30)).toBeNull();
  });

  it('근거 문구', () => {
    expect(describeOmrAdvice(adviseOmrCard(options, 28)!, 28)).toBe("객관식이 28번까지라 '객관식 30' 한 장이면 돼요");
    expect(describeOmrAdvice(adviseOmrCard(options, 120)!, 120)).toBe("객관식이 120번까지라 '객관식 60' 2장이 필요해요");
  });
});

describe('normalizeOmrCard (sql/122 거울)', () => {
  const ok = { id: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', name: '  객관식 30 ', perSheet: 30, x: 1 };

  it('id 는 소문자, 이름은 띄어쓰기만 걷고, 군더더기 키는 버린다', () => {
    expect(normalizeOmrCard(ok)).toEqual({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: '객관식 30', perSheet: 30 });
  });

  it.each([
    ['uuid 아님', { ...ok, id: 'MC90A' }],
    ['빈 이름', { ...ok, name: '   ' }],
    ['61자', { ...ok, name: '가'.repeat(61) }],
    ['칸 0', { ...ok, perSheet: 0 }],
    ['칸 201', { ...ok, perSheet: 201 }],
    ['소수', { ...ok, perSheet: 30.5 }],
    ['글자 칸', { ...ok, perSheet: '30' }],
    ['객체 아님', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
    ['배열', [ok]],
  ])('%s → null', (_label, raw) => {
    expect(normalizeOmrCard(raw)).toBeNull();
  });

  it('60자는 받는다 · 탭은 걷지 않는다(SQL btrim 과 같다)', () => {
    expect(normalizeOmrCard({ ...ok, name: '가'.repeat(60) })?.name).toHaveLength(60);
    expect(normalizeOmrCard({ ...ok, name: '\t객관식' })?.name).toBe('\t객관식');
  });
});

describe('작은 도우미', () => {
  it('장 수', () => {
    expect(omrCardSheets(30, 35)).toBe(2);
    expect(omrCardSheets(30, 0)).toBe(0);
  });
  it('스냅샷은 세 칸만', () => {
    expect(toPaperOmrCard({ id: 'a', name: 'b', perSheet: 3, advisable: true } as never)).toEqual({ id: 'a', name: 'b', perSheet: 3 });
  });
});
