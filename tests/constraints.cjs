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
  return {state,importExternal,importPrograms,importStaff,importScheduled,optionsFor,staffProblems};
})();`)({getElementById:()=>status},{getItem:()=>null});
let result;
const worker = new Function('self','importScripts','postMessage',rules+'\n'+source('solver-worker')+
  '\nreturn {options,solve,allowedPositions,staffConflict}')({},()=>{},m=>result=m);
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
assert.throws(()=>app.importStaff('bad header'));
const item={course:{name:'A',instructors:'Staff'},group:{type:'lecture',code:'L1'},meeting:{id:'m',duration:2}};
const staff={Staff:Array(50).fill(true)};
staff.Staff[11]=staff.Staff[12]=false;
assert.deepEqual(worker.allowedPositions(item,staff),[{day:1,time:1}]);
const data={courses:[{...item.course,groups:[{...item.group,meetings:[item.meeting]}]}],staff,programs:[],constraints:[],count:1};
worker.solve(data);
assert.deepEqual(result.suggestions[0].placements.m,{day:1,time:1});
staff.Staff[12]=true;
worker.solve(data);
assert.match(result.reason,/No available time/);
console.log('Synthetic checks passed');
if(process.argv.includes('--spring')){
  const csv=prefix=>fs.readFileSync('.constraints/'+fs.readdirSync('.constraints').find(n=>n.startsWith(prefix)),'utf8');
  app.importStaff(csv('אילוצים אביב'));
  app.importPrograms(csv('Programs spring'));
  app.importScheduled(csv('courses_to_schedule spring'));
  app.importExternal(csv('all courses spring'));
  assert.equal(Object.keys(state.staff).length,21);
  assert.equal(state.courses.length,22);
  assert.equal(state.constraints.length,40);
  assert.equal(state.programs.length,8);
  console.log(status.textContent);
  assert.match(status.textContent,/3240033, 1060011, 1160004/);
  assert.match(status.textContent,/data for: יתיר הלוי$/);
  const mixed=state.constraints.find(c=>c.number==='940241');
  assert.equal(app.optionsFor(mixed,{},false)[0].length,3);
  const lecture=state.courses.find(c=>c.number==='1040291').groups[0].meetings[0];
  assert.equal(app.staffProblems({placements:{[lecture.id]:{day:0,time:1}}}).length,1);
  for(const course of state.courses) for(const group of course.groups) for(const meeting of group.meetings)
    assert.ok(worker.allowedPositions({course,group,meeting},state.staff).length,course.name);
  worker.solve({...state,semester:'1',count:1});
  assert.ok(result.suggestions.length);
  assert.deepEqual(app.staffProblems(result.suggestions[0]),[]);
  console.log('Spring checks passed');
}
