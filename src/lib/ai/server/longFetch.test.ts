// @vitest-environment node
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failedBeforeSend } from './callTypes';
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
        res.end(JSON.stringify({ method: req.method, auth: req.headers.authorization, enc: req.headers['accept-encoding'], body: JSON.parse(body) }));
      });
    });
    const res = await longFetch(url, {
      method: 'POST', headers: { authorization: 'Bearer k', 'content-type': 'application/json' }, body: '{"a":1}',
    });
    expect(res.status).toBe(201);
    expect(res.ok).toBe(true);
    // 압축하지 말라고 밝힌다 — 받은 바이트를 풀지 않는다(코덱스 26R)
    expect(await res.json()).toEqual({ method: 'POST', auth: 'Bearer k', enc: 'identity', body: { a: 1 } });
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
    const error = await p.catch((e: unknown) => e);
    expect(error).toMatchObject({ name: 'AbortError' });
    // 연결을 맺은 뒤의 취소는 보냈을 수 있다
    expect(failedBeforeSend(error)).toBe(false);
  });

  it('이미 끊긴 signal 이면 보내지 않는다', async () => {
    let hits = 0;
    const url = await serve((_req, res) => { hits += 1; res.end('{}'); });
    const ctrl = new AbortController();
    ctrl.abort();
    const error = await longFetch(url, { method: 'POST', body: '{}', signal: ctrl.signal }).catch((e: unknown) => e);
    expect(error).toMatchObject({ name: 'AbortError' });
    // 보내지 않았다는 표시가 원인에 실린다 — 사용량에서 뺀다(코덱스 11R)
    expect(failedBeforeSend(error)).toBe(true);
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
    // 끊긴 본문에도 취소 리스너를 걷는다 — 남으면 끝난 요청·버퍼를 시한까지 붙잡는다(코덱스 14R)
    const ctrl = new AbortController();
    const removed = vi.spyOn(ctrl.signal, 'removeEventListener');
    await expect(longFetch(url, { method: 'POST', body: '{}', signal: ctrl.signal })).rejects.toMatchObject({ name: 'BodyInterruptedError' });
    expect(removed).toHaveBeenCalledWith('abort', expect.any(Function));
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
    // 연결 뒤 오류는 원인 코드와 상관없이 '보냈을 수 있음'(코덱스 12R)
    expect(failedBeforeSend(error)).toBe(false);
    expect(failedBeforeSend(Object.assign(new Error('x', { cause: { code: 'CERT_HAS_EXPIRED' } }), { requestMaybeSent: true }))).toBe(false);
    expect(failedBeforeSend(new Error('x', { cause: { code: 'CERT_HAS_EXPIRED' } }))).toBe(true);
    // 여러 주소가 모두 연결 전에 실패한 AggregateError 만 연결 전 실패(관리자센터 23R)
    const many = (errors: object[]) => new TypeError('fetch failed', { cause: { name: 'AggregateError', errors } });
    expect(failedBeforeSend(many([{ code: 'ETIMEDOUT', syscall: 'connect' }, { code: 'ECONNREFUSED' }]))).toBe(true);
    expect(failedBeforeSend(many([{ code: 'ECONNREFUSED' }, { code: 'ECONNRESET' }]))).toBe(false);
    expect(failedBeforeSend(many([]))).toBe(false);
    // 바깥 코드가 첫 하위 오류의 복사여도 하위 오류를 먼저 본다(관리자센터 24R)
    expect(failedBeforeSend({ name: 'AggregateError', code: 'ECONNREFUSED', errors: [{ code: 'ECONNREFUSED' }, { code: 'ECONNRESET' }] })).toBe(false);
  });

  it('Response 가 받지 않는 응답(본문 붙은 205)이면 상태를 실어 거절한다 — 약속 밖으로 던지지 않는다(코덱스 13R)', async () => {
    const url = await serve((_req, res) => { res.writeHead(205, { 'content-length': '2' }); res.end('{}'); });
    const error = await longFetch(url, { method: 'POST', body: '{}' }).catch((e: unknown) => e);
    expect(error).toMatchObject({ name: 'BodyInterruptedError', status: 205 });
  });

  it('빈 본문(204)도 Response 로 만든다', async () => {
    const url = await serve((_req, res) => { res.writeHead(204); res.end(); });
    const res = await longFetch(url, { method: 'POST', body: '{}' });
    expect(res.status).toBe(204);
  });
});
