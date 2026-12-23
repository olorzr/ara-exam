import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { applyDraftEdits, type DraftEdit } from '@/lib/auto-ingest/draft-edits';
import { sampleDraft } from '@/lib/auto-ingest/test-fixtures';
import ReviewDraftPanel from './ReviewDraftPanel';

vi.mock('next/dynamic', () => ({
  default: () => function Editor({ value, onChange, ariaLabel }: { value: string; onChange: (v: string) => void; ariaLabel: string }) {
    return <textarea aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} />;
  },
}));
vi.mock('@/hooks/useAuthedImages', () => ({ useAuthedImages: () => ({ urls: new Map(), failed: new Set() }) }));

it('딸린 지문이 바뀌어도 고치던 본문이 사라지지 않는다', () => {
  const start = sampleDraft();
  const move: DraftEdit = { op: 'passage', problemId: start.problems[0].id, passageKey: null };
  function Host() {
    const [draft, setDraft] = useState(start);
    const apply = () => { const r = applyDraftEdits(draft, [move]); if (r.ok) setDraft(r.draft); };
    return (
      <>
        <button type="button" onClick={apply}>지문 떼기</button>
        <ReviewDraftPanel jobId="j" draft={draft} onEdit={() => true} disabled={false} />
      </>
    );
  }
  render(<Host />);
  const open = screen.getAllByRole('button', { name: /번 본문 고치기$/ });
  fireEvent.click(open[0]);
  const body = screen.getByRole('textbox', { name: /번 본문$/ });
  fireEvent.change(body, { target: { value: '<p>고치는 중</p>' } });
  fireEvent.click(screen.getByRole('button', { name: '지문 떼기' }));
  expect((screen.getByRole('textbox', { name: /번 본문$/ }) as HTMLTextAreaElement).value).toBe('<p>고치는 중</p>');
});

it('문항을 빼면 초점이 초안 제목으로 간다(누른 단추는 카드와 함께 사라진다)', () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(<ReviewDraftPanel jobId="j" draft={sampleDraft()} onEdit={() => true} disabled={false} />);
  fireEvent.click(screen.getAllByRole('button', { name: /문항 빼기$/ })[0]);
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: /^초안/ }));
});
