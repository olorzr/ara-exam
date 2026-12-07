import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import PaperCanvasColumn from './PaperCanvasColumn';
import { DEFAULT_PAPER_SETTINGS } from '@/lib/problem-paper/settings';
import type { PaperComposer } from '@/hooks/usePaperComposer';
import type { CanvasItemDisplay } from '@/lib/problem-paper/canvas-display';
import type { ReportTarget } from '@/lib/problem-report/report-target';

/** '최신 지문으로' 는 고치기 화면의, 원본이 살아 있는 저장 항목만으로 된 지문 묶음에만 나온다 */
function draw(
  over: Partial<PaperComposer>, edit = true,
  report: { displayFor?: () => CanvasItemDisplay | undefined; reportTargetFor?: () => ReportTarget | null; onReport?: () => void } = {},
) {
  const refreshGroup = vi.fn();
  const paper = {
    title: '문제지', settings: DEFAULT_PAPER_SETTINGS, omrPlan: null, rows: new Map(), added: new Set(),
    setTitle: vi.fn(), setSettings: vi.fn(), shuffle: vi.fn(), clear: vi.fn(), remove: vi.fn(), move: vi.fn(),
    moveWholeGroup: vi.fn(), refreshGroup, items: [], stored: new Map(), ...over,
  } as unknown as PaperComposer;
  render(
    <PaperCanvasColumn
      paper={paper} drag={{ handlers: {}, dragging: false } as never} canvasRef={createRef()} preview={null}
      displayFor={report.displayFor ?? (() => undefined)}
      reportTargetFor={report.reportTargetFor ?? (() => null)} onReport={report.onReport ?? vi.fn()} saving={false} edit={edit ? { dirty: false, onReset: vi.fn() } : undefined}
      onStartMove={vi.fn()} onSave={vi.fn()}
    />,
  );
  return refreshGroup;
}

const stored = (id: string, problemId: string | null) => [id, { id, orderIndex: 0, problemId, snapshot: {} as never }] as const;

describe('PaperCanvasColumn — 최신 지문으로', () => {
  it('저장 항목만으로 된 지문 묶음이면 그 묶음 범위로 바꾼다', () => {
    const refresh = draw({
      items: [
        { problemId: 'a', passageId: 'P', itemId: 'i1' }, { problemId: 'b', passageId: 'P', itemId: 'i2' },
        { problemId: 'c', passageId: null, itemId: 'i3' },
      ],
      stored: new Map([stored('i1', 'a'), stored('i2', 'b'), stored('i3', 'c')]),
    });
    const buttons = screen.getAllByRole('button', { name: '최신 지문으로' });
    expect(buttons).toHaveLength(1); // 지문 없는 문항에는 없다
    fireEvent.click(buttons[0]);
    expect(refresh).toHaveBeenCalledWith(0, 1);
  });

  it('원본이 지워진 항목이나 새로 담은 문항이 섞인 묶음에는 내지 않는다', () => {
    draw({
      items: [
        { problemId: 'a', passageId: 'P', itemId: 'i1' }, { problemId: 'item:i2', passageId: 'P', itemId: 'i2' },
        { problemId: 'c', passageId: 'Q', itemId: 'i3' }, { problemId: 'd', passageId: 'Q' },
      ],
      stored: new Map([stored('i1', 'a'), stored('i2', null), stored('i3', 'c')]),
    });
    expect(screen.queryByRole('button', { name: '최신 지문으로' })).toBeNull();
  });

  it('만들기 화면에서는 내지 않는다', () => {
    draw({ items: [{ problemId: 'a', passageId: 'P' }] }, false);
    expect(screen.queryByRole('button', { name: '최신 지문으로' })).toBeNull();
  });
});

describe('PaperCanvasColumn — 툴바 설정 바꾸기(코덱스 53R)', () => {
  it('지난 렌더의 설정을 덮어쓰지 않고 지금 값에 합친다 — 그사이 맞춘 추천 카드가 사라지지 않는다', () => {
    const setSettings = vi.fn();
    draw({ setSettings }, false);
    setSettings.mockClear();
    fireEvent.click(screen.getByLabelText('출처 숨기기'));
    expect(setSettings).toHaveBeenCalledTimes(1);
    const update = setSettings.mock.calls[0][0];
    expect(typeof update).toBe('function');
    // 추천 카드를 맞추는 갱신이 먼저 들어가 있던 지금 값 — 카드가 남고 출처만 바뀐다
    const card = { id: '00000000-0000-4000-8000-000000000030', name: '객관식 30', perSheet: 30 };
    const next = update({ ...DEFAULT_PAPER_SETTINGS, omr: true, omrCard: card });
    expect(next).toEqual({ ...DEFAULT_PAPER_SETTINGS, omr: true, omrCard: card, showSource: false });
  });
});

describe('PaperCanvasColumn — 오류 신고', () => {
  const shown: CanvasItemDisplay = { stemHtml: '<p>물음</p>', sourceLabel: '상현중 2026 3번', workTitle: '', areaPath: [], hasAnswer: true };
  const target: ReportTarget = { kind: 'problem', problemId: 'a', label: '상현중 3번' };
  const items = [{ problemId: 'a', passageId: null }];

  it('대상이 있으면 담은 문항 줄에 신고 단추를 내고, 누르면 그 대상으로 창을 연다', () => {
    const onReport = vi.fn();
    draw({ items }, false, { displayFor: () => shown, reportTargetFor: () => target, onReport });
    fireEvent.click(screen.getByRole('button', { name: '1번 문항 오류 신고' }));
    expect(onReport).toHaveBeenCalledWith(target);
  });

  it('신고할 원본이 없거나(원본 삭제) 그릴 것이 없으면 단추가 없다', () => {
    draw({ items }, false, { displayFor: () => shown, reportTargetFor: () => null });
    expect(screen.queryByRole('button', { name: /오류 신고/ })).toBeNull();
    draw({ items }, false, { displayFor: () => undefined, reportTargetFor: () => target });
    expect(screen.queryByRole('button', { name: /오류 신고/ })).toBeNull();
  });
});
