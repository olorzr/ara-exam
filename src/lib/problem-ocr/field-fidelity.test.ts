import { describe, expect, it } from 'vitest';
import { allowedNormalization, canonicalFigureIndices, fidelityText, fieldChanged, figurePairingBroken, figurePlaceholders } from './field-fidelity';

describe('field-fidelity — 코덱스 22R', () => {
  it('견줄 글은 띄어쓰기를 한 칸으로 남기고 글자 참조를 풀며 구조 글자를 남긴다 — 그림 자리표시자는 뺀다', () => {
    expect(fidelityText('<p>가 &amp; 나</p><figure data-figure="1"></figure>', 'stem')).toBe('\u0007가 & 나');
    expect(fidelityText('<p>가</p>', 'choice')).toBe('가');
    expect(fidelityText('a < b<br>c', 'stem')).toBe('a < b\u0006c');
  });

  it('배점 표기는 물음이 끝난 뒤나 줄머리에서만 지워도 된다', () => {
    expect(allowedNormalization('<p>알맞은 것은? [3점]</p>', 'stem')).toBe('<p>알맞은 것은?</p>');
    expect(allowedNormalization('<p>철수의 점수는 [3점]<br>몇 점인가?</p>', 'stem')).toContain('[3점]');
    expect(allowedNormalization('<p>[3점]</p>', 'passage')).toContain('[3점]');
  });

  it('허용한 다듬기 밖에서 달라지면 바뀐 것이다 — 꾸밈 태그 바꾸기·주석은 아니다', () => {
    expect(fieldChanged('<p><b>굵게</b> 말<!-- 메모 --></p>', '<p><strong>굵게</strong> 말</p>', 'stem')).toBe(false);
    expect(fieldChanged('<p>식 <math><mi>x</mi></math> 보기</p>', '<p>식 보기</p>', 'stem')).toBe(true);
    expect(fieldChanged('<p>철수의 점수는 [3점]<br>몇 점?</p>', '<p>철수의 점수는<br>몇 점?</p>', 'stem')).toBe(true);
    expect(fieldChanged('<p>가</p>', '가', 'choice')).toBe(false);
  });

  it('그림 자리표시자 짝 — 같은 번호 두 자리·없는 그림이면 깨졌다', () => {
    expect(figurePairingBroken('<figure data-figure="1"></figure><figure data-figure="1"></figure>', 1)).toBe(true);
    expect(figurePairingBroken('<figure data-figure="2"></figure>', 1)).toBe(true);
    expect(figurePairingBroken('<figure data-figure="1"></figure><figure data-figure="2"></figure>', 2)).toBe(false);
  });

  it('상자 말머리는 구조로 견준다 — 받는 말머리 다듬기·발문의 맨 상자 〈보기〉는 허용, 못 받는 말머리가 바뀌면 바뀜(코덱스 23R)', () => {
    expect(fieldChanged('<blockquote data-box="〈보기〉"><p>가</p></blockquote>', '<blockquote data-box="보기"><p>가</p></blockquote>', 'stem')).toBe(false);
    expect(fieldChanged('<blockquote><p>가</p></blockquote>', '<blockquote data-box="보기"><p>가</p></blockquote>', 'stem')).toBe(false);
    expect(fieldChanged('<blockquote data-box="활동지"><p>가</p></blockquote>', '<blockquote data-box="보기"><p>가</p></blockquote>', 'stem')).toBe(true);
    expect(fieldChanged('<blockquote data-box="활동지"><p>가</p></blockquote>', '<blockquote><p>가</p></blockquote>', 'passage')).toBe(true);
  });

  it('배점 표기는 줄 끝에서만 지워도 된다(코덱스 23R)', () => {
    expect(allowedNormalization('<p>[3점]<strong>을 받은 학생</strong>은?</p>', 'stem')).toContain('[3점]');
    expect(allowedNormalization('<p>[3점]</p><p>알맞은 것은?</p>', 'stem')).not.toContain('[3점]');
  });

  it('배점 표기는 물음표 바로 뒤 줄 끝이거나 혼자 있는 줄만 지운다 — 괄호·마침표 뒤는 남긴다(코덱스 24R)', () => {
    expect(allowedNormalization('<p>철수의 점수 (가) [3점]</p>', 'stem')).toContain('[3점]');
    expect(allowedNormalization('<p>다음을 읽으시오. [3점]</p>', 'stem')).toContain('[3점]');
    expect(allowedNormalization('<p>알맞은 것은？ [3점]</p>', 'stem')).not.toContain('[3점]');
    expect(allowedNormalization('<p>알맞은 것은?<br><strong>[3점]</strong></p>', 'stem')).not.toContain('[3점]');
    expect(allowedNormalization('[3점]', 'stem')).not.toContain('[3점]');
  });

  it('그림 번호는 글자 참조를 풀어 읽는다(코덱스 23R)', () => {
    expect(figurePlaceholders('<figure data-figure="&#49;"></figure><figure data-figure=x></figure>').map((f) => f.n)).toEqual([1, null]);
    expect(figurePairingBroken('<figure data-figure="&#49;"></figure><figure data-figure="1"></figure>', 1)).toBe(true);
    expect(figurePairingBroken('<figure></figure>', 1)).toBe(true);
  });
});

describe('field-fidelity — 그림 번호 정수 표기(코덱스 28R)', () => {
  it('숫자 번호는 제자리에서 정수로 — 글자 참조·앞 0·띄어쓰기, 다른 속성·숫자 아닌 값은 그대로', () => {
    expect(canonicalFigureIndices('<td><figure data-figure="01"></figure></td>')).toBe('<td><figure data-figure="1"></figure></td>');
    expect(canonicalFigureIndices("<figure class=a data-figure='&#48;2' id=b>")).toBe('<figure class=a data-figure="2" id=b>');
    expect(canonicalFigureIndices('<figure data-figure=" 3 ">')).toBe('<figure data-figure="3">');
    expect(canonicalFigureIndices('<figure data-figure="1"></figure>')).toBe('<figure data-figure="1"></figure>');
    expect(canonicalFigureIndices('<figure data-figure="x">')).toBe('<figure data-figure="x">');
  });

  it('정화기가 남기지 못하는 번호(10 이상)·못 읽는 번호는 짝이 깨진 것', () => {
    expect(figurePairingBroken('<figure data-figure="10"></figure>', 10)).toBe(true);
    expect(figurePairingBroken('<figure data-figure="1.0"></figure>', 1)).toBe(true);
    expect(figurePairingBroken('<figure data-figure="01"></figure>', 1)).toBe(false);
  });
});

describe('field-fidelity — 낱말 경계(코덱스 29R)', () => {
  it('띄어쓰기 자리가 바뀌면 바뀐 글이다', () => {
    expect(fidelityText('<p>아버지가방에</p>', 'stem')).not.toBe(fidelityText('<p>아버지가 방에</p>', 'stem'));
    expect(fieldChanged('<p>아버지가방에</p>', '<p>아버지가 방에</p>', 'stem')).toBe(true);
  });

  it('보통 경우 — 띄어쓰기 수·블록 둘레 띄어쓰기·&nbsp; 는 같다', () => {
    expect(fidelityText('<p> 아버지가&nbsp; 방에 </p>\n<div>끝</div>', 'stem')).toBe('\u0007아버지가 방에끝');
    expect(fieldChanged('<p>아버지가  방에</p>', '<p>아버지가 방에</p>', 'stem')).toBe(false);
  });
});
