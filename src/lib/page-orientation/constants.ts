import { MAX_TURN_IMAGES } from '@/lib/ai/tasks';

/** 쪽 방향 판정의 정책값 */

/**
 * 방향 판정에 보낼 이미지의 긴 변 (픽셀).
 *
 * 글자를 **읽을** 필요가 없다 — 어느 쪽이 위인지만 알면 된다. 작게 보낼수록 싸고 빠르다.
 */
export const ORIENTATION_MAX_SIDE = 900;

/** 방향만 보면 되므로 화질은 낮아도 된다 */
export const ORIENTATION_JPEG_QUALITY = 0.6;

/**
 * 방향 확인 인코딩 사다리 — 첫 칸이 위 두 값이고, 장당 예산을 넘으면 아래로 내려간다.
 *
 * 압축이 잘 안 되는 스캔 8쪽을 한 묶음으로 보내면 Base64 합계가 요청 본문 상한(4.4MB)을 넘어
 * 413 이 났고, 그 오류는 멈추는 오류가 아니라 묶음 전체의 방향 확인이 조용히 빠졌다(코덱스 18R).
 * 묶음 수(=예정 호출 수)는 그대로 두고 장마다 크기를 맞춘다. 끝 칸으로도 못 맞추면 그 쪽만 뺀다.
 */
export const ORIENTATION_ENCODE_STEPS: ReadonlyArray<{ maxSide: number; quality: number }> = [
  { maxSide: ORIENTATION_MAX_SIDE, quality: ORIENTATION_JPEG_QUALITY },
  { maxSide: 760, quality: 0.5 },
  { maxSide: 640, quality: 0.42 },
  { maxSide: 520, quality: 0.35 },
];

/** 한 번에 물어볼 쪽 수 — 한 turn 의 이미지 상한을 그대로 따른다 */
export const ORIENTATION_PAGES_PER_CALL = MAX_TURN_IMAGES;

