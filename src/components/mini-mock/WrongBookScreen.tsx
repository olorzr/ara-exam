'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { PaperPrintLayoutNotice } from '@/components/problem-paper/PaperPrintLayoutToggle';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { OptionSelect } from '@/components/ui/option-select';
import { miniMockPaperHref, MINI_MOCK_GRADES } from '@/lib/mini-mock/editions';
import {
  batchesOf, WRONG_BOOK_ROUNDS, wrongBookLabel, wrongBookVolume, type WrongBook, type WrongBookVolume,
} from '@/lib/mini-mock/wrong-book';
import type { BookletDuplex } from '@/lib/print/booklet';
import { readBookletDuplex, writeBookletDuplex } from '@/lib/problem-paper/print-layout-pref';
import WrongBookKeySheet from './WrongBookKeySheet';
import WrongBookPrint, { type PrintReadyHandler } from './WrongBookPrint';
import WrongBookTable from './WrongBookTable';

const ALL = '전체';
type View = 'books' | 'key';

interface WrongBookScreenProps {
  book: WrongBook;
  onPick: (year: number, from: number) => void;
  onReload: () => void;
}

/**
 * 오답 모음집 화면 본체 — 묶음·학년·반을 고르고, 학생 책(중철)과 선생님용 정답표를 인쇄한다.
 * 부르는 쪽이 묶음을 다시 읽을 때마다 새로 마운트한다(고른 학생·인쇄 준비가 옛 묶음 것으로 남지 않게).
 * @param props - 읽은 묶음과 고르기
 * @returns 화면
 */
export default function WrongBookScreen({ book, onPick, onReload }: WrongBookScreenProps) {
  const [grade, setGrade] = useState<string>(ALL);
  const [className, setClassName] = useState<string>(ALL);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set());
  /** 인쇄 미리보기 — 고르기 전에는 그리지 않는다(권마다 쪽을 재서 무겁다) */
  const [view, setView] = useState<View | null>(null);
  const [batch, setBatch] = useState(0);
  const [withCover, setWithCover] = useState(true);
  const [duplex, setDuplex] = useState<BookletDuplex>(readBookletDuplex);
  const [printReady, setPrintReady] = useState(false);
  const readyNowRef = useRef<() => boolean>(() => false);
  const handleReady = useCallback<PrintReadyHandler>((ready, readyNow) => {
    readyNowRef.current = readyNow;
    setPrintReady(ready);
  }, []);

  const inGrade = useMemo(() => book.students.filter((s) => grade === ALL || s.grade === grade), [book.students, grade]);
  const classes = useMemo(() => [...new Set(inGrade.flatMap((s) => s.classNames))].sort((a, b) => a.localeCompare(b, 'ko')), [inGrade]);
  const students = useMemo(
    () => inGrade.filter((s) => className === ALL || s.classNames.includes(className)), [inGrade, className],
  );
  const volumes = useMemo(
    () => students.filter((s) => !excluded.has(s.id)).map((s) => wrongBookVolume(book, s))
      .filter((v): v is WrongBookVolume => v !== null),
    [book, students, excluded],
  );
  const batches = useMemo(() => batchesOf(volumes), [volumes]);
  const batchIndex = Math.min(batch, Math.max(batches.length - 1, 0));
  const current = batches[batchIndex];
  // 해설 링크 — 지금 보이는 학생들이 실제로 본 판만(학년을 거르면 그 학생이 앞서 본 다른 판도 남는다)
  const seenEditions = useMemo(() => new Set(students.flatMap((s) => s.rounds.map((r) => `${r.round}|${r.grade}`))), [students]);
  const openRounds = useMemo(() => new Set(book.papers.map((p) => p.round)), [book.papers]);

  const toggle = useCallback((id: string, checked: boolean) => {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (checked) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  if (book.year === null || book.from === null) {
    return <Card><CardContent className="py-12 text-center text-sm text-gray-500">확정한 미니 모의고사가 아직 없어요.</CardContent></Card>;
  }
  const { year, from } = book;
  const label = wrongBookLabel(year, from);
  const noNumbers = students.filter((s) => s.rounds.some((r) => r.wrong === null)).length;
  const changeDuplex = (next: BookletDuplex) => { setDuplex(next); writeBookletDuplex(next); };
  const canPrint = volumes.length > 0 && view !== null && printReady;
  const print = () => { if (readyNowRef.current()) window.print(); };

  return (
    <div className="space-y-4">
      <div className="space-y-4" data-no-print>
        <div className="flex flex-wrap items-center gap-2">
          <OptionSelect
            ariaLabel="회차 묶음" className="w-44" value={`${year}-${from}`}
            options={book.blocks.map((b) => ({ value: `${b.year}-${b.from}`, label: wrongBookLabel(b.year, b.from) }))}
            onChange={(v) => { const [y, f] = v.split('-').map(Number); onPick(y, f); }}
          />
          <OptionSelect
            ariaLabel="학년" className="w-28" value={grade} options={[ALL, ...MINI_MOCK_GRADES]}
            onChange={(v) => { setGrade(v); setClassName(ALL); setBatch(0); }}
          />
          <OptionSelect
            ariaLabel="반" className="w-56" value={className} options={[ALL, ...classes]}
            onChange={(v) => { setClassName(v); setBatch(0); }}
          />
          <Button type="button" variant="outline" size="sm" onClick={onReload}>성적 다시 읽기</Button>
        </div>

        {openRounds.size < WRONG_BOOK_ROUNDS && (
          <p className="text-sm text-gray-500">
            이 묶음은 아직 {openRounds.size}회차까지만 확정됐어요. 지금 뽑으면 그때까지 틀린 문항만 실려요.
          </p>
        )}
        {noNumbers > 0 && (
          <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            점수만 있고 틀린 번호가 없는 성적이 {noNumbers}명 있어요. 그 회차 문항은 책에 실리지 않아요.
          </p>
        )}

        {students.length === 0 ? (
          <Card><CardContent className="py-12 text-center text-sm text-gray-500">
            {label} 성적이 아직 없어요. 관리자센터 클리닉에서 틀린 번호를 넣으면 여기에 나와요.
          </CardContent></Card>
        ) : (
          <WrongBookTable items={book.items} students={students} from={from} openRounds={openRounds} excluded={excluded} onToggle={toggle} />
        )}

        {volumes.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-t border-gray-200 pt-4">
            <div role="group" aria-label="인쇄물 고르기" className="inline-flex gap-1">
              <Button type="button" size="sm" variant={view === 'books' ? 'default' : 'outline'} aria-pressed={view === 'books'} onClick={() => setView('books')}>
                학생용 책 {volumes.length}권
              </Button>
              <Button type="button" size="sm" variant={view === 'key' ? 'default' : 'outline'} aria-pressed={view === 'key'} onClick={() => setView('key')}>
                선생님용 정답표
              </Button>
            </div>
            {view === 'books' && batches.length > 1 && (
              <OptionSelect
                ariaLabel="인쇄할 권" className="w-36" value={String(batchIndex)} onChange={(v) => setBatch(Number(v))}
                options={batches.map((b, i) => {
                  const start = batches.slice(0, i).reduce((n, x) => n + x.length, 0);
                  return { value: String(i), label: `${start + 1}~${start + b.length}번째` };
                })}
              />
            )}
            {view === 'books' && (
              <Label className="flex items-center gap-2 text-sm">
                <Checkbox checked={withCover} onCheckedChange={(on) => setWithCover(on === true)} /> 표지 넣기
              </Label>
            )}
            {view !== null && (
              <Button type="button" size="sm" disabled={!canPrint} onClick={print}>
                {canPrint ? '인쇄' : '인쇄 준비 중…'}
              </Button>
            )}
          </div>
        )}
        {view === 'books' && volumes.length > 0 && (
          <>
            <PaperPrintLayoutNotice duplex={duplex} onDuplexChange={changeDuplex} />
            <p className="text-sm text-gray-500">
              학생 차례대로 한 권씩 이어서 나와요. 표지에 이름이 있는 장부터 다음 표지 앞까지가 한 권이에요.
            </p>
          </>
        )}
        {view === 'key' && (
          <p className="text-sm text-gray-500">
            해설은 회차 문제지의 [교사용]에 있어요 —{' '}
            {book.papers.filter((p) => seenEditions.has(`${p.round}|${p.grade}`)).map((p) => (
              <Link key={p.paperId} href={miniMockPaperHref(p.paperId)} className="mr-2 text-primary underline underline-offset-2">
                {p.round}회 {p.grade}
              </Link>
            ))}
          </p>
        )}
      </div>

      {view === 'books' && current && (
        <WrongBookPrint volumes={current} duplex={duplex} withCover={withCover} onReadyChange={handleReady} />
      )}
      {view === 'key' && volumes.length > 0 && <WrongBookKeySheet volumes={volumes} label={label} onReadyChange={handleReady} />}
    </div>
  );
}
