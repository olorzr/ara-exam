import { publicDb } from '@/lib/supabase-public';
import {
  omrTemplateCapacity, toOmrCardOptions, type OmrCardOption, type OmrTemplateRow,
} from '@/lib/problem-paper/omr-card-advice';

/**
 * 관리자센터 OMR 양식 목록을 읽는다(읽기 전용 — 이 앱은 public 스키마에 쓰지 않는다).
 *
 * 읽기는 mig639 의 `araexam_select_omr_templates`(학원 도메인 계정) 정책으로 열려 있다. 그 전에는 직원 정책뿐이라
 * 시험관리시스템에만 있는 계정은 0행을 읽었다. 실패하거나 고를 카드가 없으면 빈 목록 — 화면은 예전처럼
 * 카드 없이(= 성적 시스템이 90A 를 붙인다) 저장하게 두고 그 사실을 알린다.
 */

const TEMPLATE_COLUMNS = 'id, code, name, sort_order, layout, layout_version, generated_spec, file_url';

/** 읽기 결과 */
export interface OmrCardList {
  options: OmrCardOption[];
  /** 못 읽었으면 true(정책 미적용·연결 오류) — 0행과 가른다 */
  failed: boolean;
}

/** 목록 읽기 기한 — 멈춘 요청이 '읽는 중' 과 저장 잠금을 끝없이 붙잡지 않게(코덱스 19R) */
export const OMR_CARD_LIST_TIMEOUT_MS = 10_000;

const FAILED: OmrCardList = { options: [], failed: true };

/** 고를 수 있는 카드 목록 — 기한을 넘기면 요청을 끊고 '못 읽음' */
export async function fetchOmrCardOptions(): Promise<OmrCardList> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<OmrCardList>((res) => {
    timer = setTimeout(() => { controller.abort(); res(FAILED); }, OMR_CARD_LIST_TIMEOUT_MS);
  });
  const request = (async (): Promise<OmrCardList> => {
    try {
      const { data, error } = await publicDb().from('omr_templates').select(TEMPLATE_COLUMNS)
        .order('sort_order', { ascending: true }).abortSignal(controller.signal);
      if (error) return FAILED;
      return { options: toOmrCardOptions((data ?? []) as OmrTemplateRow[]), failed: false };
    } catch {
      return FAILED;
    }
  })();
  try {
    return await Promise.race([request, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 카드 하나의 지금 상태 — 없어졌거나(`missing`) 스캔에 못 쓰게 됐거나(`perSheet` null) 칸 수가 몇인가,
 * 그리고 지금 인쇄 파일 주소(https 만, 없으면 null)
 */
export type OmrCardLive = { missing: true } | { missing: false; perSheet: number | null; fileUrl: string | null };

/** DNS 조각 하나 — 영문 소문자·숫자·하이픈 1~63자, 하이픈으로 시작하거나 끝나지 않는다(해석기가 소문자·퓨니코드로 바꿔 준다) */
const DNS_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
/** 호스트 이름 전체 길이 상한(끝의 점 뺌) */
const DNS_NAME_MAX = 253;

/**
 * 올바른 DNS 조각이 둘 이상 — 끝의 점 하나는 허용한다('https://./a.pdf' 의 '.' 이 점을 가진 호스트로 통과했다, 코덱스 34R).
 * 조각의 글자·길이·하이픈 자리도 본다('https://a!.b/card.pdf' 가 통과해 '카드 PDF' 가 브라우저 오류 쪽을 열었다, 코덱스 57R)
 */
function hasDnsLabels(hostname: string): boolean {
  const name = hostname.replace(/\.$/, '');
  if (name.length > DNS_NAME_MAX) return false;
  const labels = name.split('.');
  return labels.length >= 2 && labels.every((label) => DNS_LABEL.test(label));
}

/** https 의 기본 포트 — 해석기는 이 포트를 비운다 */
const HTTPS_DEFAULT_PORT = 443;

/**
 * 호스트가 있는 https 주소만 — 앞머리만 보면 'https://' 같은 빈 주소를 받아 '카드 PDF' 확인을 통과했다(코덱스 31R).
 * 'https:///경로' 는 URL 해석기가 첫 경로 조각을 호스트로 읽으므로 '//' 바로 뒤가 호스트인지, 호스트 이름이 빈 조각 없는
 * 둘 이상의 DNS 조각인지, 해석한 호스트가 그 자리 글자와 같은지도 본다
 * @param url - 양식의 `file_url`(또는 상태 RPC 의 `card_file_url`)
 * @returns 열어도 되는 주소, 아니면 null
 */
export function httpsOnly(url: unknown): string | null {
  // 공백·제어 글자는 해석기가 말없이 걷어 'https://\t/a.com/x.pdf' 가 a.com 으로 열렸다(코덱스 32R), 역슬래시는 '/' 로 바꾼다
  // (33R) — 날 글자에서 막는다
  if (typeof url !== 'string' || /[\u0000-\u0020\u007f\\]/.test(url)) return null;
  const authority = /^https:\/\/([^/?#\\]+)/.exec(url)?.[1];
  if (!authority) return null;
  // 호스트 자리는 '이름' 또는 '이름:숫자 포트' 뿐이다(계정 '@'·빈 포트 ':' 는 받지 않는다)
  const parts = /^([^:@]+)(?::(\d{1,5}))?$/.exec(authority.toLowerCase());
  if (!parts) return null;
  try {
    const parsed = new URL(url);
    // 해석한 호스트 이름이 날 글자의 이름과 같고(대소문자만 접는다, 33R), 포트는 **숫자로** 견준다 — 해석기가 앞의 0 을
    // 걷고 기본 포트를 비우므로 글자로 견주면 SQL 이 받는 ':08443' 을 거절했다(코덱스 74R). 포트가 없으면 443
    const rawPort = parts[2] === undefined ? HTTPS_DEFAULT_PORT : Number(parts[2]);
    const parsedPort = parsed.port === '' ? HTTPS_DEFAULT_PORT : Number(parsed.port);
    const sameHost = parsed.hostname === parts[1] && rawPort === parsedPort;
    return parsed.protocol === 'https:' && hasDnsLabels(parsed.hostname) && sameHost ? url : null;
  } catch {
    return null;
  }
}

/**
 * 카드 하나의 지금 상태(보기 화면이 굳힌 칸 수와 견주고, '카드 PDF' 가 같은 읽기의 주소를 연다).
 * 칸 수와 주소를 **한 번에** 읽는다 — 따로 읽으면 그 사이 다시 보정된 카드의 PDF 를 경고 없이 연다(코덱스 5R).
 * 못 읽으면 null — 견주지 않는다.
 * @param id - 양식 id
 * @param signal - 기한을 넘기면 부르는 쪽이 요청을 끊는다(코덱스 49R — 멈춘 연결에서 창 복귀마다 요청이 쌓였다)
 */
export async function fetchOmrCardLive(id: string, signal?: AbortSignal): Promise<OmrCardLive | null> {
  try {
    const query = publicDb().from('omr_templates').select(TEMPLATE_COLUMNS).eq('id', id);
    const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();
    if (error) return null;
    if (!data) return { missing: true };
    const row = data as OmrTemplateRow;
    return { missing: false, perSheet: omrTemplateCapacity(row), fileUrl: httpsOnly(row.file_url) };
  } catch {
    return null;
  }
}
