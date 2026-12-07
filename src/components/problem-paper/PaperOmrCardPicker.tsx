'use client';

import { Button } from '@/components/ui/button';
import { OptionSelect } from '@/components/ui/option-select';
import type { OmrCardChoice } from '@/hooks/useOmrCardChoice';
import {
  describeOmrAdvice, omrCardSheets, LEGACY_OMR_CODE, type OmrCardOption, type PaperOmrCard,
} from '@/lib/problem-paper/omr-card-advice';

interface PaperOmrCardPickerProps {
  choice: OmrCardChoice;
  /** 지금 문제지에 든 카드(없으면 옛 문제지 = 90A) */
  card: PaperOmrCard | undefined;
  /** 고치기 화면인가 */
  editing: boolean;
  /** 고치기 — 저장된 카드(없으면 기본 90A) */
  saved?: PaperOmrCard;
}

/** 목록에 보일 이름 — 몇 장 쓰는지와 기성 용지 표시를 덧붙인다 */
function optionLabel(option: OmrCardOption, lastObjectiveNo: number): string {
  const sheets = omrCardSheets(option.perSheet, lastObjectiveNo);
  const sheetText = sheets > 0 ? ` · ${sheets}장` : '';
  return `${option.name}${sheetText}${option.advisable ? '' : ' (기성 용지)'}`;
}

/**
 * 고른 값 — 카드가 있으면 그 카드, 목록에 없는 카드(관리자센터에서 지운 것)·카드 없음(옛 문제지 = 기본 90A)은 빈 값이고
 * 자리 표시 글이 그것을 보여 준다. ⚠️ 카드 없음을 목록의 90A 로 보이면 그 90A 를 골라도 바뀜이 안 나서 90A 를 직접
 * 고를 길이 없다(코덱스 13R — 고를 카드가 90A 뿐일 때 스냅샷·'카드 PDF' 가 영영 안 생긴다)
 */
function selectedValue(options: readonly OmrCardOption[], card: PaperOmrCard | undefined): string {
  return card && options.some((o) => o.id === card.id) ? card.id : '';
}

/** 빈 값일 때의 자리 표시 글 */
function placeholderOf(options: readonly OmrCardOption[], card: PaperOmrCard | undefined): string {
  if (card) return options.some((o) => o.id === card.id) ? '카드 고르기' : `${card.name} (관리자센터에 없음)`;
  return `기본 ${LEGACY_OMR_CODE} (고르지 않음)`;
}

/** '추천 따라가기' 단추 */
function FollowButton({ choice, label }: { choice: OmrCardChoice; label: string }) {
  return (
    <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={choice.followAdvice}>
      {label}
    </Button>
  );
}

/**
 * 같은 양식인데 관리자센터에서 칸 수나 이름이 바뀌었으면 다시 고르게 한다 — 굳힌 칸 수로는 성적 등록이 거절되고(코덱스 3R),
 * 굳힌 이름이 양식 이름과 다르면 새로 굳히는 저장을 sql/122 트리거가 거절한다(코덱스 29R — 그 뒤 목록을 다시 읽어도 같은
 * id 를 다시 고르면 고르기 칸이 바뀜을 알리지 않아 옛 이름의 카드를 바꿀 길이 없었다). 그래서 단추로 연다.
 */
function DriftLine({ choice, card }: { choice: OmrCardChoice; card: PaperOmrCard | undefined }) {
  const live = card && choice.options.find((o) => o.id === card.id);
  if (!card || !live) return null;
  const capacity = live.perSheet !== card.perSheet;
  if (!capacity && live.name === card.name) return null;
  return (
    <p className="text-xs text-amber-700" role="status">
      {capacity
        ? <>이 카드의 칸 수가 바뀌었어요({card.perSheet}칸 → {live.perSheet}칸).</>
        : <>이 카드의 이름이 바뀌었어요(&lsquo;{card.name}&rsquo; → &lsquo;{live.name}&rsquo;).</>}{' '}
      <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => choice.pick(card.id)}>
        {capacity ? '바뀐 칸 수로 다시 고르기' : '바뀐 이름으로 다시 고르기'}
      </Button>
    </p>
  );
}

/** 근거·추천 한 줄 */
function AdviceLine({ choice, card, editing }: PaperOmrCardPickerProps) {
  const { advice, lastObjectiveNo, manual } = choice;
  // 만들기에서 직접 골랐으면 추천이 잠시 없어도(객관식을 다 뺐다) 되돌리는 단추를 남긴다(코덱스 3R)
  if (!advice && !editing && manual) {
    return <span>직접 고른 카드예요.{' '}<FollowButton choice={choice} label="추천 따라가기" /></span>;
  }
  if (!advice) {
    return lastObjectiveNo === 0
      ? <span>객관식을 담으면 문항 수에 맞는 카드를 골라 드려요.</span>
      : null;
  }
  const reason = describeOmrAdvice(advice, lastObjectiveNo);
  const differs = advice.card.id !== card?.id;
  // 만들기에서 직접 골랐으면 추천과 같아져도 '추천으로' 를 늘 남긴다 — 숨기면 직접 고른 상태가 남은 채 되돌릴 길이 없어
  // 뒤에 문항을 바꿔도 카드가 그대로 묶인다(코덱스 2R)
  if (!editing && manual) {
    const lead = differs ? `직접 고른 카드예요. 추천은 ‘${advice.card.name}’(${reason}).` : `직접 고른 카드예요 — 지금은 추천과 같아요(${reason}).`;
    return <span>{lead}{' '}<FollowButton choice={choice} label={differs ? '추천으로' : '추천 따라가기'} /></span>;
  }
  if (!differs) return <span>{reason}.</span>;
  if (editing) {
    return (
      <span>
        추천은 &lsquo;{advice.card.name}&rsquo; 이에요({reason}).{' '}
        <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => choice.pick(advice.card.id)}>
          이 카드로 바꾸기
        </Button>
      </span>
    );
  }
  return null;
}

/**
 * 고치기 — 카드를 바꿨으면 저장된 카드로 되돌리는 단추. 목록을 못 읽었거나 고를 카드가 없어도 낸다 — 고른 카드가 저장에서
 * 거절되면(그사이 관리자센터에서 지워짐) 이 단추가 아니면 다른 고친 것까지 저장할 길이 없다(코덱스 15R)
 */
function KeepSavedLine({ choice, saved }: { choice: OmrCardChoice; saved: PaperOmrCard | undefined }) {
  if (!choice.cardChanged) return null;
  return (
    <p className="text-xs text-gray-500">
      <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={choice.keepSaved}>
        저장된 카드로 되돌리기({saved?.name ?? `기본 ${LEGACY_OMR_CODE}`})
      </Button>
    </p>
  );
}

/** 고치기 — 바꾼 카드가 읽은 목록에 없다는 알림(코덱스 89R — 저장에서 거절된 카드를 관리자센터가 되살렸을 수 있다) */
function MissingCardLine({ choice, card }: { choice: OmrCardChoice; card: PaperOmrCard | undefined }) {
  if (!choice.cardChanged || !card || choice.options.some((o) => o.id === card.id)) return null;
  return <p className="text-xs text-amber-700">고른 카드({card.name})를 목록에서 찾지 못했어요. 목록을 다시 읽어 주세요.</p>;
}

/**
 * '목록 다시 읽기' — 목록이 있어도 늘 낸다. OMR 을 껐다 켜도 읽어 둔 목록을 다시 쓰므로, 화면을 연 사이 관리자센터가
 * 카드를 되살리거나 새로 만들면 이 단추가 아니면 쓰던 문제지를 두고 새로 고칠 수밖에 없다(코덱스 89·91R — 고친 카드가
 * 빠진 목록, 90A 만 남은 목록에서 차례로 걸렸다. 갈래마다 붙이지 않고 한 줄로 늘 둔다)
 */
function RetryLine({ choice }: { choice: OmrCardChoice }) {
  return (
    <p className="text-xs text-gray-500">
      <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={choice.retry}>
        목록 다시 읽기
      </Button>
    </p>
  );
}

/**
 * OMR 카드 고르기 줄 — OMR 채점을 켠 문제지에만 나온다.
 *
 * 만들기는 추천 카드가 저절로 골라지고, 직접 고르면 그 카드를 지킨다. 고치기는 저절로 바꾸지 않고 추천만 알린다.
 * 목록을 못 읽으면 고를 칸 대신 '90A 로 채점해요'(만들기) · '카드는 그대로예요'(고치기)를 알린다.
 * @param props - 고르기 상태 · 지금 카드 · 고치기 여부
 */
export default function PaperOmrCardPicker({ choice, card, editing, saved }: PaperOmrCardPickerProps) {
  if (choice.loading) {
    // 다시 읽는 중에도 되돌리기를 남긴다 — 거절 뒤 다시 읽기가 멈추면 이 단추가 아니면 거절된 카드만 다시 보낸다(코덱스 16R)
    return (
      <div className="space-y-1">
        <p className="text-xs text-gray-500" role="status">OMR 카드 목록을 읽는 중…</p>
        <KeepSavedLine choice={choice} saved={saved} />
      </div>
    );
  }
  if (choice.options.length === 0) {
    // 고친 카드는 '저장돼요' 라고 하지 않는다 — 거절된 카드를 다시 보내 같은 거절을 되풀이했다(코덱스 87R)
    const what = choice.failed ? 'OMR 카드 목록을 읽지 못했어요' : '고를 수 있는 OMR 카드가 없어요';
    // 목록이 비면 늘 다시 읽을 단추를 낸다(코덱스 88·90R — 만드는 중에 원장님이 카드를 되살려도 OMR 을 껐다 켜면
    // 비어 있던 목록이 그대로라, 쓰던 문제지를 버리고 새로 고치는 수밖에 없었다)
    const then = editing
      ? (choice.cardChanged ? `고른 카드(${card?.name ?? '90A'})를 확인하지 못했어요. 목록을 다시 읽거나 저장된 카드로 되돌려 주세요.` : `카드는 그대로예요(${card?.name ?? '90A'}).`)
      : '이대로 저장하면 90A 답안지로 채점해요.';
    return (
      <div className="space-y-1">
        <p className="text-xs text-amber-700" role="status">{what} — {then}</p>
        <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={choice.retry}>
          목록 다시 읽기
        </Button>
        <KeepSavedLine choice={choice} saved={saved} />
      </div>
    );
  }
  const options = choice.options.map((o) => ({ value: o.id, label: optionLabel(o, choice.lastObjectiveNo) }));
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="paper-omr-card" className="text-gray-500">OMR 카드</label>
        <OptionSelect
          id="paper-omr-card"
          value={selectedValue(choice.options, card)}
          options={options}
          onChange={choice.pick}
          placeholder={placeholderOf(choice.options, card)}
          className="h-8 min-w-48 text-sm"
        />
      </div>
      <p className="text-xs text-gray-500" role="status">
        <AdviceLine choice={choice} card={card} editing={editing} />
      </p>
      <DriftLine choice={choice} card={card} />
      {editing && <MissingCardLine choice={choice} card={card} />}
      <KeepSavedLine choice={choice} saved={saved} />
      {editing && <p className="text-xs text-gray-400">카드를 바꾸면 이미 뽑아 둔 카드는 쓸 수 없어요.</p>}
      {!choice.options.some((o) => o.advisable) && (
        <p className="text-xs text-gray-400">학원 카드가 아직 없어 기성 용지({LEGACY_OMR_CODE})만 고를 수 있어요.</p>
      )}
      <RetryLine choice={choice} />
    </div>
  );
}
