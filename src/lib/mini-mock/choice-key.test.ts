import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { choiceKey, hasDuplicateChoices, KEY_BR_TAG_RE, KEY_BREAK_RE, ROW_HEAD_RE, ROW_SPLIT_RE, rowKey } from './choice-key';

/** 정규식을 sql/138 글자로 — 앱의 `\/` 는 SQL 에서 `/` */
const toSql = (re: RegExp) => re.source.replaceAll('\\/', '/');

describe('choiceKey — 줄바꿈 태그 문법(코덱스 r51)', () => {
  it('닫는 </br> 과 문법 밖 br 태그는 견줄 수 없다', () => {
    expect(choiceKey('가</br>나')).toBeNull();
    expect(choiceKey('가</BR >나')).toBeNull();
    expect(choiceKey('<br한/>가')).toBeNull();
    expect(choiceKey('가<brx>나')).toBeNull();
    expect(hasDuplicateChoices(['가</br>나', '가<br>나', '다', '라', '마'])).toBe(true);
  });

  it('<br>·<br/>·<br 속성> 은 줄바꿈이다', () => {
    for (const br of ['<br>', '<BR>', '<br/>', '<br />', '<br class="x">', '<br\tclass="x"/>']) {
      expect(choiceKey(`가${br}나`)).toBe('{}가{br}{}나');
    }
    expect(choiceKey('<u/>가')).toBeNull();
  });

  it('sql/138 의 줄바꿈 문법과 글자가 같다', () => {
    const sql = readFileSync(path.resolve(__dirname, '../../../sql/138_mini_mock.sql'), 'utf8');
    expect(sql).toContain(`'${toSql(KEY_BREAK_RE)}'`);
    expect(sql).toContain(`'${toSql(KEY_BR_TAG_RE)}'`);
    expect(sql).toContain(`'${toSql(ROW_HEAD_RE)}'`);
    expect(sql).toContain(`'${toSql(ROW_SPLIT_RE)}'`);
  });
});

describe('짝 선지(㉮ ㉯ 표) 줄 견주기(코덱스 r51)', () => {
  const rows = (first: string) => [first, '<u>㉮</u>가<br><u>㉯</u>나', '<u>㉮</u>다<br><u>㉯</u>라',
    '<u>㉮</u>마<br><u>㉯</u>바', '<u>㉮</u>사<br><u>㉯</u>아'];

  it('표지 뒤 띄어쓰기만 다른 줄은 같은 줄로 찍혀 받지 않는다', () => {
    expect(hasDuplicateChoices(rows('<u>㉮</u> 가<br><u>㉯</u> 나'))).toBe(true);
    expect(hasDuplicateChoices(rows('<U>㉮</U> 가 <BR /> <U>㉯</U>나'))).toBe(true);
  });

  it('칸이 다르면 받는다 · 칸 가름이 둘이 아니면 받지 않는다', () => {
    expect(hasDuplicateChoices(rows('<u>㉮</u> 가<br><u>㉯</u> 다'))).toBe(false);
    expect(hasDuplicateChoices(rows('<u>㉮</u>가<br><u>㉯</u>나<br><u>㉯</u>다'))).toBe(true);
  });

  it('다섯이 다 짝 선지 꼴이 아니면 칸끼리 견주지 않는다', () => {
    const mixed = ['<u>㉮</u> 가<br><u>㉯</u> 나', '<u>㉮</u>가<br><u>㉯</u>나', '3', '4', '5'];
    expect(hasDuplicateChoices(mixed)).toBe(false);
    expect(rowKey('가<br>나')).toBeUndefined();
    expect(rowKey('<u>㉮</u> 가 <br/> <u>㉯</u> 나')).toBe('{}가{cell}{}나');
  });
});

describe('조합형 글자 · 네모 경계(코덱스 r52)', () => {
  const rest = ['다', '라', '마'];

  it('조합형·완성형만 다른 같은 글자는 같은 선지다', () => {
    expect(hasDuplicateChoices(['caf\u00e9', 'cafe\u0301', ...rest])).toBe(true);
    expect(hasDuplicateChoices(['<u>caf\u00e9</u>', '<u>cafe\u0301</u>', ...rest])).toBe(true);
  });

  it('네모는 요소마다 테두리라 둘로 쪼갠 네모는 다르다', () => {
    expect(hasDuplicateChoices(['<code>가</code><code>나</code>', '<code>가나</code>', ...rest])).toBe(false);
    expect(hasDuplicateChoices(['<code><u>가</u></code><code>나</code>', '<code><u>가</u>나</code>', ...rest])).toBe(false);
    expect(choiceKey('<CODE>가</CODE> <code>나</code>')).toBe('{code:1}가{} {code:2}나');
  });

  it('빈 네모·겹친 네모는 견줄 수 없다', () => {
    expect(choiceKey('가<code></code>')).toBeNull();
    expect(choiceKey('<code><code>가</code></code>')).toBeNull();
  });
});

describe('태그 차례 · 띄어쓰기 네모(코덱스 r53)', () => {
  it('여닫는 차례가 어긋나거나 짝 없는 닫는 태그는 견줄 수 없다', () => {
    expect(choiceKey('<span><code>가</span>나</code>')).toBeNull();
    expect(choiceKey('가</u>나')).toBeNull();
    expect(choiceKey('<span><code>가</code></span>나')).toBe('{code:1}가{}나');
  });

  it('띄어쓰기뿐인 네모는 견줄 수 없다', () => {
    expect(choiceKey('가<code> </code>')).toBeNull();
    // 끝까지 열린 태그도 견줄 수 없다(코덱스 r54)
    expect([choiceKey('가<code> '), choiceKey('가<u>나')]).toEqual([null, null]);
    expect(hasDuplicateChoices(['가<code> </code>', '가', '다', '라', '마'])).toBe(true);
  });
});

describe('choiceKey — 배경색(코덱스 r55)', () => {
  it('배경색만 다른 선지는 다른 선지다', () => {
    expect(choiceKey('<span style="background-color: #ff0">가</span>')).toBe('{bg}가');
    expect(choiceKey('<u style="background-color: rgb(255, 200, 0)">가</u>')).toBe('{u,bg}가');
    expect(hasDuplicateChoices(['가', '<span style="background-color: #ff0">가</span>', '다', '라', '마'])).toBe(false);
  });

  it('색만 다르면 같은 글이고, 흰색·모르는 꼴·줄바꿈을 넘는 배경은 견줄 수 없다', () => {
    expect(choiceKey('<span style="background-color: #ff0">가</span>'))
      .toBe(choiceKey('<span style="background-color: #0f0">가</span>'));
    expect(choiceKey('<span style="background-color: #fff">가</span>')).toBeNull();
    expect(choiceKey('<span style="background-color: rgb(255, 255, 255)">가</span>')).toBeNull();
    // 글자(#111)를 가리는 어두운 배경은 받지 않는다 — 정수 밝기 128 경계(코덱스 r62)
    expect(choiceKey('<span style="background-color: #111">가</span>')).toBeNull();
    expect(choiceKey('<span style="background-color: rgb(127, 127, 127)">가</span>')).toBeNull();
    expect(choiceKey('<span style="background-color: #808080">가</span>')).toBe('{bg}가');
    expect(choiceKey('<span style="background-color: #FFF">가</span>')).toBeNull();
    expect(choiceKey('<span style="background: red">가</span>')).toBeNull();
    expect(choiceKey('<span style="background-color: yellow">가</span>')).toBeNull();
    expect(choiceKey('<span style="background-color: #ff0">가<br>나</span>')).toBeNull();
    expect(choiceKey('<span style="text-align: left">가</span>')).toBe('{}가');
  });

  it('style 속성이 둘이면 견줄 수 없다 — 브라우저는 첫 것만 남긴다(코덱스 r57)', () => {
    expect(choiceKey('<span style style="background-color: #ff0">가</span>')).toBeNull();
    expect(choiceKey("<span style='color:red' style=\"background-color: #ff0\">가</span>")).toBeNull();
    expect(choiceKey('<span data-style="x" style="background-color: #ff0">가</span>')).toBe('{bg}가');
  });

  it('선언 값 안 줄바꿈은 첫 : 로 나눠 SQL 과 같이 읽는다(코덱스 r58)', () => {
    expect(choiceKey('<span style="background-color: rgb(255,\n200, 0)">가</span>')).toBe('{bg}가');
    expect(choiceKey('<span style="background-color\n:\n#ff0\n">가</span>')).toBe('{bg}가');
    expect(choiceKey('<span style="background-color: #ff0\u00a0">가</span>')).toBeNull();
    expect(choiceKey('<span style="background -color: #ff0">가</span>')).toBeNull();
  });

  it('정화기가 버리는 대문자 RGB 배경은 견줄 수 없다(코덱스 r56)', () => {
    expect(choiceKey('<span style="background-color: RGB(255, 200, 0)">가</span>')).toBeNull();
    expect(choiceKey('<span style="background-color: Rgb(255, 200, 0)">가</span>')).toBeNull();
    expect(choiceKey('<span style="BACKGROUND-COLOR: rgb(255, 200, 0)">가</span>')).toBe('{bg}가');
  });
});
