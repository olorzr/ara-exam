import { supabaseAdmin } from '@/lib/supabase-admin';
import { omrTemplateCapacity, type OmrTemplateRow, type PaperOmrCard } from '@/lib/problem-paper/omr-card-advice';

/**
 * 성적 등록 직전에 문제지에 굳힌 카드가 지금 양식과 맞는지 본다(서버 전용, 읽기만 — 이 앱은 public 스키마에 쓰지 않는다).
 *
 * 관리자센터에서 같은 양식 id 의 좌표를 다시 보정해 칸 수가 바뀌면(60 → 61), 문제지는 굳힌 칸 수로 '61번부터 둘째
 * 장' 을 안내하는데 스캐너는 새 칸 수로 읽어 번호가 밀린다. id 가 같아 성적 시스템도 '같은 카드' 로 본다(코덱스 3R).
 */

const TEMPLATE_COLUMNS = 'id, code, name, sort_order, layout, layout_version, generated_spec, file_url';

/**
 * 대조 결과 — `changed` 면 굳힌 칸 수와 지금 양식의 칸 수가 다르고(바뀐 칸 수로 다시 고르면 된다), `unusable` 이면
 * 같은 id 의 양식이 스캔에 못 쓰게 됐다(다른 카드를 골라야 한다).
 */
export type OmrCardCheck = { status: 'ok' } | { status: 'changed'; current: number } | { status: 'unusable' };

const OK: OmrCardCheck = { status: 'ok' };

/**
 * 굳힌 카드와 지금 양식을 견준다. 양식을 못 읽거나 없으면 막지 않는다 — 없는 양식은 성적 시스템이
 * `omr_template_missing`('카드가 없어졌어요')으로 거절한다. 양식이 스캔에 못 쓰게 됐으면 `unusable` 이다 — 성적
 * 시스템은 채점 전이면 같은 id 도 다시 검사해 422 로 거절하지만(mig639), 보내기 전에 멈춰야 '반영 대기' 표시를 지키고
 * 성공처럼 보이지 않는다(코덱스 5R). 칸 수만 다르면 '바뀐 칸 수로 다시 고르기' 를 안내한다(코덱스 3·4R).
 * 칸 수 상한(200)을 넘게 다시 보정된 양식도 목록에서 빠지므로 `unusable` 로 본다.
 * @param card - `settings.omrCard`
 */
export async function checkOmrCardCapacity(card: PaperOmrCard): Promise<OmrCardCheck> {
  try {
    const { data, error } = await supabaseAdmin.schema('public').from('omr_templates')
      .select(TEMPLATE_COLUMNS).eq('id', card.id).maybeSingle();
    if (error || !data) return OK;
    const current = omrTemplateCapacity(data as OmrTemplateRow);
    if (current === null) return { status: 'unusable' };
    return current === card.perSheet ? OK : { status: 'changed', current };
  } catch {
    return OK;
  }
}
