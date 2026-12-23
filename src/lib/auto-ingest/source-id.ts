/**
 * 초안 출처 — 출처 id·교과서(서버 전용 조회 하나 포함).
 *
 * 출처 id 는 적재기(`~/.claude/tools/ingest-exam.js`)와 같은 규칙이다: 이름 `학교|학년도|학년|N학기|시험[|과목]`
 * (고등만 과목 꼬리) 의 uuidv5(URL 이름공간). 같은 시험을 손으로 적재해도 같은 id 가 나와 은행 중복 검사가 잡는다.
 * 교과서는 은행에 있는 같은 학교·학년도·학년 출처의 교과서가 **한 가지일 때만** 따르고, 2015 개정으로 배운 시험은 비운다.
 */
import { createHash } from 'node:crypto';
import type { ExamSchemaClient } from '@/lib/supabase';
import type { JobIdentity } from './types';

/** uuidv5 URL 이름공간 */
const URL_NAMESPACE = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
/** 2022 개정 중1·고1 이 처음 배운 해 — 그해 1학년이 2025 년이면 학년도 − 학년 ≥ 2024 */
const CURRICULUM_2022_BASE = 2024;
/** 교과서 칸 상한(초안 스키마) */
const TEXTBOOK_MAX = 60;

/**
 * uuidv5(이름공간 URL).
 * @param name - 이름(UTF-8)
 * @returns 소문자 uuid
 */
export function uuidv5(name: string): string {
  const ns = Buffer.from(URL_NAMESPACE.replace(/-/g, ''), 'hex');
  const hash = createHash('sha1').update(Buffer.concat([ns, Buffer.from(name, 'utf8')])).digest();
  const b = Buffer.from(hash.subarray(0, 16));
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const s = b.toString('hex');
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-');
}

/**
 * 고등학교 시험인가(학년 '고1'~'고3').
 * @param grade - 학년
 * @returns 고등이면 true
 */
export function isHighSchool(grade: string): boolean {
  return grade.startsWith('고');
}

/**
 * 출처 이름(적재기 spec.key 와 같다).
 * @param id - 시험 정체
 * @param subject - 과목(고등만 붙는다)
 * @returns 이름
 */
export function examSourceKey(id: JobIdentity, subject: string | null): string {
  const parts = [id.schoolName, String(id.year), id.grade, `${id.semester}학기`, id.examType];
  if (isHighSchool(id.grade) && subject) parts.push(subject);
  return parts.join('|');
}

/**
 * 출처 id.
 * @param id - 시험 정체
 * @param subject - 과목
 * @returns uuid
 */
export function examSourceId(id: JobIdentity, subject: string | null): string {
  return uuidv5(examSourceKey(id, subject));
}

/**
 * 2022 개정 교육과정으로 배운 시험인가.
 * @param year - 학년도
 * @param grade - 학년('중2' 등)
 * @returns 2022 개정이면 true
 */
export function isCurriculum2022(year: number, grade: string): boolean {
  const n = Number(/^[중고]([1-3])$/.exec(grade)?.[1]);
  return Number.isInteger(n) && year - n >= CURRICULUM_2022_BASE;
}

/**
 * 교과서를 정한다 — 은행의 같은 학교·학년도·학년 출처가 한 가지 교과서만 쓸 때 그것, 아니면 null.
 * @param bankTextbooks - 은행 출처들의 교과서(빈 글자 포함)
 * @param year - 학년도
 * @param grade - 학년
 * @returns 교과서 또는 null
 */
export function decideTextbook(bankTextbooks: readonly string[], year: number, grade: string): string | null {
  if (!isCurriculum2022(year, grade)) return null; // 2015 개정으로 배운 시험은 늘 비운다
  const named = [...new Set(bankTextbooks.map((t) => t.trim()).filter(Boolean))];
  if (named.length !== 1 || named[0].length > TEXTBOOK_MAX) return null;
  return named[0];
}

/**
 * 은행의 같은 학교·학년도·학년 내신기출 출처 교과서들을 읽는다.
 * @param admin - service_role 클라이언트(exam 스키마)
 * @param id - 시험 정체
 * @returns 교과서 목록(못 읽으면 빈 목록 — 교과서는 비워 둔다)
 */
export async function loadBankTextbooks(admin: ExamSchemaClient, id: JobIdentity): Promise<string[]> {
  const { data, error } = await admin.from('problem_sources').select('textbook')
    .eq('source_type', '내신기출').eq('school_name', id.schoolName).eq('year', String(id.year)).eq('grade', id.grade)
    .limit(50);
  if (error || !Array.isArray(data)) return [];
  return data.map((r: { textbook?: unknown }) => (typeof r.textbook === 'string' ? r.textbook : ''));
}
