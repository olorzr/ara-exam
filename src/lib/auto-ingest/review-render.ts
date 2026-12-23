/**
 * 초안 → 문제 은행 읽기 전용 그리개(PassageBodyView·ProblemBodyView)가 받는 모양. 순수 함수(브라우저에서 가져온다).
 *
 * 초안의 그림은 아직 저장소에 없다(넣을 때 올린다) — 그래서 그림 자리마다 가짜 열쇠를 만들고,
 * 화면이 `/api/auto-ingest/{id}/figure?…` 로 잘라 받은 blob 주소를 그 열쇠에 붙인다.
 */
import type { PassageBody } from '@/components/problem-bank/PassageBodyView';
import type { ProblemBody } from '@/components/problem-bank/ProblemBodyView';
import { inEssaySection } from './problem-slot';
import { figurePreviewUrl } from './review-view';
import type { AutoIngestDraft, AutoIngestWarning, DraftFigure, DraftPassage, DraftProblem } from './types';

/** 받을 그림 하나 */
export interface FigureRequest { key: string; url: string }

/**
 * 그림 자리의 열쇠(1부터 — 본문의 `data-figure="n"` 과 짝).
 * @param ownerId - 지문·문항 id
 * @param n - 그림 번호
 * @returns 열쇠
 */
export function figureKey(ownerId: string, n: number): string {
  return `auto-ingest/${ownerId}/figure-${n}`;
}

const keysOf = (ownerId: string, figures: readonly DraftFigure[]) => figures.map((_, i) => figureKey(ownerId, i + 1));

/**
 * 초안의 그림 전부를 받을 목록.
 * @param jobId - 작업 id
 * @param draft - 초안
 * @returns 열쇠·주소
 */
export function figureRequests(jobId: string, draft: AutoIngestDraft): FigureRequest[] {
  const owners: { id: string; figures: DraftFigure[] }[] = [...draft.passages, ...draft.problems];
  return owners.flatMap((o) => o.figures.map((fig, i) => ({ key: figureKey(o.id, i + 1), url: figurePreviewUrl(jobId, fig) })));
}

/**
 * 문항 → 읽기 전용 그리개 모양(해설은 없다).
 * @param q - 초안 문항
 * @returns 그리개 모양
 */
export function toProblemBody(q: DraftProblem): ProblemBody {
  return {
    number: q.number, question_type: q.type, stem_html: q.html, choices: q.choices, answer: q.answer ?? '',
    explanation_html: '', render_mode: 'text', image_path: '', figure_paths: keysOf(q.id, q.figures),
  };
}

/**
 * 지문 → 읽기 전용 그리개 모양.
 * @param p - 초안 지문
 * @returns 그리개 모양
 */
export function toPassageBody(p: DraftPassage): PassageBody {
  return {
    id: p.id, html: p.html, render_mode: 'text', image_path: '', title: p.works[0]?.title ?? '', label: p.label,
    figure_paths: keysOf(p.id, p.figures),
  };
}

/** 지문 하나와 딸린 문항(지문 없는 문항은 passage null) */
export interface ReviewSection { passage: DraftPassage | null; problems: DraftProblem[] }

/**
 * 시험지 차례대로 묶는다 — 구역(본 문항 → 서술형 구역)·문항 번호 차례, 지문은 그 지문을 처음 가리키는 문항 앞. 아무 문항도 안 가리키는 지문은 끝에.
 * @param draft - 초안
 * @returns 묶음
 */
export function reviewSections(draft: AutoIngestDraft): ReviewSection[] {
  const byKey = new Map(draft.passages.map((p) => [p.key, p]));
  const sections: ReviewSection[] = [];
  const placed = new Map<string, ReviewSection>();
  // 구역 차례(본 문항 → 서술형·서답형 구역) 다음 번호 — 서답형이 1번부터 다시 세도 본 문항 사이에 섞이지 않게(코덱스 13R P3)
  const essay = (q: DraftProblem) => (inEssaySection(q.type, q.essaySection) ? 1 : 0);
  for (const q of [...draft.problems].sort((a, b) => essay(a) - essay(b) || a.number - b.number)) {
    const passage = q.passageKey === null ? undefined : byKey.get(q.passageKey);
    if (!passage) {
      const last = sections.at(-1);
      if (last && last.passage === null) last.problems.push(q);
      else sections.push({ passage: null, problems: [q] });
      continue;
    }
    const known = placed.get(passage.key);
    if (known) known.problems.push(q);
    else {
      const section = { passage, problems: [q] };
      placed.set(passage.key, section);
      sections.push(section);
    }
  }
  for (const p of draft.passages) if (!placed.has(p.key)) sections.push({ passage: p, problems: [] });
  return sections;
}

/**
 * 한 지문·문항을 가리키는 경고.
 * @param warnings - 초안 경고
 * @param id - 지문·문항 id
 * @returns 그 경고들
 */
export function warningsFor(warnings: readonly AutoIngestWarning[], id: string): AutoIngestWarning[] {
  return warnings.filter((w) => w.target?.id === id);
}

/**
 * 이름만으로 구별되지 않는 지문의 순번 — 카드와 '딸린 지문' 목록이 같은 번호를 쓴다.
 * @param passages - 초안의 지문
 * @param p - 지문
 * @returns 머리글이 없거나 겹치면 1부터 센 순번, 아니면 null
 */
export function passageNth(passages: readonly DraftPassage[], p: DraftPassage): number | null {
  const unique = p.label !== '' && passages.every((o) => o.id === p.id || o.label !== p.label);
  return unique ? null : passages.findIndex((o) => o.id === p.id) + 1;
}
