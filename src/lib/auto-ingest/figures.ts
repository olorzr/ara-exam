/**
 * 그림 자르기·이름 칸 가리기(sharp, 서버 전용).
 *
 * 그림 자리는 기출 OCR 과 같은 좌표(단 + 세로 구간 → `problem-ocr/crop.ts` 의 boxToBbox)를 0~1 비율로 초안에 적고,
 * 자를 때는 적재기와 같이 사방 2% 를 더 물린다(테두리가 잘리지 않게). 은행에 올리는 쪽 사진·그림은
 * 학생 이름 칸을 먼저 가린다(개인정보) — 확인 단계(C)가 이 함수들로 만들어 올린다.
 */
import sharp from 'sharp';
import { boxToBbox } from '@/lib/problem-ocr/crop';
import type { FigureRegion } from '@/lib/problem-ocr/merge';
import type { NameBox } from './photo-marks';
import type { DraftFigure } from './types';

/** 그림을 자를 때 사방으로 더 물리는 몫(쪽 크기 대비) */
export const FIGURE_PAD = 0.02;
/** 이름 칸을 가릴 때 더 넓히는 몫 */
export const NAME_BOX_PAD = 0.01;
/** 가림 색 */
const MASK_COLOR = { r: 191, g: 191, b: 191 };
/** 잘라 낸 그림 화질 */
const FIGURE_QUALITY = 88;

/** 화소 사각형 */
export interface PixelRect { left: number; top: number; width: number; height: number }

/**
 * 전사의 그림 자리를 초안 그림으로.
 * @param region - 합친 전사의 그림(쪽 + 단·세로 구간)
 * @returns 0~1 비율 사각형
 */
export function regionToFigure(region: FigureRegion): DraftFigure {
  const b = boxToBbox(region.box);
  return { page: region.page, x: b.x, y: b.y, w: b.w, h: b.h };
}

/**
 * 비율 사각형을 넓혀 화소 사각형으로(쪽 밖으로 나가지 않는다).
 * @param r - 0~1 비율 사각형
 * @param pad - 사방으로 넓힐 몫
 * @param width - 쪽 폭(px)
 * @param height - 쪽 높이(px)
 * @returns 화소 사각형(폭·높이 1 이상)
 */
export function toPixelRect(r: { x: number; y: number; w: number; h: number }, pad: number, width: number, height: number): PixelRect {
  const x0 = Math.max(0, r.x - pad);
  const y0 = Math.max(0, r.y - pad);
  const x1 = Math.min(1, r.x + r.w + pad);
  const y1 = Math.min(1, r.y + r.h + pad);
  const left = Math.min(width - 1, Math.round(x0 * width));
  const top = Math.min(height - 1, Math.round(y0 * height));
  return {
    left, top,
    width: Math.max(1, Math.min(width, Math.round(x1 * width)) - left),
    height: Math.max(1, Math.min(height, Math.round(y1 * height)) - top),
  };
}

/**
 * 쪽 사진의 이름 칸을 가린다.
 * @param jpeg - 방향을 바로잡은 쪽 JPEG
 * @param page - 쪽 번호
 * @param size - 쪽 화소 크기
 * @param boxes - 이름 칸(모든 쪽 — 이 쪽 것만 쓴다)
 * @returns 가린 JPEG(가릴 칸이 없으면 원본 그대로)
 */
export async function maskNameBoxes(
  jpeg: Buffer, page: number, size: { width: number; height: number }, boxes: readonly NameBox[],
): Promise<Buffer> {
  const mine = boxes.filter((b) => b.page === page);
  if (mine.length === 0) return jpeg;
  const overlays = mine.map((b) => {
    const r = toPixelRect(b, NAME_BOX_PAD, size.width, size.height);
    return {
      input: { create: { width: r.width, height: r.height, channels: 3 as const, background: MASK_COLOR } },
      left: r.left, top: r.top,
    };
  });
  return sharp(jpeg).composite(overlays).jpeg({ quality: FIGURE_QUALITY }).toBuffer();
}

/**
 * 그림 하나를 자른다(이름 칸을 먼저 가린다).
 * @param jpeg - 그림이 실린 쪽의 JPEG
 * @param size - 쪽 화소 크기
 * @param fig - 초안 그림(0~1)
 * @param boxes - 이름 칸
 * @returns 잘라 낸 JPEG
 */
export async function cropFigure(
  jpeg: Buffer, size: { width: number; height: number }, fig: DraftFigure, boxes: readonly NameBox[],
): Promise<Buffer> {
  const masked = await maskNameBoxes(jpeg, fig.page, size, boxes);
  const rect = toPixelRect(fig, FIGURE_PAD, size.width, size.height);
  return sharp(masked).extract(rect).jpeg({ quality: FIGURE_QUALITY }).toBuffer();
}
