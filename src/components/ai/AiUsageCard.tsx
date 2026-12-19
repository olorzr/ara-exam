'use client';

import { useEffect, useState } from 'react';
import { authFetch } from '@/lib/auth-fetch';
import { aiErrorMessage } from '@/lib/ai/errors';

/** 회사별 사용률 */
interface ProviderUsage {
  provider: 'openai' | 'claude';
  percent: number;
  blocked: boolean;
  resetsOn: string | null;
}

type UsageState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'denied' }
  | { kind: 'ready'; counted: boolean; providers: ProviderUsage[] };

const PROVIDER_LABEL: Record<ProviderUsage['provider'], string> = {
  openai: '지피티 (프린트·지문 읽기, 문답 나누기, 어휘 뽑기)',
  claude: '클로드 (모범답안, O,X·단답형, 개념지 빈칸)',
};

/**
 * 'YYYY-MM-DD' → 'M월 D일'.
 * @param date - 날짜 글자
 * @returns 한글 날짜, 못 읽으면 null
 */
function dayLabel(date: string | null): string | null {
  const m = date ? /^\d{4}-(\d{2})-(\d{2})$/.exec(date) : null;
  return m ? `${Number(m[1])}월 ${Number(m[2])}일` : null;
}

/**
 * 학원 AI 사용량 카드 — 이번 달 선생님 몫을 회사별로 얼마나 썼는지.
 * 관리자센터와 같은 한도를 같이 쓴다(그쪽 선생님 AI 초안도 같은 몫에서 나간다).
 */
export default function AiUsageCard() {
  const [state, setState] = useState<UsageState>({ kind: 'loading' });

  useEffect(() => {
    let alive = true;
    authFetch('/api/ai/usage')
      .then(async (res) => {
        // 재직 직원이 아니면 새로 고쳐도 안 된다 — 따로 알린다(코덱스 26R)
        if (res.status === 403) {
          if (alive) setState({ kind: 'denied' });
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const json = await res.json() as { counted?: unknown; providers?: unknown };
        const providers = Array.isArray(json.providers) ? json.providers as ProviderUsage[] : [];
        if (alive) setState({ kind: 'ready', counted: json.counted === true, providers });
      })
      .catch(() => { if (alive) setState({ kind: 'failed' }); });
    return () => { alive = false; };
  }, []);

  if (state.kind === 'loading') return <p className="text-sm text-gray-500" role="status">사용량을 읽는 중…</p>;
  if (state.kind === 'denied') {
    return <p className="text-sm text-gray-500" role="status">{aiErrorMessage('access_denied')}</p>;
  }
  if (state.kind === 'failed') {
    return <p className="text-sm text-gray-500" role="status">사용량을 읽지 못했어요. 잠시 뒤 새로 고쳐 주세요.</p>;
  }
  return (
    <div className="space-y-4">
      {!state.counted && (
        <p className="text-sm text-gray-500">원장님 계정은 선생님 한도에 들지 않아요. 아래는 선생님들이 쓴 양이에요.</p>
      )}
      <ul className="space-y-3">
        {state.providers.map((p) => {
          const reset = dayLabel(p.resetsOn);
          const width = Math.min(100, Math.max(0, p.percent));
          return (
            <li key={p.provider} className="space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="text-ink">{PROVIDER_LABEL[p.provider]}</span>
                <span className={p.blocked ? 'font-semibold text-red-700' : 'text-gray-600'}>
                  {p.blocked ? '다 썼어요' : `${p.percent}% 사용`}
                  {reset ? ` · ${reset} 충전` : ''}
                </span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-gray-100"
                role="meter"
                aria-label={`${PROVIDER_LABEL[p.provider]} 사용량`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={width}
              >
                <div className={p.blocked ? 'h-full bg-red-500' : 'h-full bg-primary'} style={{ width: `${width}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
