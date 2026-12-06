import { explanationHtml, splitsExplanation } from './answers';
import type { BoxPart } from './box-parts';
import { explanationParts } from './explanation-parts';
import type { PaperItemSnapshot } from '@/types/problem-bank';
import { groupRangeLabel, groupsOf, type PaperItem } from './compose';
import { problemPrintsAsImage } from './image-problems';
import type { PaperLook } from './paper-look';
import { passageBlocksOf, passagePrintsAsImage } from './passage-blocks';
import { questionUnits, type QuestionRange, type QuestionUnit } from './question-units';
import { trimmedFigurePaths } from './trim-works';

/**
 * 문제지 스냅샷 → 인쇄 블록 (순수 함수, DOM 파싱 사용).
 *
 * 인쇄 엔진(`A4Document`)의 블록 하나는 **쪽을 넘겨 쪼갤 수 없는 최소 단위**다.
 * 그래서 지문을 통째로 한 블록에 넣으면 안 된다 — 한 쪽에 안 들어가는 순간
 * `transform: scale()` 로 깨알같이 줄어든다. 지문은 **문단 단위로 쪼개** 흘려 보내고,
 * 문항은 처음엔 한 블록이되 자리가 모자라면 단위 사이에서 갈린다(`usePaperSplit`, question-units.ts).
 *
 * ⚠️ 정화(sanitize)를 여기서 한 번 더 한다. 저장 시점에 이미 걸렀지만 스냅샷은
 *    jsonb 라 나중에 DB 를 직접 건드린 값이 섞일 수 있고, 렌더 진입은
 *    `dangerouslySetInnerHTML` 이다(개념지와 같은 다층 방어).
 */

/** 인쇄 블록 한 개 */
export type PaperBlock =
  | { kind: 'passage-header'; key: string; text: string }
  | {
    kind: 'passage-part';
    key: string;
    html: string;
    /**
     * 옛한글 지문인가 — 그리는 쪽이 명조 글꼴 클래스를 붙인다.
     *
     * ⚠️ 판정은 **지문 전체**로 한 번만 하고 모든 조각이 같은 값을 받는다. 조각마다 따로
     *    보면 현대어 풀이 문단만 다른 글꼴이 되어 한 지문이 두 글꼴로 갈려 보인다
     */
    serif: boolean;
    /** 이 지문의 그림 경로들 — 상자 안에 남은 자리표시자를 그리는 쪽이 끼운다 */
    figures?: string[];
    first: boolean;
    last: boolean;
    /** 원본 대조가 끝난 지문 — 앱의 기본 바깥 틀을 더하지 않는다 */
    sourceAccurate?: boolean;
    /** (가)가 본문 글자에 있으므로 CSS 말머리는 숨긴다 */
    literalLabels?: boolean;
    /**
     * 터뜨린 구역 상자의 조각일 때 그 상자 — 그리는 쪽이 `<blockquote data-box>` 틀을 두른다.
     * 상자를 통째로 한 블록에 두면 3,000자 (가) 지문이 한 쪽을 넘겨 깨알같이 줄어든다(box-parts.ts)
     */
    box?: BoxPart;
    /** 겹친 상자(구역 안의 [A] 등)를 문단마다 풀었을 때 안쪽 틀 — 바깥 `box` 안에 한 겹 더 두른다(box-parts.ts) */
    inner?: BoxPart;
    /** 자리에 맞춰 쪼갠 문단이 다음 블록으로 이어진다 — 조각 사이에 문단 간격을 두지 않는다(part-split-plan.ts) */
    continues?: true;
  }
  | { kind: 'passage-image'; key: string; path: string; label: string; sourceAccurate?: boolean }
  /** 지문 본문 제자리에 끼울 그림 한 장 — 문단 조각들 사이에 낀다. 상자 안이면 같은 틀을 두른다 */
  | { kind: 'passage-figure'; key: string; path: string; label: string; box?: BoxPart; sourceAccurate?: boolean; literalLabels?: boolean }
  | {
    kind: 'problem';
    key: string;
    number: number;
    snapshot: PaperItemSnapshot;
    /** 단 끝에서 자를 수 있는 단위들 — 쪼개도 조각마다 같은 배열이다 */
    units: QuestionUnit[];
    /** 조각이면 맡은 범위. 없으면 문항 전체 */
    range?: QuestionRange;
    /** 단 끝에 앉히려고 문항 사이 간격을 뗐다 — 뒤 블록은 다음 단에서 시작한다(usePaperSplit) */
    tight?: true;
  }
  /**
   * 교사용에서 **따로 흘려 보내는** 해설 조각.
   *
   * 짧은 해설은 문항 블록 안에 둔다(쪽 경계에서 떨어지지 않게). 길면 그럴 수 없다 —
   * 블록은 쪼갤 수 없어서 한 쪽을 넘기는 순간 문항까지 통째로 축소돼 찍힌다.
   */
  | {
    kind: 'explanation-part';
    key: string;
    number: number;
    html: string;
    first: boolean;
    last: boolean;
  }
  | {
    kind: 'problem-image';
    key: string;
    number: number;
    path: string;
    /**
     * 이 문항의 스냅샷.
     *
     * ⚠️ 출처만 들고 있으면 안 된다 — **교사용**은 그림 문항에도 정답·해설을 찍는다.
     *    글로 옮기지 못했을 뿐 채점은 똑같이 하므로, 빠지면 그 문항만 답을 따로 찾게 된다.
     */
    snapshot: PaperItemSnapshot;
  };

/** 지문 글 조각 블록 — 자리가 모자라면 문단 안에서 더 쪼개진다(usePaperSplit) */
export type PassagePartBlock = Extract<PaperBlock, { kind: 'passage-part' }>;

/** 글 문항 블록 — 자리가 모자라면 단위 사이에서 갈린다 */
export type PaperProblemBlock = Extract<PaperBlock, { kind: 'problem' }>;

/** 지문 머리글 문구 — 국어 시험지의 관용 표현 */
function passageHeaderText(range: string): string {
  return `[${range}] 다음 글을 읽고 물음에 답하시오.`;
}

/** 블록을 나누는 선택 */
export interface PaperBlockOptions {
  /**
   * (가)(나) 복합 지문에서 담은 문항이 묻지 않는 작품의 구역을 뺀다(trim-works.ts).
   * 인쇄 화면의 선택이다 — 문제지 저장 설정이 아니다(print-trim-pref.ts).
   */
  trimWorks?: boolean;
  /**
   * 수능형·내신형 디자인(보기 화면에서 고른다, paper-look.ts). 짧은 선지를 한 줄·세 칸 단위로 묶는다.
   * **안 주면 블록이 예전과 글자 그대로 같다**(기본 디자인·책 내지).
   */
  look?: PaperLook;
  /** 문제지 단 수 — `look` 이 있을 때만 본다(선지가 한 줄에 드는지는 단 폭에 달렸다) */
  columns?: 1 | 2;
}

/**
 * 스냅샷 목록을 인쇄 블록으로 바꾼다.
 *
 * 출처 표시는 블록을 **나누는 규칙에 영향을 주지 않아** 여기서 받지 않는다 — 그리는 쪽(`PaperPrintBlocks`)이 판단한다.
 * 단 수는 수능형·내신형 디자인의 선지 묶음에만 쓴다(기본 디자인은 단 수와 상관없이 같은 블록이다).
 * @param items - 문제지 항목 (order_index 순서)
 * @param showAnswers - 교사용인가
 * @param options - 블록을 나누는 선택(구역 빼기 · 디자인)
 * @returns 순서대로의 블록 목록
 */
export function buildPaperBlocks(
  items: readonly PaperItemSnapshot[], showAnswers = false, options: PaperBlockOptions = {},
): PaperBlock[] {
  const paperItems: PaperItem[] = items.map((item, index) => ({
    problemId: String(index),
    passageId: item.passage?.id ?? null,
  }));

  const blocks: PaperBlock[] = [];

  for (const group of groupsOf(paperItems)) {
    const passage = items[group.start].passage;

    if (passage) {
      blocks.push(...passageBlocksOf({
        passage,
        group: items.slice(group.start, group.end + 1),
        start: group.start,
        headerText: passageHeaderText(groupRangeLabel(group)),
        trimWorks: options.trimWorks ?? false,
      }));
    }

    for (let i = group.start; i <= group.end; i += 1) {
      const snapshot = items[i];
      const number = i + 1;

      if (problemPrintsAsImage(snapshot)) {
        blocks.push({
          kind: 'problem-image',
          key: `qi-${i}`,
          number,
          path: snapshot.image_path,
          snapshot,
        });
      } else {
        const units = questionUnits(snapshot, showAnswers, { look: options.look, columns: options.columns, number });
        blocks.push({ kind: 'problem', key: `q-${i}`, number, snapshot, units });
      }

      // 긴 해설은 문단 단위로 갈라 흘려 보낸다 — 문항 블록에 두면 한 쪽을 넘기는 순간
      // 문항·선지·답까지 통째로 축소돼 찍힌다(코덱스 정지 리뷰).
      // ⚠️ 그리는 쪽도 **같은 `splitsExplanation`** 으로 판정한다 — 갈리면 해설이
      //    두 번 찍히거나 아예 사라진다
      if (showAnswers && splitsExplanation(snapshot.explanation_html)) {
        // ⚠️ 못 쪼개면 통째로 한 조각이다 — 날글자만 든 해설이 빈 배열이 되면 문항 블록도 건너뛴 참이라
        //    **해설이 통째로 사라진다**(코덱스 정지 리뷰 2R). 가르는 규칙은 답지와 같은 `explanationParts`
        const parts = explanationParts(explanationHtml(snapshot.explanation_html));
        parts.forEach((html, part) => blocks.push({
          kind: 'explanation-part',
          key: `qe-${i}-${part}`,
          number,
          html,
          first: part === 0,
          last: part === parts.length - 1,
        }));
      }
    }
  }

  return blocks;
}

/**
 * 인쇄에 필요한 Storage 경로를 모은다. 서명 URL 을 **한 번에** 받으려고 쓴다.
 *
 * ⚠️ 구역을 빼고 인쇄하면(`trimWorks`) 뺀 구역에만 있던 그림은 **필요 없다** — 넣어 두면 인쇄하지도
 *    않을 그림이 깨졌다고 인쇄 단추가 잠긴다(코덱스 1R). 판정은 인쇄 블록과 **같은 함수**다.
 * ⚠️ 같은 까닭으로 **이미지로 인쇄하는** 문항·지문은 잘라 둔 이미지 하나만 필요하다 — 본문 삽화
 *    (`figure_paths`)는 그 모드에서 그려지지 않는다. 글로 떨어지는 경우(이미지 경로가 빈 이미지
 *    출제)에는 삽화를 그대로 받는다. 판정은 블록과 같은 `problemPrintsAsImage`·`passagePrintsAsImage` 다
 * @param items - 문제지 항목
 * @param options - 블록을 나누는 선택 (`buildPaperBlocks` 에 넘기는 것과 같은 값)
 * @returns 중복 없는 경로 목록 (없으면 빈 배열)
 */
export function imagePathsOf(
  items: readonly PaperItemSnapshot[], options: PaperBlockOptions = {},
): string[] {
  const skip = options.trimWorks ? trimmedFigurePaths(items) : new Map<string, Set<string>>();
  const paths = new Set<string>();
  for (const item of items) {
    if (problemPrintsAsImage(item)) paths.add(item.image_path);
    else for (const figure of item.figure_paths) if (figure) paths.add(figure);

    const passage = item.passage;
    if (!passage) continue;
    if (passagePrintsAsImage(passage)) {
      paths.add(passage.image_path);
      continue;
    }
    const dropped = skip.get(passage.id);
    for (const figure of passage.figure_paths ?? []) if (figure && !dropped?.has(figure)) paths.add(figure);
  }
  return [...paths];
}

/*
 * 정답·해설 표기는 [answers.ts](./answers.ts) 로 옮겼다 — 교사용·답지가 함께 쓰면서
 * '인쇄 블록을 나누는 일' 과 섞이지 않게 갈랐다. 이미 이 파일에서 가져다 쓰는 곳이
 * 있으므로 이름은 여기서도 그대로 내보낸다.
 */
export {
  buildAnswerRows, explanationEntries, formatAnswer, MISSING_ANSWER_LABEL,
  type AnswerRow, type ExplanationEntry,
} from './answers';
export { longestPassageChars } from './passage-blocks';
// 이미지 문항 규칙은 [image-problems.ts](./image-problems.ts) 로 옮겼다(이 파일 300줄) — 가져오는 쪽은 그대로다
export { problemPrintsAsImage, renumberedImageItems, renumberedPrintConfirmMessage } from './image-problems';
