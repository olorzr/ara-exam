import { describe, expect, it } from 'vitest';
import { omrLayoutUsable } from './omr-layout-usable';

/** mig639 검증 블록의 좌표와 같은 모양(학원 카드 '객관식 20') */
const OK = {
  page_size: { width: 297, height: 210 },
  alignment_markers: [
    { id: 'tl', x: 6.75, y: 8.75, size: 2.5 }, { id: 'tr', x: 287.75, y: 8.75, size: 2.5 },
    { id: 'br', x: 287.6, y: 198.6, size: 2.8 }, { id: 'bl', x: 6.6, y: 198.6, size: 2.8 },
  ],
  student_number_grid: { digits: 4, options: 10, bubble_radius: 1, first_bubble: { x: 19.6, y: 114.5 }, col_step: 7.2, row_step: 8.8 },
  answer_grid: {
    questions: 20, options: 5, bubble_radius: 1,
    groups: [{ from: 1, to: 20, first_bubble: { x: 105, y: 27.13 }, col_step: 6.6, row_step: 8.75 }],
  },
};

/** 중심 tl(8,10) tr(289,10) br(150,22) bl(blX + 1.25, 22) — bl 141 이면 아래 두 모서리 외적 108(볼록이지만 칸 격자를 안 감싼다), 142 면 96 */
function thinQuad(blX: number): unknown {
  return patch(['alignment_markers'], [
    { id: 'tl', x: 6.75, y: 8.75, size: 2.5 }, { id: 'tr', x: 287.75, y: 8.75, size: 2.5 },
    { id: 'br', x: 148.75, y: 20.75, size: 2.5 }, { id: 'bl', x: blX, y: 20.75, size: 2.5 },
  ]);
}

/** 한 문항짜리 한 줄 묶음 — 줄 간격은 위치에 안 쓰인다 */
function singleRow(rowStep: number): unknown {
  const copy = patch(['answer_grid', 'questions'], 1) as { answer_grid: { groups: Record<string, unknown>[] } };
  Object.assign(copy.answer_grid.groups[0], { to: 1, row_step: rowStep });
  return copy;
}

/** 한 칸을 바꾼 사본 */
function patch(path: string[], value: unknown): unknown {
  const copy = structuredClone(OK) as Record<string, unknown>;
  let node = copy as Record<string, unknown>;
  for (const key of path.slice(0, -1)) node = node[key] as Record<string, unknown>;
  const last = path.at(-1) as string;
  if (value === undefined) delete node[last];
  else node[last] = value;
  return copy;
}

describe('omrLayoutUsable — mig639 problem_paper_omr_layout_usable 거울', () => {
  it('학원 카드 좌표는 쓸 수 있다 · digit_x 가 자리 수만큼 있어도 된다', () => {
    expect(omrLayoutUsable(OK)).toBe(true);
    expect(omrLayoutUsable(patch(['student_number_grid', 'digit_x'], [19.6, 26.8, 34, 41.2]))).toBe(true);
    expect(omrLayoutUsable(patch(['student_number_grid', 'digit_x'], null))).toBe(true);
    // 상한 그대로는 된다 — 표식도 쪽 넓이에 맞게 키운다(코덱스 20R, 2.5mm 표식은 500 × 500 스캔에서 못 찾는다.
    // 21R — 하한 √(250000 × 0.0001) = 5)
    const big = patch(['page_size'], { width: 500, height: 500 }) as { alignment_markers: { size: number }[] };
    big.alignment_markers.forEach((m) => { m.size = 5; });
    expect(omrLayoutUsable(big)).toBe(true);
    expect(omrLayoutUsable(patch(['answer_grid', 'bubble_radius'], 0.5))).toBe(true);      // 반지름 하한 그대로는 된다
    // 코덱스 19R 경계 바로 안쪽 — 인쇄 칸 10mm · 운영 크기 · null, 한 줄 묶음
    expect(omrLayoutUsable(patch(['answer_grid', 'bubble_size'], { w: 10, h: 10 }))).toBe(true);
    expect(omrLayoutUsable(patch(['answer_grid', 'bubble_size'], { w: 2.6, h: 4.2 }))).toBe(true);
    expect(omrLayoutUsable(patch(['answer_grid', 'bubble_size'], null))).toBe(true);
    expect(omrLayoutUsable(singleRow(8.75))).toBe(true);
    // 코덱스 21R — A4 표식 하한 √(62370 × 0.0001) ≈ 2.49740 바로 위(2.4974² = 6.23700676) · 상한 √(62370 × 0.004) ≈ 15.795 바로 밑
    expect(omrLayoutUsable(patch(['alignment_markers', '0', 'size'], 2.4974))).toBe(true);
    expect(omrLayoutUsable(patch(['alignment_markers', '0'], { id: 'tl', x: 8, y: 8, size: 15.7 }))).toBe(true);
    // 코덱스 21R — 칸이 표식 중심 사각형의 변에 딱 닿으면 된다(왼쪽 표식 중심 x 2.5 = 출결번호 칸 왼쪽 끝 3.5 − 1)
    expect(omrLayoutUsable(patch(['student_number_grid', 'first_bubble'], { x: 3.5, y: 114.5 }))).toBe(false);
    const leftEdge = structuredClone(OK) as typeof OK;
    leftEdge.alignment_markers[0] = { id: 'tl', x: 1.25, y: 8.75, size: 2.5 };
    leftEdge.alignment_markers[3] = { id: 'bl', x: 1.25, y: 198.6, size: 2.5 };
    leftEdge.student_number_grid.first_bubble = { x: 3.5, y: 114.5 };
    expect(omrLayoutUsable(leftEdge)).toBe(true);
    // 스캐너는 앞 네 자리만 쓴다 — 다섯째가 쪽 밖이어도 읽는 칸은 다 안이다(mig639 와 같다)
    expect(omrLayoutUsable(patch(['student_number_grid', 'digit_x'], [10, 20, 30, 40, 400]))).toBe(true);
  });

  it.each([
    ['좌표 없음', null],
    ['배열', []],
    ['출결번호 칸 없음', patch(['student_number_grid'], undefined)],
    ['4지선다', patch(['answer_grid', 'options'], 4)],
    ['빈 쪽 크기', patch(['page_size'], {})],
    // 코덱스 17R — 스캐너가 mm 당 4px 로 펴서 거대한 쪽은 버퍼가 터진다(한 변 500mm 까지)
    ['쪽 크기 100000mm', patch(['page_size'], { width: 100000, height: 100000 })],
    ['쪽 높이 500.1mm', patch(['page_size'], { width: 297, height: 500.1 })],
    // 코덱스 18R — 보기 수 상한(수십억 번 재는 스캔) · 반지름 하한(칸에 화소가 안 들어 빈칸으로 읽음)
    ['보기 11칸', patch(['answer_grid', 'options'], 11)],
    ['보기 1억 칸', patch(['answer_grid', 'options'], 100000000)],
    ['답안 반지름 0.01mm', patch(['answer_grid', 'bubble_radius'], 0.01)],
    ['답안 반지름 0.49mm', patch(['answer_grid', 'bubble_radius'], 0.49)],
    ['출결번호 반지름 0.01mm', patch(['student_number_grid', 'bubble_radius'], 0.01)],
    // 코덱스 19R — 인쇄 칸 크기 상한(인식기 고리 창) · 한 줄 묶음의 줄 간격 · 표식 크기 하한 · 표식 사각형 외적 하한
    ['인쇄 칸 1000mm', patch(['answer_grid', 'bubble_size'], { w: 1000, h: 1000 })],
    ['인쇄 칸 가로 10.1mm', patch(['answer_grid', 'bubble_size'], { w: 10.1, h: 3 })],
    ['인쇄 칸 가로 0', patch(['answer_grid', 'bubble_size'], { w: 0, h: 3 })],
    ['인쇄 칸 글자', patch(['answer_grid', 'bubble_size'], { w: '3', h: 3 })],
    ['인쇄 칸 배열', patch(['answer_grid', 'bubble_size'], [3, 3])],
    ['한 줄 묶음 줄 간격 211mm', singleRow(211)],
    ['표식 크기 0.99mm', patch(['alignment_markers', '0', 'size'], 0.99)],
    // 코덱스 20R — 스캐너가 못 찾는 1mm, 하한 바로 밑 2.4973(21R), 상한 바로 위 16, 500 × 500 쪽의 2.5mm
    ['표식 크기 1mm', patch(['alignment_markers', '0', 'size'], 1)],
    ['표식 크기 2.4973mm', patch(['alignment_markers', '0', 'size'], 2.4973)],
    ['표식 크기 16mm', patch(['alignment_markers', '0'], { id: 'tl', x: 8, y: 8, size: 16 })],
    ['500 × 500 쪽의 2.5mm 표식', patch(['page_size'], { width: 500, height: 500 })],
    ['표식이 1e-18 크기로 거의 한 점', patch(['alignment_markers'], [
      { id: 'tl', x: 6.75, y: 8.75, size: 1e-18 }, { id: 'tr', x: 6.7500000000000001, y: 8.75, size: 1e-18 },
      { id: 'br', x: 6.7500000000000001, y: 8.7500000000000001, size: 1e-18 }, { id: 'bl', x: 6.75, y: 8.7500000000000001, size: 1e-18 },
    ])],
    ['표식 사각형 외적 96mm²', thinQuad(140.75)],
    // 코덱스 21R — 볼록하고 하한도 넘지만 칸 격자를 안 감싸는 표식 사각형(가는 사다리꼴은 보통 사진에 펴면 원근 변환의
    // 분모가 쪽 안에서 0 을 지난다) · 외적 정확히 100 의 작은 정사각형 · 아래 두 표식을 쪽 가운데로 올림 · 출결번호 칸이 변 밖으로 반올림 하나
    ['표식 사각형 외적 108mm² 이지만 칸을 안 감쌈', thinQuad(139.75)],
    ['외적 정확히 100 인 작은 표식 사각형', patch(['alignment_markers'], [
      { id: 'tl', x: 48.76, y: 8.81, size: 2.5 }, { id: 'tr', x: 58.76, y: 8.81, size: 2.5 },
      { id: 'br', x: 58.76, y: 18.81, size: 2.5 }, { id: 'bl', x: 48.76, y: 18.81, size: 2.5 },
    ])],
    ['아래 표식이 쪽 가운데(칸이 사각형 밖)', patch(['alignment_markers'], [
      OK.alignment_markers[0], OK.alignment_markers[1],
      { id: 'br', x: 287.6, y: 98.6, size: 2.8 }, { id: 'bl', x: 6.6, y: 98.6, size: 2.8 },
    ])],
    ['출결번호 칸 왼쪽 끝이 표식 사각형 밖으로 0.0000005', patch(['student_number_grid', 'first_bubble'], { x: 8.9999995, y: 114.5 })],
    ['빈 표식 넷', patch(['alignment_markers'], [{}, {}, {}, {}])],
    ['같은 표식 둘', patch(['alignment_markers', '3', 'id'], 'tl')],
    ['표식 크기 0', patch(['alignment_markers', '0', 'size'], 0)],
    // 코덱스 6R — 표식이 한 점에 겹침 · tl·tr 이 뒤바뀜(원근 변환을 못 만든다) · 소수 보기 칸 · 답안 칸 왼쪽 끝
    ['표식이 한 점', patch(['alignment_markers'], ['tl', 'tr', 'br', 'bl'].map((id) => ({ id, x: 6, y: 8, size: 2.5 })))],
    ['표식 차례 뒤집힘', patch(['alignment_markers'], [
      { id: 'tr', x: 6.75, y: 8.75, size: 2.5 }, { id: 'tl', x: 287.75, y: 8.75, size: 2.5 },
      { id: 'br', x: 287.6, y: 198.6, size: 2.8 }, { id: 'bl', x: 6.6, y: 198.6, size: 2.8 },
    ])],
    ['보기 5.5 칸', patch(['answer_grid', 'options'], 5.5)],
    ['답안 칸 왼쪽 밖', patch(['answer_grid', 'groups', '0', 'first_bubble', 'x'], 0.5)],
    ['묶음 없음', patch(['answer_grid', 'groups'], [])],
    ['첫 버블이 글자', patch(['answer_grid', 'groups', '0', 'first_bubble'], { x: '1', y: 2 })],
    ['to < from', patch(['answer_grid', 'groups', '0', 'to'], 0)],
    ['간격 0', patch(['student_number_grid', 'col_step'], 0)],
    ['출결번호 보기 아홉(숫자 9 못 읽음, 코덱스 3R)', patch(['student_number_grid', 'options'], 9)],
    ['출결번호 세 자리(학생 매칭은 네 자리, 코덱스 4R)', patch(['student_number_grid', 'digits'], 3)],
    ['digit_x 모자람', patch(['student_number_grid', 'digit_x'], [1, 2])],
    ['digit_x 글자', patch(['student_number_grid', 'digit_x'], [1, 2, 3, 'x'])],
    ['반지름 없음', patch(['answer_grid', 'bubble_radius'], undefined)],
    // 칸이 쪽 밖(코덱스 5R — 스캐너는 쪽 밖 칸을 빈칸으로 읽는다, mig639 검증과 같은 사례)
    ['답안 끝 줄이 쪽 아래로', patch(['answer_grid', 'groups', '0'], { ...OK.answer_grid.groups[0], first_bubble: { x: 105, y: 30 }, row_step: 12 })],
    ['답안 보기가 쪽 오른쪽으로', patch(['answer_grid', 'groups', '0', 'first_bubble'], { x: 270, y: 27.13 })],
    ['출결번호 첫 줄이 쪽 위로', patch(['student_number_grid', 'first_bubble'], { x: 19.6, y: 0.5 })],
    ['digit_x 넷째가 쪽 밖', patch(['student_number_grid', 'digit_x'], [10, 20, 30, 300])],
    // 묶음이 1..문항 수를 정확히 한 번씩 덮지 않음(코덱스 2R — mig639 검증과 같은 사례)
    ['끝 묶음 빠짐', patch(['answer_grid', 'questions'], 40)],
    ['묶음 겹침', patch(['answer_grid', 'groups'], [
      { ...OK.answer_grid.groups[0], from: 1, to: 12 }, { ...OK.answer_grid.groups[0], from: 10, to: 20 },
    ])],
    ['문항 수 넘침', patch(['answer_grid', 'groups', '0', 'to'], 21)],
    ['소수 번호', patch(['answer_grid', 'groups', '0', 'to'], 19.5)],
    ['소수 문항 수', patch(['answer_grid', 'questions'], 20.5)],
  ])('%s → 못 쓴다', (_label, layout) => {
    expect(omrLayoutUsable(layout)).toBe(false);
  });

  it('묶음을 나눠 덮으면(순서가 뒤바뀌어도) 쓸 수 있다 — 두 묶음은 다른 자리(mig639 검증과 같은 좌표)', () => {
    const group = OK.answer_grid.groups[0];
    expect(omrLayoutUsable(patch(['answer_grid', 'groups'], [
      { ...group, from: 11, to: 20, first_bubble: { x: 160, y: 27.13 } }, { ...group, from: 1, to: 10 },
    ]))).toBe(true);
  });

  it('같은 자리를 두 번 고른 묶음 · 출결번호 칸 위의 묶음은 못 쓴다(코덱스 7R)', () => {
    const group = OK.answer_grid.groups[0];
    // 번호는 1..20 을 한 번씩 덮지만 11~20번이 1~10번 칸을 다시 읽는다
    expect(omrLayoutUsable(patch(['answer_grid', 'groups'], [
      { ...group, from: 11, to: 20 }, { ...group, from: 1, to: 10 },
    ]))).toBe(false);
    expect(omrLayoutUsable(patch(['answer_grid', 'groups', '0', 'first_bubble'], { x: 19.6, y: 20 }))).toBe(false);
    // 바로 옆에 붙여 둔 묶음은 된다: 1~10번 오른쪽 끝(105 + 4×6.6 + 1 = 132.4)에서 1mm 띄운 11~20번
    expect(omrLayoutUsable(patch(['answer_grid', 'groups'], [
      { ...group, from: 1, to: 10 }, { ...group, from: 11, to: 20, first_bubble: { x: 134.4, y: 27.13 } },
    ]))).toBe(true);
  });

  it('맞닿은 두 묶음은 된다 — 부동소수 오차(122.8 − 1.4 = 121.39999…)로 겹침이 되지 않는다(코덱스 8R, mig639 검증과 같은 좌표)', () => {
    const touching = structuredClone(OK) as { answer_grid: Record<string, unknown> };
    touching.answer_grid.bubble_radius = 1.4;
    touching.answer_grid.groups = [
      { from: 1, to: 10, first_bubble: { x: 100, y: 27.13 }, col_step: 5, row_step: 8.75 },
      { from: 11, to: 20, first_bubble: { x: 122.8, y: 27.13 }, col_step: 5, row_step: 8.75 },
    ];
    expect(122.8 - 1.4).not.toBe(121.4);
    expect(omrLayoutUsable(touching)).toBe(true);
  });

  it.each([
    ['출결번호 두 자리가 같은 x', patch(['student_number_grid', 'digit_x'], [19.6, 19.6, 34, 41.2])],
    ['출결번호 자리 간격 < 지름', patch(['student_number_grid', 'col_step'], 1.5)],
    ['출결번호 줄 간격 < 지름', patch(['student_number_grid', 'row_step'], 1.5)],
    ['답안 보기 간격 < 지름', patch(['answer_grid', 'groups', '0', 'col_step'], 1.5)],
    ['답안 줄 간격 < 지름', patch(['answer_grid', 'groups', '0', 'row_step'], 1.5)],
  ])('한 격자 안의 칸이 겹치면 못 쓴다 — %s(코덱스 8R)', (_label, layout) => {
    expect(omrLayoutUsable(layout)).toBe(false);
  });

  it('간격 = 지름(맞닿음)은 되고, 한 줄짜리 묶음은 줄 간격을 안 본다', () => {
    expect(omrLayoutUsable(patch(['student_number_grid', 'digit_x'], [19.6, 21.6, 23.6, 25.6]))).toBe(true);
    const group = OK.answer_grid.groups[0];
    expect(omrLayoutUsable(patch(['answer_grid', 'groups'], [
      { ...group, from: 1, to: 19 }, { ...group, from: 20, to: 20, first_bubble: { x: 160, y: 27.13 }, row_step: 0.1 },
    ]))).toBe(true);
  });

  it('계산은 정확한 십진수 — 반올림 경계(8.9999995 − 1 = 7.9999995 < 왼쪽 표식 중심 8)는 사각형 밖이다(코덱스 9·21R, mig639 검증과 같은 좌표)', () => {
    expect(omrLayoutUsable(patch(['student_number_grid', 'first_bubble'], { x: 8.9999995, y: 114.5 }))).toBe(false);
    expect(omrLayoutUsable(patch(['student_number_grid', 'first_bubble'], { x: 9, y: 114.5 }))).toBe(true);
    // 출결번호 자리 간격 1.9999995 < 지름 2
    expect(omrLayoutUsable(patch(['student_number_grid', 'digit_x'], [19.6, 21.5999995, 23.6, 25.6]))).toBe(false);
  });

  it('표식 네모는 통째로 쪽 안이어야 한다 — 넷을 다 옮겨 볼록하게 남아도 못 쓴다(코덱스 9R)', () => {
    const shifted = OK.alignment_markers.map((m) => ({ ...m, x: m.x + 300 }));
    expect(omrLayoutUsable(patch(['alignment_markers'], shifted))).toBe(false);
    // 표식 네모(중심에서 사방 size — 인쇄 막대를 덮는다, 코덱스 13R)가 쪽 끝에 딱 맞닿으면 된다
    //   (오른쪽 아래 끝 = x + 1.5 × 2.8: 297 − 4.2 = 292.8, 210 − 4.2 = 205.8)
    expect(omrLayoutUsable(patch(['alignment_markers', '2'], { id: 'br', x: 292.8, y: 205.8, size: 2.8 }))).toBe(true);
    expect(omrLayoutUsable(patch(['alignment_markers', '2'], { id: 'br', x: 292.9, y: 205.8, size: 2.8 }))).toBe(false);
    // 저장 네모는 쪽 안이지만 인쇄 막대가 쪽 밖으로 나간다(위 끝 = y − 1.25)
    expect(omrLayoutUsable(patch(['alignment_markers', '2'], { id: 'br', x: 294.2, y: 207.2, size: 2.8 }))).toBe(false);
    expect(omrLayoutUsable(patch(['alignment_markers', '0'], { id: 'tl', x: 6.75, y: 0, size: 2.5 }))).toBe(false);
    expect(omrLayoutUsable(patch(['alignment_markers', '0'], { id: 'tl', x: 6.75, y: 1.25, size: 2.5 }))).toBe(true);
    expect(omrLayoutUsable(patch(['alignment_markers', '0'], { id: 'tl', x: -0.1, y: 8.75, size: 2.5 }))).toBe(false);
  });
  it('표식 네모가 칸과 겹치면 못 쓴다 — 표식을 마킹으로 읽는다(코덱스 11R, mig639 검증과 같은 좌표)', () => {
    // 오른쪽 위 표식을 1번 ⑤ 칸(x 131.4 ± 1) 옆에 둔다 — 쪽 안 · 볼록 · 칸 감싸기는 그대로(21R — 표식 중심이 칸 위 23.5 + 1.25)
    expect(omrLayoutUsable(patch(['alignment_markers', '1'], { id: 'tr', x: 130.4, y: 23.5, size: 2.5 }))).toBe(false);
    // 표식이 덮는 네모(왼쪽 끝 = x − size/2)가 칸 오른쪽 끝(132.4)에 맞닿기만 하면 된다
    expect(omrLayoutUsable(patch(['alignment_markers', '1'], { id: 'tr', x: 133.65, y: 23.5, size: 2.5 }))).toBe(true);
    expect(omrLayoutUsable(patch(['alignment_markers', '1'], { id: 'tr', x: 133.64, y: 23.5, size: 2.5 }))).toBe(false);
  });
  it('저장된 네모 밖이어도 인쇄된 2.5 × 5 막대에 걸리는 칸은 못 쓴다(코덱스 12R, mig639 검증과 같은 좌표)', () => {
    // 오른쪽 위 표식 저장 네모는 287.75..290.25 × 8.75..11.25, 인쇄 막대는 아래 끝 12.5 — 20번 ⑤ 칸을 (288, 12.25) 에
    // (21R — ⑤ 오른쪽 끝 289 가 표식 중심 사각형의 오른쪽 변 289 를 넘지 않게)
    const groups = [
      { from: 1, to: 19, first_bubble: { x: 105, y: 27.13 }, col_step: 6.6, row_step: 8.75 },
      { from: 20, to: 20, first_bubble: { x: 261.6, y: 12.25 }, col_step: 6.6, row_step: 8.75 },
    ];
    expect(omrLayoutUsable(patch(['answer_grid', 'groups'], groups))).toBe(false);
    // 막대 아래(12.5 + 반지름 1)로 내리면 된다
    const below = [groups[0], { ...groups[1], first_bubble: { x: 261.6, y: 13.5 } }];
    expect(omrLayoutUsable(patch(['answer_grid', 'groups'], below))).toBe(true);
  });
  it('이름 칸은 선택이지만, 있으면 모양이 다 있어야 하고 다른 칸과 안 겹쳐야 한다(코덱스 10R, mig639 검증과 같은 좌표)', () => {
    const name = {
      digits: 3, bubble_radius: 1, col_step: 17,
      choseong: { options: 14, row_step: 4.5, first_bubble: { x: 20, y: 20 } },
      jungseong: { options: 19, row_step: 4.5, first_bubble: { x: 25.4, y: 20 } },
      jongseong: { options: 14, row_step: 4.5, first_bubble: { x: 30.8, y: 20 } },
    };
    const withName = (path: string[], value: unknown): unknown => {
      const grid = structuredClone(name) as Record<string, unknown>;
      let node = grid;
      for (const key of path.slice(0, -1)) node = node[key] as Record<string, unknown>;
      const last = path.at(-1) as string;
      if (value === undefined) delete node[last];
      else node[last] = value;
      return patch(['name_grid'], grid);
    };
    expect(omrLayoutUsable(patch(['name_grid'], name))).toBe(true);
    expect(omrLayoutUsable({ ...OK, name_grid: null })).toBe(true);
    expect(omrLayoutUsable(patch(['name_grid'], {}))).toBe(false);
    expect(omrLayoutUsable(withName(['jungseong'], undefined))).toBe(false);
    expect(omrLayoutUsable(withName(['choseong', 'options'], 0))).toBe(false);
    expect(omrLayoutUsable(withName(['digits'], 2.5))).toBe(false);
    expect(omrLayoutUsable(withName(['choseong', 'first_bubble', 'y'], 110))).toBe(false); // 출결번호 칸과 겹침
    expect(omrLayoutUsable(withName(['jungseong', 'first_bubble', 'x'], 21))).toBe(false); // 한 글자 안 두 줄이 겹침
    expect(omrLayoutUsable(withName(['col_step'], 12))).toBe(false); // 세 줄이 한 글자 폭보다 넓다
    expect(omrLayoutUsable(withName(['bubble_radius'], 0.01))).toBe(false); // 칸에 화소가 안 든다(코덱스 18R)
    expect(omrLayoutUsable(withName(['jongseong', 'first_bubble', 'x'], 270))).toBe(false); // 쪽 밖
  });
});

describe('omrLayoutUsable — 표식이 제 쪽 귀에서 어느 칸보다 가깝다(코덱스 Ara-system 45R)', () => {
  /** 기울어진 표식 — 중심 tl(10,10) tr(280,80) br(289,200) bl(15,60). 출결번호 칸 · 1번은 사각형 안 오른쪽에 둔다 */
  const skewed = (secondX: number, secondY: number) => ({
    page_size: { width: 297, height: 210 },
    alignment_markers: [
      { id: 'tl', x: 8.75, y: 8.75, size: 2.5 }, { id: 'tr', x: 278.75, y: 78.75, size: 2.5 },
      { id: 'br', x: 287.75, y: 198.75, size: 2.5 }, { id: 'bl', x: 13.75, y: 58.75, size: 2.5 },
    ],
    student_number_grid: { digits: 4, options: 10, bubble_radius: 1, first_bubble: { x: 150, y: 61 }, col_step: 7.2, row_step: 2.2 },
    answer_grid: {
      questions: 2, options: 5, bubble_radius: 1,
      groups: [
        { from: 1, to: 1, first_bubble: { x: 150, y: 120 }, col_step: 6.6, row_step: 8.75 },
        { from: 2, to: 2, first_bubble: { x: secondX, y: secondY }, col_step: 6.6, row_step: 8.75 },
      ],
    },
  });

  it('칸이 표식보다 귀에 가까우면 못 쓴다 — 인식기가 칠한 칸을 표식으로 뽑는다', () => {
    // 2번 칸 네모의 가장 가까운 점(59,81) → 귀(0,210)까지 거리² 20,122 < 왼쪽 아래 표식 중심(15,60) 22,725
    expect(omrLayoutUsable(skewed(60, 80))).toBe(false);
  });

  it('칸이 표식보다 멀면 된다(같은 배치, 2번을 1번 아래로)', () => {
    expect(omrLayoutUsable(skewed(150, 110))).toBe(true);
  });
});
