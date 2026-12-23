import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { cropFigure, maskNameBoxes, regionToFigure, toPixelRect } from './figures';

const SIZE = { width: 200, height: 100 };

async function blackPage(): Promise<Buffer> {
  return sharp({ create: { ...SIZE, channels: 3, background: '#000' } }).jpeg({ quality: 100 }).toBuffer();
}

describe('figures', () => {
  it('전사 그림 자리 → 0~1 사각형(오른쪽 단, 위아래 여유)', () => {
    const fig = regionToFigure({ page: 2, box: { column: 2, top: 0.2, bottom: 0.4 } });
    expect(fig.page).toBe(2);
    expect(fig.x).toBeGreaterThan(0.5);
    expect(fig.y).toBeCloseTo(0.185);
    expect(fig.h).toBeCloseTo(0.23);
  });

  it('화소 사각형은 넓히되 쪽 밖으로 나가지 않는다', () => {
    expect(toPixelRect({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, 0.02, 200, 100)).toEqual({ left: 16, top: 8, width: 48, height: 24 });
    expect(toPixelRect({ x: 0.99, y: 0.99, w: 0.01, h: 0.01 }, 0.02, 200, 100)).toEqual({ left: 194, top: 97, width: 6, height: 3 });
  });

  it('이 쪽의 이름 칸만 가린다', async () => {
    const page = await blackPage();
    expect(await maskNameBoxes(page, 1, SIZE, [{ page: 2, x: 0, y: 0, w: 1, h: 1 }])).toBe(page);
    const masked = await maskNameBoxes(page, 1, SIZE, [{ page: 1, x: 0, y: 0, w: 0.5, h: 0.5 }]);
    const { data } = await sharp(masked).raw().toBuffer({ resolveWithObject: true });
    expect(data[(20 * 200 + 20) * 3]).toBeGreaterThan(150); // 가린 곳
    expect(data[(80 * 200 + 180) * 3]).toBeLessThan(40); // 그대로인 곳
  });

  it('그림을 2% 넓혀 자른다', async () => {
    const out = await cropFigure(await blackPage(), SIZE, { page: 1, x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, []);
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height]).toEqual([108, 54]);
  });
});
