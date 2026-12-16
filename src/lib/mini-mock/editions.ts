/**
 * 미니 모의고사 자리·학년판 (순수 값·함수, 2026-12-15).
 *
 * ⚠️ DB 가 정본이다 — sql/138 `exam.mini_mock_slots` · `exam.mini_mock_edition_slots` 와 같아야 한다
 *    (editions.test 가 SQL 파일을 읽어 대조한다). 확정 함수가 이 차례로 학년판 문제지를 만들고, 화면은
 *    미리보기에서 같은 차례로 그린다.
 */

/** 자리 — 화작 3 · 문법 2 · 독서 4 · 문학 3 · 독서2 3 문항 */
export const MINI_MOCK_SLOTS = ['화작', '문법', '독서', '문학', '독서2'] as const;
export type MiniMockSlot = (typeof MINI_MOCK_SLOTS)[number];

/** 학년판 */
export const MINI_MOCK_GRADES = ['중1', '중2', '중3'] as const;
export type MiniMockGrade = (typeof MINI_MOCK_GRADES)[number];

/** 학년판의 자리 차례 — 중3 12문항, 중2·중1 10문항 */
export const MINI_MOCK_EDITION_SLOTS: Record<MiniMockGrade, readonly MiniMockSlot[]> = {
  중3: ['화작', '문법', '독서', '문학'],
  중2: ['화작', '독서', '문학'],
  중1: ['화작', '독서', '독서2'],
};

/** 자리마다 문항 수 */
export const MINI_MOCK_SLOT_SIZES: Record<MiniMockSlot, number> = {
  화작: 3, 문법: 2, 독서: 4, 문학: 3, 독서2: 3,
};

/** 화면에 보일 자리 이름 */
export const MINI_MOCK_SLOT_LABELS: Record<MiniMockSlot, string> = {
  화작: '화법·작문', 문법: '문법', 독서: '독서', 문학: '문학', 독서2: '독서 ②(중1)',
};

/**
 * 자리 이름인가.
 * @param value - 검사할 값
 * @returns 알려진 자리면 true
 */
export function isMiniMockSlot(value: unknown): value is MiniMockSlot {
  return typeof value === 'string' && (MINI_MOCK_SLOTS as readonly string[]).includes(value);
}

/**
 * 학년판 이름인가.
 * @param value - 검사할 값
 * @returns 중1·중2·중3 이면 true
 */
export function isMiniMockGrade(value: unknown): value is MiniMockGrade {
  return typeof value === 'string' && (MINI_MOCK_GRADES as readonly string[]).includes(value);
}

/**
 * 학년판 문항 수.
 * @param grade - 학년판
 * @returns 자리 문항 수의 합
 */
export function editionQuestionCount(grade: MiniMockGrade): number {
  return MINI_MOCK_EDITION_SLOTS[grade].reduce((sum, slot) => sum + MINI_MOCK_SLOT_SIZES[slot], 0);
}

/**
 * 회차 표기 — `27-03회`. 학원 시스템 회차 코드(MM27-중3-03)와 같은 꼴이다.
 * @param year - 학원연도(4자리)
 * @param round - 회차 번호
 * @returns 표기 글자
 */
export function miniMockRoundLabel(year: number, round: number): string {
  return `${String(year % 100).padStart(2, '0')}-${String(round).padStart(2, '0')}회`;
}

/**
 * 학년판 문제지 제목 — ⚠️ sql/138 확정 함수의 `format('미니 모의고사 %s-%s회 · %s', …)` 와 같다.
 * @param year - 학원연도
 * @param round - 회차 번호
 * @param grade - 학년판
 * @returns 제목
 */
export function miniMockPaperTitle(year: number, round: number, grade: MiniMockGrade): string {
  return `미니 모의고사 ${miniMockRoundLabel(year, round)} · ${grade}`;
}

/**
 * 문제지의 인쇄 처음 값 — 확정한 미니 모의고사 문제지면 수능형 + '묻는 작품만 인쇄'(확인 화면에서 본 모양),
 * 아니면 null(브라우저에 기억한 값을 따른다). 판정은 문제지 **id** 로 물은 답이다(`fetchIsMiniMockPaper` — 제목으로 가르면
 * 제목을 고친 문제지가 여는 길마다 다르게 인쇄됐다, 코덱스 r38). 어느 목록에서 열어도 같다(코덱스 r36).
 * @param isMiniMock - 미니 모의고사 문제지인가(아직 모르면 없음)
 * @returns 처음 값 또는 null
 */
export function miniMockPrintDefaults(isMiniMock: boolean | null | undefined): { design: 'exam'; trim: true } | null {
  return isMiniMock === true ? { design: 'exam', trim: true } : null;
}

/**
 * 확정한 미니 모의고사 문제지를 여는 주소 — 처음 값(수능형 · 묻는 작품만)을 주소로도 싣는다. 문제지 판별 요청(`fetchIsMiniMockPaper`)이
 * 실패하거나 기한을 넘겨도 확인 화면과 같은 설정으로 열리게(코덱스 r55)
 * @param paperId - 문제지 id
 * @returns 문제지 보기 주소
 */
export function miniMockPaperHref(paperId: string): string {
  const defaults = miniMockPrintDefaults(true);
  const query = new URLSearchParams({ design: defaults?.design ?? 'exam', trim: defaults?.trim ? '1' : '0' });
  return `/problems/papers/${encodeURIComponent(paperId)}?${query.toString()}`;
}
