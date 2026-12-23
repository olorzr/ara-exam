import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_TASKS, AI_TASK_TIMEOUT_MS, DRAFT_CLIENT_GRACE_MS } from '../tasks';
import { TASK_RUN, usageFeatureOf } from './tasks';
import { AUTO_INGEST_FEATURES } from '@/lib/auto-ingest/runs';

/** 관리자센터 사본 — 있으면 회사 나눔을 글자로 대조한다(같은 맥에서만 돈다) */
const ARA_EXAM_FEATURES = join(process.cwd(), '..', 'Ara-system', 'app', 'lib', 'ai', 'examFeatures.ts');

function araSystemProviders(): Record<string, string> | null {
  let text: string;
  try {
    text = readFileSync(ARA_EXAM_FEATURES, 'utf8');
  } catch {
    return null;
  }
  const block = /EXAM_AI_FEATURE_PROVIDER = \{([\s\S]*?)\}/.exec(text)?.[1] ?? '';
  return Object.fromEntries([...block.matchAll(/(exam_\w+): '(openai|claude)'/g)].map((m) => [m[1], m[2]]));
}

describe('작업표', () => {
  it('모든 작업에 설정이 있고 시한은 라우트 함수 상한(maxDuration) 안이다 — 확인·기록 몫 30초를 남긴다', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/ai/draft/route.ts'), 'utf8');
    const maxDurationMs = Number(/export const maxDuration = (\d+);/.exec(route)?.[1]) * 1000;
    expect(maxDurationMs).toBeGreaterThan(0);
    expect(maxDurationMs).toBeLessThanOrEqual(800_000); // Vercel Pro + Fluid 상한
    for (const task of AI_TASKS) {
      expect(TASK_RUN[task].timeoutMs).toBe(AI_TASK_TIMEOUT_MS[task]);
      expect(TASK_RUN[task].timeoutMs + 30_000).toBeLessThanOrEqual(maxDurationMs);
      // 화면은 서버 시한 + 여유만큼 기다린다 — 그 사이 올리기가 끝나야 하므로 함수 상한 안이어야 뜻이 있다
      expect(TASK_RUN[task].timeoutMs + DRAFT_CLIENT_GRACE_MS).toBeLessThanOrEqual(maxDurationMs);
    }
  });

  it('프린트 3쪽 묶음 읽기는 예전 코덱스 예산(90초 + 쪽마다 120초)을 그대로 받는다', () => {
    expect(AI_TASK_TIMEOUT_MS.print_ocr).toBeGreaterThanOrEqual(90_000 + 120_000 * 3);
  });

  it('전사(프린트·지문 읽기)는 지피티를 높은 노력으로 부른다 — 낮은 노력이면 글자가 바뀐다', () => {
    expect(TASK_RUN.print_ocr).toMatchObject({ provider: 'openai', effort: 'high', images: true });
    expect(TASK_RUN.passage_continue).toMatchObject({ provider: 'openai', effort: 'high', images: true });
  });

  it('문답 나누기도 옮겨 적는 일이라 높은 노력이다', () => {
    expect(TASK_RUN.print_qa_split).toMatchObject({ provider: 'openai', effort: 'high' });
  });

  it('클로드 출력 상한은 생각 몫까지 넉넉하되 모델 최대(128k) 안쪽이다', () => {
    for (const task of AI_TASKS) {
      if (TASK_RUN[task].provider !== 'claude') continue;
      expect(TASK_RUN[task].maxOutputTokens).toBeGreaterThanOrEqual(16_000);
      expect(TASK_RUN[task].maxOutputTokens).toBeLessThanOrEqual(128_000);
    }
  });

  it('관리자센터 사용량 창구의 회사 나눔과 같다', () => {
    const ara = araSystemProviders();
    if (!ara) return; // 관리자센터 저장소가 없는 곳(CI)에서는 건너뛴다
    for (const task of AI_TASKS) expect(ara[usageFeatureOf(task)]).toBe(TASK_RUN[task].provider);
    // 문제은행 자동 적재 기능(exam_bank_*)은 화면 작업이 아니라 크론 전용 — 대조는 auto-ingest/runs.test 가 맡는다
    const autoIngest = new Set<string>(Object.values(AUTO_INGEST_FEATURES));
    const screenKeys = Object.keys(ara).filter((k) => !autoIngest.has(k));
    expect(screenKeys.sort()).toEqual(AI_TASKS.map(usageFeatureOf).sort());
  });
});
