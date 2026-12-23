import { expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Table, TableRow } from '@tiptap/extension-table';
import { CustomTableCell, CustomTableHeader } from './CustomTableCell';

const through = (cell: string) => {
  const editor = new Editor({
    extensions: [StarterKit, Table, TableRow, CustomTableCell, CustomTableHeader],
    content: `<table><tbody><tr>${cell}</tr></tbody></table>`,
  });
  const html = editor.getHTML();
  editor.destroy();
  return html;
};

it('style 만 있는 칸의 테두리색·배경색도 편집기를 지나 남는다', () => {
  const html = through('<td style="border-top-color: red; background-color: yellow"><p>가</p></td>');
  expect(html).toContain('border-top-color: red');
  expect(html).toContain('background-color: yellow');
});

it('data 속성이 있으면 그 값을 쓰고, 색이 없으면 아무것도 달지 않는다', () => {
  expect(through('<td data-bg-color="#fff000" style="background-color: red"><p>가</p></td>')).toContain('data-bg-color="#fff000"');
  expect(through('<td><p>가</p></td>')).not.toContain('background-color');
});
