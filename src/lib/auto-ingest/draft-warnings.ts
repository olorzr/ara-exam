/**
 * 초안 경고 만들기 — 확인 화면의 '확인할 곳'. 길이·개수 상한(draft-schema)을 여기서 지킨다.
 */
import { toWarningObject, type OcrWarning } from '@/lib/problem-ocr/warnings';
import { problemSlotLabel } from './problem-slot';
import { DRAFT_LIMITS, type AutoIngestDraft, type AutoIngestWarning, type DraftQuestionType, type WarningLevel, type WarningTarget } from './types';

const LEVEL_RANK: Record<WarningLevel, number> = { block: 0, warn: 1, info: 2 };

function clip(text: string, max: number): string {
  const chars = [...text.trim()];
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max - 1).join('')}…`;
}

/**
 * 경고 하나(상한에 맞춰 자른다).
 * @param code - 코드(^[a-z0-9_]+$)
 * @param level - 수준(block 이면 은행에 못 넣는다)
 * @param message - 선생님께 보일 글
 * @param target - 가리키는 곳
 * @returns 경고
 */
export function ingestWarning(code: string, level: WarningLevel, message: string, target?: WarningTarget): AutoIngestWarning {
  // 공백뿐인 글은 다듬으면 빈 글이 되므로 다듬은 뒤에 코드로 갈음한다
  const w: AutoIngestWarning = { code: code.slice(0, DRAFT_LIMITS.warningCode), level, message: clip(message, DRAFT_LIMITS.warningMessage) || code };
  if (target) w.target = { ...target, label: clip(target.label || '-', DRAFT_LIMITS.targetLabel) };
  return w;
}

/**
 * 문항을 가리키는 곳(서술형 구역은 '서술형 N번').
 * @param q - 문항 id·유형·번호
 * @returns 대상
 */
export function problemTarget(q: { id: string; type: DraftQuestionType; number: number; essaySection?: boolean }): WarningTarget {
  return { kind: 'problem', id: q.id, label: problemSlotLabel(q.type, q.number, q.essaySection) };
}

/**
 * 지문을 가리키는 곳.
 * @param p - 지문 id·이름·차례
 * @returns 대상
 */
export function passageTarget(p: { id: string; label: string; order: number }): WarningTarget {
  return { kind: 'passage', id: p.id, label: p.label || `${p.order + 1}번째 지문` };
}

/**
 * 쪽을 가리키는 곳.
 * @param page - 쪽 번호
 * @returns 대상
 */
export function pageTarget(page: number): WarningTarget {
  return { kind: 'page', page, label: `${page}쪽` };
}

/**
 * 초안이 만들어진 뒤 경고의 대상을 맞춘다 — 초안에 있는 지문·문항이면 그 이름표로(번호가 새로 붙었을 수 있다), 없으면 쪽으로.
 * @param list - 경고들
 * @param draft - 초안의 지문·문항·쪽
 * @returns 대상을 맞춘 경고
 */
export function retargetWarnings(list: readonly AutoIngestWarning[], draft: Pick<AutoIngestDraft, 'passages' | 'problems' | 'pages'>): AutoIngestWarning[] {
  const targets = new Map<string, WarningTarget>([
    ...draft.passages.map((p) => [p.id, passageTarget(p)] as const), ...draft.problems.map((q) => [q.id, problemTarget(q)] as const),
  ]);
  return list.map((w) => {
    if (!w.target?.id) return w;
    const found = targets.get(w.target.id);
    if (found) return { ...w, target: found };
    const page = Math.min(Math.max(1, w.target.page ?? 1), draft.pages.length);
    return ingestWarning(w.code, w.level, `${w.target.label} — ${w.message}`, pageTarget(page));
  });
}

/**
 * 전사 병합 경고를 초안 경고로(대상은 초안에 남은 id·쪽만).
 * @param w - 병합 경고
 * @param ids - 초안에 남은 지문·문항 id
 * @param pageCount - 쪽 수
 * @returns 초안 경고(수준 warn, 코드 ocr_note)
 */
export function fromOcrWarning(w: OcrWarning, ids: ReadonlySet<string>, pageCount: number): AutoIngestWarning {
  const { message, targets } = toWarningObject(w);
  const t = (targets ?? []).find((x) => (x.id ? ids.has(x.id) : x.kind === 'page' && x.page !== undefined));
  if (!t) return ingestWarning('ocr_note', 'warn', message);
  if (t.id) return ingestWarning('ocr_note', 'warn', message, { kind: t.kind, id: t.id, label: t.label });
  const page = t.page !== undefined && t.page >= 1 && t.page <= pageCount ? t.page : undefined;
  return ingestWarning('ocr_note', 'warn', message, page ? pageTarget(page) : undefined);
}

/**
 * 같은 경고를 하나로, 막힘 → 확인 → 참고 차례로, 상한까지.
 * @param list - 경고들
 * @returns 정리한 경고
 */
export function finalizeWarnings(list: readonly AutoIngestWarning[]): AutoIngestWarning[] {
  const seen = new Set<string>();
  const unique = list.filter((w) => {
    const key = `${w.code}|${w.message}|${w.target?.kind ?? ''}|${w.target?.id ?? ''}|${w.target?.page ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique
    .map((w, i) => ({ w, i }))
    .sort((a, b) => LEVEL_RANK[a.w.level] - LEVEL_RANK[b.w.level] || a.i - b.i)
    .slice(0, DRAFT_LIMITS.warnings)
    .map(({ w }) => w);
}
