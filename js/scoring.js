// Estimated points for one robot in one match. Pure: reads only the config
// and the values, so it's easy to test and works for any game config.

// Values are stored under "section.field" (e.g. "auto.allianceHalves"), so
// the Auto and Driver counters with the same id never overwrite each other.
export const fieldKey = (sectionId, fieldId) => `${sectionId}.${fieldId}`;

export function estimatePoints(config, values = {}) {
  let total = 0;
  for (const section of config.sections) {
    for (const field of section.fields) {
      const value = values[fieldKey(section.id, field.id)];
      // A robot that never showed up scored nothing, whatever else was tapped.
      if (field.role === 'noShow' && value === true) return 0;
      total += pointsForField(field, value);
    }
  }
  return total;
}

// Per section, e.g. { pre: 0, auto: 25, driver: 40, end: 8, post: 0 }.
export function pointsBySection(config, values = {}) {
  const total = estimatePoints(config, values);
  const result = {};
  for (const section of config.sections) {
    result[section.id] = total === 0 ? 0 : section.fields.reduce(
      (sum, field) => sum + pointsForField(field, values[fieldKey(section.id, field.id)]), 0);
  }
  return result;
}

export function pointsForField(field, value) {
  switch (field.type) {
    case 'toggle':
      return value === true ? field.points ?? 0 : 0; // points when Yes
    case 'counter': // points each; a config "max" caps it
    case 'number': // a typed count ("Yellow pins: 2"); scores only with "points"
      return field.points ? Math.min(field.max ?? Infinity, Math.max(0, Number(value) || 0)) * field.points : 0;
    case 'choice': {
      const option = field.options.find((o) => o.value === value);
      return option?.points ?? 0;
    }
    default:
      return 0; // text, team, rating, notes never score
  }
}
