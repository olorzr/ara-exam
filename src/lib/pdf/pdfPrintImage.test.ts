import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenPdf } from './pdfPages';

const renderPdfPage = vi.fn();
vi.mock('@/lib/pdf/pdfRenderer', () => ({ renderPdfPage: (...args: unknown[]) => renderPdfPage(...args) }));

const { PRINT_SCALE, renderPrintPage } = await import('./pdfPrintImage');

const doc = { pdf: {}, numPages: 1 } as unknown as OpenPdf;
const canvasOf = (blob: Blob | null) => ({
  width: 2480,
  height: 3508,
  toBlob: vi.fn((done: (made: Blob | null) => void) => done(blob)),
});

describe('인쇄용 쪽 그림', () => {
  beforeEach(() => renderPdfPage.mockReset());

  it('300dpi 로 그려 PNG 로 내고 캔버스를 놓아준다', async () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    const canvas = canvasOf(blob);
    renderPdfPage.mockResolvedValue(canvas);
    expect(await renderPrintPage(doc, 3)).toBe(blob);
    expect(renderPdfPage).toHaveBeenCalledWith(doc.pdf, 3, PRINT_SCALE);
    expect(Math.round((210 / 25.4) * 72 * PRINT_SCALE)).toBe(2480);
    expect(canvas.toBlob.mock.calls[0]).toContain('image/png');
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });

  it('그림을 못 만들면 던진다', async () => {
    renderPdfPage.mockResolvedValue(canvasOf(null));
    await expect(renderPrintPage(doc, 1)).rejects.toThrow('쪽 그림');
  });
});
