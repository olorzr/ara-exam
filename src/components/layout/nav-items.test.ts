import { describe, it, expect } from 'vitest';
import {
  buildNavSections,
  flattenNavItems,
  isNavBranch,
  isNavItemActive,
  isNavSectionActive,
  resolveOpenBranch,
  type NavItem,
  type NavSection,
} from './nav-items';

/** 구간 목록에서 href 로 항목을 찾는다 */
function findItem(sections: NavSection[], href: string): NavItem {
  for (const section of sections) {
    const hit = flattenNavItems(section).find((item) => item.href === href);
    if (hit) return hit;
  }
  throw new Error(`nav item not found: ${href}`);
}

const sections = buildNavSections(false);

describe('isNavItemActive', () => {
  it('경로가 정확히 같으면 활성이다', () => {
    expect(isNavItemActive('/words', findItem(sections, '/words'))).toBe(true);
  });

  it('하위 경로도 활성이다 (개념지 편집기, 단어 입력·단어장)', () => {
    const concept = findItem(sections, '/exam/builder');
    expect(isNavItemActive('/exam/builder/new', concept)).toBe(true);
    expect(isNavItemActive('/exam/builder/abc-123', concept)).toBe(true);

    const words = findItem(sections, '/words');
    expect(isNavItemActive('/words/new', words)).toBe(true);
    expect(isNavItemActive('/words/print', words)).toBe(true);
  });

  it('형제 경로를 잡지 않는다', () => {
    // 접두사 매칭이라 같은 /exam 아래의 다른 메뉴를 서로 켜면 안 된다
    expect(isNavItemActive('/exam/create', findItem(sections, '/exam/builder'))).toBe(false);
    expect(isNavItemActive('/exam/builder', findItem(sections, '/exam/history'))).toBe(false);
  });

  it('세그먼트 경계를 지킨다 — /wordsomething 은 /words 가 아니다', () => {
    expect(isNavItemActive('/wordsomething', findItem(sections, '/words'))).toBe(false);
  });

  it('extraPrefixes 로 저장된 시험지 보기·시험지 생성이 단어 시험지에 붙는다', () => {
    const history = findItem(sections, '/exam/history');
    expect(isNavItemActive('/exam/view', history)).toBe(true);
    // 생성은 메뉴 항목이 아니라 목록 안 버튼이므로 활성 표시가 목록에 붙는다
    expect(isNavItemActive('/exam/create', history)).toBe(true);
    expect(isNavItemActive('/exam/history', history)).toBe(true);
    // 같은 /exam 아래여도 다른 메뉴는 켜지지 않는다
    expect(isNavItemActive('/exam/view', findItem(sections, '/exam/builder'))).toBe(false);
  });
});

describe('학교 프린트 시험지 메뉴', () => {
  it('스캔 올리기와 시험지 화면이 이 항목에 붙는다', () => {
    const printSheets = findItem(sections, '/print-sheets');
    expect(isNavItemActive('/print-sheets', printSheets)).toBe(true);
    expect(isNavItemActive('/print-sheets/upload', printSheets)).toBe(true);
    expect(isNavItemActive('/print-sheets/new', printSheets)).toBe(true);
    expect(isNavItemActive('/print-sheets/abc-123', printSheets)).toBe(true);
  });

  it('개념지와 서로를 켜지 않는다 — 같은 그룹이지만 다른 화면이다', () => {
    expect(isNavItemActive('/print-sheets', findItem(sections, '/exam/builder'))).toBe(false);
    expect(isNavItemActive('/exam/builder/abc', findItem(sections, '/print-sheets'))).toBe(false);
  });
});

describe('데일리 테스트 메뉴', () => {
  const daily = sections[1];
  const branches = daily.kind === 'group' ? daily.items.filter(isNavBranch) : [];

  it('대시보드 바로 아래 첫 묶음이고, 책은 종류 이름만 늘어선다(2026-12-29)', () => {
    expect(daily.id).toBe('daily');
    expect(daily.kind === 'group' && daily.label).toBe('데일리 테스트');
    expect(daily.items.map((i) => i.label)).toEqual(['미니 모의고사', 'THE ARA 어휘', '어휘', '문학', '문법']);
  });

  it('종류 안에는 권 번호가 있고, 화면 읽기 프로그램에는 책 이름을 준다', () => {
    const volumes = (count: number) => Array.from({ length: count }, (_, i) => String(i + 1).padStart(2, '0'));
    expect(branches.map((b) => b.children.map((i) => i.label))).toEqual([['17', '18', '19', '20', '21', '22', '23'], volumes(16), volumes(3), volumes(2)]);
    expect(findItem(sections, '/daily-tests/the-ara-vocab-02').ariaLabel).toBe('THE ARA 어휘 18');
    expect(findItem(sections, '/daily-tests/vocab-16').ariaLabel).toBe('어휘 16');
  });

  it('교재끼리, 문제 은행 메뉴와 서로를 켜지 않는다', () => {
    const active = (path: string) => sections.flatMap(flattenNavItems).filter((i) => isNavItemActive(path, i)).map((i) => i.href);
    expect(active('/daily-tests/the-ara-vocab-01')).toEqual(['/daily-tests/the-ara-vocab-01']);
    expect(active('/daily-tests/vocab-01')).toEqual(['/daily-tests/vocab-01']);
    expect(active('/problems/mini-mock')).toEqual(['/problems/mini-mock']);
  });

  it('묶음 안의 책을 보고 있으면 데일리 테스트 그룹도 활성이다', () => {
    expect(isNavSectionActive('/daily-tests/munhak-02', daily)).toBe(true);
    expect(isNavSectionActive('/words', daily)).toBe(false);
  });

  it('손대지 않으면 지금 보는 책의 종류만 펼치고, 책 화면이 아니면 다 접는다', () => {
    expect(resolveOpenBranch('/dashboard', branches, null)).toBeNull();
    expect(resolveOpenBranch('/daily-tests/vocab-07', branches, null)).toBe('vocab');
    expect(resolveOpenBranch('/daily-tests/the-ara-vocab-01', branches, null)).toBe('the-ara-vocab');
  });

  it('손으로 펴거나 접은 것은 그 화면에서만 따르고, 옮기면 경로를 따른다', () => {
    const at = '/daily-tests/vocab-07';
    expect(resolveOpenBranch(at, branches, { id: 'munhak', at })).toBe('munhak');
    expect(resolveOpenBranch(at, branches, { id: null, at })).toBeNull();
    expect(resolveOpenBranch('/daily-tests/munbeop-01', branches, { id: 'munhak', at })).toBe('munbeop');
    expect(resolveOpenBranch('/dashboard', branches, { id: 'munhak', at })).toBeNull();
  });
});

describe('문제 은행 메뉴', () => {
  it('형제 경로가 서로를 켜지 않는다 — /problems 를 실제 경로로 두지 않은 이유', () => {
    const archive = findItem(sections, '/problems/archive');
    const sheets = findItem(sections, '/problems/sets');
    const papers = findItem(sections, '/problems/papers');

    expect(isNavItemActive('/problems/sources', archive)).toBe(false);
    expect(isNavItemActive('/problems/archive', sheets)).toBe(false);
    expect(isNavItemActive('/problems/papers/abc-123', papers)).toBe(true);
    expect(isNavItemActive('/problems/papers/new', archive)).toBe(false);
  });

  it('문항 편집(/problems/edit/[id])은 아카이브에 붙는다', () => {
    const archive = findItem(sections, '/problems/archive');
    expect(isNavItemActive('/problems/edit/abc-123', archive)).toBe(true);
    // 다른 메뉴로는 새지 않는다
    expect(isNavItemActive('/problems/edit/abc-123', findItem(sections, '/problems/sets'))).toBe(false);
  });

  it('기출 시험지 한 메뉴가 세트·목록·시험 보기·원본 대조 고치기를 다 켠다 — 아카이브로 새지 않는다(2026-11-22)', () => {
    const sheets = findItem(sections, '/problems/sets');
    for (const path of [
      '/problems/sets', '/problems/sets/view', '/problems/sets/exam/abc-123', '/problems/sources', '/problems/sources/abc-123',
      '/problems/auto-ingest', '/problems/auto-ingest/abc-123',
    ]) {
      expect(isNavItemActive(path, sheets)).toBe(true);
      expect(isNavItemActive(path, findItem(sections, '/problems/archive'))).toBe(false);
    }
    expect(isNavItemActive('/problems/papers', sheets)).toBe(false);
  });

  it('O,X·단답형은 자기 경로에서만 켜진다 — 형제와 서로를 켜지 않는다', () => {
    const quiz = findItem(sections, '/problems/quiz');
    expect(isNavItemActive('/problems/quiz', quiz)).toBe(true);
    expect(isNavItemActive('/problems/archive', quiz)).toBe(false);
    expect(isNavItemActive('/problems/quiz', findItem(sections, '/problems/archive'))).toBe(false);
    expect(isNavItemActive('/problems/quiz', findItem(sections, '/problems/papers'))).toBe(false);
  });
});

describe('isNavSectionActive', () => {
  it('그룹 안의 항목이 활성이면 그룹도 활성이다', () => {
    const wordsGroup = sections.find((s) => s.id === 'words')!;
    expect(isNavSectionActive('/exam/create', wordsGroup)).toBe(true);
    expect(isNavSectionActive('/words/new', wordsGroup)).toBe(true);
    expect(isNavSectionActive('/categories', wordsGroup)).toBe(false);
  });
});

describe('buildNavSections', () => {
  it('요청한 메뉴 구조를 순서대로 만든다', () => {
    expect(sections.map((s) => s.id)).toEqual(['home', 'daily', 'concept', 'words', 'problems', 'etc']);

    const concept = sections.find((s) => s.id === 'concept')!;
    expect(concept.kind).toBe('group');
    // 작품 전문 · 개념은 원장에게만 보인다(아래 따로 본다)
    expect(concept.items.map((i) => i.label)).toEqual(['개념지', '학교 프린트 시험지']);

    const words = sections.find((s) => s.id === 'words')!;
    expect(words.kind).toBe('group');
    // 시험지 생성은 메뉴가 아니라 단어 시험지 화면의 버튼이다
    expect(words.items.map((i) => i.label)).toEqual(['단어 관리', '단어 시험지']);

    const problems = sections.find((s) => s.id === 'problems')!;
    expect(problems.kind).toBe('group');
    // 그룹 이름은 '문제 은행' — 접힘 상태 저장 키(id)는 'problems' 그대로다
    expect(problems.kind === 'group' && problems.label).toBe('문제 은행');
    expect(problems.items.map((i) => i.label)).toEqual([
      '문제 아카이브', '기출 시험지', '문제지 조합', '오류 신고', 'O,X·단답형',
    ]);

    const etc = sections.find((s) => s.id === 'etc')!;
    expect(etc.items.map((i) => i.label)).toEqual(['카테고리 관리', '학원 AI']);
  });

  it('책 만들기 메뉴는 없다 — 원장에게도(2026-12-16 걷음)', () => {
    for (const all of [sections, buildNavSections(true)]) {
      expect(all.some((s) => s.id === 'books')).toBe(false);
      expect(all.flatMap(flattenNavItems).some((i) => i.href.startsWith('/books'))).toBe(false);
    }
    const admin = buildNavSections(true);
    expect(admin.map((s) => s.id)).toEqual(['home', 'daily', 'concept', 'words', 'problems', 'etc', 'admin']);
    const adminProblems = admin.find((s) => s.id === 'problems')!;
    expect(adminProblems.items.map((i) => i.label)).toEqual(['문제 아카이브', '기출 시험지', '문제지 조합', '오류 신고', 'O,X·단답형', '비공개 보관함']);
  });

  it('감사 로그는 관리자에게만, 하단 구간으로 나온다', () => {
    expect(sections.some((s) => s.id === 'admin')).toBe(false);

    const adminSections = buildNavSections(true);
    const admin = adminSections.at(-1)!;
    expect(admin.id).toBe('admin');
    expect(admin.footer).toBe(true);
    expect(flattenNavItems(admin).map((i) => i.href)).toEqual(['/admin/audit']);
  });
});

describe('작품 전문 · 개념 메뉴', () => {
  it('원장에게만 보인다 — 읽기도 원장만(2026-12-16, sql/142)', () => {
    expect(buildNavSections(false).flatMap(flattenNavItems).some((i) => i.href.startsWith('/reference-texts'))).toBe(false);
    const admin = buildNavSections(true);
    expect(findItem(admin, '/reference-texts').label).toBe('작품 전문 · 개념');
    const concept = admin.find((s) => s.id === 'concept')!;
    expect(concept.items.map((i) => i.label)).toEqual(['개념지', '학교 프린트 시험지', '작품 전문 · 개념']);
    // 새로 올리기·보기 화면도 이 항목이 켜진다
    expect(isNavItemActive('/reference-texts/new', findItem(admin, '/reference-texts'))).toBe(true);
  });
});

describe('비공개 보관함 메뉴', () => {
  it('⚠️ 원장에게만 보인다(2026-12-29, sql/147)', () => {
    expect(buildNavSections(false).flatMap(flattenNavItems).some((i) => i.href.startsWith('/problems/vault'))).toBe(false);
    expect(findItem(buildNavSections(true), '/problems/vault').label).toBe('비공개 보관함');
  });
});
