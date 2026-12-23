/**
 * 쪽 사진을 AI 에 보낼 크기로 줄인다(sharp, 서버 전용).
 *
 * 장당 상한은 화면 프린트 읽기와 같은 값(`src/lib/pdf/pdfBudget.ts` 의 MAX_PAGE_BYTES — 그 파일은 'use client' 라
 * 서버에서 가져오지 않고 같은 값을 두며 image-fit.test 가 대조한다). 클로드 교정은 시험지 전체(최대 30장)를 한 번에
 * 보내므로 장당 몫을 장 수로 나누고, 20장을 넘으면 한 변 2000px 이하라는 회사 규칙을 지킨다.
 */
import sharp from 'sharp';

/** 장당 data URL 글자 상한 — pdfBudget.MAX_PAGE_BYTES 와 같다 */
export const MAX_PAGE_CHARS = 1_200_000;
/** 교정 요청 하나의 이미지 글자 합 상한(클로드 요청 상한 32MB 아래로 넉넉히) */
export const PROOF_TOTAL_CHARS = 16_000_000;
/** 교정 이미지 한 변 상한(20장 넘게 보내면 2000px 이하여야 한다) */
export const PROOF_MAX_SIDE = 2000;

const DATA_URL_PREFIX = 'data:image/jpeg;base64,';
/** 원본 보관 화질 — 그림 자르기·은행 쪽 사진에 쓴다 */
const ORIGINAL_QUALITY = 90;

/** 한 변 · 화질을 차례로 낮춰 본다 */
const ENCODE_STEPS: ReadonlyArray<{ side: number; quality: number }> = [
  { side: 2400, quality: 85 }, { side: 2000, quality: 80 }, { side: 1700, quality: 75 }, { side: 1400, quality: 70 },
  { side: 1200, quality: 65 }, { side: 1000, quality: 60 }, { side: 800, quality: 55 },
];

/** 방향을 바로잡은 쪽 사진 */
export interface OrientedPage { jpeg: Buffer; width: number; height: number }

/**
 * EXIF 방향대로 돌려 JPEG 로 다시 쓴다(크기는 그대로).
 * @param input - 올린 사진 바이트
 * @returns 돌린 JPEG 와 화소 크기
 */
export async function orientPage(input: Buffer): Promise<OrientedPage> {
  const { data, info } = await sharp(input).rotate().jpeg({ quality: ORIGINAL_QUALITY }).toBuffer({ resolveWithObject: true });
  return { jpeg: data, width: info.width, height: info.height };
}

/**
 * 바이트 수로 data URL 글자 수를 센다.
 * @param bytes - JPEG 바이트 수
 * @returns data URL 길이
 */
export function dataUrlLength(bytes: number): number {
  return DATA_URL_PREFIX.length + Math.ceil(bytes / 3) * 4;
}

/**
 * 상한 안에 드는 가장 큰 단계로 줄여 data URL 로 만든다.
 * @param jpeg - 방향을 바로잡은 JPEG
 * @param maxChars - data URL 글자 상한
 * @param maxSide - 한 변 상한(px)
 * @returns data URL, 가장 작은 단계로도 안 되면 null
 */
export async function fitDataUrl(jpeg: Buffer, maxChars: number, maxSide = Number.POSITIVE_INFINITY): Promise<string | null> {
  for (const step of ENCODE_STEPS) {
    const side = Math.min(step.side, maxSide);
    const out = await sharp(jpeg)
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: step.quality, mozjpeg: true })
      .toBuffer();
    if (dataUrlLength(out.length) <= maxChars) return DATA_URL_PREFIX + out.toString('base64');
  }
  return null;
}

/**
 * 교정 요청의 장당 상한 — 장 수로 나눈 몫과 장당 상한 중 작은 쪽.
 * @param pageCount - 보낼 장 수
 * @returns 장당 data URL 글자 상한
 */
export function proofPageBudget(pageCount: number): number {
  return Math.min(MAX_PAGE_CHARS, Math.floor(PROOF_TOTAL_CHARS / Math.max(1, pageCount)));
}
