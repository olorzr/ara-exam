import { describe, expect, it } from 'vitest';
import { discardedFields } from './discarded-fields';

describe('discardedFields — 코덱스 25R', () => {
  it('이름표 칸에 문장이 들었으면 따로 표시한다', () => {
    expect(discardedFields({ label: '단, 갑은 제외한다.' }, 'problem')).toEqual(['label', 'label_text']);
    expect(discardedFields({ label: '갑만 포함' }, 'problem')).toEqual(['label', 'label_text']);
    for (const label of ['서·논술형 2', '선택형 5번', '서답형1', '[서술형 2]', '3.', '논술형 1번']) expect(discardedFields({ label }, 'problem')).toEqual(['label']);
  });

  it('문항이 버리는 칸(지문 본문·머리글·이어짐)에 값이 있으면 그 이름', () => {
    expect(discardedFields({ html: '<p>단, 갑은 제외한다.</p>', label: '[1~3]', continued: true, continues: true }, 'problem'))
      .toEqual(['html', 'label', 'continued', 'continues']);
    expect(discardedFields({ html: '<figure data-figure="1"></figure>' }, 'problem')).toEqual(['html']);
  });

  it('지문이 버리는 칸(발문·선지·번호·참조·서술형 구역·문법 분류)에 값이 있으면 그 이름', () => {
    expect(discardedFields({
      stem_html: '<p>본문</p>', choices: ['', '가'], number: 3, passage_ref: 'P1', essay_section: true, grammar_paths: [['단어']],
    }, 'passage')).toEqual(['stem_html', 'choices', 'number', 'passage_ref', 'essay_section', 'grammar_paths']);
  });

  it('빈 값·빈 문단·띄어쓰기만은 버릴 것이 없다', () => {
    expect(discardedFields({ html: '<p> &nbsp;</p>', label: ' ', continued: false, continues: false }, 'problem')).toEqual([]);
    expect(discardedFields({ stem_html: '', choices: [''], number: null, passage_ref: null, essay_section: false, grammar_paths: [] }, 'passage'))
      .toEqual([]);
  });
});
