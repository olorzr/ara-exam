import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ReviewFieldContext } from '@/hooks/useReviewField';
import { UNREAD_CHOICE, UNREAD_HTML } from '@/lib/auto-ingest/unread';
import BodyEditPanel from './BodyEditPanel';

vi.mock('next/dynamic', () => ({
  default: () => function Editor({ value, onChange, ariaLabel }: { value: string; onChange: (v: string) => void; ariaLabel: string }) {
    return <textarea aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} />;
  },
}));

const setup = (over: Partial<Parameters<typeof BodyEditPanel>[0]> = {}) => {
  const report = vi.fn();
  const onHtml = vi.fn(() => true);
  const onChoices = vi.fn(() => true);
  function Host() {
    const [epoch, setEpoch] = useState(0);
    return (
      <ReviewFieldContext.Provider value={{ epoch, report }}>
        <button type="button" onClick={() => setEpoch((e) => e + 1)}>되돌리기 흉내</button>
        <BodyEditPanel id="q" label="5번" html="<p>물음</p>" choices={['가', '나']} onHtml={onHtml} onChoices={onChoices} disabled={false} {...over} />
      </ReviewFieldContext.Provider>
    );
  }
  render(<Host />);
  fireEvent.click(screen.getByRole('button', { name: '5번 본문 고치기' }));
  return { report, onHtml, onChoices, bump: () => fireEvent.click(screen.getByRole('button', { name: '되돌리기 흉내' })) };
};
const type = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const apply = () => fireEvent.click(screen.getByRole('button', { name: '반영' }));

describe('BodyEditPanel', () => {
  it('고친 쪽만 넘기고 닫는다 — 고치는 동안은 넣기를 잠그게 알린다', () => {
    const { report, onHtml, onChoices } = setup();
    expect((screen.getByRole('button', { name: '반영' }) as HTMLButtonElement).disabled).toBe(true);
    type('5번 3번 선지', '다');
    expect(report).toHaveBeenLastCalledWith('body-q', 'pending');
    apply();
    expect(onHtml).not.toHaveBeenCalled();
    expect(onChoices).toHaveBeenCalledWith(['가', '나', '다']);
    expect(screen.queryByRole('button', { name: '반영' })).toBeNull();
    expect(report).toHaveBeenLastCalledWith('body-q', 'clean');
  });

  it('못 읽은 본문은 빈칸으로, 못 읽은 선지는 자리 글 그대로 — 다른 선지만 고치면 그 자리가 남는다', () => {
    const { onChoices } = setup({ html: UNREAD_HTML, choices: ['가', '나', UNREAD_CHOICE] });
    expect((screen.getByLabelText('5번 본문') as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText('5번 3번 선지') as HTMLInputElement).value).toBe(UNREAD_CHOICE);
    type('5번 1번 선지', '갸');
    apply();
    expect(onChoices).toHaveBeenCalledWith(['갸', '나', UNREAD_CHOICE]);
  });

  it('선지에 친 꺾쇠는 글자로 넘기고 안 고친 선지는 그대로 둔다', () => {
    const { onChoices } = setup({ choices: ['<u>가</u>', 'a &lt; b'] });
    expect((screen.getByLabelText('5번 2번 선지') as HTMLInputElement).value).toBe('a < b');
    type('5번 3번 선지', 'A<B>C');
    apply();
    expect(onChoices).toHaveBeenCalledWith(['<u>가</u>', 'a &lt; b', 'A&lt;B&gt;C']);
  });

  it('편집기가 버린 표시가 있으면 묻고, 아니라고 하면 반영하지 않는다', () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onHtml } = setup({ html: '<p><span style="background-color: yellow">가</span> 나</p>' });
    type('5번 본문', '<p>다음 가 나</p>');
    apply();
    expect(ask.mock.calls[0][0]).toContain('배경색');
    expect(onHtml).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    apply();
    expect(onHtml).toHaveBeenCalledWith('<p>다음 가 나</p>');
    ask.mockRestore();
  });

  it('열려 있는 동안은 안 고쳤어도 넣기를 잠근다', () => {
    const { report } = setup();
    expect(report).toHaveBeenLastCalledWith('body-q', 'pending');
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(report).toHaveBeenLastCalledWith('body-q', 'clean');
  });

  it('끝 선지를 비우면 정말 없는지 묻는다', () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onChoices } = setup({ choices: ['가', '나', UNREAD_CHOICE] });
    type('5번 3번 선지', '');
    apply();
    expect(ask.mock.calls[0][0]).toContain('3개에서 2개로');
    expect(onChoices).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    apply();
    expect(onChoices).toHaveBeenCalledWith(['가', '나']);
    ask.mockRestore();
  });

  it('열면 편집 자리로, 취소하면 단추로 초점이 간다', () => {
    setup();
    expect(document.activeElement).toBe(screen.getByRole('group', { name: '5번 본문 고치기' }));
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '5번 본문 고치기' }));
  });

  it('거절되면 까닭을 알리고 친 글을 남긴다', () => {
    const { onHtml } = setup();
    type('5번 본문', '<p>새 물음</p>');
    type('5번 1번 선지', '');
    apply();
    expect(screen.getByRole('alert').textContent).toContain('선지');
    // 선지가 틀리면 본문도 넘기지 않는다 — [취소] 해도 본문만 고친 것에 남았다
    expect(onHtml).not.toHaveBeenCalled();
    expect((screen.getByLabelText('5번 본문') as HTMLTextAreaElement).value).toBe('<p>새 물음</p>');
  });

  it('고친 것 되돌리기를 하면 닫힌다 · 지문은 선지 칸이 없다', () => {
    const { bump } = setup({ choices: undefined, onChoices: undefined });
    expect(screen.queryByLabelText('5번 1번 선지')).toBeNull();
    bump();
    expect(screen.queryByLabelText('5번 본문')).toBeNull();
  });
});
