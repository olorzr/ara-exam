import {
  BookOpen,
  BookText,
  CalendarCheck,
  ClipboardCheck,
  Flag,
  FileScan,
  FolderCog,
  FolderOpen,
  History,
  Home,
  Layers,
  LayoutGrid,
  Library,
  Lightbulb,
  ListChecks,
  Lock,
  ScrollText,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { DAILY_TEST_BOOKS, dailyTestHref } from '@/lib/daily-test';

/** 사이드바의 개별 메뉴 항목 */
export interface NavItem {
  /** 이동할 경로 (활성 판정의 기본 접두사이기도 하다) */
  href: string;
  label: string;
  /** 그룹 하위 항목은 아이콘 없이 들여쓰기만 한다 */
  icon?: LucideIcon;
  /**
   * href 외에 이 항목을 활성으로 볼 추가 경로 접두사.
   * 목록 화면에서만 들어갈 수 있는 상세/보기 경로를 부모 메뉴에 붙일 때 쓴다.
   */
  extraPrefixes?: string[];
}

interface NavSectionBase {
  /** 접힘 상태 저장 키 */
  id: string;
  /** true 면 사이드바 하단(구분선 아래)에 렌더한다 */
  footer?: boolean;
  items: NavItem[];
}

/** 그룹 제목 없이 항목만 나열하는 구간 */
export interface NavItemsSection extends NavSectionBase {
  kind: 'items';
}

/** 접기/펼치기가 되는 상위 카테고리 */
export interface NavGroupSection extends NavSectionBase {
  kind: 'group';
  label: string;
  /** 사이드바 목차의 영문 작은 대문자 라벨(잡지 테마, 2026-11-12) — 꾸밈이라 화면 읽기 프로그램에는 숨긴다 */
  labelEn: string;
  icon: LucideIcon;
}

export type NavSection = NavItemsSection | NavGroupSection;

/**
 * 경로가 접두사 아래에 있는지 검사한다(세그먼트 경계 기준).
 * 문자열 startsWith 만 쓰면 `/words` 가 `/wordsomething` 까지 잡는다.
 * @param pathname - 현재 경로
 * @param prefix - 비교할 경로 접두사
 * @returns 같은 경로이거나 그 하위 경로면 true
 */
function isPathUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * 메뉴 항목이 현재 경로에서 활성인지 판정한다.
 * @param pathname - 현재 경로 (usePathname 값)
 * @param item - 검사할 메뉴 항목
 * @returns 활성이면 true
 */
export function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (isPathUnder(pathname, item.href)) return true;
  return (item.extraPrefixes ?? []).some((prefix) => isPathUnder(pathname, prefix));
}

/**
 * 구간에 활성 항목이 하나라도 있는지 판정한다.
 * 접힌 그룹 안의 경로로 이동했을 때 그 그룹을 강제로 펼치는 데 쓴다.
 * @param pathname - 현재 경로
 * @param section - 검사할 구간
 * @returns 활성 항목이 있으면 true
 */
export function isNavSectionActive(pathname: string, section: NavSection): boolean {
  return section.items.some((item) => isNavItemActive(pathname, item));
}

/**
 * 사이드바 메뉴 구조를 만든다. 경로는 바뀌지 않고 이름만 기능 기준으로 묶여 있다.
 * @param isAdmin - 관리자(원장) 계정 여부 — 감사 로그·작품 전문 · 개념·비공개 보관함 노출 조건
 * @returns 렌더 순서대로 정렬된 구간 목록
 */
export function buildNavSections(isAdmin: boolean): NavSection[] {
  return [
    {
      kind: 'items',
      id: 'home',
      items: [{ href: '/dashboard', label: '대시보드', icon: Home }],
    },
    // 수업에서 바로 뽑는 시험지 — 맨 위 묶음(2026-12-29 원장님)
    {
      kind: 'group',
      id: 'daily',
      label: '데일리 테스트',
      labelEn: 'DAILY TEST',
      icon: CalendarCheck,
      items: [
        // 매주 미니 모의고사 — 교육청 고1 학평에서 회차마다 조립하고 선생님 한 분이 확인한다(sql/138, 2026-12-15).
        // 주소는 문제 은행 아래 그대로다 — 학원 시스템의 아침 브리핑·클리닉 카드가 이 주소로 건다
        { href: '/problems/mini-mock', label: '미니 모의고사', icon: ClipboardCheck },
        // 주차별 테스트지가 있는 자체교재 — 목록은 lib/daily-test/catalog.ts
        ...DAILY_TEST_BOOKS.map((book) => ({ href: dailyTestHref(book), label: book.title, icon: BookText })),
      ],
    },
    {
      kind: 'group',
      id: 'concept',
      label: '개념 관리',
      labelEn: 'CONCEPT',
      icon: Lightbulb,
      items: [
        // 개념지 편집기(/exam/builder/new, /exam/builder/[id])도 이 항목에 속한다
        { href: '/exam/builder', label: '개념지', icon: ScrollText },
        // 스캔 올리기(/print-sheets/upload)·직접 입력(/print-sheets/new)과 시험지(/print-sheets/[bundleId])도 이 항목이다.
        // 개념지와 경로가 갈려 있어 서로를 켜지 않는다(세그먼트 접두사 비교).
        { href: '/print-sheets', label: '학교 프린트 시험지', icon: FileScan },
        // 새로 올리기(/reference-texts/new)와 보기·편집(/reference-texts/[id])도 이 항목이다.
        // **원장 전용**(2026-12-16 원장님 "남기되, 나만 볼 수 있게") — 읽기·쓰기 모두 원장이다(화면은 useDirectorGate,
        // 권위는 sql/84 · 142 RLS). 여기 올린 전문은 원장의 O,X·단답형 문제 만들기가 참고자료로 읽는다
        ...(isAdmin ? [{ href: '/reference-texts', label: '작품 전문 · 개념', icon: BookText }] : []),
      ],
    },
    {
      kind: 'group',
      id: 'words',
      label: '단어',
      labelEn: 'WORDS',
      icon: BookOpen,
      items: [
        // /words/new(단어 입력), /words/print(단어장)도 이 항목에 속한다
        { href: '/words', label: '단어 관리', icon: FolderOpen },
        // 만든 시험지가 쌓이는 곳. 시험지 생성(/exam/create)은 이 목록의 버튼으로만,
        // 저장된 시험지 보기(/exam/view)도 목록에서만 들어가므로 활성 표시를 여기에 붙인다
        {
          href: '/exam/history',
          label: '단어 시험지',
          icon: History,
          extraPrefixes: ['/exam/view', '/exam/create'],
        },
      ],
    },
    {
      kind: 'group',
      id: 'problems',
      label: '문제 은행',
      labelEn: 'PROBLEMS',
      icon: Library,
      items: [
        // 경로가 /problems 가 아니라 /problems/archive 인 이유: 활성 판정이 세그먼트
        // 접두사 비교라(isNavItemActive) /problems 로 두면 하위 메뉴와 늘 함께 켜진다.
        // 목록에서만 들어가는 문항 편집(/problems/edit/[id])은 여기에 붙인다.
        {
          href: '/problems/archive',
          label: '문제 아카이브',
          icon: FolderOpen,
          extraPrefixes: ['/problems/edit'],
        },
        // 기출 시험지 — '기출 세트'(2026-11-13)와 '올라간 기출'을 한 메뉴로 합쳤다(2026-11-22 원장님 "하나로 버무리").
        // 화면 위 탭(ExamSheetTabs)으로 세트로 보기(/problems/sets) ↔ 목록으로 보기(/problems/sources)를 오간다.
        // 세트 한 장(/problems/sets/view)·읽기 전용 시험 보기(/problems/sets/exam/[id])·원본 대조 고치기
        // (/problems/sources/[id] — 기출은 원장님이 적재 스크립트로 올린다, 앱 업로드 화면은 2026-09-30 에 없앴다)가 다 이 항목 아래다
        // 사진 전사 확인(/problems/auto-ingest — 내신 분석 사진으로 만든 초안을 확인해 넣는다, 2026-12-23)도 이 항목 아래다
        {
          href: '/problems/sets', label: '기출 시험지', icon: LayoutGrid,
          extraPrefixes: ['/problems/sources', '/problems/auto-ingest'],
        },
        // 저장된 문제지 보기(/problems/papers/[id])도 이 항목 아래다
        { href: '/problems/papers', label: '문제지 조합', icon: Layers },
        // 문제지를 풀리다 찾은 오류 신고 — 선생님 모두 보고 원장이 처리한다(sql/113, 2026-11-22)
        { href: '/problems/reports', label: '오류 신고', icon: Flag },
        // 지문을 넣으면 AI 가 O,X·단답형을 만든다. 만든 문항은 저장하지 않아 하위 경로가 없다
        { href: '/problems/quiz', label: 'O,X·단답형', icon: ListChecks },
        // 비공개 보관함 — **원장 전용**(2026-12-29 원장님 "남들은 안 보이게"). 화면은 useDirectorGate, 권위는 sql/147 RLS 다
        ...(isAdmin ? [{ href: '/problems/vault', label: '비공개 보관함', icon: Lock }] : []),
      ],
    },
    {
      kind: 'items',
      id: 'etc',
      items: [
        { href: '/categories', label: '카테고리 관리', icon: FolderCog },
        { href: '/settings/ai', label: '학원 AI', icon: Sparkles },
      ],
    },
    ...(isAdmin
      ? ([
          {
            kind: 'items',
            id: 'admin',
            footer: true,
            items: [{ href: '/admin/audit', label: '감사 로그', icon: ShieldCheck }],
          },
        ] satisfies NavSection[])
      : []),
  ];
}
