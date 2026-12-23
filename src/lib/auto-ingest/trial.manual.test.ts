// @vitest-environment node
/**
 * 자동 적재 시험 실행(손으로만) — 은행에 이미 있는 시험의 쪽 사진(`exam-problem-bank` 의 sources/{id}/pages/)으로
 * 초안만 만들고, 이미 있는 전사와 견줘 찍는다. DB·은행에는 아무것도 쓰지 않는다(진행 저장은 메모리 가짜).
 * ⚠️ 실제 AI 를 부른다(학원 키 · 비용이 든다). 사용량 창구(check·record)는 부르지 않는다 — 비용은 토큰으로 찍는다.
 *
 * 실행: AUTO_INGEST_TRIAL_SOURCE=<출처 id> npx vitest run src/lib/auto-ingest/trial.manual.test.ts
 *   필요한 환경: NEXT_PUBLIC_SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY(읽기만) · OPENAI_API_KEY · ANTHROPIC_API_KEY
 *   결과 저장(선택): AUTO_INGEST_TRIAL_OUT=<파일> — 묶음 읽기·교정·초안을 JSON 으로 남긴다(시험지 글이 들어 있다 — 저장소 밖에만)
 *   단가(선택): AUTO_INGEST_TRIAL_PRICES='{"모델":{"in":달러/백만,"cached":…,"out":…}}'
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { callClaude } from '@/lib/ai/server/anthropic';
import type { AiCallRequest, AiCallResult, TokenUsage } from '@/lib/ai/server/callTypes';
import { callOpenAi } from '@/lib/ai/server/openai';
import { sourcePagePath, PROBLEM_BANK_BUCKET } from '@/lib/problem-bank/storage-paths';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { assembleDraft } from './assemble';
import { runHeader, runTranscribe, type StepContext } from './pipeline-steps';
import { runProof } from './proof-steps';
import { fakeRpc } from './pipeline-test-kit';
import { pagesFromBuffers } from './photos';
import { photoSourceMeta } from './transcribe';
import type { AutoIngestDraft, JobIdentity } from './types';
import type { UsageDeps } from './usage';

const SOURCE_ID = process.env.AUTO_INGEST_TRIAL_SOURCE ?? '';
const TRIAL_TIMEOUT_MS = 3_600_000;

interface BankSource { identity: JobIdentity; textbook: string | null; pageCount: number }
interface BankRows { problems: Array<{ number: number | null; text: string; figures: number }>; passages: Array<{ text: string; figures: number }> }
interface Tokens { [model: string]: TokenUsage }

async function readSource(id: string): Promise<BankSource> {
  const { data, error } = await supabaseAdmin.from('problem_sources')
    .select('school_name, year, grade, semester, exam_type, textbook, page_count').eq('id', id).single();
  if (error || !data) throw new Error('출처를 못 읽음');
  const row = data as Record<string, unknown>;
  const identity: JobIdentity = {
    schoolName: String(row.school_name), year: Number(row.year), grade: String(row.grade),
    semester: Number(String(row.semester).replace('학기', '')), examType: String(row.exam_type),
  };
  return { identity, textbook: row.textbook ? String(row.textbook) : null, pageCount: Number(row.page_count) };
}

async function readPages(id: string, count: number) {
  const buffers = await Promise.all(Array.from({ length: count }, async (_, i) => {
    const { data, error } = await supabaseAdmin.storage.from(PROBLEM_BANK_BUCKET).download(sourcePagePath(id, i + 1));
    if (error || !data) throw new Error(`${i + 1}쪽을 못 읽음`);
    return Buffer.from(await data.arrayBuffer());
  }));
  const pages = await pagesFromBuffers(buffers);
  if (!pages) throw new Error('쪽 사진을 못 맞춤');
  return pages;
}

const filled = (paths: unknown) => (Array.isArray(paths) ? paths.filter((p) => typeof p === 'string' && p).length : 0);

async function readBank(id: string): Promise<BankRows> {
  const [p, q] = await Promise.all([
    supabaseAdmin.from('passages').select('html, figure_paths, page_no').eq('source_id', id).order('page_no'),
    supabaseAdmin.from('problems').select('number, stem_html, choices, figure_paths').eq('source_id', id).order('number'),
  ]);
  if (p.error || q.error) throw new Error('은행 전사를 못 읽음');
  return {
    passages: (p.data ?? []).map((r: Record<string, unknown>) => ({ text: plain(String(r.html)), figures: filled(r.figure_paths) })),
    problems: (q.data ?? []).map((r: Record<string, unknown>) => ({
      number: typeof r.number === 'number' ? r.number : null,
      text: plain(`${String(r.stem_html)}${Array.isArray(r.choices) ? r.choices.join('') : ''}`),
      figures: filled(r.figure_paths),
    })),
  };
}

/** 태그·참조·공백을 걷은 글 */
function plain(html: string): string {
  return html.replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/gi, '').replace(/\s+/g, '').normalize('NFC');
}

/** 두 글자 묶음 Dice 계수(0~1) */
function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i += 1) grams.set(a.slice(i, i + 2), (grams.get(a.slice(i, i + 2)) ?? 0) + 1);
  let hit = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const g = b.slice(i, i + 2);
    const n = grams.get(g) ?? 0;
    if (n > 0) { hit += 1; grams.set(g, n - 1); }
  }
  return (2 * hit) / (a.length + b.length - 2);
}

function trialUsage(tokens: Tokens): UsageDeps {
  const counted = (call: (req: AiCallRequest) => Promise<AiCallResult>) => async (req: AiCallRequest) => {
    const res = await call(req);
    if (res.usage) {
      const t = tokens[req.model] ?? { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
      tokens[req.model] = {
        inputTokens: t.inputTokens + res.usage.inputTokens, cachedInputTokens: t.cachedInputTokens + res.usage.cachedInputTokens,
        outputTokens: t.outputTokens + res.usage.outputTokens,
      };
    }
    return res;
  };
  return {
    check: async () => ({ ok: true }), record: async () => true,
    callers: { openai: counted(callOpenAi), claude: counted(callClaude) },
  };
}

function costLine(tokens: Tokens): string {
  let prices: Record<string, { in: number; cached: number; out: number }> = {};
  try { prices = JSON.parse(process.env.AUTO_INGEST_TRIAL_PRICES ?? '{}'); } catch { prices = {}; }
  return Object.entries(tokens).map(([model, t]) => {
    const p = prices[model];
    const usd = p ? ((t.inputTokens - t.cachedInputTokens) * p.in + t.cachedInputTokens * p.cached + t.outputTokens * p.out) / 1e6 : null;
    return `${model}: 입력 ${t.inputTokens}(캐시 ${t.cachedInputTokens}) · 출력 ${t.outputTokens}${usd === null ? '' : ` · $${usd.toFixed(3)}`}`;
  }).join('\n');
}

function compare(draft: AutoIngestDraft, bank: BankRows): string[] {
  const byNumber = new Map(bank.problems.map((q) => [q.number, q]));
  const qScores = draft.problems.map((q) => {
    const mine = plain(`${q.html}${q.choices.join('')}`);
    const theirs = byNumber.get(q.number);
    return theirs ? similarity(mine, theirs.text) : 0;
  });
  const pScores = draft.passages.map((p, i) => (bank.passages[i] ? similarity(plain(p.html), bank.passages[i].text) : 0));
  const stat = (xs: number[]) => (xs.length === 0 ? '없음'
    : `평균 ${(xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(3)} · 최저 ${Math.min(...xs).toFixed(3)}`);
  const figs = (xs: Array<{ figures: number }>) => xs.reduce((s, x) => s + x.figures, 0);
  const mineFigs = draft.passages.reduce((s, p) => s + p.figures.length, 0) + draft.problems.reduce((s, q) => s + q.figures.length, 0);
  return [
    `문항 수: 초안 ${draft.problems.length} / 은행 ${bank.problems.length}${draft.problems.length === bank.problems.length ? ' (같음)' : ' (다름)'}`,
    `지문 수: 초안 ${draft.passages.length} / 은행 ${bank.passages.length}${draft.passages.length === bank.passages.length ? ' (같음)' : ' (다름)'}`,
    `문항 글자 일치율: ${stat(qScores)}`,
    `지문 글자 일치율: ${stat(pScores)}`,
    `그림 자리: 초안 ${mineFigs} / 은행 ${figs(bank.passages) + figs(bank.problems)}`,
    `경고: ${draft.warnings.length}건 (막음 ${draft.warnings.filter((w) => w.level === 'block').length})`,
  ];
}

/** 막는 경고를 코드마다 묶어 — 멀쩡한 시험지가 무엇 때문에 잠기는지 본다 */
function blockLines(draft: AutoIngestDraft): string[] {
  const byCode = new Map<string, string[]>();
  for (const w of draft.warnings.filter((x) => x.level === 'block')) byCode.set(w.code, [...(byCode.get(w.code) ?? []), w.target?.label ?? '-']);
  return [...byCode].map(([code, at]) => `  막음 ${code} ×${at.length}: ${at.join(', ')}`);
}

describe.skipIf(!SOURCE_ID)('자동 적재 시험 실행(손으로만)', () => {
  it('은행 쪽 사진으로 초안을 만들고 기존 전사와 견준다', async () => {
    const started = Date.now();
    const source = await readSource(SOURCE_ID);
    const pages = await readPages(SOURCE_ID, source.pageCount);
    const tokens: Tokens = {};
    const ctx: StepContext = {
      client: fakeRpc().client, jobId: 'trial', token: 'trial', ownerId: 'trial', batches: {}, pages,
      deadlineMs: Number.MAX_SAFE_INTEGER, now: Date.now, usage: trialUsage(tokens),
    };
    const times: string[] = [];
    const timed = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
      const t0 = Date.now();
      const out = await fn();
      times.push(`${name} ${((Date.now() - t0) / 1000).toFixed(1)}초`);
      return out;
    };
    const header = await timed('머리글', () => runHeader(ctx));
    const meta = photoSourceMeta(source.identity, null, source.textbook);
    const batches = await timed('전사', () => runTranscribe(ctx, meta));
    if (!batches.ok) throw new Error(`전사 멈춤: ${batches.stop}`);
    const proof = await timed('교정', () => runProof(ctx, batches.value));
    if (!proof.ok) throw new Error(`교정 멈춤: ${proof.stop}`);
    const { draft } = assembleDraft({
      identity: source.identity, subject: null, textbook: source.textbook, batches: batches.value, proof: proof.value,
      pages: pages.map((p) => ({ n: p.n, width: p.width, height: p.height })),
    });
    const out = process.env.AUTO_INGEST_TRIAL_OUT;
    if (out) writeFileSync(out, JSON.stringify({ batches: batches.value, proof: { ...proof.value, marks: [...(proof.value?.marks ?? [])] }, draft }, null, 1));
    const lines = [
      `[시험 실행] 출처 ${SOURCE_ID} · ${pages.length}쪽 · 머리글 ${header.ok && header.value ? '읽음' : '못 읽음'}`,
      ...compare(draft, await readBank(SOURCE_ID)),
      ...blockLines(draft),
      `시간: ${times.join(' · ')} · 전체 ${((Date.now() - started) / 1000).toFixed(1)}초`,
      `비용(토큰):\n${costLine(tokens)}`,
    ];
    process.stdout.write(`${lines.join('\n')}\n`);
    expect(draft.problems.length).toBeGreaterThan(0);
  }, TRIAL_TIMEOUT_MS);
});
