/**
 * 파이프라인 테스트용 가짜 — RPC 클라이언트·사진 저장소·사용량·모델 응답. 테스트에서만 쓴다.
 */
import sharp from 'sharp';
import { vi } from 'vitest';
import type { AiCallRequest, AiCallResult } from '@/lib/ai/server/callTypes';
import type { JobPage, PhotoStore } from './photos';
import type { AutoIngestRpcClient } from './rpc';
import { SAMPLE_JOB_ID, SAMPLE_OWNER_ID } from './test-fixtures';
import type { UsageDeps } from './usage';

/** RPC 호출 기록 */
export interface RpcCall { fn: string; args: Record<string, unknown> }

/**
 * 함수 이름별 응답을 주는 가짜 클라이언트.
 * @param answers - 함수 이름 → 응답 data(함수면 인자로 만든다)
 * @returns 클라이언트와 호출 기록
 */
export function fakeRpc(answers: Record<string, unknown> = {}): { client: AutoIngestRpcClient; calls: RpcCall[] } {
  const calls: RpcCall[] = [];
  const defaults: Record<string, unknown> = {
    auto_ingest_save_progress: true,
    auto_ingest_yield: true,
    auto_ingest_fail: { ok: true, status: '대기', reason: 'read_failed' },
    auto_ingest_finish_draft: { ok: true, status: '확인대기', reason: null },
  };
  const client: AutoIngestRpcClient = {
    rpc: async (fn, args = {}) => {
      calls.push({ fn, args });
      const answer = fn in answers ? answers[fn] : defaults[fn];
      const data = typeof answer === 'function' ? (answer as (a: Record<string, unknown>) => unknown)(args) : answer;
      return { data, error: null };
    },
  };
  return { client, calls };
}

/**
 * 흰 JPEG 한 장.
 * @param width - 폭
 * @param height - 높이
 * @returns JPEG 바이트
 */
export async function whiteJpeg(width = 200, height = 280): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#ffffff' } }).jpeg().toBuffer();
}

/**
 * 쪽 목록.
 * @param count - 쪽 수
 * @returns 쪽
 */
export async function fakePages(count: number): Promise<JobPage[]> {
  const jpeg = await whiteJpeg();
  return Array.from({ length: count }, (_, i) => ({
    n: i + 1, jpeg, width: 200, height: 280, transcribeUrl: `data:image/jpeg;base64,p${i + 1}`,
  }));
}

/**
 * 올리기 행·사진을 주는 가짜 저장소.
 * @param count - 쪽 수
 * @param analysisId - 올리기 행의 분석 id(묶인 작업·올린 사람은 견본 작업 행 그대로)
 * @returns 저장소
 */
export async function fakeStore(count: number, analysisId: string): Promise<PhotoStore> {
  const jpeg = await whiteJpeg();
  return {
    readUpload: async () => ({ analysisId, pageCount: count, ingestJobId: SAMPLE_JOB_ID, createdBy: SAMPLE_OWNER_ID }),
    download: async () => jpeg,
  };
}

/**
 * 문항 하나(전사 응답 items 의 한 칸).
 * @param number - 문항 번호
 * @param page - 쪽
 * @returns 항목
 */
export function ocrItem(number: number, page: number): Record<string, unknown> {
  return {
    kind: 'problem', ref: `Q${number}`, page, box: { column: 1, top: 0.1, bottom: 0.3 }, passage_ref: null, number,
    label: null, works: [], html: '', continued: false, continues: false, question_type: '객관식',
    stem_html: `<p>${number}번 물음은?</p>`, choices: ['가', '나', '다', '라', '마'], answer: null, has_figure: false,
    figures: [], area_path: ['문학'], unit_path: [], grammar_paths: [],
  };
}

/**
 * 전사 응답 글.
 * @param items - 항목
 * @param marks - 채점 표식
 * @returns JSON 글
 */
export function ocrRaw(items: unknown[], marks: unknown[] = []): string {
  return JSON.stringify({ items, warnings: [], marks, name_boxes: [] });
}

/** 모델 응답을 정하는 함수 — 요청을 보고 결과를 고른다 */
export type FakeModel = (req: AiCallRequest) => AiCallResult;

const USAGE = { inputTokens: 1, cachedInputTokens: 0, outputTokens: 1 };

/**
 * 성공 응답.
 * @param text - 응답 글
 * @returns 호출 결과
 */
export function okResult(text: string): AiCallResult {
  return { ok: true, text, model: 'm', usage: USAGE };
}

/**
 * 사용량 가짜(확인은 늘 통과, 모델은 주어진 함수).
 * @param model - 모델 응답
 * @returns 의존
 */
export function fakeUsage(model: FakeModel): UsageDeps {
  return {
    check: vi.fn(async () => ({ ok: true as const, counted: true })),
    record: vi.fn(async () => true),
    callers: { openai: vi.fn(async (req: AiCallRequest) => model(req)), claude: vi.fn(async (req: AiCallRequest) => model(req)) },
  };
}
