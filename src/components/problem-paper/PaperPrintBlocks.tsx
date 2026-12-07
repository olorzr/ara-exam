'use client';

import type { ReactNode } from 'react';
import { renderFiguresInHtml } from '@/lib/problem-bank/figure-render';
import type { PaperBlock } from '@/lib/problem-paper/blocks';
import { lookDigitClass, questionNumberText, type PaperLook } from '@/lib/problem-paper/paper-look';
import type { PaperSettings } from '@/types/problem-bank';
import PaperBoxFrame from './PaperBoxFrame';
import { PrintImage, QuestionSource, TeacherAnswer } from './PaperPrintParts';
import { OMR_SHEET_QUESTIONS } from '@/lib/omr-sheet';
import { withOmrSheetBreak } from './PaperOmrMarks';
import PaperQuestion, { problemClassName } from './PaperQuestion';

/**
 * 인쇄 블록을 실제 React 노드로 그린다.
 *
 * 블록 목록을 만드는 일(무엇을 어떤 단위로 쪼갤지)은 순수 함수(`blocks.ts`)가 하고,
 * 여기서는 그리기만 한다 — 그래야 쪼개기 규칙을 테스트로 고정할 수 있다.
 *
 * 문제지와 **교사용은 같은 렌더러**다(`showAnswers` 하나로 갈린다) — 두 벌로 두면
 * 문항 모양이 언젠가 한쪽만 고쳐져, 선생님이 든 종이와 학생이 든 종이가 달라진다.
 */

interface RenderArgs {
  blocks: readonly PaperBlock[];
  settings: PaperSettings;
  /** Storage 경로 → 서명 URL */
  imageUrls: Map<string, string>;
  /**
   * 교사용인가 — 정답 선지에 표시를 하고 문항 밑에 답·해설을 붙인다.
   * 학생이 쓸 답 줄은 그리지 않는다(선생님 종이에는 쓸 일이 없다).
   */
  showAnswers?: boolean;
  /**
   * OMR 문제지의 답안지 장 수. **2 이상일 때만** 새 답안지가 시작되는 문항 앞에 구분 줄을 끼운다.
   * 0·1 이면 아무것도 더하지 않는다.
   */
  omrSheetCount?: number;
  /**
   * 카드 한 장의 칸 수(문제지에 고른 카드, sql/122). 없으면 90A(90) — 카드 없는 옛 문제지의 인쇄는 글자 그대로다.
   * ⚠️ 기출 공유 사이트로 옮길 때 그쪽 `PaperOmrMarks` 손 스텁에도 넷째 선택 인자를 더할 것.
   */
  omrPerSheet?: number;
  /**
   * 수능형·내신형 디자인(보기 화면에서 고른다). **안 주면 DOM 이 예전과 글자 그대로 같다** — 책 내지·기출 공유 사이트는
   * 이 인자를 모른다. 주면 번호가 `1.` 꼴이 되고 들여쓰기가 번호 자릿수를 따라간다(모양은 `.pb-look` 범위의 CSS).
   */
  look?: PaperLook;
}

/** 새 디자인에서만 붙는 자릿수 클래스 — 앞에 빈칸을 달아 className 뒤에 그대로 잇는다(없으면 빈 글자) */
function digitSuffix(number: number, look: PaperLook | undefined): string {
  const digit = look ? lookDigitClass(number) : '';
  return digit ? ` ${digit}` : '';
}

/**
 * 블록을 A4Document 가 받는 ReactNode 배열로 바꾼다.
 * @param args - 블록·설정·이미지 URL·교사용 여부
 * @returns 블록 순서 그대로의 노드 배열
 */
export function renderPaperBlocks({
  blocks, settings, imageUrls, showAnswers = false, omrSheetCount = 0, omrPerSheet, look,
}: RenderArgs): ReactNode[] {
  const multiSheet = omrSheetCount > 1;
  const perSheet = omrPerSheet ?? OMR_SHEET_QUESTIONS;
  // 구분 줄은 문항 **앞**에 붙어 그 문항과 한 블록이 된다 — 지문 조각 앞에 붙이면 안 된다.
  // 카드가 있으면 나눠 준 장 수 안에서만 끼운다 — 객관식이 101번에서 끝나는 150문항 문제지에 60칸 카드면 121번은
  // 3장째가 아니라 서술형이다(장 수는 객관식 마지막 번호로 센다, 코덱스 1R). 카드가 없는 옛 문제지는 예전 그대로
  // 90문항마다 끼운다 — 그 인쇄 DOM 이 글자 그대로여야 한다(코덱스 2R)
  const withinSheets = (number: number): boolean =>
    omrPerSheet === undefined || Math.floor((number - 1) / perSheet) < omrSheetCount;
  const wrap = (node: ReactNode, number: number, key: string): ReactNode =>
    multiSheet && withinSheets(number) ? withOmrSheetBreak(node, number, `${key}-omr`, omrPerSheet) : node;
  return blocks.map((block) => {
    switch (block.kind) {
      case 'passage-header':
        return <p key={block.key} className="pb-passage-header">{block.text}</p>;

      case 'passage-part': {
        // 옛한글 지문은 명조로 — 판정은 blocks.ts 가 지문 전체로 한 번 해서 모든 조각에 싣는다
        const className = `pb-passage-part${block.sourceAccurate ? ' pb-passage-part--unframed' : ''}${block.literalLabels ? ' pb-passage-part--literal-labels' : ''}${block.first ? ' pb-passage-part--first' : ''}${
          block.last ? ' pb-passage-part--last' : ''
        }${block.continues ? ' pb-passage-part--continues' : ''}${block.serif ? ' yet-hangul-serif' : ''}`;
        // 〈보기〉 상자·표 안에 남은 그림 자리표시자를 여기서 끼운다 — 구조를 자르지 않는다
        const body = { __html: renderFiguresInHtml(block.html, block.figures ?? [], imageUrls) };
        // 상자 밖 조각은 예전 DOM 그대로 — 틀을 더 두르면 잰 높이와 CSS 가 달라진다
        if (!block.box) return <div key={block.key} className={className} dangerouslySetInnerHTML={body} />;
        // 터뜨린 상자의 조각 — 틀은 React 가 두른다(겹친 상자면 두 겹, PaperBoxFrame)
        return (
          <div key={block.key} className={className}>
            <PaperBoxFrame box={block.box} inner={block.inner} html={body.__html} />
          </div>
        );
      }

      case 'passage-figure': {
        const image = <PrintImage path={block.path} urls={imageUrls} alt={`${block.label || '지문'} 자료`} />;
        return (
          <div key={block.key} className={`pb-passage-part pb-figure${block.sourceAccurate ? ' pb-passage-part--unframed' : ''}${block.literalLabels ? ' pb-passage-part--literal-labels' : ''}`}>
            {/* 상자 안 그림도 같은 틀에 담는다 — 안 그러면 상자 윤곽이 그림 자리에서 끊긴다 */}
            {block.box ? <PaperBoxFrame box={block.box}>{image}</PaperBoxFrame> : image}
          </div>
        );
      }

      case 'passage-image':
        return (
          <div key={block.key} className={`pb-passage-part pb-passage-part--first pb-passage-part--last${block.sourceAccurate ? ' pb-passage-part--unframed' : ''}`}>
            <PrintImage path={block.path} urls={imageUrls} alt={block.label || '지문'} />
          </div>
        );

      case 'problem-image':
        return wrap(
          <div key={block.key} className={`${problemClassName(block.snapshot, showAnswers)}${digitSuffix(block.number, look)}`}>
            {/* 출처 표시는 글 문항과 같아야 한다 — 그림 문항만 빠지면 표기가 들쭉날쭉해진다 */}
            <QuestionSource snapshot={block.snapshot} settings={settings} showAnswers={showAnswers} />
            <div className="pb-q__head">
              <span className="q-num q-num--mint">{questionNumberText(block.number, look)}</span>
            </div>
            <PrintImage path={block.path} urls={imageUrls} alt={`${block.number}번 문항`} />
            {/* 이미지 문항의 정답·해설도 교사용에는 있어야 한다 — 글로 옮기지 못했을 뿐
                채점은 똑같이 한다. 빠지면 그 문항만 답을 따로 찾게 된다 */}
            {showAnswers && <TeacherAnswer snapshot={block.snapshot} look={look} />}
          </div>,
          block.number,
          block.key,
        );

      case 'explanation-part':
        return (
          <div
            key={block.key}
            className={`pb-q__explanation pb-q__explanation--part${
              block.first ? ' pb-q__explanation--first' : ''
            }${block.last ? ' pb-q__explanation--last' : ''}${digitSuffix(block.number, look)}`}
          >
            {/* 갈라 낸 해설은 문항과 다른 장에 찍힐 수 있다 — 첫 조각에 번호를 달아
                떨어져 나가도 어느 문항의 해설인지 알 수 있게 한다 */}
            {block.first && (
              <span className="pb-q__explanation-label">{block.number}번 해설</span>
            )}
            {/* 정화는 blocks.ts 가 이미 했다(쪼개기 전에 한 번) */}
            <div dangerouslySetInnerHTML={{ __html: block.html }} />
          </div>
        );

      case 'problem': {
        const question = (
          <PaperQuestion
            key={block.key}
            block={block}
            settings={settings}
            imageUrls={imageUrls}
            showAnswers={showAnswers}
            look={look}
          />
        );
        // 구분 줄은 그 문항의 첫 조각에만 붙는다 — 이어지는 조각마다 찍히면 안내가 되풀이된다
        return (block.range?.from ?? 0) === 0 ? wrap(question, block.number, block.key) : question;
      }

      default:
        return null;
    }
  });
}
