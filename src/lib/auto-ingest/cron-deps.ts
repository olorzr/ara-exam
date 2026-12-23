/**
 * 크론의 실제 의존 — service_role 클라이언트(supabaseAdmin)와 환경 변수로 만든다. 서버 전용.
 */
import type { ExamSchemaClient } from '@/lib/supabase';
import { supabaseBankStore } from './bank-assets';
import { notifyDraftReady, type CronDeps } from './cron';
import { supabasePhotoStore } from './photos';
import { loadBankTextbooks } from './source-id';

/** 알림에 쓰는 환경 값 */
export interface NotifyEnv { baseUrl: string | null; secret: string | null }

/**
 * 알림 환경 값 — 주소는 ARA_SYSTEM_URL, 없으면 성적 연동과 같은 ARA_SYSTEM_INTAKE_URL. 비밀은 ARA_SYSTEM_INTAKE_SECRET.
 * @param env - 환경(기본 process.env)
 * @returns 주소·비밀(없으면 null)
 */
export function notifyEnv(env: Record<string, string | undefined> = process.env): NotifyEnv {
  return {
    baseUrl: env.ARA_SYSTEM_URL || env.ARA_SYSTEM_INTAKE_URL || null,
    secret: env.ARA_SYSTEM_INTAKE_SECRET || null,
  };
}

/**
 * 크론 의존을 만든다.
 * @param admin - service_role 클라이언트(exam 스키마)
 * @param env - 알림 환경 값
 * @returns 의존(알림 설정이 없으면 notify 가 null — 크론이 알릴 작업을 집지 않아 시도 수가 그대로 남는다)
 */
export function buildCronDeps(admin: ExamSchemaClient, env: NotifyEnv = notifyEnv()): CronDeps {
  const { baseUrl, secret } = env;
  return {
    client: admin,
    pipeline: { client: admin, store: supabasePhotoStore(admin), textbooks: (id) => loadBankTextbooks(admin, id) },
    assets: { photos: supabasePhotoStore(admin), bank: supabaseBankStore(admin) },
    notify: baseUrl && secret ? (jobId) => notifyDraftReady(jobId, baseUrl, secret) : null,
  };
}
