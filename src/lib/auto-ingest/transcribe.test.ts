import { describe, expect, it } from 'vitest';
import {
  PHOTO_OCR_SCHEMA, PHOTO_RULES, batchKey, buildPhotoPrompt, parseBatchOutput, photoSourceMeta, planJobBatches, savedBatch,
  transcribeCall,
} from './transcribe';
import { SAMPLE_IDENTITY } from './test-fixtures';
import { TRANSCRIBE_RUN } from './runs';
import { toCallRequest } from './usage';
import { WORK_CANDIDATES_MAX } from './types';
import { PROBLEM_OCR_SCHEMA } from '@/lib/problem-ocr/schema';
import { OCR_MAX_WORKS_PER_ITEM } from '@/lib/problem-ocr/constants';
import { parseOcrDraft } from '@/lib/problem-ocr/parse';
import { checkChoices } from './checks';
import type { AutoIngestWarning } from './types';

const META = photoSourceMeta(SAMPLE_IDENTITY, null, null);

function item(over: Record<string, unknown>): Record<string, unknown> {
  return {
    kind: 'problem', ref: 'Q1', page: 1, box: null, passage_ref: null, number: 1, label: null, works: [], html: '',
    continued: false, continues: false, question_type: '객관식', stem_html: '<p>물음</p>',
    choices: ['가', '나', '다', '라', '마'], answer: '3', has_figure: false, figures: [], area_path: [], unit_path: [],
    grammar_paths: [], ...over,
  };
}

describe('transcribe', () => {
  it('스키마는 기출 OCR 칸에 marks·name_boxes 를 더한다', () => {
    expect(PHOTO_OCR_SCHEMA.required).toEqual(expect.arrayContaining(['items', 'warnings', 'marks', 'name_boxes']));
  });

  it('보내는 요청 스키마의 작품 칸 수는 전사 후보 상한(16) — 원본 기출 OCR 스키마는 그대로(코덱스 7R)', () => {
    const call = transcribeCall(META, [1], { index: 0, total: 1 }, ['data:a']);
    const sent = JSON.parse(JSON.stringify(toCallRequest(TRANSCRIBE_RUN, call).schema));
    expect(sent.properties.items.items.properties.works.maxItems).toBe(WORK_CANDIDATES_MAX);
    expect(sent.properties.items.items.properties.works.items).toEqual(PROBLEM_OCR_SCHEMA.properties.items.items.properties.works.items);
    expect(PROBLEM_OCR_SCHEMA.properties.items.items.properties.works.maxItems).toBe(OCR_MAX_WORKS_PER_ITEM);
    expect(sent.required).toEqual(expect.arrayContaining(['items', 'warnings', 'marks', 'name_boxes']));
  });

  it('프롬프트는 기출 OCR 프롬프트 + 사진 규칙(이름 글자는 적지 않는다)', () => {
    const prompt = buildPhotoPrompt(META, [1, 2, 3], { index: 0, total: 2 });
    expect(prompt).toContain('전사자');
    expect(prompt.endsWith(PHOTO_RULES)).toBe(true);
    expect(PHOTO_RULES).toContain('이름·학번 글자는 어디에도 적지 않는다');
    expect(prompt).toContain('검증중학교');
  });

  it('출처 메타', () => {
    expect(META).toMatchObject({ source_type: '내신기출', title: '2025 검증중학교 중2 1학기 중간', semester: '1학기' });
  });

  it('호출 내용은 이미지를 쪽 차례로 싣는다', () => {
    const call = transcribeCall(META, [1], { index: 0, total: 1 }, ['data:a']);
    expect(call).toMatchObject({ schemaName: 'exam_photo_transcription', images: ['data:a'] });
  });

  it('묶음은 3쪽 · 1쪽 겹침이고 열쇠는 저장 규칙에 맞는다', () => {
    expect(planJobBatches(5)).toEqual([[1, 2, 3], [3, 4, 5]]);
    expect(planJobBatches(1)).toEqual([[1]]);
    const key = batchKey(14, [28, 29, 30]);
    expect(key).toBe('t14-28_29_30');
    expect(key).toMatch(/^[a-z0-9_-]{1,40}$/);
  });

  it('저장한 묶음은 쪽이 같을 때만 꺼낸다', () => {
    const batches = { 't0-1_2_3': { pages: [1, 2, 3], raw: '{}' }, bad: 'x' };
    expect(savedBatch(batches, 't0-1_2_3', [1, 2, 3])).toEqual({ pages: [1, 2, 3], raw: '{}' });
    expect(savedBatch(batches, 't0-1_2_3', [1, 2])).toBeNull();
    expect(savedBatch(batches, 'bad', [1])).toBeNull();
    expect(savedBatch(batches, 'none', [1])).toBeNull();
  });

  it('응답을 읽어 정답은 버리고 표식은 남긴다', () => {
    const raw = JSON.stringify({
      items: [item({})], warnings: [],
      marks: [{ number: 1, marked_choice: 3, mark: 'correct', corrected_answer: null }], name_boxes: [],
    });
    const got = parseBatchOutput({ pages: [1], raw });
    expect(got?.draft.items[0].answer).toBeNull();
    expect(got?.extras.marks.get('1')?.markedChoice).toBe(3);
    expect(parseBatchOutput({ pages: [1], raw: 'nope' })).toBeNull();
  });

  it('모델이 준 answer 는 유형 판정 전에 버린다 — "2,4" 여도 객관식·선지 5 그대로(코덱스 14R)', () => {
    const raw = JSON.stringify({ items: [item({ answer: '2,4' })], warnings: [], marks: [], name_boxes: [] });
    const got = parseBatchOutput({ pages: [1], raw })?.draft.items[0];
    expect(got?.question_type).toBe('객관식');
    expect(got?.choices).toHaveLength(5);
    expect(got?.answer).toBeNull();
    expect(parseOcrDraft(raw, { pages: [1] })?.items[0].question_type).toBe('주관식'); // PDF 기본 동작은 그대로
  });

  it('끝 선지를 못 읽어 "" 로 오면 그 칸을 남겨 확인을 막는다 — 진짜 4지선다는 4칸 그대로(코덱스 14R)', () => {
    const raw = (choices: string[]): string => JSON.stringify({ items: [item({ choices })], warnings: [], marks: [], name_boxes: [] });
    const five = parseBatchOutput({ pages: [1], raw: raw(['가', '나', '다', '라', '']) })?.draft.items[0].choices ?? [];
    expect(five).toEqual(['가', '나', '다', '라', '']);
    const out: AutoIngestWarning[] = [];
    checkChoices(five, { kind: 'problem', label: '1번' }, out);
    expect(out.some((w) => w.code === 'choice_unread' && w.level === 'block')).toBe(true);
    expect(parseBatchOutput({ pages: [1], raw: raw(['가', '나', '다', '라']) })?.draft.items[0].choices).toHaveLength(4);
    expect(parseOcrDraft(raw(['가', '나', '다', '라', '']), { pages: [1] })?.items[0].choices).toHaveLength(4); // PDF 는 예전대로 걷는다
  });

  it('번호가 다른 두 문항이 이름표를 나눠 쓰면 뒤엣것에 새 이름표를 준다 — PDF 는 예전처럼 뒤엣것을 버린다(코덱스 15R)', () => {
    const raw = JSON.stringify({ items: [item({}), item({ number: 2 }), item({ number: 2 })], warnings: [], marks: [], name_boxes: [] });
    expect(parseBatchOutput({ pages: [1], raw })?.draft.items.map((i) => [i.ref, i.number])).toEqual([['Q1', 1], ['Q1~2', 2]]);
    expect(parseOcrDraft(raw, { pages: [1] })?.items.map((i) => i.number)).toEqual([1]);
  });

  it('새 이름표는 입력의 모든 ref 를 피한다 · 사진 경로는 항목마다 그림 자리(figure_need)를 싣는다(코덱스 16R)', () => {
    const passage = item({ kind: 'passage', ref: 'Q1~2', number: null, html: '<p>지문</p>', stem_html: '', choices: [] });
    const raw = JSON.stringify({ items: [item({}), item({ number: 2 }), passage], warnings: [], marks: [], name_boxes: [] });
    expect(parseBatchOutput({ pages: [1], raw })?.draft.items.map((i) => [i.kind, i.ref])).toEqual([
      ['problem', 'Q1'], ['problem', 'Q1~3'], ['passage', 'Q1~2'],
    ]);
    const fig = { column: 1, top: 0.1, bottom: 0.3, page: 2 };
    const stem = '<p>그림</p><figure data-figure="1"></figure><figure data-figure="2"></figure>';
    const one = (over: Record<string, unknown>) => JSON.stringify({ items: [item(over)], warnings: [], marks: [], name_boxes: [] });
    expect(parseBatchOutput({ pages: [1, 2], raw: one({ stem_html: stem, figures: [fig] }) })?.draft.items[0].figure_need).toEqual([2, 1]);
    expect(parseBatchOutput({ pages: [1], raw: one({ has_figure: true }) })?.draft.items[0].figure_need).toEqual([1]);
    expect(parseBatchOutput({ pages: [1], raw: one({}) })?.draft.items[0].figure_need).toEqual([]);
    expect(parseOcrDraft(one({ has_figure: true }), { pages: [1] })?.items[0].figure_need).toBeUndefined();
  });

  it('사진 스키마의 answer 는 null 만 받는다 — 원본 기출 OCR 스키마는 그대로', () => {
    const call = transcribeCall(META, [1], { index: 0, total: 1 }, ['data:a']);
    const sent = JSON.parse(JSON.stringify(toCallRequest(TRANSCRIBE_RUN, call).schema));
    expect(sent.properties.items.items.properties.answer).toEqual({ type: 'null' });
    expect(sent.properties.items.items.required).toContain('answer');
    expect(PROBLEM_OCR_SCHEMA.properties.items.items.properties.answer.type).toEqual(['string', 'null']);
  });
});
