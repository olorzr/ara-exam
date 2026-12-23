/**
 * 1쪽 머리글 읽기 — 학년도·학년·학기·시험·과목. 분석(작업)의 시험과 다르면 header_mismatch(보류).
 *
 * 학교 이름 표기 차이('○○중' 과 '○○중학교')는 흔해서 경고만 한다. 머리글에 안 보이는 칸(null)은 다름으로 보지 않는다.
 * 과목은 고등만 쓴다 — 분석에 과목이 없을 때 머리글의 과목으로 채운다(출처 이름에 들어간다).
 */
import type { JobIdentity } from './types';
import type { IngestCall } from './usage';

/** 머리글 읽기 결과 */
export interface HeaderReading {
  school: string | null;
  year: number | null;
  /** 학년 숫자(1~3) */
  gradeNumber: number | null;
  semester: number | null;
  /** '중간' | '기말' */
  exam: string | null;
  subject: string | null;
}

/** 머리글 대조 결과 */
export interface HeaderCheck {
  mismatch: boolean;
  /** 다른 칸 이름 */
  differs: string[];
  /** 학교 이름이 달라 보임(경고만) */
  schoolDiffers: boolean;
}

/** 스키마 이름 */
export const HEADER_SCHEMA_NAME = 'exam_photo_header';

const nullable = (type: string, extra: Record<string, unknown> = {}) => ({ type: [type, 'null'], ...extra });

/** 머리글 스키마 */
export const HEADER_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['school', 'year', 'grade_number', 'semester', 'exam', 'subject'],
  properties: {
    school: nullable('string', { maxLength: 60 }),
    year: nullable('integer', { minimum: 2000, maximum: 2100 }),
    grade_number: nullable('integer', { minimum: 1, maximum: 3 }),
    semester: nullable('integer', { minimum: 1, maximum: 2 }),
    exam: { type: ['string', 'null'], enum: ['중간', '기말', null] },
    subject: nullable('string', { maxLength: 40 }),
  },
};

/** 머리글 프롬프트 */
export const HEADER_PROMPT = [
  '이 이미지는 학생이 푼 국어 시험지 사진의 첫 쪽이다. 맨 위 머리글(시험 제목 줄)에 **인쇄된** 것만 읽어 JSON 으로 낸다.',
  '- school: 학교 이름(인쇄된 그대로). year: 학년도(네 자리). grade_number: 학년 숫자(1~3). semester: 학기(1 또는 2).',
  '- exam: 1차 지필·중간고사면 "중간", 2차 지필·기말고사면 "기말". subject: 과목명(예: 국어, 공통국어1, 문학). 고등이 아니면 대개 "국어".',
  '- 보이지 않거나 확실하지 않은 칸은 null. 추측하지 않는다.',
  '- 학생 이름·반·번호 칸의 손글씨는 읽지도 적지도 않는다.',
].join('\n');

/**
 * 머리글 호출 내용.
 * @param firstPage - 1쪽 data URL
 * @returns 호출 내용
 */
export function headerCall(firstPage: string): IngestCall {
  return { prompt: HEADER_PROMPT, schemaName: HEADER_SCHEMA_NAME, schema: HEADER_SCHEMA, images: [firstPage] };
}

function intOrNull(v: unknown, min: number, max: number): number | null {
  return Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? v as number : null;
}

function textOrNull(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

/**
 * 머리글 응답을 읽는다.
 * @param raw - 모델 응답(JSON 글)
 * @returns 읽기 결과, 모양이 깨졌으면 null
 */
export function parseHeader(raw: string): HeaderReading | null {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  return {
    school: textOrNull(r.school, 60),
    year: intOrNull(r.year, 2000, 2100),
    gradeNumber: intOrNull(r.grade_number, 1, 3),
    semester: intOrNull(r.semester, 1, 2),
    exam: r.exam === '중간' || r.exam === '기말' ? r.exam : null,
    subject: textOrNull(r.subject, 40),
  };
}

/**
 * 학교 이름을 견줄 꼴로(띄어쓰기·'학교' 꼬리를 걷는다).
 * @param name - 학교 이름
 * @returns 견줄 글
 */
export function schoolStem(name: string): string {
  return name.normalize('NFC').replace(/\s+/g, '').replace(/학교$/, '');
}

/**
 * 머리글과 분석의 시험을 견준다.
 * @param reading - 머리글 읽기
 * @param id - 작업의 시험 정체
 * @returns 대조 결과(학년도·학년·학기·시험이 다를 때만 mismatch)
 */
export function compareHeader(reading: HeaderReading, id: JobIdentity): HeaderCheck {
  const differs: string[] = [];
  if (reading.year !== null && reading.year !== id.year) differs.push('year');
  const gradeNumber = Number(/^[중고]([1-3])$/.exec(id.grade)?.[1]);
  if (reading.gradeNumber !== null && reading.gradeNumber !== gradeNumber) differs.push('grade');
  if (reading.semester !== null && reading.semester !== id.semester) differs.push('semester');
  if (reading.exam !== null && reading.exam !== id.examType) differs.push('exam');
  const school = reading.school === null ? null : schoolStem(reading.school);
  const target = schoolStem(id.schoolName);
  const schoolDiffers = school !== null && !target.startsWith(school) && !school.startsWith(target);
  return { mismatch: differs.length > 0, differs, schoolDiffers };
}

/**
 * 초안에 쓸 과목 — 분석의 과목, 없으면 고등일 때만 머리글의 과목.
 * @param jobSubject - 작업의 과목
 * @param grade - 학년
 * @param reading - 머리글 읽기
 * @returns 과목 또는 null
 */
export function draftSubject(jobSubject: string | null, grade: string, reading: HeaderReading | null): string | null {
  if (jobSubject) return jobSubject;
  return grade.startsWith('고') ? reading?.subject ?? null : null;
}
