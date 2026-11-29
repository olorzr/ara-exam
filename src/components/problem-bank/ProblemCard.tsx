'use client';

import Link from 'next/link';
import { GripVertical, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import ReportFlagButton from '@/components/problem-report/ReportFlagButton';
import { areaPathLabel } from '@/lib/problem-bank/area-tree';
import { sourceLabelWithNumber } from '@/lib/problem-bank/source-label';
import { parseGrammarPath } from '@/lib/problem-bank/grammar-tree';
import { unitPathLabel } from '@/lib/problem-bank/unit-tree';
import { excerptHtml } from '@/lib/html-excerpt';
import type { Problem, ProblemSource } from '@/types/problem-bank';

/** 목록 카드에서 보여 줄 발문 길이 */
const EXCERPT_LENGTH = 90;

/** 단추 이름에 붙일 발문 길이 — 문항을 가를 만큼만 */
const NAME_EXCERPT_LENGTH = 20;

interface ProblemCardProps {
  problem: Problem & { source: ProblemSource };
  /** 잘라 둔 영역 이미지 URL (서명됨) */
  thumbnailUrl?: string | null;
  /** 문제지에 담기 — 주면 담기 버튼과 드래그 손잡이가 붙는다 */
  onAdd?: () => void;
  /** 이미 문제지에 담겼는가 */
  added?: boolean;
  /** 드래그 손잡이에 붙일 포인터 핸들러 */
  dragHandlers?: React.HTMLAttributes<HTMLElement>;
  /** 편집 링크를 보일지 (문제지 조합 화면에서는 숨긴다) */
  showEditLink?: boolean;
  /** 선택 모드 — 체크박스가 붙고 카드를 눌러도 선택이 토글된다 (조합 화면은 쓰지 않는다) */
  selectMode?: boolean;
  /** 이 문항이 선택됐는가 */
  selected?: boolean;
  /** 선택 토글 */
  onToggleSelect?: () => void;
  /** 카드를 누르면 상세 창을 연다 (선택 모드에서는 선택이 우선이다) */
  onOpen?: () => void;
  /**
   * 오류 신고 — 주면 출처 줄 끝에 '신고' 단추가 붙는다(선택 모드에서는 숨긴다). 창은 부르는 화면이 한 벌 둔다
   * (`useReportDialog` — 카드 안에 창을 두면 창 안의 클릭이 카드로 올라온다)
   */
  onReport?: () => void;
}

/**
 * 아카이브 문항 카드.
 *
 * 원본 영역 이미지를 함께 보여 준다 — 글로 옮긴 결과만 보면 표·그림이 있던 문항인지
 * 알 수 없어서 문제지에 담고 나서야 이상한 걸 발견하게 된다.
 */
export default function ProblemCard({
  problem, thumbnailUrl, onAdd, added, dragHandlers, showEditLink = true,
  selectMode, selected, onToggleSelect, onOpen, onReport,
}: ProblemCardProps) {
  const selectable = Boolean(selectMode && onToggleSelect);
  const openable = Boolean(onOpen) && !selectable;
  const editable = showEditLink && !selectMode;
  const reportable = Boolean(onReport) && !selectMode;
  /**
   * 단추 이름 — 출처 + 원래 번호 + 발문 앞부분. 같은 쪽에 다른 시험의 17번이 함께 있고(코덱스 7R), 평가문제집·프린트는 한
   * 출처 안에서 번호를 다시 센다(8R, 9R 은 쪽까지) — 화면 읽기로 단추만 훑어도 어느 문항인지 갈리게
   */
  const stemHint = excerptHtml(problem.stem_html, NAME_EXCERPT_LENGTH);
  const pageHint = typeof problem.page_no === 'number' ? `${problem.page_no}쪽` : '';
  const placeLabel = [sourceLabelWithNumber(problem.source, problem.number), pageHint, stemHint && `「${stemHint}」`]
    .filter(Boolean).join(' ') || '이';

  /**
   * 카드를 눌렀다 — 상세 창을 연다.
   *
   * ⚠️ 글자를 끌어 선택하고 손을 떼도 click 이 온다. 그때 창이 열리면 **읽으려고 긁은
   *    사람이 창에 갇힌다** — 선택한 글자가 있으면 열지 않는다.
   */
  const handleOpen = () => {
    if (window.getSelection()?.toString()) return;
    onOpen?.();
  };

  /** 안쪽 조작(편집·담기·손잡이)이 카드 클릭까지 번지지 않게 */
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    // ⚠️ 카드 자신은 `role="button"` 이 아니다(2026-11-29 코덱스 1R) — 단추 역할 안에 담기·신고·편집 단추가 들면 화면 읽기
    //    프로그램이 안쪽 단추를 감추거나 빈 칸으로 읽는다. 마우스는 카드 아무 데나 눌러 열고(글자를 긁은 뒤는 빼고),
    //    키보드·화면 읽기는 출처 줄 끝의 '자세히' 단추로 연다 — 신고·편집·담기와 형제다
    <div
      data-drag-item
      className={`flex gap-3 rounded-lg border p-3 transition ${
        added ? 'border-primary bg-primary/5'
          : selected ? 'border-primary ring-1 ring-primary/30'
            : 'border-gray-200 hover:border-gray-300'
      } ${selectable || openable ? 'cursor-pointer' : ''}`}
      onClick={selectable ? onToggleSelect : openable ? handleOpen : undefined}
    >
      {selectable && (
        // 체크박스 자체의 클릭이 카드 클릭으로 두 번 세지 않게 막는다
        <div className="shrink-0 self-start pt-0.5" onClick={stop}>
          <Checkbox
            checked={!!selected}
            onCheckedChange={onToggleSelect}
            aria-label={`${problem.number !== null ? `${problem.number}번 ` : ''}문항 선택`}
          />
        </div>
      )}

      {dragHandlers && (
        <button
          type="button"
          {...dragHandlers}
          // ⚠️ 손잡이는 click 도 막아야 한다. useListDrag 의 preventDefault 는 호환
          //    mouse 이벤트만 막고, 포인터를 잡아 둔 탓에 pointerup 대상이 손잡이라
          //    **끌기를 끝낼 때마다** click 이 카드로 번져 상세 창이 열린다
          onClick={stop}
          className="shrink-0 cursor-grab touch-none self-start rounded p-1 text-gray-400 hover:bg-gray-100 active:cursor-grabbing"
          aria-label="끌어서 문제지에 담기"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      )}

      {thumbnailUrl && (
        // 서명 URL 이라 next/image 최적화 대상이 아니고, 목록에서 지연 로딩이면 깜빡인다
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumbnailUrl}
          alt=""
          className="h-20 w-16 shrink-0 rounded border border-gray-200 object-cover object-top"
        />
      )}

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline">{problem.question_type}</Badge>
          {problem.render_mode === 'image' && <Badge variant="outline">이미지</Badge>}
          {!problem.answer && <Badge variant="warn">정답 없음</Badge>}
        </div>

        <p className="mt-1 text-sm text-gray-800">{excerptHtml(problem.stem_html, EXCERPT_LENGTH)}</p>

        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-500">
          {/* 원래 번호까지 — 원본 시험지에서 바로 짚게(2026-11-22) */}
          <span>{sourceLabelWithNumber(problem.source, problem.number)}</span>
          {/* ⚠️ 파생 문자열(`work_title`)이 아니라 낱개로 찍는다 — `(가)(나)` 문항을
              '먼 후일 · 독은 아름답다' 한 덩어리로 보이면 어느 작품 것인지 읽히지 않는다 */}
          {(problem.work_titles ?? []).map((title) => <span key={title}>· {title}</span>)}
          {problem.unit_path.length > 0 && <span>· {unitPathLabel(problem.unit_path)}</span>}
          {problem.area_path.length > 0 && <span>· {areaPathLabel(problem.area_path)}</span>}
          {/* 문법은 여러 개가 붙으므로 경로의 **마지막 마디만** 칩으로 낸다 — 전체 경로를
              다 쓰면 카드 한 줄이 경로 세 벌로 가득 찬다. 전체는 title 로 확인한다.
              중간 마디로 태깅된 문항('단어 > 품사')이면 '품사' 가 나온다 */}
          {/* 긴 개념 이름('중세 국어의 의문문과 시간 표현')은 줄을 바꿔 카드 안에 다 보인다(`wrap` — 말줄임은 터치에서 전체를 못 본다).
              전체 경로는 title 에 있다 */}
          {problem.grammar_paths.map((path) => (
            <Badge key={path} title={path} variant="secondary" wrap>
              {parseGrammarPath(path).at(-1) ?? path}
            </Badge>
          ))}
          {(openable || reportable || editable) && (
            <span className="ml-auto flex items-center gap-2">
              {/* 키보드·화면 읽기·음성 조작의 여는 길 — 보이는 글자가 곧 이름이다(코덱스 2R) */}
              {openable && (
                <button
                  type="button"
                  aria-label={`${placeLabel} 문항 자세히 보기`}
                  onClick={(e) => { stop(e); onOpen?.(); }}
                  className="shrink-0 rounded px-1 py-0.5 text-[11px] font-semibold text-gray-500 hover:bg-gray-100 hover:text-ink focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
                >
                  자세히
                </button>
              )}
              {reportable && onReport && <ReportFlagButton label={`${placeLabel} 문항 오류 신고`} onClick={onReport} />}
              {editable && (
                <Link
                  href={`/problems/edit/${problem.id}`}
                  onClick={stop}
                  className="text-primary underline underline-offset-2"
                >
                  편집
                </Link>
              )}
            </span>
          )}
        </div>
      </div>

      {onAdd && (
        <button
          type="button"
          onClick={(e) => { stop(e); onAdd(); }}
          disabled={added}
          className="shrink-0 self-start rounded p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-40"
          aria-label={added ? '이미 담김' : '문제지에 담기'}
        >
          <Plus className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
