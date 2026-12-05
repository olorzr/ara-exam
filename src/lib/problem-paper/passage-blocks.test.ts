import { describe, expect, it } from 'vitest';
import type { PaperItemSnapshot, PaperPassageSnapshot } from '@/types/problem-bank';
import { passageBlocksOf } from './passage-blocks';

/** ᄒᆞᆫ — 첫가끝 자모로 적은 옛한글 한 음절 */
const YET = 'ᄒᆞᆫ';

const passage = (html: string, title: string): PaperPassageSnapshot => ({
  id: 'p1', label: '', title, author: '', html, render_mode: 'text', image_path: '',
});

const partsOf = (p: PaperPassageSnapshot) => passageBlocksOf({
  passage: p, group: [] as PaperItemSnapshot[], start: 0, headerText: '[1~2]', trimWorks: false,
}).flatMap((b) => (b.kind === 'passage-part' ? [b] : []));

describe('passageBlocksOf — 옛한글 글꼴(2026-12-05 신고: 설명문 지문 전체가 굵어 보임)', () => {
  it('작품 없는 설명문은 명조가 아니고 옛 글자 덩이만 표시한다', () => {
    const html = `<p>주체를 높일 때 선어말 어미 ‘-(${YET}/으)시-’를 썼는데 이는 현대 국어에서도 그대로 이어지고 있다.</p><p>둘째 문단은 현대 국어로만 되어 있다.</p>`;
    const parts = partsOf(passage(html, ''));
    expect(parts.map((b) => b.serif)).toEqual([false, false]);
    expect(parts[0].html).toContain(`‘-(<span class="yet-hangul">${YET}</span>/으)시-’를`);
    expect(parts[1].html).not.toContain('yet-hangul');
  });

  it('작품이 있는 지문은 예전처럼 조각 전부 명조이고 덩이 표시를 붙이지 않는다', () => {
    const parts = partsOf(passage(`<p>${YET} 첫 문단</p><p>현대어 풀이 문단</p>`, '동동(動動)'));
    expect(parts.length).toBe(2);
    expect(parts.every((b) => b.serif)).toBe(true);
    expect(parts.some((b) => b.html.includes('yet-hangul'))).toBe(false);
  });

  it('작품 없는 원문 발췌도 옛 낱말이 많으면 통째로 명조다', () => {
    const parts = partsOf(passage(`<p>${YET} ${YET} 나라 말</p>`, ''));
    expect(parts.every((b) => b.serif)).toBe(true);
  });

  it('맨 위 날글자도 찍는다 — 판정·덩이 표시가 화면과 같은 글을 본다(코덱스 12R)', () => {
    const parts = partsOf(passage(`옛말 ‘${YET}’의 쓰임<p>본문 문단은 현대 국어로만 길게 이어진다</p>`, ''));
    expect(parts.map((b) => b.html).join('')).toContain(`<p>옛말 ‘<span class="yet-hangul">${YET}</span>’의 쓰임</p>`);
    const titled = partsOf(passage(`${YET}<p>현대 국어로 된 본문</p>`, '작품'));
    expect(titled.every((b) => b.serif)).toBe(true);
    expect(titled.map((b) => b.html).join('')).toContain(YET);
  });

  it('겉 틀을 빼는 표시가 없다 — 예전 \'원본 그대로\' 지문도 다른 지문과 같다(무학중 14번 신고)', () => {
    const blocks = passageBlocksOf({
      passage: { ...passage('<blockquote data-box="가"><p>본문</p></blockquote>', ''), id: '3fde2851-e331-5ba7-9e5e-1e65be402e5a' },
      group: [], start: 0, headerText: '[14~16]', trimWorks: false,
    });
    expect(blocks.some((b) => 'sourceAccurate' in b || 'literalLabels' in b)).toBe(false);
  });
});
