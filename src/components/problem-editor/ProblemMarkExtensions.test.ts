import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { sanitizeProblemHTML } from '@/lib/sanitize-problem';
import { BlockBackground, PlainListNumbers, ProblemCodeMark, StanzaPaste, WordBackgroundMark } from './ProblemMarkExtensions';

const editorOf = (content: string): Editor =>
  new Editor({ extensions: [StarterKit.configure({ code: false }), BlockBackground, ProblemCodeMark, StanzaPaste, WordBackgroundMark, PlainListNumbers], content });

/** 한 글자씩 친다 — 입력 규칙이 도는 길 */
function type(editor: Editor, text: string): void {
  for (const ch of text) {
    const { from, to } = editor.state.selection;
    const handled = editor.view.someProp('handleTextInput', (f) => f(editor.view, from, to, ch, () => editor.state.tr.insertText(ch, from, to)));
    if (!handled) editor.view.dispatch(editor.state.tr.insertText(ch, from, to));
  }
}

describe('문항 편집기의 표시·번호', () => {
  it('네모 안의 밑줄이 편집기를 지나도 남는다(26R)', () => {
    const editor = editorOf('<p>밑줄 친 말의 뜻은?</p><p>㉠ <code><u>어제</u></code></p>');
    const html = sanitizeProblemHTML(editor.getHTML());
    editor.destroy();
    expect(html).toMatch(/<code><u>어제<\/u><\/code>|<u><code>어제<\/code><\/u>/);
  });

  it("'3. ' 은 목록으로 바꾸지 않고 친 글 그대로 둔다(26R)", () => {
    const editor = editorOf('<p></p>');
    type(editor, '3. 조건을 만족할 것');
    expect(editor.getHTML()).toBe('<p>3. 조건을 만족할 것</p>');
    editor.destroy();
  });

  it("'1. ' 은 예전처럼 목록이 된다", () => {
    const typed = editorOf('<p></p>');
    type(typed, '1. 가');
    expect(typed.getHTML()).toMatch(/^<ol><li><p>가<\/p><\/li><\/ol>/);
    typed.destroy();
  });

  it('3번부터 시작하는 목록을 붙여 넣으면 번호를 글자로 남긴다(27R)', () => {
    const editor = editorOf('<p></p>');
    editor.commands.insertContent('<ol start="3"><li><p>제시어를 <u>반드시</u> 쓸 것</p></li><li><p>20자 이내로 쓸 것</p></li></ol>');
    expect(editor.getHTML()).toContain('<p>3. 제시어를 <u>반드시</u> 쓸 것</p><p>4. 20자 이내로 쓸 것</p>');
    editor.destroy();
  });

  it('낱말에 칠한 색이 남는다 — 흰 바탕은 담지 않는다(27R)', () => {
    const through = (html: string) => { const e = editorOf(html); const out = sanitizeProblemHTML(e.getHTML()); e.destroy(); return out; };
    expect(through('<p>이것은 <span style="background-color: yellow">바람</span>의 소리다.</p>')).toMatch(/<span style="background-color: ?yellow;?">바람<\/span>/);
    const strong = through('<p>이것은 <strong style="background-color: yellow">바람</strong>의 소리다.</p>');
    expect([strong.includes('<strong>'), /background-color: ?yellow/.test(strong)]).toEqual([true, true]);
    expect(through('<p><span style="background-color: white">바람</span></p>')).toBe('<p>바람</p>');
  });

  it('빈 줄이 든 평문은 연과 행을 살려 붙인다(28R)', () => {
    // 서식 없이 붙여넣기와 같은 길(HTML 이 함께 실려 있어도 평문만 쓴다)
    const paste = (text: string) => {
      const editor = editorOf('<p></p>');
      // jsdom 에는 ClipboardEvent 가 없다
      const event = Object.assign(new Event('paste'), { clipboardData: { types: ['text/html', 'text/plain'], getData: () => '' } });
      editor.view.pasteText(text, event as unknown as ClipboardEvent);
      const html = editor.getHTML();
      editor.destroy();
      return html;
    };
    expect(paste('산에는 꽃 피네\n꽃이 피네\n\n산에\r\n피는 꽃은')).toBe('<p>산에는 꽃 피네<br>꽃이 피네</p><p>산에<br>피는 꽃은</p>');
    expect(paste('첫 문단이다.\n둘째 문단이다.')).toBe('<p>첫 문단이다.</p><p>둘째 문단이다.</p>');
  });

  it('색칠한 빈 문단이 남는다(29R)', () => {
    const editor = editorOf('<p>노란 빈칸에 들어갈 말은?</p><p style="background-color: yellow"></p><p style="background-color: white">가</p>');
    expect(sanitizeProblemHTML(editor.getHTML())).toMatch(/<p style="background-color: ?yellow;?"><\/p><p>가<\/p>$/);
    editor.destroy();
  });

  it('역따옴표·단축키로 네모를 넣을 수 있다', () => {
    const editor = editorOf('<p></p>');
    type(editor, '`가나`');
    expect(editor.getHTML()).toBe('<p><code>가나</code></p>');
    editor.destroy();
  });
});
