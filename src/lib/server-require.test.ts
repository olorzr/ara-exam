// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

/**
 * 서버(Vercel 함수)가 외부로 두고 require 하는 부품이 **ESM 을 require 하지 않는가**. Vercel 런타임은 require(ESM) 을 막아,
 * jsdom 28·29(본문 정화 isomorphic-dompurify 가 부른다)는 배포에서만 ERR_REQUIRE_ESM 으로 죽었다(0.9.117 크론 500, 2026-12-23) —
 * 로컬 Node 는 허용하므로 빌드·다른 테스트로는 안 드러난다. 그래서 같은 제한을 켠 Node 로 불러 본다.
 */
describe('서버 외부 부품은 require(ESM) 없이 불러진다', () => {
  it.each(['isomorphic-dompurify', 'sharp'])('%s', (name) => {
    const out = execFileSync(process.execPath, ['--no-experimental-require-module', '-e', `require(${JSON.stringify(name)}); console.log('ok')`],
      { encoding: 'utf8', timeout: 20_000 });
    expect(out.trim()).toBe('ok');
  }, 25_000);
});
