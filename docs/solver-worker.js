'use strict';
importScripts('rules.js');
let cancelled=false;
self.onmessage=e=>{if(e.data.type==='cancel'){cancelled=true;return}if(e.data.type==='solve'){cancelled=false;solve(e.data.payload)}};
function norm(v){return String(v||'').replace(/^0+(?=\d)/,'')}
function overlap(a,b){return a.day===b.day&&a.start<b.end&&b.start<a.end}
function allItems(courses){const out=[];courses.forEach(c=>c.groups.forEach(g=>g.meetings.forEach(m=>out.push({course:c,group:g,meeting:m}))));return out}
function internalGroup(g,p){return g.meetings.map(m=>{const x=p[m.id];return x&&{day:x.day,start:x.time,end:x.time+m.duration}}).filter(Boolean).length===g.meetings.length?g.meetings.map(m=>{const x=p[m.id];return{day:x.day,start:x.time,end:x.time+m.duration}}):null}
function externalGroup(g){return g.meetings.map(m=>({day:m.day,start:m.start,end:m.end}))}
function options(course,p,internal){
  return groupOptions(course.groups,internal,g=>internal?internalGroup(g,p):externalGroup(g),overlap);
}
function feasible(program,semester,p,courses,constraints){const sets=[];for(const n0 of program.semesters[semester]||[]){const n=norm(n0),own=courses.find(c=>norm(c.number)===n),ext=constraints.find(c=>norm(c.number)===n),course=own||ext;if(!course)continue;sets.push(options(course,p,!!own))}sets.sort((a,b)=>a.length-b.length);const chosen=[];function visit(i){if(i===sets.length)return true;for(const option of sets[i]){if(option.some(m=>chosen.some(n=>overlap(m,n))))continue;chosen.push(...option);if(visit(i+1))return true;chosen.splice(chosen.length-option.length,option.length)}return false}return visit(0)}
function evaluate(p,data,items){let hard=0;const failed=[];for(const program of data.programs){if(!(program.semesters[data.semester]||[]).length)continue;if(!feasible(program,data.semester,p,data.courses,data.constraints)){hard++;failed.push(program.name)}}let soft=0;const ints=items.map(x=>{const q=p[x.meeting.id];return{course:x.course.id,group:x.group.id,day:q.day,start:q.time,end:q.time+x.meeting.duration}});for(let i=0;i<ints.length;i++)for(let j=i+1;j<ints.length;j++)if(overlap(ints[i],ints[j]))soft+=ints[i].group===ints[j].group?8:1;const ex=[];data.constraints.forEach(c=>c.groups.forEach(g=>g.meetings.forEach(m=>ex.push(m))));for(const a of ints)for(const b of ex)if(overlap(a,b))soft+=.25;return{hard,soft,failed,score:hard*10000+soft}}
function allowedPositions(item,staff){
  const positions=[];
  for(let day=0;day<5;day++) for(let time=0;time+item.meeting.duration<=10;time++){
    const p={day,time};
    if(!staffConflict(item,p,staff)) positions.push(p);
  }
  return positions;
}
function pick(item){return item.positions[Math.floor(Math.random()*item.positions.length)]}
function randomPlacement(items){return Object.fromEntries(items.map(x=>[x.meeting.id,pick(x)]))}
function copy(p){return JSON.parse(JSON.stringify(p))}
function key(p,items){return items.map(x=>{const q=p[x.meeting.id];return q.day+'-'+q.time}).join('|')}
function solve(data){const items=allItems(data.courses),wanted=Math.max(1,Math.min(data.count||10,20)),found=new Map();if(!items.length){postMessage({type:'done',suggestions:[]});return}for(const item of items){
  item.positions=allowedPositions(item,data.staff);
  if(!item.positions.length){
    postMessage({type:'done',suggestions:[],reason:'No available time for '+item.course.name+' '+item.group.code});
    return;
  }
}
const restarts=60,steps=1800;let best=null;for(let r=0;r<restarts&&!cancelled;r++){let p=randomPlacement(items),ev=evaluate(p,data,items),temperature=6;for(let step=0;step<steps&&!cancelled;step++){const item=items[Math.floor(Math.random()*items.length)],old=p[item.meeting.id],next=pick(item);p[item.meeting.id]=next;const nev=evaluate(p,data,items),accept=nev.score<=ev.score||Math.random()<Math.exp((ev.score-nev.score)/temperature);if(accept)ev=nev;else p[item.meeting.id]=old;temperature=Math.max(.08,temperature*.997);if(!best||ev.score<best.evaluation.score)best={placements:copy(p),evaluation:{...ev}};if(ev.hard===0){const k=key(p,items);if(!found.has(k))found.set(k,{placements:copy(p),score:ev.soft,failedPrograms:[]});if(found.size>=wanted&&step>300)break}}if(r%4===0)postMessage({type:'progress',attempt:r+1,found:found.size,bestHard:best&&best.evaluation.hard});if(found.size>=wanted)break}const suggestions=[...found.values()].sort((a,b)=>a.score-b.score).slice(0,wanted);postMessage({type:'done',suggestions,bestFailure:best&&!suggestions.length?best.evaluation:null})}
