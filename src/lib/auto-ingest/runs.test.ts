import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_TASKS } from '@/lib/ai/tasks';
import { usageFeatureOf } from '@/lib/ai/server/tasks';
import {
  AUTO_INGEST_FEATURES, CRON_BUDGET_MS, CRON_MAX_DURATION_S, INGEST_RUNS, PROOF_RUN, RUN_MARGIN_MS, TRANSCRIBE_RUN,
  fitsBudget,
} from './runs';

/** 관리자센터 저장소 — env 로 바꿀 수 있다(본 폴더가 뒤처졌으면 worktree 를 가리킨다) */
const ARA_SYSTEM_DIR = process.env.ARA_SYSTEM_DIR || '/Users/ara/Projects/Ara-system';

function araSystemProviders(): Record<string, string> | null {
  try {
    const text = readFileSync(join(ARA_SYSTEM_DIR, 'app', 'lib', 'ai', 'examFeatures.ts'), 'utf8');
    const block = /EXAM_AI_FEATURE_PROVIDER = \{([\s\S]*?)\}/.exec(text)?.[1] ?? '';
    return Object.fromEntries([...block.matchAll(/(exam_\w+): '(openai|claude)'/g)].map((m) => [m[1], m[2]]));
  } catch {
    return null;
  }
}

describe('자동 적재 실행 설정', () => {
  it('전사는 지피티(높은 노력), 교정은 클로드다', () => {
    expect(TRANSCRIBE_RUN).toMatchObject({ provider: 'openai', model: 'gpt-6.1-terra', effort: 'high' });
    expect(PROOF_RUN).toMatchObject({ provider: 'claude', model: 'claude-sonnet-5-5' });
    // 클로드 SDK 기본 fetch 는 응답 머리를 300초까지만 기다린다 — 교정 시한은 그 안이어야 한다
    expect(PROOF_RUN.timeoutMs).toBeLessThanOrEqual(280_000);
  });

  it('브라우저 작업표(AI_TASKS)에 없다 — /api/ai/draft 로 불릴 수 없다', () => {
    const browserFeatures = AI_TASKS.map(usageFeatureOf);
    for (const f of Object.values(AUTO_INGEST_FEATURES)) expect(browserFeatures).not.toContain(f);
  });

  it('모든 단계가 한 실행 예산 안에서 시작될 수 있고, 예산은 함수 상한 안이다', () => {
    expect(CRON_BUDGET_MS).toBeLessThan(CRON_MAX_DURATION_S * 1000);
    for (const run of INGEST_RUNS) expect(run.timeoutMs + RUN_MARGIN_MS).toBeLessThanOrEqual(CRON_BUDGET_MS);
  });

  it('남은 시간이 시한 + 여유보다 작으면 시작하지 않는다', () => {
    expect(fitsBudget(PROOF_RUN, PROOF_RUN.timeoutMs + RUN_MARGIN_MS)).toBe(true);
    expect(fitsBudget(PROOF_RUN, PROOF_RUN.timeoutMs + RUN_MARGIN_MS - 1)).toBe(false);
  });

  it('라우트 maxDuration 이 상수와 같다', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/cron/auto-ingest/route.ts'), 'utf8');
    expect(Number(/export const maxDuration = (\d+);/.exec(route)?.[1])).toBe(CRON_MAX_DURATION_S);
  });

  it('관리자센터 사용량 창구의 회사 나눔과 같다(그 파일에 기능이 있을 때)', () => {
    const ara = araSystemProviders();
    if (!ara) return; // 관리자센터 저장소가 없는 곳(CI)
    for (const run of INGEST_RUNS) {
      if (!(run.feature in ara)) continue; // 관리자센터 쪽이 아직 배포 전인 체크아웃
      expect(ara[run.feature]).toBe(run.provider);
    }
  });
});
