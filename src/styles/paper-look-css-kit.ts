import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 수능형·내신형 CSS 불변식 테스트(paper-look*.test.ts)가 같이 쓰는 읽기·가르기 도구 */

const read = (name: string) => readFileSync(join(process.cwd(), 'src/styles', name), 'utf8');

export const FILES = ['paper-look.css', 'paper-look-exam.css', 'paper-look-school.css', 'paper-look-key.css'] as const;
export const CSS = Object.fromEntries(FILES.map((name) => [name, read(name)])) as Record<(typeof FILES)[number], string>;

export interface Rule {
  file: string;
  selector: string;
  body: string;
}

/** 주석을 걷고 `선택자 { 선언 }` 으로 가른다 — 이 파일들에는 겹친 블록(@media)이 없다 */
export function rulesOf(file: (typeof FILES)[number]): Rule[] {
  const text = CSS[file].replace(/\/\*[\s\S]*?\*\//g, '');
  return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    file, selector: m[1].replace(/\s+/g, ' ').trim(), body: m[2],
  }));
}

export const ALL_RULES = FILES.flatMap(rulesOf);

/** 선택자 목록을 맨 바깥 쉼표에서 가른다 — `:is(a, b)` 안의 쉼표는 가르지 않는다 */
export function selectorsOf(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  [...list].forEach((ch, i) => {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch !== ',' || depth > 0) return;
    out.push(list.slice(start, i).trim());
    start = i + 1;
  });
  return [...out, list.slice(start).trim()];
}

/** 선언 값 — 없으면 null */
export function valueOf(body: string, property: string): string | null {
  const m = new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+);`).exec(body);
  return m ? m[1].trim() : null;
}

export function ruleOf(file: (typeof FILES)[number], selector: string): Rule {
  const rule = rulesOf(file).find((r) => r.selector === selector);
  if (!rule) throw new Error(`${file} 에 ${selector} 규칙이 없다`);
  return rule;
}
