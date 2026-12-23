/**
 * 내신 기출 영역 목록 — 적재 도구(`~/.claude/tools/exam-specs/*\/check-spec.js` 의 AREAS)와 같은 22개.
 * 은행의 영역 세트가 이 마디들이다. 목록 밖 경로는 아는 앞부분까지 줄인다(checks.ts).
 */
import type { AreaTreeNode } from '@/lib/problem-bank/area-tree';

/** 영역 경로(' > ' 로 이은 글) */
export const AREA_PATHS: readonly string[] = [
  '문학', '문학 > 운문 문학', '문학 > 운문 문학 > 현대 시', '문학 > 운문 문학 > 고전 시가',
  '문학 > 산문 문학', '문학 > 산문 문학 > 현대 소설', '문학 > 산문 문학 > 고전 소설',
  '문학 > 극·수필', '문학 > 극·수필 > 극', '문학 > 극·수필 > 수필', '문학 > 복합 갈래',
  '화법과 언어', '화법과 언어 > 화법', '화법과 언어 > 언어',
  '독서와 작문', '독서와 작문 > 독서', '독서와 작문 > 독서 > 인문', '독서와 작문 > 독서 > 사회',
  '독서와 작문 > 독서 > 과학', '독서와 작문 > 독서 > 기술', '독서와 작문 > 독서 > 예술',
  '독서와 작문 > 작문',
];

/** 경로 이음 글자 */
export const AREA_SEPARATOR = ' > ';

/**
 * 경로 목록으로 트리를 만든다(부모가 먼저 나와야 한다).
 * @param paths - ' > ' 로 이은 경로들
 * @returns 영역 트리(id 는 경로 글)
 */
export function buildAreaTree(paths: readonly string[]): AreaTreeNode[] {
  const roots: AreaTreeNode[] = [];
  const byPath = new Map<string, AreaTreeNode>();
  for (const path of paths) {
    const parts = path.split(AREA_SEPARATOR);
    const node: AreaTreeNode = { id: path, name: parts[parts.length - 1], children: [] };
    const parent = byPath.get(parts.slice(0, -1).join(AREA_SEPARATOR));
    (parent ? parent.children : roots).push(node);
    byPath.set(path, node);
  }
  return roots;
}

/** 영역 트리(프롬프트·경로 검사에 쓴다) */
export const AREA_TREE: AreaTreeNode[] = buildAreaTree(AREA_PATHS);

/**
 * 목록에 있는 경로인가.
 * @param path - 경로 마디 배열
 * @returns 있으면 true(빈 경로는 '해당 없음' 이라 true)
 */
export function isKnownArea(path: readonly string[]): boolean {
  return path.length === 0 || AREA_PATHS.includes(path.join(AREA_SEPARATOR));
}
