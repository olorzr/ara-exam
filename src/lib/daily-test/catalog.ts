/** 한 주치 테스트지 */
export interface DailyTestWeek {
  /** 주차(1부터) */
  no: number;
  /** 그 주의 주제 — 테스트지 머리에 찍힌 글 그대로 */
  topic: string;
}

/** 주차별 테스트지가 있는 자체교재 한 권 */
export interface DailyTestBook {
  /** 주소와 저장소 경로에 쓰는 이름(영문 소문자·숫자·하이픈) */
  slug: string;
  title: string;
  /**
   * 올린 PDF 의 판. 테스트지를 다시 만들면 덮어쓰지 말고 이 수를 올려 새 경로에 올린다
   * (브라우저가 옛 파일을 들고 있지 않게).
   */
  rev: number;
  weeks: readonly DailyTestWeek[];
}

/** 주제 목록에 1주부터 차례로 번호를 붙인다 */
function toWeeks(topics: readonly string[]): DailyTestWeek[] {
  return topics.map((topic, index) => ({ no: index + 1, topic }));
}

/**
 * 데일리 테스트에 올린 자체교재 — 사이드바와 책 화면이 이 목록을 그대로 그린다.
 *
 * 책을 더하는 차례: ① 여기에 한 권을 더한다 ② 올리기 도구가 이 목록을 읽어 PDF 를 올린다(`dailyTestPath` 의 경로)
 * ③ 그다음 배포한다. 올리기 전에 배포하면 화면에 눌러도 안 열리는 단추가 생긴다.
 */
export const DAILY_TEST_BOOKS: readonly DailyTestBook[] = [
  {
    slug: 'the-ara-vocab-01',
    title: 'THE ARA 어휘 01',
    rev: 1,
    weeks: toWeeks([
      '반대말 짝 1', '사람됨을 나타내는 말', '모양과 촉감', '느낌의 이름', '말하고 알리는 말',
      '생각과 웃음', '모이고 흩어지는 말', '오르고 내리는 말', '돈과 문서', '아프고 낫고',
      '싸움과 전쟁', '시작과 끝', '쓰고 적는 말', '쓰임을 나타내는 말', '따르고 맞서는 말',
      '홀가분하고 낯선 마음', '따져 보는 말', '흔적과 아픔', '세 글자 한자어', '날마다 쓰는 말',
    ]),
  },
  {
    slug: 'the-ara-vocab-02',
    title: 'THE ARA 어휘 02',
    rev: 1,
    weeks: toWeeks([
      '반대말 짝 2', '맡기고 머무르는 말', '섞이고 이어지는 말', '꾸미고 드러내는 말', '살피고 검사하는 말',
      '이름과 앞자리', '배움과 작품', '세상과 풍속', '소식과 불길', '교과서에서 만나는 말',
      '네 글자와 비유', '인물을 이르는 말', '소식에서 만나는 말', '얼굴에 드러나는 말', '살림과 자연의 토박이말',
      '누리고 다니는 말', '맞서고 돕는 말', '성질을 나타내는 말', '사회를 읽는 말', '집안과 세상',
    ]),
  },
];

/**
 * 주소의 이름으로 책을 찾는다.
 * @param slug - 주소에 적힌 책 이름
 * @returns 찾은 책, 없으면 undefined
 */
export function findDailyTestBook(slug: string): DailyTestBook | undefined {
  return DAILY_TEST_BOOKS.find((book) => book.slug === slug);
}

/**
 * 책 화면의 주소.
 * @param book - 데일리 테스트 책
 * @returns 앱 안 경로
 */
export function dailyTestHref(book: Pick<DailyTestBook, 'slug'>): string {
  return `/daily-tests/${book.slug}`;
}
