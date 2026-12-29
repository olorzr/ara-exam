import { renderPdfPage } from '@/lib/pdf/pdfRenderer';
import type { OpenPdf } from '@/lib/pdf/pdfPages';

/** 인쇄용 해상도 — PDF 한 단위는 1/72인치라 배율은 해상도 ÷ 72 */
const PRINT_DPI = 300;
export const PRINT_SCALE = PRINT_DPI / 72;

/**
 * PDF 한 쪽을 종이에 찍어도 글자가 선명한 PNG 로 그린다.
 * 화면용 `pdfPagePreview`(JPEG·1.5배)는 종이에 찍으면 글자가 뭉개진다.
 * @param doc - 열어 둔 PDF
 * @param page - 쪽 번호(1부터)
 * @returns PNG 파일
 */
export async function renderPrintPage(doc: OpenPdf, page: number): Promise<Blob> {
  const canvas = await renderPdfPage(doc.pdf, page, PRINT_SCALE);
  const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, 'image/png'); });
  // A4 한 쪽이 35MB 라 바로 놓아준다 — 20쪽을 잇달아 그리면 사파리가 캔버스 상한에 걸린다
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('쪽 그림을 만들지 못했어요.');
  return blob;
}
