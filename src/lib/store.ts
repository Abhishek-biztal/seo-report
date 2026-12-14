import 'server-only';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Client, MonthlyReport } from './types';

/**
 * Where reports live. Phase 1 (demo) reads data/demo/*.json, written by `npm run import:samples`.
 * Phase 2 swaps this for Supabase (clients + reports tables) behind the same two functions.
 */
export interface ClientWithMonths {
  client: Client;
  /** oldest first */
  months: MonthlyReport[];
}

const DEMO_DIR = join(process.cwd(), 'data', 'demo');

function loadDemo(): ClientWithMonths[] {
  return readdirSync(DEMO_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const raw = JSON.parse(readFileSync(join(DEMO_DIR, f), 'utf8')) as { client: Client; months: Record<string, MonthlyReport> };
      return { client: raw.client, months: Object.values(raw.months).sort((a, b) => a.info.reportMonth.localeCompare(b.info.reportMonth)) };
    });
}

export async function getByShareToken(token: string): Promise<ClientWithMonths | null> {
  return loadDemo().find((c) => c.client.shareToken === token) ?? null;
}

export async function listClients(): Promise<Client[]> {
  return loadDemo().map((c) => c.client);
}
