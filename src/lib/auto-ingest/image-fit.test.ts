import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { MAX_PAGE_CHARS, PROOF_TOTAL_CHARS, dataUrlLength, fitDataUrl, orientPage, proofPageBudget } from './image-fit';

/** 잡음이 섞인 큰 사진(압축이 잘 안 되게) */
async function noisyJpeg(width: number, height: number): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < raw.length; i += 1) raw[i] = (i * 2654435761) % 251;
  return sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
}

describe('image-fit', () => {
  it('장당 상한은 화면 pdfBudget 과 같은 값이다', () => {
    const text = readFileSync(join(process.cwd(), 'src/lib/pdf/pdfBudget.ts'), 'utf8');
    expect(Number(/MAX_PAGE_BYTES = ([\d_]+)/.exec(text)?.[1].replace(/_/g, ''))).toBe(MAX_PAGE_CHARS);
  });

  it('data URL 길이를 바이트로 센다', () => {
    expect(dataUrlLength(3)).toBe('data:image/jpeg;base64,'.length + 4);
  });

  it('EXIF 방향대로 돌린다', async () => {
    const tall = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#fff' } })
      .jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const page = await orientPage(tall);
    expect([page.width, page.height]).toEqual([20, 40]);
  });

  it('상한 안으로 줄이고 한 변 상한을 지킨다', async () => {
    const big = await noisyJpeg(3000, 2000);
    const url = await fitDataUrl(big, 400_000, 1000);
    expect(url).not.toBeNull();
    expect((url ?? '').length).toBeLessThanOrEqual(400_000);
    const meta = await sharp(Buffer.from((url ?? '').split(',')[1], 'base64')).metadata();
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1000);
  });

  it('가장 작은 단계로도 안 되면 null', async () => {
    expect(await fitDataUrl(await noisyJpeg(400, 400), 100)).toBeNull();
  });

  it('교정 장당 몫은 장 수로 나누되 장당 상한을 넘지 않는다', () => {
    expect(proofPageBudget(1)).toBe(MAX_PAGE_CHARS);
    expect(proofPageBudget(30)).toBe(Math.floor(PROOF_TOTAL_CHARS / 30));
  });
});
