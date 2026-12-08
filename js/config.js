// Game configs: loading them and checking they're valid.
//
// A config is a JSON file in configs/ that lists the match periods
// (sections) and the fields scouts fill in. Every match screen is built from
// it, so a new VEX season is a new JSON file, not new code.

export const FIELD_TYPES = ['text', 'number', 'team', 'choice', 'toggle', 'counter', 'rating', 'notes', 'position', 'quadrant'];

// Where a robot starts: one of the four triangles the white tape makes on
// the field (two lines, corner to corner, crossing in the middle), as seen
// on the field picture.
export const QUADRANTS = [
  { value: 'top', label: 'Top' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'bottom', label: 'Bottom' },
];

// Roles tell the app which fields carry special meaning, so the app never
// depends on one game's field names.
//   redScore / blueScore: final scores read off the field screen (used for
//   "Won 45–30" and Data checks before official scores download).
export const ROLES = ['scoutName', 'matchLevel', 'matchNumber', 'teamNumber', 'alliancePosition', 'noShow', 'redScore', 'blueScore'];
const REQUIRED_ROLES = ['scoutName', 'matchLevel', 'matchNumber', 'teamNumber', 'alliancePosition'];
export const LEVELS = ['qual', 'elim'];

// A list of problems; empty means valid.
export function validateConfig(config) {
  const errors = [];
  const fail = (msg) => errors.push(msg);
  if (!config || typeof config !== 'object') return ['Config is not an object'];
  if (!config.id) fail('Missing "id"');
  if (!Number.isInteger(config.version)) fail('"version" must be a whole number');
  if (!Array.isArray(config.alliance?.colors) || config.alliance.colors.length < 1) fail('"alliance.colors" must list the alliance colours');
  if (!Number.isInteger(config.alliance?.robotsPerAlliance) || config.alliance.robotsPerAlliance < 1) fail('"alliance.robotsPerAlliance" must be a whole number');
  if (!Array.isArray(config.sections) || !config.sections.length) {
    fail('"sections" must be a non-empty list');
    return errors;
  }
  const sectionIds = new Set();
  const rolesSeen = new Set();
  for (const section of config.sections) {
    if (!section.id) fail('A section is missing "id"');
    if (sectionIds.has(section.id)) fail(`Section "${section.id}" appears twice`);
    sectionIds.add(section.id);
    if (!section.label) fail(`Section "${section.id}" is missing "label"`);
    if (!Array.isArray(section.fields)) { fail(`Section "${section.id}" needs a "fields" list`); continue; }
    const fieldIds = new Set();
    for (const field of section.fields) {
      const where = `${section.id}.${field.id}`;
      if (!field.id) fail(`A field in "${section.id}" is missing "id"`);
      if (fieldIds.has(field.id)) fail(`Field "${where}" appears twice`);
      fieldIds.add(field.id);
      if (!FIELD_TYPES.includes(field.type)) fail(`Field "${where}" has unknown type "${field.type}"`);
      if (!field.label) fail(`Field "${where}" is missing "label"`);
      if (field.width !== undefined && !['half', 'full'].includes(field.width)) fail(`Field "${where}" has "width" "${field.width}" (use "half" or "full")`);
      if (field.points !== undefined && typeof field.points !== 'number') fail(`Field "${where}" has non-number "points"`);
      if (field.type === 'choice' && (!Array.isArray(field.options) || field.options.length < 2)) fail(`Choice "${where}" needs at least two options`);
      if (field.type === 'rating' && !(field.min < field.max)) fail(`Rating "${where}" needs "min" smaller than "max"`);
      if (field.type === 'rating' && field.labels && field.labels.length !== field.max - field.min + 1) fail(`Rating "${where}" needs one label per step`);
      if (field.hidden && field.required && !field.role) fail(`Field "${where}" is hidden and required but has no role to fill it in`);
      if (field.group !== undefined && (typeof field.group !== 'string' || !field.group)) fail(`Field "${where}" has an empty "group"`);
      if (field.color !== undefined && !['alliance', 'yellow'].includes(field.color)) fail(`Field "${where}" has "color" "${field.color}" (use "alliance" or "yellow")`);
      if (field.role) {
        if (!ROLES.includes(field.role)) fail(`Field "${where}" has unknown role "${field.role}"`);
        if (rolesSeen.has(field.role)) fail(`Role "${field.role}" is used twice`);
        rolesSeen.add(field.role);
      }
    }
  }
  for (const section of config.sections) {
    if (section.showWith === undefined) continue;
    const host = config.sections.find((x) => x.id === section.showWith);
    if (!host) fail(`Section "${section.id}" has "showWith" "${section.showWith}", which isn't a section`);
    else if (host.showWith) fail(`Section "${section.id}" can't show with "${host.id}", which is itself shown with another`);
  }
  // Extra Teams-table columns: a number per match, summed from some fields.
  const keys = new Set(config.sections.flatMap((s) => (s.fields ?? []).map((f) => `${s.id}.${f.id}`)));
  const columnKeys = new Set(['team', 'rank', 'scouted', 'avg', ...sectionIds]);
  for (const col of config.teamColumns ?? []) {
    if (!col.key || columnKeys.has(col.key)) fail(`Team column "${col.key ?? ''}" needs its own "key"`);
    columnKeys.add(col.key);
    if (!col.label) fail(`Team column "${col.key}" is missing "label"`);
    if (!Array.isArray(col.fields) || !col.fields.length) fail(`Team column "${col.key}" needs a "fields" list`);
    for (const k of col.fields ?? []) if (!keys.has(k)) fail(`Team column "${col.key}" uses "${k}", which isn't a field`);
  }
  for (const role of REQUIRED_ROLES) if (!rolesSeen.has(role)) fail(`No field has role "${role}"`);
  const level = findRole(config, 'matchLevel')?.field;
  if (level?.options) {
    const values = level.options.map((o) => o.value).sort().join();
    if (values !== [...LEVELS].sort().join()) fail(`Match type options must be ${LEVELS.map((l) => `"${l}"`).join(' and ')}`);
  }
  const position = findRole(config, 'alliancePosition')?.field;
  if (position && position.type !== 'position') fail('The alliancePosition field must have type "position"');
  const team = findRole(config, 'teamNumber')?.field;
  if (team && team.type !== 'team') fail('The teamNumber field must have type "team"');
  return errors;
}

// The field with a role: { section, field, key } or undefined.
export function findRole(config, role) {
  for (const section of config.sections ?? []) {
    for (const field of section.fields ?? []) {
      if (field.role === role) return { section, field, key: `${section.id}.${field.id}` };
    }
  }
  return undefined;
}

// ---------- browser only: fetch configs (through the service worker, so offline too) ----------
let listCache = null;
const configCache = new Map();

export async function listConfigs() {
  listCache ??= fetch('configs/index.json').then((r) => r.json()).catch((err) => { listCache = null; throw err; });
  return listCache;
}

export async function loadConfig(id) {
  const list = await listConfigs();
  const listed = list.find((c) => c.id === id) ?? list[0];
  if (!configCache.has(listed.id)) {
    configCache.set(listed.id, fetch(listed.file).then((r) => r.json()).then((config) => {
      const errors = validateConfig(config);
      if (errors.length) throw new Error(`Game config "${listed.id}" is invalid:\n${errors.join('\n')}`);
      return config;
    }).catch((err) => { configCache.delete(listed.id); throw err; }));
  }
  return configCache.get(listed.id);
}

// Every config this phone has, by id (QR/file imports check versions).
export async function allConfigs() {
  const list = await listConfigs();
  return Object.fromEntries(await Promise.all(list.map(async (c) => [c.id, await loadConfig(c.id)])));
}
