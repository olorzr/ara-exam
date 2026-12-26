import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(path.resolve(__dirname, 'reference-ara.css'), 'utf8');
const TRIANGLE = ".pb-sheet.ref-sheet.ref-sheet--ara span[data-shape='triangle']:not(:has(*), [data-note], [data-note] *, u *, a *)";

function ruleOf(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start));
}

describe('reference-ara.css', () => {
  it('글자만 든 세모는 낱말을 감싸고(밑줄 · 풀이 안은 공통 기호 그대로), 배경을 끈 인쇄에서도 남는다', () => {
    expect(ruleOf(TRIANGLE)).toContain('grid-template-columns: 5fr 11fr 5fr');
    expect(ruleOf(TRIANGLE)).toContain('text-decoration: none');
    const mark = ruleOf(`${TRIANGLE}::before`);
    expect(mark).toContain("content: ''");
    expect(mark).toContain('clip-path: polygon(evenodd');
    expect(mark).toContain('print-color-adjust: exact');
  });
});
