// Run from the repository root with node tests/constraints.cjs
const fs = require('node:fs');
const assert = require('node:assert/strict');
const source = name => fs.readFileSync('docs/'+name+'.js','utf8');
const rules = source('rules');
const status = {};
const app = new Function('document', 'localStorage', rules + '\n' +
  'return '+source('app-v3').split("$('courseForm').onsubmit")[0] + `
  save=toast=()=>{};
  render=renderImportStatus;
  return {state,importExternal,importPrograms,importLecturers,importScheduled,optionsFor,meetingAvailability,migrate,allMeetings,selectedNumbers,startSolver,getSuggestions:()=>suggestions};
})();`)({getElementById:()=>status},{getItem:()=>null});
let result;
const worker = new Function('self','importScripts','postMessage',rules+'\n'+source('solver-worker')+
  '\nreturn {options,solve,placementCandidates,itemAvailable}')({},()=>{},m=>result=m);
const {state}=app;
app.importExternal([
  '001,A,10,lecture,08:30-09:30',
  '001,A,11,tutorial,09:30-10:30',
  '001,A,20,lecture,10:30-11:30',
  '001,A,21,tutorial,11:30-12:30',
  '001,A,11,lab,12:30-13:30',
  '001,A,21,lab,13:30-14:30'
].join('\n'));
const course=state.constraints[0];
for(const options of [app.optionsFor,worker.options]){
  assert.deepEqual(options(course,{},false).map(ms=>ms.map(m=>m.start)),[[0,1,4],[2,3,5]]);
}
assert.throws(()=>app.importLecturers('bad header'));
const item={course:{name:'A',instructors:'Staff'},group:{type:'lecture',code:'L1'},meeting:{id:'m',duration:2}};
const lecturers=[{name:'Staff',normalizedName:'staff',slots:['1-1','1-2']}];
assert.deepEqual(worker.placementCandidates(item,{lecturers}),[{day:1,time:1}]);
const old=app.migrate({version:3,drafts:[],staff:{Staff:[true,false]}});
assert.deepEqual(old.lecturers[0].slots,['0-1']);
assert.equal(old.lecturesOnly,true);
const data={courses:[{...item.course,groups:[{...item.group,meetings:[item.meeting]}]}],lecturers,programs:[],constraints:[],count:1};
worker.solve(data);
assert.deepEqual(result.suggestions[0].placements.m,{day:1,time:1});
lecturers[0].slots.pop();
worker.solve(data);
assert.match(result.reason,/No allowed time/);
console.log('Synthetic checks passed');
if(process.argv.includes('--spring')){
  const csv=prefix=>fs.readFileSync('.constraints/'+fs.readdirSync('.constraints').find(n=>n.startsWith(prefix)),'utf8');
  status.value='blocked';
  app.importLecturers(csv('אילוצים אביב'));
  app.importPrograms(csv('Programs spring'));
  app.importScheduled(csv('courses_to_schedule spring'));
  app.importExternal(csv('all courses spring'));
  assert.equal(state.lecturers.length,21);
  assert.equal(state.courses.length,22);
  assert.equal(state.constraints.length,40);
  assert.equal(state.programs.length,8);
  console.log(status.textContent);
  assert.match(status.textContent,/3240033, 1060011, 1160004/);
  assert.match(status.textContent,/data for: יתיר הלוי$/);
  const mixed=state.constraints.find(c=>c.number==='940241');
  assert.equal(app.optionsFor(mixed,{},false)[0].length,3);
  const x=app.allMeetings().find(x=>x.course.number==='1040291');
  assert.equal(app.meetingAvailability(x,{day:0,time:1}),false);
  status.value='available';
  app.importLecturers(csv('אילוצים אביב'));
  assert.equal(app.meetingAvailability(x,{day:0,time:1}),true);
  const draft=state.drafts[0];
  draft.semester='1';
  draft.programId=state.programs[0].id;
  const items=app.allMeetings();
  assert.ok(items.length && items.length<54);
  assert.ok(items.every(i=>app.selectedNumbers().has(i.course.number)));
  app.startSolver();
  setTimeout(()=>{
    const [suggestion]=app.getSuggestions();
    assert.ok(suggestion);
    for(const i of items) assert.ok(app.meetingAvailability(i,suggestion.placements[i.meeting.id]));
    console.log('Filtered scheduler passed');
  },7500);
  console.log('Spring checks passed');
}
