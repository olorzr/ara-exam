import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isLookFallbackFace } from '@/lib/problem-paper/paper-look';
import { ruleOf, rulesOf, selectorsOf, valueOf } from './paper-look-css-kit';

/** 수능형·내신형 대체 글꼴(`useLookFonts` 의 fallback) 규칙의 불변식 — 나머지는 paper-look.test.ts */

describe('시험지 디자인 CSS — 대체 글꼴(useLookFonts 의 fallback)', () => {
  /** 기기 글꼴과 같은 출처 옛 글자 안전망만 — 웹 글꼴(CDN·디자인)이 하나라도 있으면 쪼개기가 글꼴을 안 기다리는 근거가 깨진다 */
  const ALLOWED = new Set([
    'Nanum Barun Gothic YetHangul', 'AppleMyungjo', 'Batang', 'Noto Serif CJK KR', 'serif',
    'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans CJK KR', 'sans-serif',
  ]);
  const familiesOf = (value: string) => value.replace(/!important/, '').split(',')
    .map((name) => name.trim().replace(/^'|'$/g, '')).filter(Boolean);
  /** 앱이 웹 글꼴로 내려받는 이름들(@font-face) */
  const webFaces = ['src/app/globals.css', 'src/styles/book-fonts.css'].flatMap((path) => [
    ...readFileSync(join(process.cwd(), path), 'utf8').matchAll(/@font-face\s*\{[^}]*font-family:\s*'([^']+)'/g),
  ].map((m) => m[1]));

  it.each([['exam', 'paper-look-exam.css'], ['school', 'paper-look-school.css']] as const)(
    '%s 은 문서 전체(옛한글 블록·표지 빼고)를 웹 글꼴 없는 한 벌로 덮는다(코덱스 9·10R)',
    (look, file) => {
      const root = `.pb-look--${look}.pb-look--fallback:not(.a4-sheet--cover)`;
      const rule = rulesOf(file).find((r) => selectorsOf(r.selector).includes(root));
      if (!rule) throw new Error(`${file} 에 ${root} 규칙이 없다`);
      expect(selectorsOf(rule.selector)).toEqual([
        root, `${root} :not(.yet-hangul, .yet-hangul-serif, .yet-hangul *, .yet-hangul-serif *)`,
      ]);
      const value = valueOf(rule.body, 'font-family') ?? '';
      expect(value).toMatch(/!important$/);
      const families = familiesOf(value);
      expect(families[0]).toBe('Nanum Barun Gothic YetHangul');
      for (const family of families) expect(ALLOWED.has(family), family).toBe(true);
      // 내려받는 글꼴은 옛 글자만 맡는 같은 출처 안전망 하나뿐
      expect(families.filter((family) => webFaces.includes(family))).toEqual(['Nanum Barun Gothic YetHangul']);
      // 가상 요소(말머리)는 선택자에 안 걸리고 글꼴 변수를 쓴다 — 변수도 같은 한 벌
      const stack = value.replace(/\s*!important$/, '');
      expect(valueOf(rule.body, '--pb-look-body-font')).toBe(stack);
      expect(valueOf(rule.body, '--pb-look-label-font')).toBe(stack);
    },
  );

  it.each([
    ['.yet-hangul', 'sans-serif'], ['.yet-hangul-serif', 'serif'],
  ] as const)('옛한글 블록(%s)은 같은 출처 옛한글 글꼴 다음 기기 글꼴로 — CDN 글꼴로 떨어지지 않는다(코덱스 12R)', (cls, generic) => {
    const rule = ruleOf('paper-look.css', `.pb-look.pb-look--fallback:not(.a4-sheet--cover) ${cls}`);
    const value = valueOf(rule.body, 'font-family') ?? '';
    expect(value).toMatch(/!important$/);
    const families = familiesOf(value);
    expect(families.at(-1)).toBe(generic);
    const web = families.filter((family) => webFaces.includes(family));
    // 웹 글꼴은 대체 글꼴 문서가 기다리는 글꼴(`isLookFallbackFace`)뿐이고, 나머지는 기기 글꼴
    expect(web.length).toBeGreaterThan(0);
    for (const family of web) expect(isLookFallbackFace({ family } as FontFace), family).toBe(true);
    for (const family of families.filter((name) => !webFaces.includes(name))) expect(ALLOWED.has(family), family).toBe(true);
  });
});
