import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { A4LayoutInfo, LayoutHandler } from '@/hooks/useA4Pagination';
import { DEFAULT_SIMPLE_COVER, type PaperCover } from '@/lib/problem-paper/cover';
import type { PaperDesign, PaperLook } from '@/lib/problem-paper/paper-look';
import type { ProblemPaper } from '@/types/problem-bank';

/**
 * 문제지 보기 화면 — 시험지 디자인 고르기(2026-12-05 원장 결정: 만들 때가 아니라 보는 곳에서 고른다).
 *
 * 무거운 문서는 대역으로 바꾼다(page.test 와 같은 수법). 대역은 받은 디자인을 글자로 찍고, 마운트·알림 받이가
 * 바뀔 때 그 판·디자인의 본문 쪽 수를 알린다.
 */

const paper: ProblemPaper = {
  id: 'paper-1', title: '소리의 길이', settings: { columns: 2, showScore: false, showSource: true, omr: false },
  source_labels: [], total_questions: 0, user_id: 'u1', updated_by: null,
  created_at: '2026-12-05T00:00:00Z', updated_at: '2026-12-05T00:00:00Z',
};

const designBack: PaperCover = { ...DEFAULT_SIMPLE_COVER, backKind: 'design' };
const state = {
  design: 'classic' as PaperDesign,
  /** 디자인마다 본문 쪽 수 — 3쪽이면 중철 뒷표지 안내가 뜬다 */
  pages: { classic: 3, exam: 4, school: 3 } as Record<PaperDesign, number>,
  /** 디자인 글꼴의 스타일시트가 붙었는가 — 붙기 전에는 문서를 그리지 않는다 */
  lookSheetsReady: true,
  /** 그린 판이 청한 글꼴 조각까지 다 왔는가 */
  lookFontsReady: true,
  /** 시간 상한에 걸려 대체 글꼴로 바꿨는가 */
  lookFallback: false,
  /** 묻는 작품만 찍기 — 지문 글자가 바뀐다 */
  trimWorks: false,
  /** 표지를 읽는 중 — 그동안은 문서 대신 스피너다 */
  coverLoading: false,
  /** 다른 곳에서 고쳐짐 — 문서 대신 안내다 */
  stale: false,
};
const changeDesign = vi.fn((next: PaperDesign) => { state.design = next; });
const mounts = { paper: 0, key: 0 };
const lookFontCalls: (PaperLook | undefined)[] = [];
const lookFontKeys: (string | null)[] = [];

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'paper-1' }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/hooks/usePaperLoad', () => ({
  usePaperLoad: () => ({ paper, items: [], loaded: true, creatorName: '' }),
}));
vi.mock('@/hooks/usePaperCover', () => ({
  usePaperCover: () => ({
    cover: designBack, loading: state.coverLoading, failed: false, reload: vi.fn(), saving: false, save: vi.fn(), remove: vi.fn(),
  }),
}));
vi.mock('@/hooks/useCoverImages', () => ({
  useCoverImages: () => ({ pending: false, broken: false, frontBroken: false, backBroken: false, reload: vi.fn() }),
}));
vi.mock('@/hooks/useSignedImageUrls', () => ({
  useSignedImageUrls: () => ({ urls: new Map(), loading: false, missing: [], reload: vi.fn() }),
}));
vi.mock('@/hooks/useImagesReady', () => ({ useImagesReady: () => ({ loading: false, failed: [] }) }));
vi.mock('@/hooks/useCoverFontsReady', () => ({ useCoverFontsReady: () => true }));
vi.mock('@/hooks/useLookFonts', () => ({
  useLookFonts: (look: PaperLook | undefined, documentKey: string | null) => {
    lookFontCalls.push(look);
    lookFontKeys.push(documentKey);
    return {
      sheetsReady: !look || state.lookSheetsReady, ready: !look || state.lookFontsReady, fallback: !!look && state.lookFallback,
    };
  },
}));
vi.mock('@/hooks/usePaperPrintPrefs', () => ({
  usePaperPrintPrefs: () => ({
    printLayout: 'booklet', changePrintLayout: vi.fn(), trimWorks: state.trimWorks, changeTrimWorks: vi.fn(),
    bookletDuplex: 'short', changeBookletDuplex: vi.fn(), design: state.design, changeDesign,
  }),
}));
vi.mock('@/components/problem-paper/PaperCoverDialog', () => ({ default: () => null }));
vi.mock('@/hooks/usePaperRevisionWatch', () => ({
  usePaperRevisionWatch: () => ({ stale: state.stale, check: vi.fn(async () => false) }),
}));

interface ToolbarProps {
  onModeChange: (mode: string) => void;
  printDisabled: boolean;
  printLabel: string;
  design?: { value: PaperDesign; onChange: (next: PaperDesign) => void };
}
const toolbar = { printDisabled: false, printLabel: '', design: undefined as PaperDesign | undefined };
vi.mock('@/components/problem-paper/PaperViewToolbar', () => ({
  default: ({ onModeChange, printDisabled, printLabel, design }: ToolbarProps) => {
    toolbar.printDisabled = printDisabled;
    toolbar.printLabel = printLabel;
    toolbar.design = design?.value;
    return (
      <div>
        {(['paper', 'teacher', 'key'] as const).map((mode) => (
          <button key={mode} type="button" onClick={() => onModeChange(mode)}>{`판:${mode}`}</button>
        ))}
        {(['classic', 'exam', 'school'] as const).map((next) => (
          <button key={next} type="button" onClick={() => design?.onChange(next)}>{`디자인:${next}`}</button>
        ))}
      </div>
    );
  },
}));

/** 엔진 대역 — 마운트하거나 알림 받이가 바뀌면 본문 쪽 수를 알린다 */
function useReport(onLayout: LayoutHandler | undefined, pageCount: number) {
  useEffect(() => {
    const info: A4LayoutInfo = { pageCount, blockPages: [] };
    onLayout?.(info);
  }, [onLayout, pageCount]);
}
interface DoubleProps { showAnswers?: boolean; onLayout?: LayoutHandler; design?: PaperDesign; fontFallback?: boolean }
vi.mock('@/components/problem-paper/ProblemPaperView', () => ({
  default: function PaperDouble({ showAnswers, onLayout, design, fontFallback }: DoubleProps) {
    useEffect(() => { mounts.paper += 1; }, []);
    useReport(onLayout, state.pages[design ?? 'classic']);
    return (
      <div data-testid="doc" data-design={design} data-font-fallback={String(!!fontFallback)}>
        {showAnswers ? '교사용 문서' : '학생용 문서'}
      </div>
    );
  },
}));
vi.mock('@/components/problem-paper/ProblemAnswerKeyView', () => ({
  default: function KeyDouble({ onLayout, design, fontFallback }: DoubleProps) {
    useEffect(() => { mounts.key += 1; }, []);
    useReport(onLayout, state.pages[design ?? 'classic']);
    return <div data-testid="doc" data-design={design} data-font-fallback={String(!!fontFallback)}>답지 문서</div>;
  },
}));

const { default: ProblemPaperViewPage } = await import('./page');

const ADVICE = '뒷표지만 빼면 빈 면 없이 딱 맞아요.';
const advice = () => screen.queryByText(ADVICE);
const docDesign = () => screen.getByTestId('doc').getAttribute('data-design');

beforeEach(() => {
  state.design = 'classic';
  state.pages = { classic: 3, exam: 4, school: 3 };
  state.lookSheetsReady = true;
  state.lookFontsReady = true;
  state.lookFallback = false;
  state.trimWorks = false;
  state.coverLoading = false;
  state.stale = false;
  lookFontKeys.length = 0;
  mounts.paper = 0;
  mounts.key = 0;
  lookFontCalls.length = 0;
  changeDesign.mockClear();
});

describe('문제지 보기 — 시험지 디자인', () => {
  it('기억해 둔 디자인이 툴바와 문제지·교사용·답지 문서에 모두 간다', () => {
    state.design = 'school';
    render(<ProblemPaperViewPage />);
    expect(toolbar.design).toBe('school');
    expect(docDesign()).toBe('school');
    fireEvent.click(screen.getByRole('button', { name: '판:teacher' }));
    expect(screen.getByText('교사용 문서').getAttribute('data-design')).toBe('school');
    fireEvent.click(screen.getByRole('button', { name: '판:key' }));
    expect(screen.getByText('답지 문서').getAttribute('data-design')).toBe('school');
  });

  it('툴바에서 고르면 그 값을 기억하게 한다', () => {
    render(<ProblemPaperViewPage />);
    fireEvent.click(screen.getByRole('button', { name: '디자인:exam' }));
    expect(changeDesign).toHaveBeenCalledWith('exam');
  });

  it('디자인을 바꾸면 문서를 새로 마운트하고, 쪽 수는 그 디자인에서 잰 것만 쓴다', () => {
    const view = render(<ProblemPaperViewPage />);
    // 기본 3쪽 + 앞·뒷표지 → 뒷표지 안내
    expect(advice()).not.toBeNull();
    const before = mounts.paper;
    act(() => { fireEvent.click(screen.getByRole('button', { name: '디자인:exam' })); });
    view.rerender(<ProblemPaperViewPage />);
    expect(docDesign()).toBe('exam');
    expect(mounts.paper).toBe(before + 1);
    // 수능형은 4쪽 — 기본에서 잰 3쪽이 남아 안내가 뜨면 안 된다
    expect(advice()).toBeNull();
    act(() => { fireEvent.click(screen.getByRole('button', { name: '디자인:school' })); });
    view.rerender(<ProblemPaperViewPage />);
    expect(mounts.paper).toBe(before + 2);
    expect(advice()).not.toBeNull();
  });

  it('답지도 디자인마다 새로 마운트한다 — 쪽 배정이 우연히 같아도 쪽 수를 다시 알리게', () => {
    const view = render(<ProblemPaperViewPage />);
    act(() => { fireEvent.click(screen.getByRole('button', { name: '판:key' })); });
    const before = mounts.key;
    act(() => { fireEvent.click(screen.getByRole('button', { name: '디자인:school' })); });
    view.rerender(<ProblemPaperViewPage />);
    expect(mounts.key).toBe(before + 1);
    expect(docDesign()).toBe('school');
  });
});

describe('문제지 보기 — 디자인 글꼴', () => {
  it('기본 디자인이면 글꼴을 받지 않는다', () => {
    render(<ProblemPaperViewPage />);
    expect(lookFontCalls.every((look) => look === undefined)).toBe(true);
    expect(toolbar.printDisabled).toBe(false);
  });

  it('수능형·내신형이면 그 디자인의 글꼴을 받고, 다 받기 전에는 인쇄 단추를 잠근다', () => {
    state.design = 'exam';
    state.lookFontsReady = false;
    const view = render(<ProblemPaperViewPage />);
    expect(lookFontCalls.at(-1)).toBe('exam');
    expect(toolbar.printDisabled).toBe(true);
    expect(toolbar.printLabel).toContain('글꼴');
    state.lookFontsReady = true;
    view.rerender(<ProblemPaperViewPage />);
    expect(toolbar.printDisabled).toBe(false);
  });

  it('스타일시트가 붙기 전에는 문서를 그리지 않고 인쇄되는 안내만 — 대체 글꼴로 쪼개지 않게(코덱스 1R)', () => {
    state.design = 'school';
    state.lookSheetsReady = false;
    state.lookFontsReady = false;
    const view = render(<ProblemPaperViewPage />);
    expect(screen.queryByTestId('doc')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('글꼴을 받는 중');
    expect(mounts.paper).toBe(0);
    state.lookSheetsReady = true;
    view.rerender(<ProblemPaperViewPage />);
    expect(docDesign()).toBe('school');
    expect(screen.queryByText(/글꼴을 받는 중/)).toBeNull();
  });

  it('글꼴 훅은 지금 그린 판의 열쇠를 받는다 — 판·묻는 작품만 찍기를 바꾸면 그 글자의 조각을 다시 기다린다(코덱스 10R)', () => {
    state.design = 'exam';
    const view = render(<ProblemPaperViewPage />);
    expect(lookFontKeys.at(-1)).toBe('paper:exam|false');
    act(() => { fireEvent.click(screen.getByRole('button', { name: '판:key' })); });
    expect(lookFontKeys.at(-1)).toBe('key:exam|false');
    state.trimWorks = true;
    view.rerender(<ProblemPaperViewPage />);
    expect(lookFontKeys.at(-1)).toBe('key:exam|true');
  });

  it('그린 판의 글꼴 조각이 다 오기 전에는 뒷표지 안내도 숨긴다 — 대체 글꼴로 잰 쪽 수로 권하지 않는다(코덱스 1R)', () => {
    state.design = 'school'; // 내신형 3쪽 + 앞·뒷표지 → 다 받으면 안내가 뜬다
    state.lookFontsReady = false;
    const view = render(<ProblemPaperViewPage />);
    expect(advice()).toBeNull();
    state.lookFontsReady = true;
    view.rerender(<ProblemPaperViewPage />);
    expect(advice()).not.toBeNull();
  });

  it('문서를 안 그리는 동안(표지를 읽는 중)은 판 열쇠를 넘기지 않는다 — 그린 뒤에야 조각을 기다린다(코덱스 2R)', () => {
    state.design = 'exam';
    state.coverLoading = true;
    const view = render(<ProblemPaperViewPage />);
    expect(screen.queryByTestId('doc')).toBeNull();
    expect(lookFontKeys.at(-1)).toBeNull();
    state.coverLoading = false;
    view.rerender(<ProblemPaperViewPage />);
    expect(screen.getByTestId('doc')).not.toBeNull();
    expect(lookFontKeys.at(-1)).toBe('paper:exam|false');
  });

  it('다른 곳에서 고쳐져 문서 대신 안내를 그리면 판 열쇠를 넘기지 않는다', () => {
    state.design = 'school';
    state.stale = true;
    render(<ProblemPaperViewPage />);
    expect(screen.queryByTestId('doc')).toBeNull();
    expect(lookFontKeys.at(-1)).toBeNull();
  });

  it('글꼴이 와도 문서를 못 그리는 동안(다른 곳에서 고쳐짐)은 글꼴 대기 안내를 찍지 않는다(코덱스 4R)', () => {
    state.design = 'exam';
    state.stale = true;
    state.lookSheetsReady = false;
    render(<ProblemPaperViewPage />);
    expect(screen.queryByText(/글꼴을 받는 중/)).toBeNull();
  });

  it('대체 글꼴로 바뀌면 문서에 넘기고 새로 마운트한다 — 이미 쪼갠 자리는 되돌릴 수 없다(코덱스 8R)', () => {
    state.design = 'exam';
    const { rerender } = render(<ProblemPaperViewPage />);
    expect(screen.getByTestId('doc').getAttribute('data-font-fallback')).toBe('false');
    expect(mounts.paper).toBe(1);
    state.lookFallback = true;
    rerender(<ProblemPaperViewPage />);
    expect(screen.getByTestId('doc').getAttribute('data-font-fallback')).toBe('true');
    expect(mounts.paper).toBe(2);
  });
});
