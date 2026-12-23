/**
 * 선지 칸의 글 ↔ 저장하는 HTML(순수 함수) — 칸은 보통 글 칸이라 친 `<`·`&` 가 HTML 로 읽히면 글자가 사라졌다(`A<B>C` → `AC`).
 * 밑줄·네모 같은 허용 태그가 **짝을 이룰 때만** 태그로 두고 나머지 꺾쇠는 글자로 저장한다.
 */
import { sanitizeInlineHTML } from '@/lib/sanitize-problem';

/** 태그로 두는 것 — 정화기가 내는 꼴 그대로(소문자)만 */
const TAG_RE = /<(\/)?(strong|em|u|s|code|span)(\s+style="[^"<>]*")?>|<br\s*\/?>/g;
const LOOSE_AMP_RE = /&(?!(?:amp|lt|gt|quot|nbsp|#\d+|#x[\da-f]+);)/gi;

interface Tag { at: number; end: number; name: string | null; close: boolean }

const escapeText = (t: string): string => t.replace(LOOSE_AMP_RE, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 짝이 맞는 태그만(차례대로) */
function pairedTags(text: string): Tag[] {
  const tags: Tag[] = [...text.matchAll(TAG_RE)].map((m) => ({ at: m.index, end: m.index + m[0].length, name: m[2] ?? null, close: m[1] !== undefined }));
  const keep = new Set<Tag>(tags.filter((t) => t.name === null));
  const open: Tag[] = [];
  for (const t of tags) {
    if (t.name === null) continue;
    if (!t.close) { open.push(t); continue; }
    if (open.at(-1)?.name !== t.name) continue;
    keep.add(open.pop() as Tag).add(t);
  }
  return tags.filter((t) => keep.has(t));
}

/**
 * 칸에 친 글 → 저장할 HTML.
 * @param text - 친 글
 * @returns 짝 맞는 허용 태그만 태그로 두고 나머지는 글자로 바꾼 HTML
 */
export function encodeChoiceText(text: string): string {
  let out = '';
  let from = 0;
  for (const t of pairedTags(text)) {
    out += escapeText(text.slice(from, t.at)) + text.slice(t.at, t.end);
    from = t.end;
  }
  return out + escapeText(text.slice(from));
}

/**
 * 저장된 선지 HTML → 칸에 보일 글(`&lt;` 를 `<` 로).
 * @param html - 선지 HTML
 * @returns 보일 글 — 되돌렸을 때 뜻이 달라지는 글이면 HTML 그대로
 */
export function decodeChoiceText(html: string): string {
  const text = html.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return sanitizeInlineHTML(encodeChoiceText(text)) === sanitizeInlineHTML(html) ? text : html;
}
