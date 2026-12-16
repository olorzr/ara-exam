import { Button } from '@/components/ui/button';

/**
 * 회차 읽기 실패 안내 — 보던 미리보기를 남긴 채 다시 읽다 실패해도 알린다. 그사이 다른 곳에서 바꿔 뽑았을 수 있어 화면은
 * 다시 읽을 때까지 [바꿔 뽑기]·[확인 완료]를 잠그므로, 왜 잠겼는지와 푸는 단추가 있어야 한다(코덱스 r162)
 * @param props.kept - 보던 미리보기가 남아 있는가
 * @param props.onRetry - 회차를 다시 읽는다
 * @returns 안내와 [다시 읽기]
 */
export default function MiniMockReadFailed({ kept, onRetry }: { kept: boolean; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <p>
        {kept
          ? '회차를 다시 읽지 못했어요. 아래는 앞서 읽은 내용이라, 다시 읽을 때까지 바꿔 뽑기와 확인을 잠가 뒀어요.'
          : '회차를 불러오지 못했어요.'}
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>다시 읽기</Button>
    </div>
  );
}
