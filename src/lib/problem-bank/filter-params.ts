import { parseQuestionKind } from './question-kind';
import { parseSchoolLevel } from './school-level';
import type { ProblemFilters } from './filters';

/**
 * 아카이브 필터 ↔ 주소 쿼리 변환 (순수 함수).
 *
 * 필터를 주소에 실어 두면 검수하다가 목록으로 돌아와도 조건이 남고, 선생님끼리 링크를 그대로 주고받을 수 있다.
 * (filters.ts 가 300줄에 닿아 2026-11-29 에 갈라 냈다 — 규칙은 그대로이고 filters.ts 가 다시 내보낸다.)
 * ⚠️ 화면 모드·빼기 조건(`with_workbook`·`exclude_papers`·`answered_only`)은 주소에 싣지 않는다(filters.ts 의 칸 설명).
 */

/** 영역 경로를 주소에 실을 때 쓰는 구분자 — 이름에 들어갈 일이 없는 글자 */
const AREA_SEPARATOR = '>';

/** 켜진 불리언 칸을 주소에 적는 값 */
const FLAG_ON = '1';

/**
 * 필터를 주소 쿼리 문자열로.
 * @param filters - 화면 필터
 * @returns '?school=상현중&year=2026' (빈 값은 싣지 않는다)
 */
export function filtersToQueryString(filters: ProblemFilters): string {
  const params = new URLSearchParams();
  if (filters.source_type) params.set('type', filters.source_type);
  if (filters.school_name) params.set('school', filters.school_name);
  if (filters.year) params.set('year', filters.year);
  if (filters.school_level) params.set('lvl', filters.school_level);
  if (filters.grade) params.set('grade', filters.grade);
  if (filters.semester) params.set('sem', filters.semester);
  if (filters.exam_type) params.set('exam', filters.exam_type);
  if (filters.textbook) params.set('book', filters.textbook);
  if (filters.source_title) params.set('src', filters.source_title);
  if (filters.area_path.length > 0) params.set('area', filters.area_path.join(AREA_SEPARATOR));
  if (filters.unit_path.length > 0) params.set('unit', filters.unit_path.join(AREA_SEPARATOR));
  if (filters.grammar_path.length > 0) params.set('gram', filters.grammar_path.join(AREA_SEPARATOR));
  if (filters.question_kind) params.set('kind', filters.question_kind);
  if (filters.work_title) params.set('work', filters.work_title);
  if (filters.solo) params.set('solo', FLAG_ON);
  if (filters.no_passage) params.set('nopsg', FLAG_ON);
  if (filters.no_composite) params.set('nocomp', FLAG_ON);
  if (filters.search) params.set('q', filters.search);
  if (filters.page > 0) params.set('page', String(filters.page + 1));
  const query = params.toString();
  return query ? `?${query}` : '';
}

/**
 * 주소 쿼리에서 필터를 복원한다.
 * @param params - URLSearchParams (또는 같은 인터페이스)
 * @returns 필터
 */
export function filtersFromParams(params: URLSearchParams): ProblemFilters {
  const rawPage = Number.parseInt(params.get('page') ?? '', 10);
  const area = params.get('area') ?? '';
  const unit = params.get('unit') ?? '';
  const grammar = params.get('gram') ?? '';
  return {
    source_type: params.get('type') ?? '',
    school_name: params.get('school') ?? '',
    year: params.get('year') ?? '',
    school_level: parseSchoolLevel(params.get('lvl')),
    grade: params.get('grade') ?? '',
    semester: params.get('sem') ?? '',
    exam_type: params.get('exam') ?? '',
    textbook: params.get('book') ?? '',
    source_title: params.get('src') ?? '',
    area_path: area ? area.split(AREA_SEPARATOR).filter(Boolean) : [],
    unit_path: unit ? unit.split(AREA_SEPARATOR).filter(Boolean) : [],
    grammar_path: grammar ? grammar.split(AREA_SEPARATOR).filter(Boolean) : [],
    question_kind: parseQuestionKind(params.get('kind')),
    work_title: params.get('work') ?? '',
    solo: params.get('solo') === FLAG_ON,
    no_passage: params.get('nopsg') === FLAG_ON,
    no_composite: params.get('nocomp') === FLAG_ON,
    with_workbook: false,
    exclude_papers: [],
    answered_only: false,
    search: params.get('q') ?? '',
    // 주소는 사람이 읽는 1-based, 내부는 0-based
    page: Number.isFinite(rawPage) && rawPage > 1 ? rawPage - 1 : 0,
  };
}
