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

function normalizeLecturerName(v){const key=String(v||'').normalize('NFKC').replace(/[\u05F3\u05F4'".]/g,'').replace(/^(?:ד\s*ר|פרופ\s*ח|פרופסור|פרופ)\s+/,'').replace(/\s+/g,' ').trim().toLowerCase();
  if (key === 'חיים אבן זוהר') return 'חיים אבן זהר';
  if (key === 'גלעד גורן') return 'גלעד גור';
  return key;
}

function instructorNames(course) {
  return String(course.instructors || '').split(/[,;\/\n]|\band\b/i).map(n=>n.trim()).filter(Boolean);
}

function itemAvailable(item, p, data) {
  if (data.lecturesOnly && item.group.type !== 'lecture') return true;
  return instructorNames(item.course).every(name => {
    const lecturer = (data.lecturers || []).find(l => l.normalizedName === normalizeLecturerName(name));
    return !lecturer || lecturerAllows(lecturer,p.day,p.time,item.meeting.duration);
  });
}
function lecturerAllows(lecturer,day,time,duration){for(let i=time;i<time+duration;i++)if(!lecturer.slots.includes(day+'-'+i))return false;return true}
