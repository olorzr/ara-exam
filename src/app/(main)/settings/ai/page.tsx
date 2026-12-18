'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAiEnabled } from '@/hooks/useAiEnabled';
import AiUsageCard from '@/components/ai/AiUsageCard';
import { PageTitle } from '@/components/magazine';

/**
 * 학원 AI (`/settings/ai`).
 *
 * 2026-12-18 부터 AI 는 학원 서버가 학원 키로 부른다 — 선생님 컴퓨터에 설치할 것이 없다.
 * 이 화면은 이번 달 선생님 몫 사용량만 보여 준다(관리자센터 선생님 AI 와 같은 한도).
 */
export default function AiSettingsPage() {
  const ai = useAiEnabled();

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="border-b-2 border-ink pb-3">
        <PageTitle eyebrow="SETTINGS">학원 AI</PageTitle>
        <p className="mt-1 text-sm text-gray-500">
          프린트 읽기·문항 만들기 같은 AI 기능은 학원 서버가 학원 계정으로 불러요. 설치할 것이 없어요.
          예전에 설치한 &lsquo;ARA AI&rsquo; 프로그램은 지워도 돼요.
        </p>
      </div>

      {!ai.enabled ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-gray-500">
            아직 열리지 않은 기능이에요. 준비가 되면 안내드릴게요.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">이번 달 사용량</CardTitle>
          </CardHeader>
          <CardContent>
            <AiUsageCard />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
