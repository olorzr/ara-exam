import { expect, it, vi } from 'vitest';

const destroy = vi.fn(async () => undefined);
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({ promise: Promise.reject(new Error('깨진 파일')), destroy }),
}));

const { getPdfDocument } = await import('./pdfRenderer');

it('못 연 PDF 는 워커까지 닫고 까닭을 그대로 던진다', async () => {
  await expect(getPdfDocument(new Uint8Array())).rejects.toThrow('깨진 파일');
  expect(destroy).toHaveBeenCalledTimes(1);
});
