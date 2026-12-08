// Shared test data: the real game config and a few matches built from it.
import { readFileSync } from 'node:fs';

export const config = JSON.parse(readFileSync(new URL('../configs/v5rc-2026-override.json', import.meta.url), 'utf8'));

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

// A saved match: values are "section.field" keys.
export function sub({ team, match, position = 'red1', scout = 'Ana', scoutId = 'scout-a', values = {}, level = 'qual', eventId = 're-1' }) {
  const at = new Date(Date.UTC(2026, 11, 8, 9, 0, n)).toISOString();
  return {
    id: uuid(), configId: config.id, configVersion: config.version, workspaceId: 'ws-1', scoutId, eventId, event: 'Test event',
    values: { 'pre.scout': scout, 'pre.level': level, 'pre.match': match, 'pre.team': team, 'pre.position': position, ...values },
    summary: { scout, level, match, team, position },
    createdAt: at, updatedAt: at, submittedAt: at, deletedAt: null,
  };
}
