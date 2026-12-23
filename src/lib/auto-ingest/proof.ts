/**
 * 클로드 교정 — 쪽 사진과 합친 전사를 대조해 고칠 곳을 '찾기 → 바꾸기' 목록으로 받고, 채점 표식을 따로 다시 읽는다.
 *
 * 지침은 적재 도구의 교정 지침(`~/.claude/tools/exam-specs/.../PROOF.md`)을 사진에 맞게 옮긴 것이다 — 서식(밑줄 범위·굵게·
 * 기호·상자) → 구조(묶음·문단·시 행) → 띄어쓰기 순. 글자를 바꾸는 수정은 사진으로 확실할 때만.
 * 적용은 보수적이다(proof-apply.ts): 찾을 글이 그 칸의 **처음 글**에 정확히 한 번 나올 때만, 겹치지 않을 때만, 글·서식을 지우지 않을 때만 바꾼다.
 * 표식은 지피티에게 받은 값을 보여 주지 않는다 — 같은 답에 끌려가지 않게 따로 읽힌다(answers.ts 가 견준다).
 */
import type { MergeResult } from '@/lib/problem-ocr/merge';
import type { ProblemMark } from './answers';
import { MARKS_SCHEMA, readMarks } from './photo-marks';
import { inEssaySection } from './problem-slot';
import type { IngestCall } from './usage';

/** 고칠 곳 하나 */
export interface ProofEdit {
  /** 지문 'P1'…, 문항 'Q12'(인쇄 번호), 서술형 구역 문항 'S2' */
  target: string;
  field: 'html' | 'choice';
  /** field 가 choice 일 때 선지 번호(1~5) */
  choice: number | null;
  find: string;
  replace: string;
}

/**
 * 교정 결과 — 표식은 문항 자리 열쇠(problem-slot)로, missingPages 는 교정을 못 한 쪽(쪽 묶음 교정, proof-steps),
 * markConflicts 는 두 묶음이 다른 표식을 내 비운 자리(proof-scope.combineMarks)
 */
export interface ProofResult {
  edits: ProofEdit[]; marks: Map<string, ProblemMark>; notes: string[]; missingPages?: number[]; markConflicts?: string[];
}

/** 교정 한 번이 맡는 쪽 범위(1부터, 양끝 포함) */
export interface ProofPageRange { first: number; last: number }

/** 스키마 이름 */
export const PROOF_SCHEMA_NAME = 'exam_photo_proof';
const MAX_EDITS = 200;
const EDIT_TEXT_MAX = 2000;

/** 교정 스키마 */
export const PROOF_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['edits', 'marks', 'notes'],
  properties: {
    edits: {
      type: 'array',
      maxItems: MAX_EDITS,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['target', 'field', 'choice', 'find', 'replace', 'reason'],
        properties: {
          target: { type: 'string', maxLength: 8 },
          field: { type: 'string', enum: ['html', 'choice'] },
          choice: { type: ['integer', 'null'], minimum: 1, maximum: 5 },
          find: { type: 'string', maxLength: EDIT_TEXT_MAX },
          replace: { type: 'string', maxLength: EDIT_TEXT_MAX },
          reason: { type: 'string', maxLength: 200 },
        },
      },
    },
    marks: MARKS_SCHEMA,
    notes: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 300 } },
  },
};

/** 교정 지침 */
export const PROOF_GUIDE = [
  '[역할] 국어 시험지 사진(학생이 풀고 선생님이 채점한 것)과, 다른 모델이 그 사진을 옮겨 적은 [전사]를 대조해 고칠 곳을 찾는다.',
  '[볼 것 — 우선순위 순]',
  '1. 서식: 밑줄 <u> 의 범위(한 글자라도 넘치거나 모자라면), 굵게 <strong>, 기호 ㉠㉡·ⓐⓑ 의 자리(밑줄 앞), 〈보기〉·(가)(나) 상자,'
  + ' [A] 세로 괄호 범위(data-box="A"), 글줄 속 네모 테두리 낱말(<code>), 발문 강조어(적절하지 **않은** 등). 원본에 없는 서식은 notes 에 적는다(지우는 고침은 적용되지 않는다).',
  '2. 구조: 지문 속 문단 나눔(<p>)·시의 행(<br>)·연, 〈보기〉 안 모든 줄, 선지 수·차례.',
  '3. 줄 끝 띄어쓰기: 줄 끝에서 이어지는 낱말이 붙었는지·띄었는지.',
  '4. 손글씨: 학생 동그라미·밑줄·풀이·채점 표시가 본문에 섞여 들어갔으면 notes 에 적는다(지우는 고침은 적용되지 않는다).',
  '[규칙]',
  '- **글자를 바꾸는 수정은 사진으로 확실할 때만.** 애매하면 고치지 말고 notes 에 적는다.',
  '- edits 원소 하나 = 한 곳. target 은 [전사]의 지문 ref(P1…) 또는 문항 target 그대로(객관식·단답 구역 Q12, 서술형 구역 S2).'
  + ' field 는 "html"(지문 본문·문항 발문)'
  + ' 또는 "choice"(그 문항의 choice 번째 선지).',
  '- find 는 그 칸의 HTML 에 **정확히 한 번** 나오는 글을 앞뒤를 넉넉히 잡아 그대로 옮기고, replace 는 고친 글이다. 한 번이 아니면 적용되지 않는다.',
  '- find 는 늘 **[전사]의 처음 글**에서 찾는다(앞 고침이 만든 글을 찾지 않는다). 한 칸 안에서 자리가 겹치는 고침은 둘 다 적용되지 않는다.',
  '- 글을 지우거나(띄어쓰기 빼고 4자 이상) 서식·표 칸을 걷는 고침은 적용되지 않는다 — 그런 것은 notes 에 적는다.',
  '- marks 는 [전사]를 보지 말고 사진에서 **따로** 읽는다: 문항마다 number, essay(서술형·서답형 구역 머리 아래면 유형과 상관없이 true — 그 구역의 단답형도),'
  + ' marked_choice(학생이 고른 선지 1~5, 여럿·안 보임은 null),'
  + ' mark(○·✓ "correct", 빗금·✗ "wrong", 없음 "none"), corrected_answer(틀린 문항 옆에 고쳐 적은 답 그대로, 없으면 null).',
  '- 학생 이름·반·번호 글자는 어디에도 적지 않는다.',
].join('\n');

/**
 * 문항 target — 서술형 구역은 S, 나머지는 Q(번호가 구역마다 다시 시작해도 갈린다). 구역은 유형과 따로 든 표시도 본다(코덱스 12R).
 * @param type - 문항 유형
 * @param number - 인쇄 번호
 * @param essaySection - 인쇄된 서술형 구역 표시(전사의 essay_section)
 * @returns 'Q12' / 'S2'
 */
export function proofTarget(type: string, number: number, essaySection: boolean | undefined): string {
  return `${inEssaySection(type, essaySection) ? 'S' : 'Q'}${number}`;
}

const inRange = (page: number, range: ProofPageRange | undefined) => !range || (page >= range.first && page <= range.last);

/**
 * 교정에 보낼 전사(짧은 이름으로). 범위를 주면 그 쪽에서 **시작하는** 지문·문항만 싣는다(지문 ref 는 전체 차례 그대로).
 * @param merged - 합친 전사
 * @param range - 이 교정이 맡는 쪽(없으면 전부)
 * @returns JSON 으로 실을 값
 */
export function proofPayload(merged: Pick<MergeResult, 'passages' | 'problems'>, range?: ProofPageRange): Record<string, unknown> {
  const refOf = new Map(merged.passages.map((p, i) => [p.id, `P${i + 1}`]));
  return {
    passages: merged.passages.flatMap((p, i) => inRange(p.page_no, range) ? [{ ref: `P${i + 1}`, label: p.label, page: p.page_no, html: p.html }] : []),
    problems: merged.problems.filter((q) => q.number !== null && inRange(q.page_no, range)).map((q) => ({
      target: proofTarget(q.question_type, q.number as number, q.essay_section), type: q.question_type,
      passage: q.passage_id ? refOf.get(q.passage_id) ?? null : null, page: q.page_no, html: q.stem_html, choices: q.choices,
    })),
  };
}

/**
 * 교정 호출 내용.
 * @param merged - 합친 전사
 * @param images - 범위의 쪽 차례대로의 data URL(교정용 크기)
 * @param range - 맡는 쪽(없으면 1쪽부터 사진 수만큼)
 * @returns 호출 내용
 */
export function proofCall(merged: Pick<MergeResult, 'passages' | 'problems'>, images: string[], range?: ProofPageRange): IngestCall {
  const r = range ?? { first: 1, last: images.length };
  const head = `[사진] ${images.length}장(${r.first}쪽부터 ${r.last}쪽까지 차례대로 — [전사]의 page 가 그 쪽 번호)`;
  const prompt = `${PROOF_GUIDE}\n\n${head}\n\n[전사]\n${JSON.stringify(proofPayload(merged, r))}`;
  return { prompt, schemaName: PROOF_SCHEMA_NAME, schema: PROOF_SCHEMA, images };
}

/** 교정 편집의 선지 번호 상한(스키마 maximum 과 같다) */
const PROOF_CHOICE_MAX = 5;

function parseEdit(v: unknown): ProofEdit | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  if (typeof r.target !== 'string' || !/^(P|Q|S)\d{1,3}$/.test(r.target)) return null;
  if (r.field !== 'html' && r.field !== 'choice') return null;
  if (typeof r.find !== 'string' || !r.find || typeof r.replace !== 'string' || r.find === r.replace) return null;
  // 선지 번호는 1~5 만 — 스키마 밖 값(0·6)이 저장된 응답에 남으면 적용 때 choices[-1] 로 던져 매 재시도가 실패했다(코덱스 11R)
  const choice = Number.isInteger(r.choice) && (r.choice as number) >= 1 && (r.choice as number) <= PROOF_CHOICE_MAX ? r.choice as number : null;
  if (r.field === 'choice' && (choice === null || r.target.startsWith('P'))) return null;
  return { target: r.target, field: r.field, choice: r.field === 'choice' ? choice : null, find: r.find, replace: r.replace };
}

/**
 * 교정 응답을 읽는다.
 * @param raw - 모델 응답(JSON 글)
 * @returns 교정 결과, 모양이 깨졌으면 null
 */
export function parseProof(raw: string): ProofResult | null {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const edits = (Array.isArray(r.edits) ? r.edits.map(parseEdit) : []).filter((e): e is ProofEdit => e !== null);
  const marks = readMarks(r.marks);
  return { edits, marks, notes: cleanNotes(r.notes) };
}

/**
 * 교정 메모를 다듬는다 — 앞뒤 공백을 걷고 빈 것은 버린다(20개까지).
 * @param v - 응답의 notes 칸
 * @returns 메모
 */
export function cleanNotes(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((n) => (typeof n === 'string' && n.trim() ? [n.trim()] : [])).slice(0, 20);
}

/**
 * 글에 몇 번 나오는가(겹치지 않게).
 * @param text - 글
 * @param find - 찾을 글
 * @returns 횟수
 */
export function countOccurrences(text: string, find: string): number {
  if (!find) return 0;
  let n = 0;
  for (let i = text.indexOf(find); i !== -1; i = text.indexOf(find, i + find.length)) n += 1;
  return n;
}

/**
 * 한 칸에 고침 하나를 적용한다(정확히 한 번 나올 때만).
 * @param text - 칸의 글
 * @param edit - 고침
 * @returns 고친 글, 적용 못 하면 null
 */
export function applyEdit(text: string, edit: Pick<ProofEdit, 'find' | 'replace'>): string | null {
  return countOccurrences(text, edit.find) === 1 ? text.replace(edit.find, () => edit.replace) : null;
}

/**
 * target 이 가리키는 문항 — 같은 구역·번호가 정확히 하나일 때만.
 * @param problems - 합친 문항
 * @param target - 'Q12' / 'S2'
 * @returns 문항, 없거나 여럿이면 undefined
 */
export function problemByTarget<T extends { number: number | null; question_type: string; essay_section?: boolean }>(
  problems: readonly T[], target: string,
): T | undefined {
  const hits = problems.filter((q) => q.number !== null && proofTarget(q.question_type, q.number, q.essay_section) === target);
  return hits.length === 1 ? hits[0] : undefined;
}
