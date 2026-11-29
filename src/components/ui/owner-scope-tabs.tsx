'use client';

import type { ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  OWNER_SCOPE_LABELS, OWNER_SCOPES, parseOwnerScope, type OwnerScope,
} from '@/lib/owner-scope';

interface OwnerScopeTabsProps {
  value: OwnerScope;
  onChange: (scope: OwnerScope) => void;
  /** 고른 탭의 목록 */
  children: ReactNode;
  /**
   * 탭 이름 옆 숫자(찾는 동안 몇 개가 찾아졌는가) — 문제지 목록만 쓴다. 안 주면 탭 마크업·이름이 예전 그대로다
   * (학교 프린트 목록과 공용이다).
   */
  counts?: Partial<Record<OwnerScope, string>>;
  /**
   * 좁은 창 안에서 탭 줄과 탭 이름이 줄을 바꾼다 — 문제지 빼기 고르기 창이 쓴다(코덱스 14R: 휴대폰에서 글자를 키우면 가로 넘침을 막은
   * 창 안에서 '다른 선생님이 만든 것' 이 잘렸다). 안 주면 예전 그대로다(목록 화면 공용).
   */
  wrap?: boolean;
}

/**
 * '내가 만든 것 / 다른 선생님이 만든 것' 탭 — 문제지 조합·학교 프린트 시험지 목록이 쓴다.
 *
 * 두 탭이 보여 주는 것은 **같은 목록의 다른 조회**라 목록은 한 벌이다. 그래도 패널은 탭마다
 * `TabsContent` 로 둔다 — 탭과 패널이 ARIA 로 이어져야 스크린리더가 무엇을 여는지 안다
 * (ArchiveSidePanel 과 같은 규약). 목록은 고른 탭의 패널에만 그린다.
 */
export function OwnerScopeTabs({ value, onChange, children, counts, wrap = false }: OwnerScopeTabsProps) {
  return (
    <Tabs
      value={value}
      onValueChange={(next) => {
        const scope = parseOwnerScope(next);
        if (scope) onChange(scope);
      }}
    >
      <TabsList className={wrap ? 'h-auto max-w-full flex-wrap group-data-horizontal/tabs:h-auto' : undefined}>
        {OWNER_SCOPES.map((scope) => (
          <TabsTrigger
            key={scope} value={scope}
            // 줄 바꿈일 때는 제 너비를 지키고(flex-1 이면 글자 한 줄로 쪼그라든다) 띄어쓰기에서만 꺾는다
            className={wrap ? 'h-auto max-w-full flex-none px-3 py-1.5 text-left whitespace-normal break-keep' : 'px-3'}
          >
            {OWNER_SCOPE_LABELS[scope]}
            {counts?.[scope] !== undefined && (
              <span className="ml-1.5 font-label text-[11px] font-bold text-gray-400 tabular-nums">
                {counts[scope]}<span className="sr-only">개</span>
              </span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      {OWNER_SCOPES.map((scope) => (
        <TabsContent key={scope} value={scope}>
          {scope === value ? children : null}
        </TabsContent>
      ))}
    </Tabs>
  );
}
