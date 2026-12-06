import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CHOICE_GRID_COLUMNS, CHOICE_GRID_GAP_PX, CHOICE_ROW_FEW_GAP_PX, CHOICE_ROW_FEW_MAX, CHOICE_ROW_GAP_PX,
} from '@/lib/problem-paper/choice-layout';
import { LOOK_METRICS, type PaperLook } from '@/lib/problem-paper/paper-look';

/**
 * 수능형·내신형 디자인 CSS 의 불변식 — 글자로 대조한다.
 *
 * jsdom 은 배치를 못 하고 줄임·낱 속성을 특이도로 견주지 못한다(problem-paper.test.ts). 그래서 '어떤 규칙이 어떤
 * 선택자에 어떤 값으로 있는가' 를 본다. 실제 모양은 헤드리스 크롬 하네스로 봤다(CLAUDE.md '시험지 디자인').
 */

import {
  ALL_RULES, CSS, FILES, ruleOf, rulesOf, selectorsOf, valueOf,
} from './paper-look-css-kit';

const px = (value: string | null) => Number.parseFloat(value ?? 'NaN');

const BOX_TARGETS = ":is([data-box^='보기'], [data-box^='자료'], [data-box^='조건'])";

describe('시험지 디자인 CSS — 파일', () => {
  it.each(FILES)('%s 는 300줄 이하다', (name) => {
    expect(CSS[name].split('\n').length).toBeLessThanOrEqual(300);
  });

  it('겹친 블록이 없다 — 이 테스트의 규칙 가르기가 그것을 전제한다', () => {
    for (const name of FILES) expect(CSS[name]).not.toMatch(/@(media|supports|layer)/);
  });

  it('globals.css 가 problem-paper.css 바로 뒤에 불러온다 — 같은 특이도의 규칙을 차례로 이긴다', () => {
    const globals = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
    const imports = [...globals.matchAll(/@import "\.\.\/styles\/([^"]+)";/g)].map((m) => m[1]);
    const base = imports.indexOf('problem-paper.css');
    expect(base).toBeGreaterThanOrEqual(0);
    expect(imports.slice(base + 1, base + 1 + FILES.length)).toEqual([...FILES]);
  });
});

describe('시험지 디자인 CSS — 범위', () => {
  it('모든 규칙이 디자인 뿌리(`.pb-look`·`.pb-look--*`) 아래다 — 기본 디자인·책 내지·O,X 에 한 줄도 걸리지 않는다', () => {
    // `pb-look-` 로 시작하는 클래스 이름만으로는 범위가 아니다 — 뿌리 밖의 같은 클래스에도 걸린다(코덱스 1R).
    // 머리·바닥·안내는 특이도를 안 바꾸려고 `:where(뿌리)` 로 묶는다
    for (const rule of ALL_RULES) {
      for (const part of selectorsOf(rule.selector)) {
        expect(part, `${rule.file}: ${rule.selector}`).toMatch(/\.pb-look(?![\w-])|\.pb-look--(?:exam|school)(?![\w-])/);
      }
    }
  });

  it.each([['paper-look-exam.css', 'exam'], ['paper-look-school.css', 'school']] as const)(
    '%s 의 규칙은 전부 그 디자인 뿌리 아래다 — 다른 디자인에 새지 않는다',
    (file, look) => {
      for (const rule of rulesOf(file)) {
        for (const part of selectorsOf(rule.selector)) expect(part, rule.selector).toContain(`.pb-look--${look}`);
      }
    },
  );

  it('뿌리의 글꼴·크기·색은 표지 낱장을 뺀다 — 표지도 같은 className 을 받는다', () => {
    const root = ruleOf('paper-look.css', '.pb-sheet.pb-look:not(.a4-sheet--cover)');
    expect(valueOf(root.body, 'font-family')).toBe('var(--pb-look-body-font)');
    expect(valueOf(root.body, 'word-break')).toBe('keep-all');
    // 글꼴을 거는 규칙은 뿌리(본문 글꼴)와 이름표 글꼴뿐이다 — 옛한글 블록은 제 글꼴을 쓴다
    // 대체 글꼴 규칙(문서 전체를 기기 글꼴 한 벌로 덮는다)은 따로 본다
    for (const rule of ALL_RULES.filter((r) => !r.selector.includes('.pb-look--fallback'))) {
      const family = valueOf(rule.body, 'font-family');
      if (family) expect(family, rule.selector).toMatch(/^var\(--pb-look-(body|label)-font\)$/);
    }
    expect(ALL_RULES.filter((r) => valueOf(r.body, 'font-family') === 'var(--pb-look-body-font)')).toHaveLength(1);
  });

  it('두 디자인의 글꼴 목록에 옛 낱자 안전망 얼굴이 있다', () => {
    for (const file of ['paper-look-exam.css', 'paper-look-school.css'] as const) {
      const vars = rulesOf(file)[0].body;
      expect(valueOf(vars, '--pb-look-body-font')).toContain("'Nanum Barun Gothic YetHangul'");
    }
  });

  it('수능형 본문은 운영체제 글꼴보다 웹폰트가 먼저다 — 원문자·한자는 본명조, 장음 부호(ː)는 Pretendard', () => {
    // 받아 쓰는 나눔명조에는 ①·ⓐ·한자·ː 가 없다. 운영체제 명조로 떨어지면 컴퓨터마다 모양이 다르고 ː 가 전각으로 벌어진다
    const families = (valueOf(rulesOf('paper-look-exam.css')[0].body, '--pb-look-body-font') ?? '')
      .split(',').map((name) => name.trim().replace(/'/g, ''));
    const at = (name: string) => families.indexOf(name);
    expect(at('Nanum Myeongjo')).toBe(0);
    expect(at('Noto Serif KR')).toBeGreaterThan(0);
    expect(at('Noto Serif KR')).toBeLessThan(at('Pretendard Variable'));
    expect(at('Pretendard')).toBeLessThan(at('AppleMyungjo'));
    expect(at('AppleMyungjo')).toBeLessThan(at('serif'));
  });
});

describe('시험지 디자인 CSS — 수치는 paper-look.ts 와 같은 값', () => {
  const VARS: Record<PaperLook, string> = {
    exam: ruleOf('paper-look-exam.css', '.pb-look--exam').body,
    school: ruleOf('paper-look-school.css', '.pb-look--school').body,
  };

  it.each(['exam', 'school'] as const)('%s — 번호 칸·틈·선지 글자·기호 칸', (look) => {
    const vars = VARS[look];
    const metrics = LOOK_METRICS[look];
    expect([
      px(valueOf(vars, '--pb-look-num-w')), px(valueOf(vars, '--pb-look-num-w2')), px(valueOf(vars, '--pb-look-num-w3')),
    ]).toEqual([...metrics.numWidthPx]);
    expect(px(valueOf(vars, '--pb-look-num-gap'))).toBe(metrics.numGapPx);
    expect(px(valueOf(vars, '--pb-look-choice-size'))).toBe(metrics.choiceFontPx);
    expect(px(valueOf(vars, '--pb-look-glyph-w')) + px(valueOf(vars, '--pb-look-glyph-gap'))).toBe(metrics.glyphCellPx);
  });

  it('두 디자인이 같은 변수를 빠짐없이 정한다 — 한쪽만 더하면 그 디자인에서 값이 빈다', () => {
    const names = (body: string) => [...body.matchAll(/(--pb-look-[\w-]+)\s*:/g)].map((m) => m[1]).sort();
    expect(names(VARS.exam)).toEqual(names(VARS.school));
    // 공통 뼈대·답지가 읽는 변수는 전부 정해져 있다
    const used = new Set(
      [CSS['paper-look.css'], CSS['paper-look-key.css']].flatMap((text) =>
        [...text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/var\((--pb-look-[\w-]+)\)/g)].map((m) => m[1])),
    );
    used.delete('--pb-look-indent'); // 뼈대가 스스로 계산한다
    for (const name of used) expect(names(VARS.exam), name).toContain(name);
  });

  it('세 칸 선지의 칸 수·틈은 choice-layout.ts 와 같다', () => {
    const grid = ruleOf('paper-look.css', '.pb-look .pb-q__choices--grid').body;
    expect(valueOf(grid, 'grid-template-columns')).toBe(`repeat(${CHOICE_GRID_COLUMNS}, minmax(0, 1fr))`);
    expect(px(valueOf(grid, 'column-gap'))).toBe(CHOICE_GRID_GAP_PX);
  });

  it('한 줄 선지의 최소 틈은 choice-layout.ts 와 같고, 어림이 틀려도 줄을 바꿔 단 안에 든다', () => {
    const row = ruleOf('paper-look.css', '.pb-look .pb-q__choices--row').body;
    expect(px(valueOf(row, 'column-gap'))).toBe(CHOICE_ROW_GAP_PX);
    expect(valueOf(row, 'flex-wrap')).toBe('wrap');
    // 선지 하나가 단보다 길어도 옆 단을 덮지 않는다 — 꺾을 수 있어야 한다(nowrap 금지, 코덱스 1R)
    const choice = ruleOf('paper-look.css', '.pb-look .pb-q__choices--row > .pb-q__choice').body;
    expect(valueOf(choice, 'max-width')).toBe('100%');
    expect(valueOf(choice, 'overflow-wrap')).toBe('anywhere');
    expect(valueOf(choice, 'white-space')).toBeNull();
  });

  it('셋 이하 선지의 넓은 틈과 그 경계는 choice-layout.ts 가 판정에 쓰는 값과 같다(코덱스 3R)', () => {
    const few = ruleOf('paper-look.css', `.pb-look .pb-q__choices--row:not(:has(> :nth-child(${CHOICE_ROW_FEW_MAX + 1})))`).body;
    expect(px(valueOf(few, 'column-gap'))).toBe(CHOICE_ROW_FEW_GAP_PX);
  });

  it('들여쓰기 변수는 문항 뿌리에서 다시 선언한다 — 두·세 자리 번호가 폭을 바꾸면 따라와야 한다', () => {
    const again = ruleOf('paper-look.css', '.pb-look .pb-q, .pb-look .pb-q__explanation--part').body;
    expect(valueOf(again, '--pb-look-indent')).toBe('calc(var(--pb-look-num-w) + var(--pb-look-num-gap))');
    expect(valueOf(ruleOf('paper-look.css', '.pb-look .pb-q--d2').body, '--pb-look-num-w')).toBe('var(--pb-look-num-w2)');
    expect(valueOf(ruleOf('paper-look.css', '.pb-look .pb-q--d3').body, '--pb-look-num-w')).toBe('var(--pb-look-num-w3)');
  });
});

describe('시험지 디자인 CSS — 문항 사이 간격', () => {
  it('`--pb-q-gap` 만 바꾼다 — 문항 뿌리에 여백을 직접 걸지 않는다(엔진이 블록 높이를 잰다)', () => {
    expect(valueOf(ruleOf('paper-look-exam.css', '.pb-sheet.pb-look--exam').body, '--pb-q-gap')).toBe('28px');
    expect(valueOf(ruleOf('paper-look-school.css', '.pb-sheet.pb-look--school').body, '--pb-q-gap')).toBe('22px');
    const onQuestionRoot = ALL_RULES.filter((r) => selectorsOf(r.selector).some((part) => /\.pb-q(--[\w-]+)?$/.test(part)));
    expect(onQuestionRoot.length).toBeGreaterThan(0);
    for (const rule of onQuestionRoot) expect(rule.body, rule.selector).not.toMatch(/(^|[;\s])(margin|padding)[\w-]*\s*:/);
  });
});

describe('시험지 디자인 CSS — 상자 말머리', () => {
  /** 말머리를 고르는 규칙 — `blockquote:not([data-box])`(말머리 없는 상자의 선 색)는 해당 없다 */
  const boxRules = ALL_RULES.filter((r) => r.selector.includes('[data-box^='));

  it('새 말머리 모양은 보기·자료·조건만 — (가)·[A] 는 기본 디자인 그대로다', () => {
    expect(boxRules.length).toBeGreaterThanOrEqual(5);
    for (const rule of boxRules) {
      const targets = rule.selector.match(/\[data-box[^\]]*\]/g) ?? [];
      expect(targets, rule.selector).toEqual(["[data-box^='보기']", "[data-box^='자료']", "[data-box^='조건']"]);
      expect(rule.selector).toContain(BOX_TARGETS);
    }
    // 말머리 값을 통째로(`[data-box='…']`) 고르는 규칙은 없다 — '보기 2' 처럼 번호가 붙은 말머리가 빠진다
    expect(ALL_RULES.some((r) => /\[data-box=/.test(r.selector))).toBe(false);
  });

  it('상자 틀의 여백·선 규칙은 특이도 (0,2,1) — 쪼갠 조각 규칙 (0,3,1) 이 이겨야 조각마다 윗선·말머리가 안 되살아난다', () => {
    const edges = /(^|[;\s])(padding(-top|-bottom)?|margin(-top|-bottom)?|border(-top|-bottom)?(-width|-style)?)\s*:/;
    const frame = boxRules.filter((r) => !r.selector.includes('::before') && edges.test(r.body));
    expect(frame.map((r) => r.selector).sort()).toEqual([
      // 표 칸 안 상자(말머리를 흐름 안에 둔다)도 `:where` 로 같은 특이도 — 뒤에 와서 이긴다
      `.pb-look--exam :where(td, th) blockquote${BOX_TARGETS}`,
      `.pb-look--exam blockquote${BOX_TARGETS}`,
      `.pb-look--school blockquote${BOX_TARGETS}`,
    ]);
    // 줄임 속성으로 쓰지 않는다 — 조각 규칙이 낱 속성이라 jsdom 대조(problem-paper.test)가 갈린다
    for (const rule of frame) expect(rule.body, rule.selector).not.toMatch(/(^|[;\s])(padding|margin|border)\s*:/);
  });

  it('내신형의 단 폭 전체 당기기는 왼쪽 여백 하나뿐이고, 상자로 시작하는 문항은 뺀다', () => {
    const pull = boxRules.filter((r) => r.selector.includes('.pb-q__unit'));
    expect(pull).toHaveLength(1);
    expect(pull[0].selector).toContain('.pb-q:not(.pb-q--boxlead)');
    expect(pull[0].body.trim()).toBe('margin-left: calc(-1 * var(--pb-look-indent));');
  });
});

describe('시험지 디자인 CSS — 내신형 쪽 테두리 세 조각', () => {
  const school = (selector: string) => ruleOf('paper-look-school.css', selector).body;

  it('본문 칸: 내민 폭 = 선 굵기 + 안쪽 여백 — 본문 폭이 그대로여야 잰 줄바꿈과 그린 줄바꿈이 같다', () => {
    const body = school('.a4-sheet.pb-look--school > .a4-sheet__body');
    const out = -px((valueOf(body, 'margin') ?? '').split(' ')[1]);
    const line = px(valueOf(body, 'border-left'));
    const pad = px((valueOf(body, 'padding') ?? '').split(' ')[1]);
    expect(out).toBe(16);
    expect(line + pad).toBe(out);
    expect(valueOf(body, 'border-right')).toBe(valueOf(body, 'border-left'));
    // 측정 컨테이너(.a4-measure)에는 걸리지 않는다
    expect(ALL_RULES.some((r) => r.selector.includes('.a4-measure'))).toBe(false);
  });

  it('머리 래퍼·닫는 띠가 같은 폭·같은 굵기로 내민다 — 선이 이어진다', () => {
    const head = school(':where(.pb-look--school) .pb-look-sh, :where(.pb-look--school) .pb-look-sr');
    const close = school(':where(.pb-look--school) .pb-look-sf__close');
    for (const part of [head, close]) {
      expect(valueOf(part, 'margin')).toBe('0 -16px');
      expect(valueOf(part, 'border')).toBe('2px solid var(--pb-look-ink)');
    }
    expect(valueOf(head, 'border-bottom')).toBe('0');
    expect(valueOf(close, 'border-top')).toBe('0');
  });

  it('바닥글은 줄어들지 않는다 — 낱장이 세로 flex 다', () => {
    expect(valueOf(school(':where(.pb-look--school) .pb-look-sf'), 'flex')).toBe('none');
    expect(valueOf(ruleOf('paper-look-exam.css', ':where(.pb-look--exam) .pb-look-xf').body, 'flex')).toBe('none');
  });
});

describe('시험지 디자인 CSS — 표 칸 안 말머리(코덱스 13R)', () => {
  it('수능형은 칸 안에서 말머리를 상자 흐름 안에 두고, 답지 최소 폭 계산에 그 표시를 남긴다', () => {
    const box = ruleOf('paper-look-exam.css', `.pb-look--exam :where(td, th) blockquote${BOX_TARGETS}`);
    expect(valueOf(box.body, '--pb-box-label-flow')).toBe('1');
    const label = ruleOf('paper-look-exam.css', `.pb-look--exam :where(td, th) blockquote${BOX_TARGETS}::before`);
    expect(valueOf(label.body, 'position')).toBe('static');
    expect(valueOf(label.body, 'transform')).toBe('none');
    expect(valueOf(label.body, 'left')).toBe('auto');
    expect(valueOf(label.body, 'white-space')).toBe('normal');
  });

  it('내신형 말머리는 늘 상자 흐름 안이라 상자 규칙이 그 표시를 단다(코덱스 20R)', () => {
    const box = ruleOf('paper-look-school.css', `.pb-look--school blockquote${BOX_TARGETS}`);
    expect(valueOf(box.body, '--pb-box-label-flow')).toBe('1');
    const label = ruleOf('paper-look-school.css', `.pb-look--school blockquote${BOX_TARGETS}::before`);
    expect(valueOf(label.body, 'position')).toBe('static');
  });

  it('흐름 안 말머리 표시는 모든 상자에서 0 으로 시작한다 — 〈보기〉 안 (가) 상자가 물려받지 않게(마지막 라운드)', () => {
    const reset = ruleOf('paper-look.css', ':where(.pb-look) blockquote[data-box]');
    expect(valueOf(reset.body, '--pb-box-label-flow')).toBe('0');
  });

  it('머리글 제목은 줄 수에 상한이 있다 — 아주 긴 제목이 첫 쪽을 다 차지하지 않게(코덱스 21R)', () => {
    const title = ruleOf('paper-look.css', ':where(.pb-look) .pb-look-title-text');
    expect(valueOf(title.body, 'display')).toBe('-webkit-box');
    expect(valueOf(title.body, '-webkit-box-orient')).toBe('vertical');
    expect(valueOf(title.body, '-webkit-line-clamp')).toBe('2');
    expect(valueOf(title.body, 'overflow')).toBe('hidden');
    const narrow = ruleOf('paper-look.css', ':where(.pb-look) .pb-look-sh__title .pb-look-title-text');
    expect(valueOf(narrow.body, '-webkit-line-clamp')).toBe('3');
  });
});
