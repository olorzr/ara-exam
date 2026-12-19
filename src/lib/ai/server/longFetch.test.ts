// @vitest-environment node
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { longFetch } from './longFetch';

let server: Server | null = null;

function serve(handler: Parameters<typeof createServer>[1]): Promise<string> {
  server = createServer(handler);
  return new Promise(resolve => {
    server!.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server!.address() as AddressInfo).port}/v1`));
  });
}

afterEach(async () => {
  server?.closeAllConnections();
  await new Promise(resolve => server?.close(resolve) ?? resolve(null));
  server = null;
});

describe('longFetch', () => {
  it('본문·머리를 보내고 상태·JSON 을 돌려준다', async () => {
    const url = await serve((req, res) => {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ method: req.method, auth: req.headers.authorization, body: JSON.parse(body) }));
      });
    });
    const res = await longFetch(url, {
      method: 'POST', headers: { authorization: 'Bearer k', 'content-type': 'application/json' }, body: '{"a":1}',
    });
    expect(res.status).toBe(201);
    expect(res.ok).toBe(true);
    expect(await res.json()).toEqual({ method: 'POST', auth: 'Bearer k', body: { a: 1 } });
  });

  it('머리가 늦게 와도 signal 이 끊기 전까지 기다린다', async () => {
    const url = await serve((_req, res) => {
      setTimeout(() => res.end('{"late":true}'), 300);
    });
    const res = await longFetch(url, { method: 'POST', body: '{}' });
    expect(await res.json()).toEqual({ late: true });
  });

  it('signal 이 끊으면 AbortError 로 거절한다', async () => {
    const url = await serve(() => { /* 답하지 않는다 */ });
    const ctrl = new AbortController();
    const p = longFetch(url, { method: 'POST', body: '{}', signal: ctrl.signal });
    setTimeout(() => ctrl.abort(), 50);
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('이미 끊긴 signal 이면 보내지 않는다', async () => {
    let hits = 0;
    const url = await serve((_req, res) => { hits += 1; res.end('{}'); });
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(longFetch(url, { method: 'POST', body: '{}', signal: ctrl.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(hits).toBe(0);
  });

  it('본문이 중간에 끊기면 거절한다', async () => {
    const url = await serve((_req, res) => {
      res.writeHead(200, { 'content-length': '100' });
      res.write('{"part');
      setTimeout(() => res.destroy(), 20);
    });
    // 머리의 상태를 실어 거절한다 — 200 이면 부르는 쪽이 청구된 것으로 센다
    await expect(longFetch(url, { method: 'POST', body: '{}' })).rejects.toMatchObject({ name: 'BodyInterruptedError', status: 200 });
  });

  it('머리를 받은 뒤 취소되면 AbortError 이름에 상태를 싣는다', async () => {
    const url = await serve((_req, res) => {
      res.writeHead(200, { 'content-length': '100' });
      res.write('{"part');
    });
    const ctrl = new AbortController();
    const pending = longFetch(url, { method: 'POST', body: '{}', signal: ctrl.signal });
    setTimeout(() => ctrl.abort(), 30);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError', status: 200 });
  });

  it('연결도 못 맺었으면 RequestNotSentError, 머리 전에 연결이 끊기면 그냥 오류(코덱스 10R)', async () => {
    // 듣지 않는 자리 — 연결 거절
    const closed = await serve(() => undefined);
    server!.close();
    await expect(longFetch(closed, { method: 'POST', body: '{}' })).rejects.toMatchObject({ name: 'RequestNotSentError' });
    // 연결은 맺고 요청을 받은 뒤 머리 없이 끊는다
    const url = await serve(req => { req.socket.destroy(); });
    const error = await longFetch(url, { method: 'POST', body: '{}' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).not.toBe('RequestNotSentError');
  });

  it('빈 본문(204)도 Response 로 만든다', async () => {
    const url = await serve((_req, res) => { res.writeHead(204); res.end(); });
    const res = await longFetch(url, { method: 'POST', body: '{}' });
    expect(res.status).toBe(204);
  });
});
