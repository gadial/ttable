'use strict';

function sectionFamily(code) {
  const value = String(code).trim();
  // Numeric sections use the last digit for the subgroup (10, 11, 12).
  if (/^\d{2,}$/.test(value)) return value.slice(0, -1);
  const match = value.match(/^[\p{L}]+(\d{2})/u);
  return match ? match[1] : '';
}

function groupOptions(groups, internal, meetings, overlaps) {
  let choices = [{family: '', slots: []}];
  for (const type of ['lecture', 'tutorial', 'laboratory']) {
    const alternatives = groups.filter(g => g.type === type);
    if (!alternatives.length) continue;
    const next = [];
    for (const group of alternatives) {
      const slots = meetings(group);
      if (!slots) continue;
      const family = internal ? '' : sectionFamily(group.code) || group.family;
      for (const choice of choices) {
        if (choice.family && family && family !== choice.family) continue;
        const combined = choice.slots.concat(slots);
        if (combined.some((m,i) => combined.slice(i+1).some(n => overlaps(m,n)))) continue;
        next.push({family: choice.family || family, slots: combined});
      }
    }
    choices = next;
  }
  return choices.filter(c => c.slots.length).map(c => c.slots);
}

function staffKey(name) {
  const key = name.trim().replace(/\s+/g, ' ').replace(/['’׳]/g, '');
  // Known spelling variants across the spring course and staff exports.
  if (key === 'חיים אבן זוהר') return 'חיים אבן זהר';
  if (key === 'גלעד גורן') return 'גלעד גור';
  return key;
}

function instructors(course) {
  return (course.instructors || '').split(/[,;\/\n]+/).map(s => s.trim()).filter(Boolean);
}

function staffConflict(item, position, staff) {
  if (!staff || item.group.type !== 'lecture') return '';
  return instructors(item.course).find(name => {
    const blocked = staff[staffKey(name)];
    if (!Array.isArray(blocked)) return false;
    const start = position.day * 10 + position.time;
    return blocked.slice(start, start + item.meeting.duration).some(Boolean);
  }) || '';
}
