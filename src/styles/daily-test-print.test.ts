import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(path.join(__dirname, 'daily-test-print.css'), 'utf8');
const print = css.slice(css.indexOf('@media print'));
const globals = readFileSync(path.join(__dirname, '../app/globals.css'), 'utf8');

describe('daily-test-print.css — 데일리 테스트 인쇄', () => {
  it('앱 전역에서 불러온다', () => {
    expect(globals).toContain('@import "../styles/daily-test-print.css";');
  });

  it('쪽마다 A4 한 장이고 마지막 쪽 뒤에는 넘기지 않는다', () => {
    expect(print).toMatch(/\.daily-test-page \{[^}]*width: 210mm !important;[^}]*height: 297mm !important;[^}]*break-after: page;/);
    expect(print).toMatch(/\.daily-test-page:last-child \{\s*break-after: auto;/);
  });

  it('화면용 따라오기와 안쪽 스크롤을 푼다', () => {
    expect(print).toMatch(/\.daily-test-viewer \{[^}]*position: static !important;[^}]*max-height: none !important;[^}]*overflow: visible !important;/);
    expect(print).toMatch(/\.daily-test-layout \{\s*display: block !important;/);
  });

  it('다 못 그렸다는 안내는 종이에만 찍힌다', () => {
    expect(css.slice(0, css.indexOf('@media print'))).toMatch(/\.daily-test-wait \{\s*display: none;/);
    expect(print).toMatch(/\.daily-test-wait \{\s*display: block;/);
  });
});
