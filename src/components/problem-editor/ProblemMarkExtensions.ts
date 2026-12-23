import { Extension, InputRule, Mark, markInputRule } from '@tiptap/core';
import { Fragment, type Node as ProseMirrorNode, type Slice } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { plainTextSlice } from './WorkbookExtensions';
import { CODE_MARK, ReferenceCodeMark } from './WorkbookMarks';

/** 역따옴표로 감싼 글 → 네모(StarterKit `Code` 와 같은 규칙) */
const CODE_INPUT_RE = /(^|[^`])`([^`]+)`(?!`)$/;
/** 1번이 아닌 번호로 시작하는 줄('3. ') */
const OTHER_NUMBER_RE = /^(?:0|[2-9]|\d{2,})\.\s$/;

/**
 * 문항 편집기의 네모 — StarterKit `Code` 는 다른 표시를 전부 밀어내, 네모 안에 밑줄이 있는 본문은 오타 하나만 고쳐도 밑줄이 사라졌다.
 * 단축키·입력 규칙은 `Code` 그대로 둔다.
 */
export const ProblemCodeMark = ReferenceCodeMark.extend({
  addKeyboardShortcuts() {
    return { 'Mod-e': () => this.editor.commands.toggleMark(CODE_MARK) };
  },
  addInputRules() {
    return [markInputRule({ find: CODE_INPUT_RE, type: this.type })];
  },
});

/** 칠하지 않은 것과 같은 배경 — 웹에서 붙여 넣은 글에 흔하다 */
const PLAIN_BACKGROUND_RE = /^(?:transparent|white|#fff(?:fff)?|initial|inherit|none|rgb\(255, ?255, ?255\)|rgba\(.*, ?0\))$/i;

const STYLED_TAGS = ['span', 'strong', 'em', 'u', 's', 'code'] as const;

/** 낱말에 칠한 배경색 `<span style="background-color">` — 편집기가 모르는 표시라 '색칠한 말' 을 묻는 문항에서 오타만 고쳐도 색이 사라졌다 */
export const WordBackgroundMark = Mark.create({
  name: 'wordBackground',
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element: HTMLElement) => element.style.getPropertyValue('background-color') || null,
        renderHTML: (attributes: Record<string, unknown>) => (attributes.color ? { style: `background-color: ${String(attributes.color)}` } : {}),
      },
    };
  },
  parseHTML() {
    // 굵게·밑줄에 바로 칠한 색도 — 그 표시의 규칙보다 먼저 보고(priority) 태그는 넘겨준다(consuming)
    return STYLED_TAGS.map((name) => ({
      tag: `${name}[style]`,
      priority: 60,
      consuming: false,
      getAttrs: (element: HTMLElement) => (paintedColor(element) === null ? false : null),
    }));
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0];
  },
});

/** 칠해진 색 — 칠하지 않은 것과 같으면 null */
function paintedColor(element: HTMLElement): string | null {
  const color = element.style.getPropertyValue('background-color').trim();
  return color === '' || PLAIN_BACKGROUND_RE.test(color) ? null : color;
}

/** 문단째 칠한 배경색 — 글 없는 색칠한 빈칸('노란 빈칸에 들어갈 말')도 편집기를 지나 남는다(29R) */
export const BlockBackground = Extension.create({
  name: 'blockBackground',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading', 'blockquote', 'listItem'],
      attributes: {
        blockBackground: {
          default: null,
          keepOnSplit: false,
          parseHTML: paintedColor,
          renderHTML: (attributes: Record<string, unknown>) => (attributes.blockBackground ? { style: `background-color: ${String(attributes.blockBackground)}` } : {}),
        },
      },
    }];
  },
});

/**
 * 빈 줄이 든 평문(시의 연)을 붙여 넣으면 빈 줄은 문단, 줄바꿈은 행으로 — 기본 붙여넣기는 줄마다 문단을 만들고 빈 줄을 접어 연 구분이 사라졌다.
 * 빈 줄이 없는 글은 기본 처리 그대로다(산문의 문단이 한 문단으로 뭉치지 않게).
 */
export const StanzaPaste = Extension.create({
  name: 'stanzaPaste',
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        // 서식 없이 붙여넣기(Ctrl+Shift+V)도 이 길이다 — HTML 이 함께 실려 있어도 평문으로 붙일 때만 불린다(29R)
        clipboardTextParser: (raw, _context, _plain, view) => {
          const text = raw.replace(/\r\n?/g, '\n');
          // 비워 돌려주면 편집기가 기본 처리를 한다(타입에는 없는 약속)
          return /\S[^\S\n]*\n[^\S\n]*\n\s*\S/.test(text) ? plainTextSlice(view, text) : (null as unknown as Slice);
        },
      },
    })];
  },
});

/** 1번이 아닌 번호로 시작하는 목록 → '3. …' 문단들 */
function numberedParagraphs(list: ProseMirrorNode): Fragment {
  const blocks: ProseMirrorNode[] = [];
  list.forEach((item, _offset, index) => {
    item.forEach((block, _at, k) => {
      const lead = k === 0 && block.isTextblock ? Fragment.from(list.type.schema.text(`${Number(list.attrs.start) + index}. `)) : null;
      blocks.push(lead ? block.copy(lead.append(block.content)) : block);
    });
  });
  return Fragment.from(blocks);
}

/**
 * 번호 목록은 1번부터만 — 정화기가 `<ol start>` 를 지워, 편집기에서 3번으로 보이던 줄이 저장하면 1번이 됐다.
 * '3. ' 은 친 글 그대로 두고, 3번부터 시작하는 목록을 붙여 넣으면 번호를 글자로 적은 문단으로 바꾼다('조건 3' 이 가리키는 곳이 그대로다).
 */
export const PlainListNumbers = Extension.create({
  name: 'plainListNumbers',
  priority: 1000,
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction: (transactions, _oldState, state) => {
        if (!transactions.some((t) => t.docChanged)) return null;
        const lists: { pos: number; node: ProseMirrorNode }[] = [];
        state.doc.descendants((node, pos) => {
          if (node.type.name !== 'orderedList' || node.attrs.start === 1) return true;
          lists.push({ pos, node });
          return false; // 안쪽 목록은 바꾼 뒤 다시 불릴 때 본다
        });
        if (lists.length === 0) return null;
        const tr = state.tr;
        // 뒤에서부터 — 앞자리가 밀리지 않게
        for (const { pos, node } of lists.reverse()) tr.replaceWith(pos, pos + node.nodeSize, numberedParagraphs(node));
        return tr;
      },
    })];
  },
  addInputRules() {
    return [new InputRule({
      find: OTHER_NUMBER_RE,
      // 글로 넣고 끝낸다 — 뒤의 목록 규칙이 받지 않게
      handler: ({ state, range, match }) => { state.tr.insertText(match[0], range.from, range.to); },
    })];
  },
});
