import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

/**
 * 조합 몸통의 저장 잠금(코덱스 P2) — 담는 중에는 저장하지 않고, 저장하는 동안은 화면 전체를 잠근다.
 * 저장한 뒤에는 화면을 떠나므로, 그 사이 고친 것·늦게 들어온 담기는 저장되지 않은 채 사라진다.
 */

let bulkBusy = false;
let canvasProps: Record<string, unknown> = {};
let archiveProps: Record<string, unknown> = {};
let detailProps: Record<string, unknown> = {};
let reportDialogProps: Record<string, unknown> | null = null;

vi.mock('@/hooks/useProblemArchive', () => ({
  useProblemArchive: () => ({ filters: { exclude_papers: [], answered_only: true }, facets: {}, rows: [], total: 0, failed: null, loading: false }),
}));
vi.mock('@/hooks/usePaperBulkAdd', () => ({ usePaperBulkAdd: () => ({ selection: {}, bulkBusy, patch: vi.fn() }) }));
vi.mock('@/hooks/usePaperTypeMix', () => ({ usePaperTypeMix: () => ({ busy: false }) }));
vi.mock('@/hooks/useListDrag', () => ({ useListDrag: () => ({ handlers: {}, dragging: false }) }));
vi.mock('@/hooks/useSignedImageUrls', () => ({ useSignedImageUrls: () => ({ urls: new Map() }) }));
vi.mock('@/components/problem-paper/PaperCanvasColumn', () => ({
  default: (props: Record<string, unknown>) => { canvasProps = props; return null; },
}));
vi.mock('@/components/problem-paper/PaperArchiveColumn', () => ({
  default: (props: Record<string, unknown>) => { archiveProps = props; return null; },
}));
vi.mock('@/components/problem-bank/ProblemDetailDialog', () => ({
  default: (props: Record<string, unknown>) => { detailProps = props; return null; },
}));
vi.mock('@/components/problem-report/ProblemReportDialog', () => ({
  default: (props: Record<string, unknown>) => {
    reportDialogProps = props;
    return props.open ? <div role="dialog"><button type="button">창 안 단추</button></div> : null;
  },
}));
for (const path of [
  '@/components/problem-bank/ArchiveSidePanel', '@/components/problem-paper/TypeMixDialog',
]) vi.doMock(path, () => ({ default: () => null }));

const { default: PaperComposeBody } = await import('./PaperComposeBody');
const basePaper = { items: [], added: new Set(), rows: new Map(), stored: new Map(), settings: {}, refreshing: false };
let paper = basePaper as never;

beforeEach(() => {
  bulkBusy = false; canvasProps = {}; archiveProps = {}; detailProps = {}; reportDialogProps = null; paper = basePaper as never;
});

function draw(saving: boolean, onSave = vi.fn()) {
  render(<PaperComposeBody withWorkbook={false} paper={paper} header={<h1>머리</h1>} saving={saving} onSave={onSave} />);
  return onSave;
}

describe('PaperComposeBody 저장 잠금', () => {
  it('저장하는 동안 화면 전체를 잠근다(inert)', () => {
    draw(true);
    const root = screen.getByRole('heading', { name: '머리' }).parentElement as HTMLElement;
    expect(root.hasAttribute('inert')).toBe(true);
    expect(root.getAttribute('aria-busy')).toBe('true');
  });

  it('저장 중이 아니면 잠그지 않는다', () => {
    draw(false);
    const root = screen.getByRole('heading', { name: '머리' }).parentElement as HTMLElement;
    expect(root.hasAttribute('inert')).toBe(false);
  });

  it('담는 중이면 저장 단추를 잠그고, 눌려도 저장하지 않는다', () => {
    bulkBusy = true;
    const onSave = draw(false);
    expect(canvasProps.saveBlocked).toBe(true);
    (canvasProps.onSave as () => void)();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('담는 중이 아니면 저장한다', () => {
    const onSave = draw(false);
    (canvasProps.onSave as () => void)();
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('\'최신 지문으로\' 가 지금 지문을 읽는 중이어도 저장을 잠근다', () => {
    paper = { ...basePaper, refreshing: true } as never;
    const onSave = draw(false);
    expect(canvasProps.saveBlocked).toBe(true);
    (canvasProps.onSave as () => void)();
    expect(onSave).not.toHaveBeenCalled();
  });
});


describe('PaperComposeBody 오류 신고', () => {
  const source = { source_type: '내신기출', title: '', school_name: '상현중', year: '2026', grade: '', semester: '', exam_type: '', publisher: '' };

  it('가운데 카드의 신고 → 그 문항으로 창이 열리고, 창 안을 눌러도 상세 창은 안 열린다', () => {
    draw(false);
    act(() => (archiveProps.onReport as (row: unknown) => void)({ id: 'p1', number: 17, source }));
    expect(reportDialogProps).toMatchObject({ open: true, target: { kind: 'problem', problemId: 'p1' } });
    fireEvent.click(screen.getByRole('button', { name: '창 안 단추' }));
    expect(detailProps.problemId).toBeNull();
  });

  it('담은 문항 — 새로 담은 문항은 원본 문항, 저장 항목은 그 항목 + 고치기 화면이 읽은 판(원본이 지워진 항목도)', () => {
    const snapshot = { number: 4, source };
    paper = {
      ...basePaper,
      rows: new Map([['n1', { id: 'n1', number: 2, source }]]),
      stored: new Map([
        ['i1', { id: 'i1', orderIndex: 0, problemId: 's1', snapshot }],
        ['i2', { id: 'i2', orderIndex: 1, problemId: null, snapshot }],
      ]),
    } as never;
    render(
      <PaperComposeBody
        withWorkbook={false} paper={paper} header={<h1>머리</h1>} saving={false} onSave={vi.fn()} reportPaper={{ id: 'paper1', revision: 'rev-1' }}
      />,
    );
    const targetFor = canvasProps.reportTargetFor as (item: unknown) => Record<string, unknown> | null;
    expect(targetFor({ problemId: 'n1', passageId: null })).toMatchObject({ kind: 'problem', problemId: 'n1' });
    expect(targetFor({ problemId: 's1', passageId: null, itemId: 'i1' }))
      .toMatchObject({ kind: 'paperItem', paperId: 'paper1', itemId: 'i1', revision: 'rev-1', problemId: 's1' });
    expect(targetFor({ problemId: 'item:i2', passageId: null, itemId: 'i2' }))
      .toMatchObject({ kind: 'paperItem', itemId: 'i2', problemId: null });
    // '최신 지문으로' 바꿔 항목 id 를 뗀 자리도 화면은 저장 스냅샷을 그리므로 그 항목으로
    expect(targetFor({ problemId: 's1', passageId: 'P' })).toMatchObject({ kind: 'paperItem', itemId: 'i1' });
    expect(targetFor({ problemId: 'zz', passageId: null })).toBeNull();
  });

  it('판을 모르면(만들기 화면) 저장 항목을 신고하지 않는다', () => {
    paper = { ...basePaper, stored: new Map([['i1', { id: 'i1', orderIndex: 0, problemId: 's1', snapshot: { number: 1, source } }]]) } as never;
    draw(false);
    const targetFor = canvasProps.reportTargetFor as (item: unknown) => unknown;
    expect(targetFor({ problemId: 's1', passageId: null, itemId: 'i1' })).toBeNull();
  });
});
