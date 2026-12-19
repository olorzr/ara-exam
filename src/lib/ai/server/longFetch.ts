/**
 * 오래 걸리는 AI 호출용 POST — Node 기본 fetch(undici)는 응답 머리를 300초까지만 기다린다.
 * OpenAI Responses 는 다 만든 뒤에야 머리를 보내므로 450초짜리 시험지 읽기가 300초에 끊긴다.
 * node:http(s) 는 그런 기본 시한이 없어, 시한은 부르는 쪽 signal 하나가 정한다.
 * (새 패키지 없이 — undici Agent 를 쓰려면 의존성을 하나 더 들여야 한다)
 */
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';

/** 본문 상한 — 정상 응답은 수백 KB 다. 넘으면 끊는다(메모리 보호) */
const MAX_BODY_BYTES = 20 * 1024 * 1024;

type LongInit = { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal | null };

/** 취소 오류. 연결 전에 끊겼으면 `cause` 에 `RequestNotSentError` — 요청이 닿지 않았다(코덱스 11R) */
function abortError(cause?: Error): Error {
  const error = new Error('This operation was aborted', cause ? { cause } : undefined);
  error.name = 'AbortError';
  return error;
}

/**
 * 응답 머리는 받았는데 본문을 다 못 받았다. 상태를 실어 둔다 — 2xx 면 제공사는 다 만들고 청구했다.
 * 취소·시한으로 끊겼으면 이름이 `AbortError` 다(상태는 그대로 — 쓴 토큰을 셀지는 상태가 정한다).
 */
export class BodyInterruptedError extends Error {
  readonly status: number;
  constructor(status: number, aborted: boolean) {
    super(aborted ? 'This operation was aborted' : '응답이 중간에 끊겼다');
    this.name = aborted ? 'AbortError' : 'BodyInterruptedError';
    this.status = status;
  }
}

/**
 * 연결(https 면 TLS 까지)을 맺기 전에 실패했다 — 요청이 회사에 닿지 않았다. 원래 오류는 `cause` 에.
 * 이름으로 가른다(`failedBeforeSend`) — 연결 뒤의 끊김은 회사가 받아 청구했을 수 있다.
 */
export class RequestNotSentError extends Error {
  constructor(cause?: Error) {
    super('요청을 보내기 전에 실패했다', { cause });
    this.name = 'RequestNotSentError';
  }
}

function toResponse(res: IncomingMessage, body: Buffer): Response {
  const headers = new Headers();
  for (const [name, value] of Object.entries(res.headers)) {
    if (typeof value === 'string') headers.set(name, value);
    else if (Array.isArray(value)) for (const v of value) headers.append(name, v);
  }
  const status = res.statusCode ?? 502;
  const empty = status === 204 || status === 304 || body.length === 0;
  return new Response(empty ? null : new Uint8Array(body), { status, headers });
}

/**
 * 연결을 맺은 뒤의 오류 — 회사가 받아 청구했을 수 있다. 원인 코드가 무엇이든(TLS 레코드 오류 등)
 * `failedBeforeSend` 가 '보내기 전' 으로 읽지 않게 표시한다(연결 상태가 코드보다 앞선다, 코덱스 12R)
 */
function markMaybeSent(error: Error): Error {
  return Object.assign(error, { requestMaybeSent: true });
}

/**
 * fetch 처럼 부르는 POST. 본문을 다 읽은 뒤 Response 를 돌려준다.
 * @param input - 주소(http·https)
 * @param init - method·headers·body(문자열)·signal
 * @returns 응답 — signal 이 끊으면 AbortError 로 거절
 */
export function longFetch(input: string | URL | Request, init: LongInit = {}): Promise<Response> {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const send = url.protocol === 'http:' ? httpRequest : httpsRequest;
  const signal = init.signal ?? undefined;
  return new Promise<Response>((settle, fail) => {
    // 약속이 어느 길로 끝나든 취소 리스너를 걷는다 — 본문이 끊겨 'close' 만 오면 남아 요청·버퍼를 시한까지 붙잡았다(코덱스 14R)
    const resolve = (response: Response): void => { signal?.removeEventListener('abort', onAbort); settle(response); };
    const reject = (error: Error): void => { signal?.removeEventListener('abort', onAbort); fail(error); };
    if (signal?.aborted) {
      reject(abortError(new RequestNotSentError()));
      return;
    }
    // 머리를 받았으면 그 상태 — 그 뒤의 끊김은 무엇이든 상태를 실어 거절한다
    let headerStatus: number | null = null;
    // 연결을 맺었는가(https 면 TLS 까지) — 못 맺고 실패했으면 요청이 닿지 않았다(코덱스 10R)
    let connected = false;
    const cut = (error?: Error): Error => {
      const aborted = Boolean(signal?.aborted);
      if (headerStatus !== null) return new BodyInterruptedError(headerStatus, aborted);
      if (aborted) return connected ? abortError() : abortError(new RequestNotSentError(error));
      return connected ? markMaybeSent(error ?? new Error('요청이 끊겼다')) : new RequestNotSentError(error);
    };
    // 압축하지 말라고 밝힌다 — 받은 바이트를 풀지 않고 Response 에 넣으므로, 압축된 2xx 면 정상 결과도
    // json() 에서 실패해 다시 부른다(코덱스 26R)
    const headers = { ...init.headers, 'accept-encoding': 'identity' };
    const req = send(url, { method: init.method ?? 'GET', headers }, res => {
      headerStatus = res.statusCode ?? 0;
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          reject(cut());
          req.destroy(new Error('응답이 너무 크다'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        if (!res.complete) return; // 중간에 끊긴 본문은 'error'/'aborted' 쪽이 거절한다
        // Response 가 받지 않는 응답(본문 붙은 205 따위)이면 받은 상태를 실어 거절한다 — 던지면 약속 밖으로 새어
        // 사용량 기록을 건너뛰고 프로세스를 죽인다(코덱스 13R)
        try {
          resolve(toResponse(res, Buffer.concat(chunks)));
        } catch {
          reject(cut());
        }
      });
      res.on('aborted', () => reject(cut()));
      // 끝까지 못 받고 닫히면(어느 이벤트도 거절하지 않은 경우까지) 거절 — 이미 끝났으면 아무 일도 없다
      res.on('close', () => {
        if (!res.complete) reject(cut());
      });
      res.on('error', () => reject(cut()));
    });
    req.on('socket', socket => {
      const mark = (): void => { connected = true; };
      // 다시 쓰는(keep-alive) 연결은 이미 맺어져 있다
      if (!socket.connecting) mark();
      else socket.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', mark);
    });
    function onAbort(): void {
      req.destroy(abortError());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    req.on('error', error => reject(cut(error)));
    req.end(init.body);
  });
}
