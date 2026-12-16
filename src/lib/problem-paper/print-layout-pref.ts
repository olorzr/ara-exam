'use client';

import { DEFAULT_BOOKLET_DUPLEX, type BookletDuplex } from '@/lib/print/booklet';
import { DEFAULT_PAPER_DESIGN, isPaperDesign, type PaperDesign } from './paper-look';

/**
 * 문제지 인쇄 선택 (브라우저 전용) — 인쇄 방식, 중철의 양면 넘김 방향, '묻는 작품만 인쇄', 시험지 디자인.
 *
 * 학원에서 한 번 정하면 계속 같은 방식으로 뽑으므로 매번 고르게 하지 않고 기억한다
 * (`work-tree-pref.ts` 와 같은 규약 — 보는 방법이라 공용 PC 에 남아도 위험하지 않다).
 * 문제지 **저장 설정이 아니다** — 같은 문제지를 낱장으로도, 지문 전체로도 뽑는다.
 */

/** 인쇄 방식 */
export type PaperPrintLayout = 'single' | 'booklet';

/** 처음에는 낱장 — 중철은 A3 프린터가 있어야 한다 */
export const DEFAULT_PAPER_PRINT_LAYOUT: PaperPrintLayout = 'single';

/**
 * '복합 지문은 묻는 작품만 인쇄' 의 처음 값 — **켜짐**(사용자 결정 2026-10-11).
 * 그 작품만 묻는 문항을 골라 담았다면 다른 작품까지 찍히는 것은 대개 원하지 않는다.
 */
export const DEFAULT_PAPER_TRIM_WORKS = true;

const LAYOUT_KEY = 'ara-paper-print-layout';
const TRIM_WORKS_KEY = 'ara-paper-trim-works';
/** 프린터마다 정해진 값이라 그 컴퓨터에 남긴다 — 한 번 고르면 다시 안 고른다 */
const BOOKLET_DUPLEX_KEY = 'ara-paper-booklet-duplex';
/** 시험지 디자인(기본·수능형·내신형) — 보기 화면에서 고른다(2026-12-05 원장 결정, 만들 때가 아니다) */
const DESIGN_KEY = 'ara-paper-design';

/**
 * 저장값을 읽는다 — 없거나 저장소에 못 닿으면 null.
 * @param key - localStorage 키
 * @returns 저장된 글자 또는 null
 */
function readRaw(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    // 시크릿 모드 등에서 localStorage 접근이 막힐 수 있다.
    return null;
  }
}

/**
 * 값을 저장한다. 실패해도 이번 화면에서는 고른 대로 보이므로 조용히 넘어간다.
 * @param key - localStorage 키
 * @param value - 저장할 글자
 */
function writeRaw(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 저장소가 막혔다 — 다음에 열면 처음 값으로 돌아갈 뿐이다
  }
}

/**
 * 인쇄 방식 값인가.
 * @param value - 검사할 값
 * @returns 알려진 값이면 true
 */
export function isPaperPrintLayout(value: string): value is PaperPrintLayout {
  return value === 'single' || value === 'booklet';
}

/**
 * 저장된 인쇄 방식을 읽는다.
 * @returns 저장값 (없거나 모르는 값이면 낱장)
 */
export function readPaperPrintLayout(): PaperPrintLayout {
  const raw = readRaw(LAYOUT_KEY) ?? '';
  return isPaperPrintLayout(raw) ? raw : DEFAULT_PAPER_PRINT_LAYOUT;
}

/**
 * 인쇄 방식을 저장한다. 모르는 값은 무시한다.
 * @param layout - 저장할 방식
 */
export function writePaperPrintLayout(layout: PaperPrintLayout): void {
  if (!isPaperPrintLayout(layout)) return;
  writeRaw(LAYOUT_KEY, layout);
}

/**
 * 양면 넘김 방향 값인가.
 * @param value - 검사할 값
 * @returns 알려진 값이면 true
 */
export function isBookletDuplex(value: string): value is BookletDuplex {
  return value === 'short' || value === 'long';
}

/**
 * 저장된 중철 양면 넘김 방향을 읽는다.
 * @returns 저장값 (없거나 모르는 값이면 짧은 쪽 — 뒷면을 돌리지 않는 예전 배치)
 */
export function readBookletDuplex(): BookletDuplex {
  const raw = readRaw(BOOKLET_DUPLEX_KEY) ?? '';
  return isBookletDuplex(raw) ? raw : DEFAULT_BOOKLET_DUPLEX;
}

/**
 * 중철 양면 넘김 방향을 저장한다. 모르는 값은 무시한다.
 * @param duplex - 저장할 방향
 */
export function writeBookletDuplex(duplex: BookletDuplex): void {
  if (!isBookletDuplex(duplex)) return;
  writeRaw(BOOKLET_DUPLEX_KEY, duplex);
}

/**
 * 저장된 '묻는 작품만 인쇄' 를 읽는다.
 * @returns 저장값 (없거나 모르는 값이면 켜짐)
 */
export function readPaperTrimWorks(): boolean {
  const raw = readRaw(TRIM_WORKS_KEY);
  if (raw === '1') return true;
  if (raw === '0') return false;
  return DEFAULT_PAPER_TRIM_WORKS;
}

/**
 * '묻는 작품만 인쇄' 를 저장한다.
 * @param on - 켤지
 */
export function writePaperTrimWorks(on: boolean): void {
  writeRaw(TRIM_WORKS_KEY, on ? '1' : '0');
}

/**
 * 다른 탭이 '묻는 작품만 인쇄' 를 바꾸면 알린다 — 미니 모의고사 미리보기가 확인한 값과 문제지 화면이 열 때 읽는 값이
 * 갈리지 않게(코덱스 r30). 저장소를 통째로 비운 경우(key null)도 알린다.
 * @param onChange - 새 값
 * @returns 구독 끊기
 */
export function subscribePaperTrimWorks(onChange: (on: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (e: StorageEvent) => {
    if (e.key === null || e.key === TRIM_WORKS_KEY) onChange(readPaperTrimWorks());
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

/**
 * 다른 탭이 시험지 디자인을 바꾸면 알린다(같은 탭의 쓰기는 storage 이벤트가 안 온다).
 * @returns 구독 해제
 */
export function subscribePaperDesign(onChange: (design: PaperDesign) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (e: StorageEvent) => {
    if (e.key === null || e.key === DESIGN_KEY) onChange(readPaperDesign());
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

/**
 * 저장된 시험지 디자인을 읽는다.
 * @returns 저장값 (없거나 모르는 값이면 기본 디자인 — 지금 모양 그대로)
 */
export function readPaperDesign(): PaperDesign {
  const raw = readRaw(DESIGN_KEY) ?? '';
  return isPaperDesign(raw) ? raw : DEFAULT_PAPER_DESIGN;
}

/**
 * 주소의 `?design=` — 링크가 디자인을 정해 열 때(미니 모의고사 문제지는 수능형으로 연다, 2026-12-15).
 * 저장하지 않는다 — 그 화면에서만 처음 값이다.
 * @param search - `location.search`
 * @returns 아는 디자인이면 그것, 아니면 null
 */
export function designFromSearch(search: string): PaperDesign | null {
  const raw = new URLSearchParams(search).get('design') ?? '';
  return isPaperDesign(raw) ? raw : null;
}

/**
 * 주소의 `?trim=` — 링크가 '묻는 작품만 인쇄' 의 처음 값을 정할 때(미니 모의고사 문제지는 확인 화면과 같게 켜고 연다,
 * 코덱스 r35). 저장하지 않는다 — 그 화면에서만 처음 값이고, 선생님이 그 화면에서 바꾸면 그때 저장된다.
 * @param search - `location.search`
 * @returns '1' 이면 켜짐, '0' 이면 꺼짐, 그 밖은 null(저장값을 따른다)
 */
export function trimFromSearch(search: string): boolean | null {
  const raw = new URLSearchParams(search).get('trim');
  if (raw === '1') return true;
  if (raw === '0') return false;
  return null;
}

/**
 * 시험지 디자인을 저장한다. 모르는 값은 무시한다.
 * @param design - 저장할 디자인
 */
export function writePaperDesign(design: PaperDesign): void {
  if (!isPaperDesign(design)) return;
  writeRaw(DESIGN_KEY, design);
}
