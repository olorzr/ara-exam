'use client';

import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { Table, TableRow } from '@tiptap/extension-table';
import { Extension } from '@tiptap/core';
import { CustomTableCell, CustomTableHeader } from '@/components/exam-builder/CustomTableCell';
import { sanitizeProblemHTML } from '@/lib/sanitize-problem';
import { sanitizeReferenceHTML } from '@/lib/sanitize-reference';
import { hasYetHangulHtml, mayHaveYetHangulHtml } from '@/lib/yet-hangul';
import { FigurePlaceholderNode } from './FigurePlaceholderNode';
import ProblemEditorToolbar from './ProblemEditorToolbar';
import { BlockBackground, PlainListNumbers, ProblemCodeMark, StanzaPaste, WordBackgroundMark } from './ProblemMarkExtensions';
import { VerseTableAttribute, VerseTableView } from './VerseTableAttribute';
import { REFERENCE_STARTER_KIT, ReferenceTableLayoutAttribute, WORKBOOK_EXTENSIONS } from './WorkbookExtensions';

/**
 * 〈보기〉 상자를 살려 두는 blockquote.
 *
 * ⚠️ StarterKit 기본 blockquote 는 **모르는 속성을 버린다.** 그대로 두면 OCR 이 만든
 *    `<blockquote data-box="보기">` 를 한 글자만 고쳐도 `getHTML()` 이 속성을 빼고,
 *    저장하는 순간 말머리와 인쇄 상자 테두리가 영영 사라진다
 *    (인쇄 CSS 가 `blockquote[data-box]` 를 겨냥한다).
 *    값 검증은 정화(sanitize-problem.ts)가 하므로 여기서는 통과만 시킨다.
 *
 * blockquote 확장을 갈아 끼우지 않고 **전역 속성**으로 얹는다 — 새 패키지를 늘리지 않고
 * StarterKit 의 blockquote 동작(단축키·입력 규칙)을 그대로 쓰기 위해서다.
 */
const BoxAttribute = Extension.create({
  name: 'boxAttribute',
  addGlobalAttributes() {
    return [{
      types: ['blockquote'],
      attributes: {
        'data-box': {
          default: null,
          parseHTML: (element: HTMLElement) => element.getAttribute('data-box'),
          renderHTML: (attributes: Record<string, unknown>) =>
            (attributes['data-box'] ? { 'data-box': attributes['data-box'] } : {}),
        },
      },
    }];
  },
});

interface ProblemHtmlEditorProps {
  /** 저장된 HTML. 바뀌면 편집기 내용을 갈아 끼운다 */
  value: string;
  onChange: (html: string) => void;
  /** 지문처럼 긴 글이면 높이를 키운다 */
  minHeight?: number;
  ariaLabel?: string;
  /** 지문 편집기인가 — 옛한글이 들어오면 명조로 그린다(발문·선지는 고딕) */
  serif?: boolean;
  /** 원본의 (가) 글자를 유지한 채 구역만 표시하는 지문 */
  literalPassageLabels?: boolean;
  /**
   * 정화 프로필 — 기본은 문항(기출 지문·발문). `reference` 는 작품 전문 · 개념 본문:
   * 정화기가 `sanitizeReferenceHTML` 로 바뀌고 문제집 서식 확장·단추가 붙는다(workbook-markup.ts).
   * 편집기를 만들 때 한 번만 읽는다(확장 셋은 바꿀 수 없다).
   */
  profile?: 'problem' | 'reference';
}

/**
 * 문항·지문 본문 편집기.
 *
 * 개념지 편집기와 확장 셋은 같지만 **개념어 마킹(ConceptMark)은 뺐다** —
 * 문항에는 개념어 표시가 없고, 들어오면 정화가 지운다.
 *
 * ⚠️ 로드 경로에서도 정화한다. 저장 때 걸렀더라도 과거 오염 데이터나 DB 직접 수정이
 *    남아 있을 수 있어, 편집기에 넣기 **전에** 막는다(개념지에서 실제로 겪은 경로다).
 */
export default function ProblemHtmlEditor({
  value, onChange, minHeight = 120, ariaLabel, serif = false, literalPassageLabels = false, profile = 'problem',
}: ProblemHtmlEditorProps) {
  const reference = profile === 'reference';
  // ⚠️ 넣을 때·바깥 값을 갈아 끼울 때 같은 정화기여야 한다 — 문항 정화기로 넣으면 말머리 상자가 편집기에 닿기도 전에 사라진다
  const sanitize = reference ? sanitizeReferenceHTML : sanitizeProblemHTML;
  /**
   * 우리가 마지막으로 밖에 내보낸 HTML.
   *
   * ⚠️ 이게 없으면 **표가 있는 글에서 글자마다 커서가 끝으로 튄다.** TipTap 은
   *    `<colgroup>` 과 표 크기 style 을 함께 내는데 정화가 그걸 지우므로,
   *    "정화한 값 == getHTML()" 비교가 **영영 참이 되지 않아** 키를 칠 때마다
   *    문서를 통째로 갈아 끼우게 된다(코덱스 리뷰 18R).
   *    내가 낸 값이 돌아온 것인지부터 확인해 그 경우는 아무것도 하지 않는다.
   */
  const lastEmitted = useRef<string>(value);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      // 밑줄·줄바꿈(<br>)·구분선(<hr>)은 StarterKit 3.x 에 이미 들어 있다.
      // @tiptap/extension-underline 을 따로 등록하면 확장이 두 벌이 된다
      StarterKit.configure({ heading: { levels: [3, 4] }, ...(reference ? REFERENCE_STARTER_KIT : { code: false }) }),
      PlainListNumbers,
      BoxAttribute,
      // 없으면 편집기가 그림 자리표시자를 모르는 태그로 보고 버린다
      FigurePlaceholderNode,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      // 크기 조절 표는 NodeView 가 <table> 을 직접 그려서 data-layout 을 따로 맞춰 줘야 한다
      Table.configure({ resizable: true, View: VerseTableView }),
      // 없으면 칸선 없는 나란히 표가 저장할 때 보통 표로 돌아간다 — 참고자료는 여백 해설·어휘 풀이 모양까지 받는다
      reference ? ReferenceTableLayoutAttribute : VerseTableAttribute,
      TableRow,
      CustomTableCell,
      CustomTableHeader,
      // 없으면 말머리 상자·형광펜·도식이 한 글자만 고쳐도 사라진다(WorkbookExtensions.ts)
      ...(reference ? WORKBOOK_EXTENSIONS : [BlockBackground, ProblemCodeMark, StanzaPaste, WordBackgroundMark]),
    ],
    content: sanitize(value),
    editorProps: {
      attributes: {
        class: 'prose-sm max-w-none focus:outline-none',
        ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
      },
    },
    onUpdate: ({ editor: e }) => {
      const html = e.getHTML();
      lastEmitted.current = html;
      onChange(html);
    },
  });

  // 바깥에서 내용이 갈렸을 때만 갈아 끼운다 — 타이핑 중에 덮어쓰면 커서가 튄다
  useEffect(() => {
    if (!editor) return;
    // 내가 방금 낸 값이 그대로 돌아온 것이면 아무것도 하지 않는다
    if (value === lastEmitted.current) return;
    const next = sanitize(value);
    if (next === editor.getHTML()) return;
    editor.commands.setContent(next, { emitUpdate: false });
    lastEmitted.current = next;
    // value 가 바뀔 때만 반응한다(editor 는 안정적인 참조다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  if (!editor) return null;

  // 편집기 안에서도 옛한글이 제대로 보여야 검수를 할 수 있다.
  // 렌더에서 **파생**한다 — `value` 는 onUpdate 마다 갱신되므로 state 도 효과도 필요 없다
  // 판정은 정화한 글로 한다 — 정화기가 지우는 글자(`<svg><text>`)로 글꼴이 바뀌지 않게(코덱스 11R). 날값에 없으면 정화 안 함
  const yetClass = mayHaveYetHangulHtml(value) && hasYetHangulHtml(sanitize(value)) ? ` ${serif ? 'yet-hangul-serif' : 'yet-hangul'}` : '';

  return (
    // bg-white: 문항 상자의 말머리가 흰 바탕으로 테두리를 가리므로 편집기는 늘 흰 종이 위에 둔다
    // (민트 책상 위에 바로 놓이면 〈보기〉 말머리 뒤에 흰 조각이 보인다, 2026-11-12)
    <div className={`pb-editor rounded-md border border-gray-200 bg-white${yetClass}${literalPassageLabels ? ' pb-editor--literal-passage-labels' : ''}${reference ? ' pb-editor--reference' : ''}`}>
      <ProblemEditorToolbar editor={editor} profile={profile} />
      <EditorContent editor={editor} className="px-3 py-2" style={{ minHeight }} />
    </div>
  );
}
