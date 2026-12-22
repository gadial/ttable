(function(){
'use strict';
const DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday'],TIMES=['8:30-9:30','9:30-10:30','10:30-11:30','11:30-12:30','12:30-13:30','13:30-14:30','14:30-15:30','15:30-16:30','16:30-17:30','17:30-18:30'],KEY='coursecanvas.v1';
const seed={version:6,activeDraftId:'draft-a',drafts:[{id:'draft-a',name:'Draft 1',programId:'',semester:'',placements:{}}],courses:[],constraints:[],programs:[],lecturers:[]};let state=load(),undo=[],redo=[],dragId=null,suggestions=[],suggestionIndex=-1,solver=null,solverWatchdog=null,selectedLecturerId=null;const $=id=>document.getElementById(id);
function clone(v){return JSON.parse(JSON.stringify(v))}function uid(p){return p+Date.now().toString(36)+Math.random().toString(36).slice(2,6)}function normNumber(v){return String(v||'').replace(/^\uFEFF/,'').trim().replace(/^0+(?=\d)/,'')}function esc(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}function valid(v){return v&&Array.isArray(v.drafts)&&Array.isArray(v.courses)&&Array.isArray(v.constraints)&&v.drafts.length}
function migrate(v){if(v.version<2){const grouped={};(v.constraints||[]).forEach(x=>{const k=normNumber(x.number)||x.name,c=grouped[k]||(grouped[k]={id:uid('x'),number:x.number||'',name:x.name||'External course',groups:[]});c.groups.push({id:uid('g'),code:'legacy',name:'Legacy meeting',type:'laboratory',family:'',meetings:[{day:x.day,start:x.time,end:x.time+1}]})});v.constraints=Object.values(grouped)}if(v.version<3){v.courses=(v.courses||[]).map(c=>c.groups?c:{...c,groups:[{id:uid('g'),code:'L1',type:'lecture',meetings:[{id:c.id,duration:c.duration||1}]}]});v.programs=v.programs||[];v.drafts.forEach(d=>d.semester=d.semester||'1')}if(v.version<4)v.lecturers=v.lecturers||[];if(v.version<5)v.drafts.forEach(d=>{d.programId='';d.semester=''});
  if (v.staff) {
    v.lecturesOnly = true;
    v.lecturers = Object.entries(v.staff).map(([name, blocked]) => ({
      id:uid('l'), name,
      slots:blocked.flatMap((busy,i)=>busy?[]:[Math.floor(i/10)+'-'+i%10])
    }));
    delete v.staff;
  }
  v.lecturers = v.lecturers || [];
  v.lecturers.forEach(l=>l.normalizedName=normalizeLecturerName(l.name));
  v.version=6;return v}function load(){try{const v=JSON.parse(localStorage.getItem(KEY));return valid(v)?migrate(v):clone(seed)}catch(e){return clone(seed)}}function save(){localStorage.setItem(KEY,JSON.stringify(state));$('saveStatus').textContent='● Saved locally'}function commit(fn){invalidateSuggestions();undo.push(clone(state));if(undo.length>80)undo.shift();redo=[];fn();save();render()}function current(){return state.drafts.find(d=>d.id===state.activeDraftId)||state.drafts[0]}function toast(s){$('toast').textContent=s;$('toast').classList.add('show');setTimeout(()=>$('toast').classList.remove('show'),2200)}
function selectedProgram(d=current()){return state.programs.find(p=>p.id===d.programId)||null}
function selectedNumbers(d=current()){const program=selectedProgram(d),semester=d.semester||'',programs=program?[program]:state.programs;if(!program&&!semester)return null;const numbers=[];programs.forEach(p=>{if(semester)numbers.push(...(p.semesters[semester]||[]));else Object.values(p.semesters).forEach(items=>numbers.push(...items))});return new Set(numbers.map(normNumber))}
function visibleCourses(source,d=current()){const numbers=selectedNumbers(d);return numbers?source.filter(c=>numbers.has(normNumber(c.number))):source}
function instructorLabel(course){return String(course.instructors||'').trim()}
function meetingAvailability(item,p){return itemAvailable(item,p,state)}
function renderImportStatus() {
  const messages = [];
  const known = new Set([...state.courses, ...state.constraints].map(c => normNumber(c.number)));
  const required = state.programs.flatMap(p => Object.values(p.semesters).flat().map(normNumber));
  const missing = [...new Set(required.filter(n => !known.has(n)))];
  if (missing.length) messages.push('Missing courses across all semesters (excluded from checks and suggestions): '+missing.join(', '));
  if (state.lecturers.length) {
    messages.push(state.lecturesOnly ? 'Lecturer hours apply to lectures only.' : 'Lecturer hours apply to all meetings.');
    const names = state.courses.flatMap(instructorNames);
    const unmatched = [...new Set(names.filter(n => !state.lecturers.some(l=>l.normalizedName===normalizeLecturerName(n))))];
    if (unmatched.length) messages.push('No availability data for: '+unmatched.join(', '));
  }
  $('importStatus').hidden = !messages.length;
  $('importStatus').textContent = messages.join('\n');
}


function invalidateSuggestions() {
  if (solver) solver.terminate();
  solver = null;
  suggestions = [];
  closeSuggestionView();
  $('autoScheduleBtn').disabled = false;
}
function allMeetings(d=current()){const a=[];visibleCourses(state.courses,d).forEach(c=>c.groups.forEach(g=>g.meetings.forEach(m=>a.push({course:c,group:g,meeting:m}))));return a}function meetingLabel(x){return x.course.name+' · '+x.group.type+' '+x.group.code+(x.group.meetings.length>1?' · part '+(x.group.meetings.indexOf(x.meeting)+1):'')}function card(x,scheduled){const el=document.createElement('div'),instructors=instructorLabel(x.course);el.className=scheduled?'scheduled-card':'course-card';el.draggable=true;el.dataset.meetingId=x.meeting.id;el.innerHTML='<strong>'+esc(x.course.name)+'</strong><span>'+esc(x.group.code)+' · '+esc(x.group.type)+' · '+x.meeting.duration+' hr</span>'+(instructors?'<span class="course-instructors">'+esc(instructors)+'</span>':'');el.ondragstart=()=>dragId=x.meeting.id;return el}
function viewingSuggestion(){return suggestionIndex>=0&&suggestions[suggestionIndex]}function viewDraft(){return viewingSuggestion()?{...current(),placements:viewingSuggestion().placements}:current()}function closeSuggestionView(){suggestionIndex=-1;$('suggestionBar').hidden=true}
function renderTabs(){const box=$('draftTabs');box.innerHTML='';state.drafts.forEach(d=>{const b=document.createElement('button');b.className='draft-tab'+(d.id===state.activeDraftId?' active':'');b.innerHTML=esc(d.name)+(state.drafts.length>1?'<span class="delete-draft">×</span>':'');b.onclick=e=>{closeSuggestionView();if(e.target.classList.contains('delete-draft'))commit(()=>{state.drafts=state.drafts.filter(x=>x.id!==d.id);if(state.activeDraftId===d.id)state.activeDraftId=state.drafts[0].id});else{state.activeDraftId=d.id;save();render()}};b.ondblclick=()=>{const n=prompt('Rename draft',d.name);if(n&&n.trim())commit(()=>d.name=n.trim())};box.appendChild(b)});$('activeDraftTitle').textContent=viewingSuggestion()?'Auto-schedule suggestion':current().name}
function programMeetings(d=current()){return allMeetings(d)}
function renderSemester(){const d=current(),programSel=$('activeProgram');programSel.innerHTML='<option value="">הכל</option>'+state.programs.map(p=>'<option value="'+p.id+'">'+esc(p.name)+'</option>').join('');programSel.value=d.programId||'';programSel.disabled=!!viewingSuggestion()||!state.programs.length;const active=selectedProgram(d),values=new Set;((active?[active]:state.programs)).forEach(p=>Object.keys(p.semesters).forEach(s=>values.add(s)));const sel=$('activeSemester'),vals=[...values].sort((a,b)=>(+a||0)-(+b||0));sel.innerHTML='<option value="">הכל</option>'+vals.map(s=>'<option value="'+esc(s)+'">'+esc(s)+'</option>').join('');if(d.semester&&!values.has(d.semester))d.semester='';sel.value=d.semester||'';sel.disabled=!!viewingSuggestion()||!state.programs.length;programSel.onchange=()=>{closeSuggestionView();commit(()=>{d.programId=programSel.value;if(d.semester){const p=selectedProgram(d),available=p?Object.keys(p.semesters):[...new Set(state.programs.flatMap(x=>Object.keys(x.semesters)))];if(!available.includes(d.semester))d.semester=''}})};sel.onchange=()=>{closeSuggestionView();commit(()=>d.semester=sel.value)}}function renderBank(){const d=viewDraft(),items=programMeetings(d).filter(x=>!d.placements[x.meeting.id]),bank=$('courseBank');$('courseCount').textContent=items.length;bank.innerHTML='';items.forEach(x=>bank.appendChild(card(x,false)));if(!items.length)bank.innerHTML='<div class="empty">'+(viewingSuggestion()?'Suggestion is read-only':'All meetings are scheduled')+'</div>'}
function renderCatalog(){const box=$('courseCatalog');box.innerHTML=visibleCourses(state.courses).map(c=>{const instructors=instructorLabel(c);return '<div class="catalog-item"><div><strong>'+esc(c.name)+'</strong><span>'+esc(c.number)+' · '+c.groups.length+' groups</span>'+(instructors?'<span class="course-instructors">'+esc(instructors)+'</span>':'')+'</div><button data-id="'+c.id+'" aria-label="Remove '+esc(c.name)+'" title="Remove course">×</button></div>'}).join('')||'<div class="empty">No courses in this program semester</div>';box.querySelectorAll('button').forEach(b=>b.onclick=()=>{const c=state.courses.find(x=>x.id===b.dataset.id);if(!c||!confirm('Remove '+c.name+' and all of its scheduled meetings from every draft?'))return;const ids=new Set(c.groups.flatMap(g=>g.meetings.map(m=>m.id)));closeSuggestionView();commit(()=>{state.courses=state.courses.filter(x=>x.id!==c.id);state.drafts.forEach(d=>ids.forEach(id=>delete d.placements[id]))})})}
function externalAt(day,time,d=current()){const a=[];visibleCourses(state.constraints,d).forEach(c=>c.groups.forEach(g=>g.meetings.forEach(m=>{if(m.day===day&&time>=m.start&&time<m.end)a.push({course:c,group:g,meeting:m})})));return a}function internalAt(day,time,d=current()){return programMeetings(d).filter(x=>{const p=d.placements[x.meeting.id];return p&&p.day===day&&time>=p.time&&time<p.time+x.meeting.duration})}function intervalOverlap(a,b){return a.day===b.day&&a.start<b.end&&b.start<a.end}
function renderCalendar(){const cal=$('calendar'),d=viewDraft(),lecturer=state.lecturers.find(l=>l.id===selectedLecturerId);cal.innerHTML='<div class="cal-cell cal-head">'+(lecturer?'<span class="availability-banner">Edit hours</span>':'')+'</div>'+DAYS.map(x=>'<div class="cal-cell cal-head">'+x+'</div>').join('');TIMES.forEach((time,ti)=>{cal.insertAdjacentHTML('beforeend','<div class="cal-cell time-cell">'+time.replace('-','<br>')+'</div>');DAYS.forEach((day,di)=>{const slot=document.createElement('div');slot.className='cal-cell slot';slot.dataset.day=di;slot.dataset.time=ti;const ext=externalAt(di,ti),inside=internalAt(di,ti,d);if(lecturer){slot.classList.add('availability-edit',lecturer.slots.includes(di+'-'+ti)?'available-hour':'unavailable-hour');slot.title='Click to toggle '+lecturer.name+' availability';slot.onclick=e=>{if(e.target.closest('.scheduled-card,.stack-button'))return;commit(()=>{const key=di+'-'+ti,i=lecturer.slots.indexOf(key);if(i<0)lecturer.slots.push(key);else lecturer.slots.splice(i,1)})}}ext.filter(x=>x.meeting.start===ti).forEach(x=>slot.insertAdjacentHTML('beforeend','<div class="external-block"><strong>'+esc(x.course.name)+'</strong><br>'+esc(x.group.code)+' · '+esc(x.group.type)+'</div>'));inside.filter(x=>d.placements[x.meeting.id].time===ti).forEach(x=>{const el=card(x,true),p=d.placements[x.meeting.id];if(!meetingAvailability(x,p))el.classList.add('lecturer-violation');slot.appendChild(el)});if((ext.length&&inside.length)||inside.length>1)slot.classList.add('conflict');if(inside.some(x=>!meetingAvailability(x,d.placements[x.meeting.id])))slot.classList.add('lecturer-violation');if(inside.length>1){const b=document.createElement('button');b.className='stack-button';b.textContent='+'+(inside.length-1);b.onclick=e=>showOverlap(e,inside,day,time);slot.appendChild(b)}slot.ondragover=e=>{e.preventDefault();slot.classList.add('drag-over')};slot.ondragleave=()=>slot.classList.remove('drag-over');slot.ondrop=e=>{e.preventDefault();slot.classList.remove('drag-over');if(viewingSuggestion()){toast('Suggestions are read-only; create a draft to edit');return}if(!dragId)return;const item=allMeetings().find(x=>x.meeting.id===dragId);if(item&&ti+item.meeting.duration>TIMES.length){toast('This meeting would extend beyond the timetable');return}if(!item)return;if(!meetingAvailability(item,{day:di,time:ti}))return toast('Lecturer unavailable during this meeting');commit(()=>d.placements[dragId]={day:di,time:ti})};cal.appendChild(slot)})});renderProblems(d)}
function showOverlap(e,items,day,time){const p=$('overlapPopover');$('popoverList').innerHTML=items.map(x=>'<div class="popover-item"><strong>'+esc(meetingLabel(x))+'</strong><br>'+day+', '+time+'</div>').join('');p.hidden=false;p.style.left=Math.min(e.clientX,innerWidth-300)+'px';p.style.top=Math.min(e.clientY,innerHeight-380)+'px'}
function internalGroupMeetings(g,d){const a=[];for(const m of g.meetings){const p=d.placements[m.id];if(!p)return null;a.push({day:p.day,start:p.time,end:p.time+m.duration,label:g.code})}return a}function externalGroupMeetings(g){return g.meetings.map(m=>({...m,label:g.code}))}
function optionsFor(course,d,isInternal){
  return groupOptions(course.groups,isInternal,g=>isInternal?internalGroupMeetings(g,d):externalGroupMeetings(g),intervalOverlap);
}
function requirements(p,s){return(p.semesters[s]||[]).map(normNumber)}function solveProgram(program,d){const sets=[];for(const n of requirements(program,d.semester)){const own=state.courses.find(c=>normNumber(c.number)===n),ext=state.constraints.find(c=>normNumber(c.number)===n),course=own||ext;if(!course)continue;sets.push({course,options:optionsFor(course,d,!!own)})}sets.sort((a,b)=>a.options.length-b.options.length);const chosen=[];let visits=0;function visit(i){if(++visits>1000)return false;if(i===sets.length)return true;for(const option of sets[i].options){if(option.some(m=>chosen.some(n=>intervalOverlap(m,n))))continue;chosen.push(...option);if(visit(i+1))return true;chosen.splice(chosen.length-option.length,option.length)}return false}return{ok:visit(0),sets}}
function programProblems(d=current()){const chosen=selectedProgram(d),programs=chosen?[chosen]:state.programs,active=[],problems=[];programs.forEach(p=>{const semesters=d.semester?[d.semester]:Object.keys(p.semesters);semesters.forEach(semester=>{if(!(p.semesters[semester]||[]).length)return;const context={...d,semester},label=d.semester?p.name:p.name+' · semester '+semester,r=solveProgram(p,context),empty=r.sets.filter(x=>!x.options.length);active.push({program:p,semester});if(empty.length)problems.push({program:label,message:'No complete selectable group is scheduled for: '+empty.map(x=>x.course.name).join(', ')+'. Place every meeting of at least one valid group.'});else if(!r.ok)problems.push({program:label,message:'No collision-free combination exists across all required courses. Move highlighted meetings so one compatible group selection remains.'})})});return{active,problems}}
function softOverlaps(d=current()){const a=programMeetings(d).filter(x=>d.placements[x.meeting.id]);let n=0;for(let i=0;i<a.length;i++)for(let j=i+1;j<a.length;j++){if(a[i].course.id!==a[j].course.id)continue;const p=d.placements[a[i].meeting.id],q=d.placements[a[j].meeting.id];if(intervalOverlap({day:p.day,start:p.time,end:p.time+a[i].meeting.duration},{day:q.day,start:q.time,end:q.time+a[j].meeting.duration}))n++}return n}
function lecturerProblem(item,d) {
  const p=d.placements[item.meeting.id];
  const missed=unavailableHours(item,p);
  const label=meetingLabel(item)+' · '+instructorLabel(item.course);
  const reason=placementOptions(item).min>0
    ? ' No fully available '+item.meeting.duration+' h block this week. Check lecturer hours and CSV import mode.'
    : '';
  return label+' · '+DAYS[p.day]+' '+missed.join(', ')+'.'+reason;
}
function renderProblems(d=viewDraft()){const result=programProblems(d),problems=result.problems,active=result.active,unscheduled=allMeetings().filter(x=>!d.placements[x.meeting.id]),violations=allMeetings().filter(x=>d.placements[x.meeting.id]&&!meetingAvailability(x,d.placements[x.meeting.id])),soft=softOverlaps(d),list=$('problemList'),hard=problems.length+(unscheduled.length?1:0)+violations.length;$('problemCount').textContent=hard;list.innerHTML=unscheduled.length?'<div class="problem-item"><strong>Incomplete timetable</strong><span>'+unscheduled.length+' required meeting'+(unscheduled.length>1?'s are':' is')+' still in the course bank. Every advertised group must be scheduled.</span></div>':'';if(violations.length)list.innerHTML+='<div class="problem-item"><strong>Lecturer unavailable</strong><span>'+violations.map(x=>esc(lecturerProblem(x,d))).join('<br>')+'</span></div>';list.innerHTML+=problems.map(x=>'<div class="problem-item"><strong>'+esc(x.program)+'</strong><span>'+esc(x.message)+'</span></div>').join('');if(!hard)list.innerHTML='<div class="problem-ok">'+(active.length?'Every program has a collision-free course combination.':'No program requirements for this semester.')+'</div>';if(soft)list.insertAdjacentHTML('beforeend','<div class="problem-item"><strong>Quality warning</strong><span>'+soft+' overlap'+(soft>1?'s':'')+' between alternative groups. Allowed, but preferably avoid them.</span></div>');const h=$('healthIcon').parentElement;if(hard){h.classList.add('warning');$('healthIcon').textContent='!';$('healthTitle').textContent=hard+' scheduling problem'+(hard>1?'s':'');$('healthCopy').textContent='See explanations in the side panel.'}else{h.classList.remove('warning');$('healthIcon').textContent='✓';$('healthTitle').textContent='All programs are feasible';$('healthCopy').textContent=soft?'Valid, with optional quality improvements.':'Every program has a valid combination.'}}
function renderLecturers(){const list=$('lecturerList'),selected=state.lecturers.find(l=>l.id===selectedLecturerId);$('lecturerCount').textContent=state.lecturers.length;$('lecturerHelp').textContent=selected?'Editing '+selected.name+': click timetable cells to allow or disallow teaching.':'Select a lecturer to view and edit possible hours.';list.innerHTML=state.lecturers.map(l=>'<button class="lecturer-item'+(l.id===selectedLecturerId?' active':'')+'" data-id="'+l.id+'"><strong>'+esc(l.name)+'</strong><span>'+l.slots.length+' of '+(DAYS.length*TIMES.length)+' hours possible</span></button>').join('')||'<div class="empty">No lecturer constraints imported</div>';list.querySelectorAll('button').forEach(b=>b.onclick=()=>{selectedLecturerId=selectedLecturerId===b.dataset.id?null:b.dataset.id;render()})}
function renderConstraints(){const list=$('constraintList'),constraints=visibleCourses(state.constraints);$('constraintCount').textContent=constraints.length;list.innerHTML=constraints.map(x=>'<div class="constraint-item"><div><strong>'+esc(x.name)+'</strong><br><span>'+esc(x.number)+' · '+x.groups.length+' groups · '+x.groups.reduce((n,g)=>n+g.meetings.length,0)+' meetings</span></div><button data-id="'+x.id+'">×</button></div>').join('')||'<div class="empty">No external courses in this program semester</div>';list.querySelectorAll('button').forEach(b=>b.onclick=()=>commit(()=>state.constraints=state.constraints.filter(x=>x.id!==b.dataset.id)))}function render(){renderImportStatus();renderTabs();renderSemester();renderCatalog();renderBank();renderLecturers();renderCalendar();renderConstraints();$('undoBtn').disabled=!undo.length||!!viewingSuggestion();$('redoBtn').disabled=!redo.length||!!viewingSuggestion()}
function parseCSV(text){const rows=[];let row=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'&&text[i+1]==='"'&&quoted){cell+='"';i++}else if(ch==='"')quoted=!quoted;else if(ch===','&&!quoted){row.push(cell.trim());cell=''}else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell=''}else cell+=ch}row.push(cell.trim());if(row.some(Boolean))rows.push(row);return rows}function normalizeType(v){v=String(v||'').trim().toLowerCase();if(v==='הרצאה'||/lecture/.test(v))return'lecture';if(v==='תרגול'||/tutorial|exercise/.test(v))return'tutorial';if(v==='מעבדה'||/laboratory|lab/.test(v))return'laboratory';return''}function sectionCode(v){return(String(v||'').match(/[\p{L}]+\d+/u)||[String(v||'').trim()])[0]}function timePoint(v){const m=String(v).trim().match(/^(\d{1,2}):(\d{2})$/);return m?(+m[1]*60+(+m[2])-510)/60:NaN}function timeRange(v){const p=String(v).replace(/[–—]/g,'-').split('-'),start=timePoint(p[0]),end=timePoint(p[1]);return p.length===2&&Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end>start?{start,end}:null}
function importLecturers(text){const rows=parseCSV(text);if(rows.length<3)throw Error('No lecturer availability found');const dayNames=['יום ראשון','יום שני','יום שלישי','יום רביעי','יום חמישי'],columns=[];let day=-1,expectedTime=0;for(let col=1;col<Math.max(rows[0].length,rows[1].length);col++){const heading=String(rows[0][col]||'').trim(),found=dayNames.indexOf(heading);if(found>=0){day=found;expectedTime=0}const labeledTime=TIMES.indexOf(String(rows[1][col]||'').trim());if(labeledTime>=0)expectedTime=labeledTime;if(day>=0&&expectedTime<TIMES.length){columns.push({col,day,time:expectedTime});expectedTime++}}if(columns.length!==50 || new Set(columns.map(x=>x.day+'-'+x.time)).size!==50)throw Error('Expected five days with ten hours each');
const blocked=$('staffMode').value==='blocked';
const lecturers=[];rows.slice(2).forEach(r=>{const name=String(r[0]||'').trim();if(!name)return;const slots=columns.filter(x=>Boolean(String(r[x.col]||'').trim())!==blocked).map(x=>x.day+'-'+x.time);lecturers.push({id:uid('l'),name,normalizedName:normalizeLecturerName(name),slots:[...new Set(slots)]})});if(!lecturers.length)throw Error('No lecturer availability found');const scheduledNames=new Set(state.courses.flatMap(c=>String(c.instructors||'').split(/\s*(?:,|;|\/)\s*/)).map(normalizeLecturerName).filter(Boolean)),matched=lecturers.filter(l=>scheduledNames.has(l.normalizedName)).length;commit(()=>{state.lecturesOnly=blocked;state.lecturers=lecturers;state.version=6;selectedLecturerId=null});toast('Imported '+lecturers.length+' lecturers; '+matched+' matched scheduled courses')}
function addExternal(target,o){o.number=normNumber(o.number);let c=target.find(x=>normNumber(x.number)===o.number)||target.find(x=>!o.number&&x.name===o.name);if(!c){c={id:uid('x'),number:o.number,name:o.name,groups:[]};target.push(c)}const code=sectionCode(o.section);let g=c.groups.find(x=>x.code===code&&x.type===o.type);if(!g){g={id:uid('g'),code,name:o.section,type:o.type,family:sectionFamily(code),meetings:[]};c.groups.push(g)}if(!g.meetings.some(m=>m.day===o.day&&m.start===o.start&&m.end===o.end))g.meetings.push({day:o.day,start:o.start,end:o.end})}
function importExternal(text){let rows=parseCSV(text);if(/course|קורס/i.test((rows[0]||[]).slice(0,2).join(' ')))rows.shift();const added=[];let unknown=0;rows.forEach(r=>{const type=normalizeType(r[3]);if(!type&&r.slice(4,9).some(Boolean))unknown++;for(let day=0;day<5;day++){const range=timeRange(r[4+day]);if(type&&range)addExternal(added,{number:r[0],name:r[1],section:r[2],type,day,...range})}});if(!added.length&&unknown)throw Error('Meeting types are unreadable; export as CSV UTF-8');if(!added.length)throw Error('No external meetings found');commit(()=>{state.constraints=added;state.version=6});toast('Imported '+added.length+' external courses')}
function pattern(notes,label,total){const m=String(notes||'').match(new RegExp(label+'\\s*:\\s*([0-9+ ]+)','i'));if(m)return m[1].split('+').map(Number).filter(n=>n>0);const n=+total;return n?[n]:[]}function makeGroups(type,count,durations){const a=[];for(let i=1;i<=count;i++)a.push({id:uid('g'),code:(type==='lecture'?'L':'T')+i,type,meetings:durations.map(duration=>({id:uid('m'),duration}))});return a}
function importScheduled(text){const rows=parseCSV(text),h=rows.findIndex(r=>r.some(x=>/מספר הקורס|course number/i.test(x)));if(h<0)throw Error('Could not find the course header');const courses=[];rows.slice(h+1).forEach(r=>{if(!r[0]||!/^\d+$/.test(String(r[1]).trim()))return;courses.push({id:uid('c'),name:r[0],number:normNumber(r[1]),instructors:r[2],groups:[...makeGroups('lecture',+r[5]||0,pattern(r[7],'הרצאה',r[3])),...makeGroups('tutorial',+r[6]||0,pattern(r[7],'תרגול',r[4]))]})});if(!courses.length)throw Error('No courses found');commit(()=>{state.courses=courses;state.drafts.forEach(d=>d.placements={});state.version=6});toast('Imported '+courses.length+' courses')}
function importPrograms(text){const rows=parseCSV(text);if(rows.length<2)throw Error('No program data');const defs=[];for(let col=1;col<rows[0].length;col+=2)if(rows[0][col])defs.push({name:rows[0][col],col,semesters:{},aliases:{}});let semester='';rows.slice(1).forEach(r=>{const sm=String(r[0]||'').match(/סמסטר\s*(\d+)/);if(sm){semester=sm[1];defs.forEach(p=>{p.semesters[semester]=[];const alias=String(r[p.col]||'').match(/^כמו\s+(.+)/);if(alias)p.aliases[semester]=alias[1].trim()});return}if(semester)defs.forEach(p=>{const n=normNumber(r[p.col]);if(/^\d+$/.test(n))p.semesters[semester].push(n)})});defs.forEach(p=>Object.entries(p.aliases).forEach(([s,name])=>{const t=defs.find(x=>x.name===name||x.name.startsWith(name));if(t)p.semesters[s]=[...(t.semesters[s]||[])]}));commit(()=>{state.programs=defs.map(p=>({id:uid('p'),name:p.name,semesters:p.semesters}));state.drafts.forEach(d=>{d.programId='';d.semester=''});state.version=6});toast('Imported '+defs.length+' programs')}
function showSuggestion(index) {
  if (!suggestions.length) return;
  suggestionIndex=(index+suggestions.length)%suggestions.length;
  const s=suggestions[suggestionIndex];
  $('suggestionBar').hidden=false;
  $('suggestionTitle').textContent=(s.hard?'Near match · ':'Suggestion ')+(suggestionIndex+1)+' of '+suggestions.length;
  $('suggestionMeta').textContent=s.hard
    ? 'No valid schedule found · '+s.hard+' violation'+(s.hard===1?'':'s')+' ('+s.programs+' program/semester, '+s.lecturer+' lecturer conflicts, '+s.hours+' unavailable hours) · see scheduling problems'
    : 'Quality score '+s.score.toFixed(2)+' · read-only preview';
  $('previousSuggestion').disabled=$('nextSuggestion').disabled=suggestions.length<2;
  render();
}

function unavailableHours(item,p) {
  const hours=[];
  const unit={...item,meeting:{duration:1}};
  for(let time=p.time;time<p.time+item.meeting.duration;time++){
    if(!meetingAvailability(unit,{day:p.day,time})) hours.push(TIMES[time]);
  }
  return hours;
}

function placementOptions(item) {
  const positions=[];
  for(let day=0;day<DAYS.length;day++){
    for(let time=0;time+item.meeting.duration<=TIMES.length;time++){
      const p={day,time};
      positions.push({p,hours:unavailableHours(item,p).length});
    }
  }
  const min=Math.min(...positions.map(x=>x.hours));
  return {item,positions,min,preferred:positions.filter(x=>x.hours===min)};
}

function compareSuggestions(a,b) {
  return a.hard-b.hard || a.hours-b.hours || a.score-b.score;
}

function startSolver() {
  const items=allMeetings();
  if(!items.length) return toast('No meetings to schedule for this selection');
  invalidateSuggestions();
  $('suggestionBar').hidden=false;
  $('suggestionTitle').textContent='Generating suggestions…';
  $('suggestionMeta').textContent='Checking lecturer hours…';
  $('autoScheduleBtn').disabled=true;
  $('previousSuggestion').disabled=$('nextSuggestion').disabled=true;
  const choices=items.map(placementOptions);
  const oversized=choices.find(c=>!c.positions.length);
  if(oversized){
    $('autoScheduleBtn').disabled=false;
    $('suggestionTitle').textContent='Meeting exceeds the teaching day';
    $('suggestionMeta').textContent=meetingLabel(oversized.item);
    return;
  }
  const run={cancelled:false,terminate(){this.cancelled=true}};
  solver=run;
  const started=Date.now(), deadline=started+7000;
  const lowerBound=choices.filter(c=>c.min>0).length;
  const best=[], pick=a=>a[Math.floor(Math.random()*a.length)];
  let attempts=0;
  function attempt(){
    // Restart regularly, otherwise change one meeting in a promising timetable.
    const parent=best.length && attempts%5 ? pick(best) : null;
    const changed=parent && pick(choices);
    const selected=choices.map((c,i)=>{
      if(parent && c!==changed) return parent.selected[i];
      // Occasionally trade an availability violation for several program conflicts.
      return pick(parent && attempts%7===0 ? c.positions : c.preferred);
    });
    attempts++;
    const key=selected.map(x=>x.p.day*TIMES.length+x.p.time).join(',');
    if(best.some(s=>s.key===key)) return;
    const placements={};
    let lecturer=0,hours=0;
    selected.forEach(({p,hours:missed},i)=>{
      placements[items[i].meeting.id]=p;
      if(missed) lecturer++;
      hours+=missed;
    });
    const draft={...current(),placements};
    const programs=programProblems(draft).problems.length;
    const hard=programs+lecturer;
    if(best.length===12 && hard>best[11].hard) return;
    best.push({key,selected,placements,hard,programs,lecturer,hours,score:softOverlaps(draft)});
    best.sort(compareSuggestions);
    if(best.length>12) best.pop();
  }
  function batch(){
    if(run.cancelled) return;
    for(let n=0;n<8 && (attempts===0 || Date.now()<deadline);n++) attempt();
    $('suggestionMeta').textContent='Searching… '+((Date.now()-started)/1000).toFixed(1)+'s · '+attempts+' attempts · best has '+best[0].hard+' violations';
    if(Date.now()<deadline && !(best.length===12 && best[11].hard===lowerBound)){
      setTimeout(batch,0);
      return;
    }
    solver=null;
    $('autoScheduleBtn').disabled=false;
    suggestions=best[0].hard ? best : best.filter(s=>!s.hard);
    showSuggestion(0);
  }
  setTimeout(batch,0);
}
$('courseForm').onsubmit=e=>{e.preventDefault();const name=$('courseName').value.trim();if(!name)return;commit(()=>state.courses.push({id:uid('c'),name,number:normNumber($('courseNumber').value),groups:makeGroups('lecture',1,[+$('courseDuration').value])}));e.target.reset();toast('Course added')};$('constraintForm').onsubmit=e=>{e.preventDefault();const start=+$('constraintStart').value,end=+$('constraintEnd').value;if(end<=start)return toast('End time must be after start');commit(()=>addExternal(state.constraints,{name:$('constraintName').value.trim(),number:$('constraintNumber').value,section:$('constraintSection').value,type:$('constraintType').value,day:+$('constraintDay').value,start,end}));e.target.reset();toast('External meeting added')};
$('constraintDay').innerHTML=DAYS.map((x,i)=>'<option value="'+i+'">'+x+'</option>').join('');const points=TIMES.map((x,i)=>({value:i,label:x.split('-')[0]}));points.push({value:TIMES.length,label:TIMES[TIMES.length-1].split('-')[1]});$('constraintStart').innerHTML=points.slice(0,-1).map(x=>'<option value="'+x.value+'">'+x.label+'</option>').join('');$('constraintEnd').innerHTML=points.slice(1).map(x=>'<option value="'+x.value+'">'+x.label+'</option>').join('');function wireImport(b,i,fn){$(b).onclick=()=>$(i).click();$(i).onchange=async e=>{try{fn(await e.target.files[0].text())}catch(err){toast(err.message)}e.target.value=''}}wireImport('csvBtn','csvInput',importExternal);wireImport('scheduleCsvBtn','scheduleCsvInput',importScheduled);wireImport('programCsvBtn','programCsvInput',importPrograms);wireImport('lecturerCsvBtn','lecturerCsvInput',importLecturers);
$('courseBank').ondragover=e=>{e.preventDefault();e.currentTarget.classList.add('drag-over')};$('courseBank').ondragleave=e=>e.currentTarget.classList.remove('drag-over');$('courseBank').ondrop=e=>{e.preventDefault();e.currentTarget.classList.remove('drag-over');if(viewingSuggestion()){toast('Suggestions are read-only; create a draft to edit');return}if(dragId)commit(()=>delete current().placements[dragId])};$('undoBtn').onclick=()=>{if(undo.length){invalidateSuggestions();redo.push(clone(state));state=undo.pop();save();render()}};$('redoBtn').onclick=()=>{if(redo.length){invalidateSuggestions();undo.push(clone(state));state=redo.pop();save();render()}};$('addDraftBtn').onclick=()=>{const name=prompt('Name this draft','Draft '+(state.drafts.length+1));if(name)commit(()=>{const d={id:uid('draft-'),name:name.trim(),programId:current().programId||'',semester:current().semester||'1',placements:{}};state.drafts.push(d);state.activeDraftId=d.id})};
$('autoScheduleBtn').onclick=startSolver;$('previousSuggestion').onclick=()=>showSuggestion(suggestionIndex-1);$('nextSuggestion').onclick=()=>showSuggestion(suggestionIndex+1);$('closeSuggestions').onclick=()=>{if(solver){solver.terminate();solver=null;$('autoScheduleBtn').disabled=false}if(solverWatchdog){clearTimeout(solverWatchdog);solverWatchdog=null}closeSuggestionView();render()};$('draftFromSuggestion').onclick=()=>{const s=viewingSuggestion();if(!s)return;const number=state.drafts.length+1,programId=current().programId||'',semester=current().semester,placements=clone(s.placements);closeSuggestionView();commit(()=>{const d={id:uid('draft-'),name:(s.hard?'Near match ':'Auto suggestion ')+number,programId,semester,placements};state.drafts.push(d);state.activeDraftId=d.id});toast('Editable draft created')};
$('resetAllBtn').onclick=()=>{if(!confirm('Reset all data? This removes every course, external constraint, program, draft, and suggestion stored in this browser.'))return;if(solver){solver.terminate();solver=null}if(solverWatchdog){clearTimeout(solverWatchdog);solverWatchdog=null}state=clone(seed);undo=[];redo=[];suggestions=[];suggestionIndex=-1;dragId=null;$('suggestionBar').hidden=true;$('autoScheduleBtn').disabled=false;save();render();toast('All data reset')};
$('exportJsonBtn').onclick=()=>{const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='coursecanvas-backup.json';a.click();URL.revokeObjectURL(a.href);toast('Backup exported')};$('importJsonBtn').onclick=()=>$('jsonInput').click();$('jsonInput').onchange=async e=>{try{const data=JSON.parse(await e.target.files[0].text());if(!valid(data))throw Error();commit(()=>state=migrate(data));toast('Backup restored')}catch(err){toast('That backup could not be imported')}e.target.value=''};$('closePopover').onclick=()=>$('overlapPopover').hidden=true;document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();$('undoBtn').click()}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();$('redoBtn').click()}if(e.key==='Escape')$('overlapPopover').hidden=true});save();render();
})();
