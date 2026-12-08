// Getting data out: a spreadsheet (CSV) of every match, and saving or
// sharing files. Sharing a file uses the phone's share sheet, so AirDrop and
// Quick Share work with no signal.

import { fieldKey } from './scoring.js';
import { matchCode, positionLabel } from './submissions.js';
import { QUADRANTS } from './config.js';

// Matches → CSV text, one row per match, one column per field (the config's
// order), plus the derived columns a spreadsheet wants. Pure (tested).
export function toCsv(config, subs) {
  const fields = config.sections.flatMap((s) => s.fields.map((f) => ({ key: fieldKey(s.id, f.id), label: `${s.label}: ${f.label}`, f })));
  const head = ['Match', 'Team', 'Position', 'Scout', 'Event', 'Estimated points', 'No-show', 'Saved at', ...fields.map((x) => x.label)];
  const lines = [head];
  for (const s of subs) {
    lines.push([
      matchCode(s.summary), s.summary?.team ?? '', positionLabel(s.summary?.position), s.summary?.scout ?? '', s.event ?? '',
      s.estimatedPoints ?? 0, s.summary?.noShow ? 'yes' : '', s.submittedAt ?? '',
      ...fields.map(({ key, f }) => {
        const v = s.values?.[key];
        if (v === undefined || v === null) return '';
        if (f.type === 'toggle') return v ? 'yes' : '';
        if (f.type === 'choice') return f.options.find((o) => o.value === v)?.label ?? v;
        if (f.type === 'rating' && f.labels) return f.labels[v - f.min] ?? v;
        if (f.type === 'quadrant') return QUADRANTS.find((q) => q.value === v)?.label ?? v;
        return v;
      }),
    ]);
  }
  return lines.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

function csvCell(v) {
  let s = String(v ?? '');
  // A cell starting with = + - @ would run as a formula in a spreadsheet.
  if (/^[=+\-@]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Share a file with the phone's share sheet, or download it where sharing
// files isn't possible (most computers). → 'shared' | 'saved' | 'cancelled'
export async function shareOrSave(name, text, type = 'application/json') {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
      // Some phones refuse JSON files: fall back to saving.
    }
  }
  saveFile(name, text, type);
  return 'saved';
}

export function saveFile(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Ask for a file to import. Resolves to a File, or null if none was picked.
export function pickFile(accept = '.json,application/json') {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}
