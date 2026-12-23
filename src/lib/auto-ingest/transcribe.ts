/**
 * 사진 전사(지피티) — 3쪽 묶음, 1쪽 겹침. 기존 기출 OCR 의 프롬프트·스키마·묶음 나누기·파서를 그대로 쓰고
 * 사진 전용 규칙과 칸(채점 표식·이름 칸)만 덧붙인다.
 *
 * 묶음 결과(모델 응답 원문)는 `auto_ingest_save_progress` 로 저장해, 시간 예산이 끝나 다음 실행으로 넘어가도
 * 이미 읽은 묶음은 다시 부르지 않는다(열쇠 `t{차례}-{쪽_쪽_쪽}`).
 */
import { planPageBatches } from '@/lib/problem-ocr/batch-plan';
import { OCR_BATCH_OVERLAP, OCR_PAGES_PER_BATCH, PHOTO_LABEL_MAX } from '@/lib/problem-ocr/constants';
import { parseOcrDraft } from '@/lib/problem-ocr/parse';
import { buildProblemOcrPrompt, type OcrSourceMeta } from '@/lib/problem-ocr/prompt';
import { PROBLEM_OCR_SCHEMA, type OcrDraft } from '@/lib/problem-ocr/schema';
import { AREA_TREE } from './areas';
import { scanBatchEvidence, type BatchEvidence } from './completeness-scan';
import { MARKS_SCHEMA, NAME_BOXES_SCHEMA, parsePhotoExtras, type PhotoExtras } from './photo-marks';
import { WORK_CANDIDATES_MAX, type JobIdentity } from './types';
import type { IngestCall } from './usage';

const OCR_ITEMS = PROBLEM_OCR_SCHEMA.properties.items;

/**
 * 항목 스키마 — 작품 칸 수만 전사 후보 상한(`WORK_CANDIDATES_MAX` 16)으로 덮는다. 상속값(기출 OCR 5편)이면 한 쪽에 일곱 편이
 * 실린 지문이 모델 단계에서 두 편을 잃었다(코덱스 7R — 파서·서버 합치기가 16편까지 받아도 소용없다). 원본 스키마는 그대로다.
 * 그리고 `essay_section`(인쇄된 서술형·서답형 구역 — 유형과 따로, 코덱스 12R)을 더한다. 지문 항목은 false 로 낸다.
 */
const PHOTO_ITEMS = {
  ...OCR_ITEMS,
  items: {
    ...OCR_ITEMS.items,
    required: [...OCR_ITEMS.items.required, 'essay_section'],
    properties: {
      ...OCR_ITEMS.items.properties,
      works: { ...OCR_ITEMS.items.properties.works, maxItems: WORK_CANDIDATES_MAX },
      // 머리글 뒤의 풀이 조건까지 받는다 — 상속값(40자)은 '40자 이내로 쓰라' 는 안내로 나가 조건이 말없이 잘렸다
      label: { ...OCR_ITEMS.items.properties.label, maxLength: PHOTO_LABEL_MAX },
      essay_section: { type: 'boolean' },
      // 사진엔 정답표가 없다 — 칸은 남기되(필수 목록을 그대로 쓰려고) null 만 받는다(코덱스 14R)
      answer: { type: 'null' },
    },
  },
};

/** 사진 전사 스키마 — 기출 OCR 스키마(작품 칸 수 16) + marks + name_boxes */
export const PHOTO_OCR_SCHEMA: Record<string, unknown> = {
  ...PROBLEM_OCR_SCHEMA,
  required: [...PROBLEM_OCR_SCHEMA.required, 'marks', 'name_boxes'],
  properties: { ...PROBLEM_OCR_SCHEMA.properties, items: PHOTO_ITEMS, marks: MARKS_SCHEMA, name_boxes: NAME_BOXES_SCHEMA },
};

/** 스키마 이름 */
export const PHOTO_OCR_SCHEMA_NAME = 'exam_photo_transcription';

/** 사진 규칙 — 기출 OCR 규칙 뒤에 붙는다(정답 규칙을 덮는다) */
export const PHOTO_RULES = [
  '[학생 시험지 사진 — 아래 규칙이 위 규칙보다 앞선다]',
  '- 이 이미지는 학생이 풀고 선생님이 채점한 시험지를 휴대폰으로 찍은 사진이다. 기울거나 그늘진 것은 감안해 읽는다.',
  '- **손글씨·손 표시는 본문에 옮기지 않는다.** 학생의 동그라미·밑줄·풀이·메모, 채점 표시(○ / ✓ ✗ 점수)는 html·stem_html·choices'
  + ' 어디에도 넣지 않는다. 인쇄된 글만 옮긴다. 인쇄된 밑줄과 손으로 그은 밑줄을 가른다.',
  '- answer 는 **늘 null** 이다. 정답은 아래 marks 로만 알린다.',
  '- marks 는 이 묶음에 보이는 **모든 문항**마다 하나: number(인쇄된 문항 번호), essay(서술형·서답형 구역 머리 아래의 문항이면 유형과 상관없이 true —'
  + ' 그 구역이 번호를 1부터 다시 세면 객관식 1번과 서술형 1번이 따로 있다), marked_choice(학생이 고른 선지 번호 1~5 —'
  + ' 동그라미·체크한 것. 여럿이거나 안 보이면 null), mark(문항 번호 근처 채점 표시 — ○·✓ 는 "correct", 빗금·✗ 는 "wrong",'
  + ' 없으면 "none"), corrected_answer(틀린 문항 옆에 고쳐 적은 답을 글자 그대로. 없으면 null).',
  '- 서술형·주관식도 mark 만 적고 marked_choice 는 null 이다. 학생 답안 글은 옮기지 않는다.',
  '- 문항 항목의 essay_section 은 그 문항이 "서술형"·"서답형"·"서·논술형" 같은 **따로 번호를 매기는 구역 머리 아래**에 인쇄됐으면 true'
  + ' — question_type 과 상관없다(그 구역의 단답형 주관식도 true). 그런 구역이 없거나 객관식·선택형 구역이면 false, 지문 항목은 false.'
  + ' 같은 문항의 marks.essay 와 같은 값을 쓴다.',
  '- 지문 항목의 label 에는 번호 범위와 그 뒤에 인쇄된 안내 문장·풀이 조건까지 **줄이지 말고** 그대로 적는다'
  + '(예: "[1~2] 다음 글을 읽고 물음에 답하시오. (단, ㉠은 제외할 것.)").',
  '- name_boxes 에는 학생 이름·반·번호를 적는 칸의 자리(쪽 번호와 쪽 크기 대비 0~1 의 x·y·w·h)를 적는다.'
  + ' **이름·학번 글자는 어디에도 적지 않는다.** warnings 에도 적지 않는다.',
].join('\n');

/** 저장한 묶음 결과 */
export interface BatchOutput { pages: number[]; raw: string }

/** 읽은 묶음 — evidence 는 파서를 거치기 전 날 응답에서 센 완성도 근거(completeness-scan) */
export interface ParsedBatch { pages: number[]; draft: OcrDraft; extras: PhotoExtras; evidence: BatchEvidence }

/**
 * 프롬프트에 실을 출처 정보.
 * @param id - 시험 정체
 * @param subject - 과목
 * @param textbook - 교과서
 * @returns 출처 메타
 */
export function photoSourceMeta(id: JobIdentity, subject: string | null, textbook: string | null): OcrSourceMeta {
  return {
    source_type: '내신기출',
    title: [String(id.year), id.schoolName, id.grade, `${id.semester}학기`, id.examType, subject ?? ''].filter(Boolean).join(' '),
    school_name: id.schoolName, year: String(id.year), grade: id.grade, semester: `${id.semester}학기`,
    exam_type: id.examType, publisher: '', textbook: textbook ?? '',
  };
}

/**
 * 묶음 하나의 프롬프트.
 * @param meta - 출처 메타
 * @param pages - 이 묶음의 쪽
 * @param batch - 몇 번째 묶음인가(0부터)와 전체 수
 * @returns 프롬프트
 */
export function buildPhotoPrompt(meta: OcrSourceMeta, pages: number[], batch: { index: number; total: number }): string {
  const base = buildProblemOcrPrompt({ source: meta, pages, batch, areaTree: AREA_TREE, unitTree: [], scopeUnits: [] });
  return `${base}\n\n${PHOTO_RULES}`;
}

/**
 * 묶음 하나의 호출 내용.
 * @param meta - 출처 메타
 * @param pages - 이 묶음의 쪽
 * @param batch - 차례와 전체 수
 * @param images - 쪽 차례대로의 data URL
 * @returns 호출 내용
 */
export function transcribeCall(
  meta: OcrSourceMeta, pages: number[], batch: { index: number; total: number }, images: string[],
): IngestCall {
  return { prompt: buildPhotoPrompt(meta, pages, batch), schemaName: PHOTO_OCR_SCHEMA_NAME, schema: PHOTO_OCR_SCHEMA, images };
}

/**
 * 쪽 수로 묶음을 나눈다(3쪽 · 1쪽 겹침).
 * @param pageCount - 쪽 수
 * @returns 묶음 목록
 */
export function planJobBatches(pageCount: number): number[][] {
  const pages = Array.from({ length: pageCount }, (_, i) => i + 1);
  return planPageBatches(pages, { size: OCR_PAGES_PER_BATCH, overlap: OCR_BATCH_OVERLAP });
}

/**
 * 진행 저장 열쇠.
 * @param index - 묶음 차례(0부터)
 * @param pages - 묶음의 쪽
 * @returns 열쇠(`^[a-z0-9_-]{1,40}$`)
 */
export function batchKey(index: number, pages: readonly number[]): string {
  return `t${index}-${pages.join('_')}`;
}

/**
 * 저장해 둔 묶음 결과를 꺼낸다.
 * @param batches - 작업 행의 batches
 * @param key - 열쇠
 * @param pages - 이 묶음의 쪽(같아야 쓴다)
 * @returns 결과, 없거나 모양이 다르면 null
 */
export function savedBatch(batches: Record<string, unknown>, key: string, pages: readonly number[]): BatchOutput | null {
  const v = batches[key];
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const rec = v as Record<string, unknown>;
  if (typeof rec.raw !== 'string' || !Array.isArray(rec.pages)) return null;
  if (rec.pages.length !== pages.length || rec.pages.some((p, i) => p !== pages[i])) return null;
  return { pages: [...pages], raw: rec.raw };
}

/**
 * 묶음 응답을 읽는다 — 문항·지문은 기출 OCR 파서, 표식·이름 칸은 사진 파서.
 * @param out - 묶음 결과
 * @returns 읽은 묶음, 모양이 깨졌으면 null
 */
export function parseBatchOutput(out: BatchOutput): ParsedBatch | null {
  // 작품 후보는 16편까지(동의어 합치기 전에 8편으로 자르면 진짜 작품이 빠진다 — 코덱스 6R)
  // photo: 빈 선지 칸(끝 칸 포함)을 남기고, 저장된 옛 응답의 answer 도 유형 판정 전에 버린다(코덱스 14R)
  const draft = parseOcrDraft(out.raw, { pages: out.pages, areaTree: AREA_TREE, unitTree: [], maxWorks: WORK_CANDIDATES_MAX, photo: true });
  const extras = parsePhotoExtras(out.raw, out.pages);
  if (!draft || !extras) return null;
  // 사진엔 정답표가 없다 — 모델이 규칙을 어기고 적었어도 버린다(정답은 표식으로만 정한다)
  for (const item of draft.items) item.answer = null;
  return { pages: out.pages, draft, extras, evidence: scanBatchEvidence(out.raw, out.pages) };
}
