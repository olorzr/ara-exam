import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { OmrCardChoice } from '@/hooks/useOmrCardChoice';
import type { OmrCardOption } from '@/lib/problem-paper/omr-card-advice';
import PaperOmrCardPicker from './PaperOmrCardPicker';

const C20: OmrCardOption = { id: '00000000-0000-4000-8000-000000000020', name: '객관식 20', perSheet: 20, advisable: true };
const C30: OmrCardOption = { id: '00000000-0000-4000-8000-000000000030', name: '객관식 30', perSheet: 30, advisable: true };

/** 고르기 상태 — 추천은 30칸 한 장(객관식이 없으면 추천 없음) */
function choiceOf(manual: boolean, lastObjectiveNo = 28, options: OmrCardOption[] = [C20, C30]): OmrCardChoice {
  return {
    options, failed: false, loading: false, blocksSave: false, blockReason: null,
    advice: lastObjectiveNo > 0 ? { card: C30, sheets: 1 } : null, lastObjectiveNo, manual,
    pick: vi.fn(), followAdvice: vi.fn(), cardChanged: false, keepSaved: vi.fn(), retry: vi.fn(),
  } as OmrCardChoice;
}

const card30 = { id: C30.id, name: C30.name, perSheet: 30 };

describe('PaperOmrCardPicker — 추천으로 되돌리기', () => {
  it('직접 고른 카드가 추천과 같아져도 되돌리는 단추를 남긴다(코덱스 2R)', () => {
    const choice = choiceOf(true);
    render(<PaperOmrCardPicker choice={choice} card={card30} editing={false} />);
    fireEvent.click(screen.getByRole('button', { name: '추천 따라가기' }));
    expect(choice.followAdvice).toHaveBeenCalledTimes(1);
  });

  it('직접 고른 카드가 추천과 다르면 \'추천으로\'', () => {
    const choice = choiceOf(true);
    render(<PaperOmrCardPicker choice={choice} card={{ id: C20.id, name: C20.name, perSheet: 20 }} editing={false} />);
    expect(screen.getByRole('button', { name: '추천으로' })).toBeTruthy();
  });

  it('추천을 따르는 중이면 근거만 보인다', () => {
    render(<PaperOmrCardPicker choice={choiceOf(false)} card={card30} editing={false} />);
    expect(screen.queryByRole('button', { name: /추천/ })).toBeNull();
    expect(screen.getByText(/한 장이면 돼요/)).toBeTruthy();
  });

  it('직접 고른 뒤 객관식을 다 빼 추천이 없어도 되돌리는 단추를 남긴다(코덱스 3R)', () => {
    const choice = choiceOf(true, 0);
    render(<PaperOmrCardPicker choice={choice} card={card30} editing={false} />);
    fireEvent.click(screen.getByRole('button', { name: '추천 따라가기' }));
    expect(choice.followAdvice).toHaveBeenCalledTimes(1);
  });
});

describe('PaperOmrCardPicker — 칸 수가 바뀐 카드', () => {
  it('같은 양식인데 관리자센터에서 칸 수가 바뀌었으면 다시 고르게 한다(코덱스 3R)', () => {
    const choice = choiceOf(false, 28, [C20, { ...C30, perSheet: 31 }]);
    render(<PaperOmrCardPicker choice={choice} card={card30} editing />);
    expect(screen.getByText(/30칸 → 31칸/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '바뀐 칸 수로 다시 고르기' }));
    expect(choice.pick).toHaveBeenCalledWith(C30.id);
  });

  it('같은 양식의 이름이 바뀌었으면 바뀐 이름으로 다시 고르게 한다(코덱스 29R)', () => {
    const choice = choiceOf(true, 28, [C20, { ...C30, name: '객관식 30 (새)' }]);
    render(<PaperOmrCardPicker choice={choice} card={card30} editing={false} />);
    expect(screen.getByText(/이름이 바뀌었어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '바뀐 이름으로 다시 고르기' }));
    expect(choice.pick).toHaveBeenCalledWith(C30.id);
  });

  it('칸 수가 같으면 아무 말도 없다', () => {
    render(<PaperOmrCardPicker choice={choiceOf(false)} card={card30} editing />);
    expect(screen.queryByText(/칸 →/)).toBeNull();
  });
});

describe('PaperOmrCardPicker — 카드 없음(기본 90A)', () => {
  const LEGACY: OmrCardOption = { id: '00000000-0000-4000-8000-000000000090', name: '객관식 90 (A)', perSheet: 90, advisable: false };

  it('카드가 없으면 목록의 90A 를 고른 것으로 보이지 않는다 — 90A 를 직접 고를 수 있게(코덱스 13R)', () => {
    render(<PaperOmrCardPicker choice={choiceOf(false, 0, [LEGACY])} card={undefined} editing={false} />);
    const trigger = screen.getByRole('combobox');
    expect(trigger.textContent).toContain('기본 MC90A (고르지 않음)');
    expect(trigger.textContent).not.toContain(LEGACY.name);
  });

  it('90A 를 골라 둔 문제지면 그 이름이 보인다', () => {
    const card = { id: LEGACY.id, name: LEGACY.name, perSheet: 90 };
    render(<PaperOmrCardPicker choice={choiceOf(false, 0, [LEGACY])} card={card} editing={false} />);
    expect(screen.getByRole('combobox').textContent).toContain(LEGACY.name);
  });
});

describe('PaperOmrCardPicker — 고치기에서 저장된 카드로 되돌리기(코덱스 15R)', () => {
  const changed = (over: Partial<OmrCardChoice> = {}): OmrCardChoice => ({ ...choiceOf(false), cardChanged: true, ...over });

  it('카드를 바꿨으면 저장된 카드(없으면 기본 90A)로 되돌리는 단추를 낸다', () => {
    const choice = changed();
    render(<PaperOmrCardPicker choice={choice} card={card30} editing saved={undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /저장된 카드로 되돌리기\(기본 MC90A\)/ }));
    expect(choice.keepSaved).toHaveBeenCalledTimes(1);
  });

  it('목록을 못 읽었거나 고를 카드가 없어도 단추를 낸다 — 거절된 카드를 빼고 다른 고친 것을 저장하게', () => {
    const choice = changed({ options: [], failed: true });
    const saved = { id: C20.id, name: C20.name, perSheet: 20 };
    render(<PaperOmrCardPicker choice={choice} card={card30} editing saved={saved} />);
    expect(screen.getByText(/고른 카드\(객관식 30\)를 확인하지 못했어요. 목록을 다시 읽거나 저장된 카드로 되돌려 주세요/)).toBeTruthy();
    expect(screen.queryByText(/저장돼요/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /저장된 카드로 되돌리기\(객관식 20\)/ }));
    expect(choice.keepSaved).toHaveBeenCalledTimes(1);
  });

  it('고친 카드를 확인하지 못했으면 목록을 다 읽고 0장이어도 다시 읽는 단추를 낸다(코덱스 88R)', () => {
    const choice = changed({ options: [], failed: false });
    render(<PaperOmrCardPicker choice={choice} card={card30} editing saved={undefined} />);
    expect(screen.getByText(/목록을 다시 읽거나 저장된 카드로 되돌려 주세요/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '목록 다시 읽기' }));
    expect(choice.retry).toHaveBeenCalledTimes(1);
  });

  it('고친 카드가 다시 읽은 목록에 없으면 다른 카드가 남아도 다시 읽는 단추를 낸다(코덱스 89R)', () => {
    const choice = changed({ options: [C20] });
    render(<PaperOmrCardPicker choice={choice} card={card30} editing saved={undefined} />);
    expect(screen.getByText(/고른 카드\(객관식 30\)를 목록에서 찾지 못했어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '목록 다시 읽기' }));
    expect(choice.retry).toHaveBeenCalledTimes(1);
  });

  it('고친 카드가 목록에 있으면 찾지 못했다는 알림은 없고 다시 읽는 단추는 남는다', () => {
    render(<PaperOmrCardPicker choice={changed({ options: [C20, C30] })} card={card30} editing saved={undefined} />);
    expect(screen.queryByText(/목록에서 찾지 못했어요/)).toBeNull();
    expect(screen.getAllByRole('button', { name: '목록 다시 읽기' })).toHaveLength(1);
  });

  it('만들기에서 90A 만 있는 목록이어도 다시 읽는 단추를 낸다(코덱스 91R — 그사이 만든 학원 카드를 볼 길)', () => {
    const mc90: OmrCardOption = { id: '00000000-0000-4000-8000-000000000090', name: 'MC90A', perSheet: 90, advisable: false };
    const choice = choiceOf(false, 28, [mc90]);
    render(<PaperOmrCardPicker choice={choice} card={undefined} editing={false} />);
    expect(screen.getByText(/기성 용지\(MC90A\)만 고를 수 있어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '목록 다시 읽기' }));
    expect(choice.retry).toHaveBeenCalledTimes(1);
  });

  it('목록을 못 읽었으면 다시 읽는 단추를 낸다(코덱스 19R — 멈춘 요청이 기한에 끊긴 뒤)', () => {
    const choice = { ...choiceOf(false, 28, []), failed: true } as OmrCardChoice;
    render(<PaperOmrCardPicker choice={choice} card={undefined} editing={false} />);
    fireEvent.click(screen.getByRole('button', { name: '목록 다시 읽기' }));
    expect(choice.retry).toHaveBeenCalledTimes(1);
  });

  it('만들기에서 목록을 다 읽고 0장이어도 다시 읽는 단추를 낸다(코덱스 90R — 그사이 되살린 카드를 볼 길)', () => {
    const choice = choiceOf(false, 28, []);
    render(<PaperOmrCardPicker choice={choice} card={undefined} editing={false} />);
    expect(screen.getByText(/고를 수 있는 OMR 카드가 없어요 — 이대로 저장하면 90A/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '목록 다시 읽기' }));
    expect(choice.retry).toHaveBeenCalledTimes(1);
  });

  it('고치기에서 카드를 안 바꿨어도 0장이면 다시 읽는 단추를 낸다(코덱스 90R)', () => {
    const choice = choiceOf(false, 28, []);
    render(<PaperOmrCardPicker choice={choice} card={card30} editing saved={card30} />);
    fireEvent.click(screen.getByRole('button', { name: '목록 다시 읽기' }));
    expect(choice.retry).toHaveBeenCalledTimes(1);
  });

  it('목록을 다시 읽는 중에도 단추를 낸다(코덱스 16R)', () => {
    const choice = changed({ options: [], loading: true });
    render(<PaperOmrCardPicker choice={choice} card={card30} editing saved={undefined} />);
    expect(screen.getByText(/OMR 카드 목록을 읽는 중/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /저장된 카드로 되돌리기/ }));
    expect(choice.keepSaved).toHaveBeenCalledTimes(1);
  });

  it('바꾸지 않았으면 단추가 없다', () => {
    render(<PaperOmrCardPicker choice={choiceOf(false)} card={card30} editing saved={card30} />);
    expect(screen.queryByRole('button', { name: /저장된 카드로 되돌리기/ })).toBeNull();
  });
});
