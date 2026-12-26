// node AkiSolver.test.js
const assert = require('node:assert/strict');
const html = require('node:fs').readFileSync(__dirname+'/AkiDefence.html','utf8');
const {maps,legal,step,init,over} = Function(html.slice(html.indexOf('const dirs='),html.indexOf('const $='))+';return {maps,legal,step,init,over}')();
const {solve,engine,game} = require('./AkiSolver.js')();
let seed=53;
const random=()=> (seed=seed*16807%2147483647)/2147483647;
const sample=list=>list[Math.floor(random()*list.length)];
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
const sum=xs=>xs.reduce((x,y)=>x+y,0);
function check({rows,cols,value},matrix){
  close(sum(rows),1);close(sum(cols),1);
  assert.ok([...rows,...cols].every(x=>x>=0));
  // Neither player can improve by any pure deviation.
  for(const row of matrix)assert.ok(sum(row.map((x,j)=>x*cols[j]))>=value-1e-8);
  for(let j=0;j<cols.length;j++)assert.ok(sum(matrix.map((row,i)=>row[j]*rows[i]))<=value+1e-8);
}
for(let k=0;k<2000;k++){
  const c=1+Math.floor(random()*10);
  const matrix=Array.from({length:1+Math.floor(random()*10)},()=>Array.from({length:c},()=>Math.floor(random()*6)));
  try{check(game(matrix),matrix)}catch(e){console.log(matrix,game(matrix));throw e}
}
close(game([[1,0],[0,2]]).value,2/3);
let pairs=0;
for(const base of Object.values(maps).filter(x=>x.count===2)){
  const m=init(base),{key,state,next}=engine(m);
  const inspect=solve(m);
  console.log(base.file,inspect(m).value);
  for(let k=0;k<150;k++){
    const z=init(m);
    for(const p of z.players){
      let pos;
      do {pos=Math.floor(random()*z.cells.length)}while([1,2,3,7].includes(z.cells[pos][0]));
      p[0]=Math.floor(pos/z.cols);p[1]=pos%z.cols;
      p[2]=1+Math.floor(random()*p[3]);p[4]=Math.floor(random()*(p[5]+1));
    }
    if(z.players[0].slice(0,2).join()===z.players[1].slice(0,2).join())continue;
    if(random()<0.1)z.players[0][2]=0;
    const s=state(key(z.players));
    assert.deepEqual(s.left.map(x=>x.name),legal(z,0));
    assert.deepEqual(s.right.map(x=>x.name),legal(z,1));
    for(const i of s.left)for(const j of s.right){
      const res=step(z,[i.name,j.name]).m;
      assert.equal(next(s,i,j),!res.players[1][2]?0:(res.score>z.score?-1:1)*key(res.players));
      pairs++;
    }
  }
  let z=m;
  while(!over(z)){
    const result=inspect(z);
    const [left,right]=result.actions;
    const matrix=left.map((i,x)=>right.map((j,y)=>{
      const after=step(z,[i,j]).m;
      const expected=over(after)?after.score:inspect(after).value;
      close(result.matrix[x*right.length+y],expected);
      return expected;
    }));
    check(result,matrix);
    z=step(z,[sample(left),sample(right)]).m;
  }
}
console.log('OK',pairs,'transitions');

// Reproduce the simultaneous throw / delivery decision in the courtyard.
{
  let m=init(maps['defualt.akm']);
  const inspect=solve(m);
  close(inspect(m).value,3.48339281724);
  for(const pair of [['D','U'],['D','U'],['R','L'],['GR','GL']])m=step(m,pair).m;
  const {actions:[left,right],rows,cols,value,matrix}=inspect(m);
  check({rows,cols,value},left.map((_,i)=>matrix.slice(i*right.length,(i+1)*right.length)));
  close(rows[left.indexOf('FR2')],0.2641409735);
  close(cols[right.indexOf('PD')],0.5443951671);
  close(inspect({...m,score:7}).value,value+7);
}

// Half-time scoring. With a single turn and one potato next to the shop,
// the first runner can secure a draw and must deliver to do so.
{
  const map={...init(maps['defualt.akm']),round:3,limit:4,score:5,
    players:[[0,0,2,2,0,1],[2,3,4,4,1,1]]};
  const run=require('./AkiSolver.js')().match(map);
  const first=run.inspect({...map,half:1});
  close(run.net,0);
  close(first.cols[first.actions[1].indexOf('PD')],1);
  const second=run.inspect({...map,half:2,target:5});
  close(second.value,1);
  close(run.inspect({...map,half:2,target:6}).value,0);
  assert(!over({...map,half:2,target:6}));
  assert(over({...map,half:2,target:7}));
  assert(over({...map,half:2,target:4}));
  assert(!over({...map,half:1}));
}

// One life tree heals all four adjacent roles. Shizuha cannot invert it,
// and Cirno's throw still deals exactly the configured damage.
{
  const map={...init(maps['default_4.akm']),players:[
    [2,3,3,4,0,1],[3,2,1,2,0,1],[1,2,1,2,0,0],[2,1,1,2,1,1]
  ],cells:Array.from({length:25},()=>[0,0])};
  map.cells[12]=[7,1];
  const next=step(map,['W','W','W','FR2']).m;
  assert.deepEqual(next.players.map(p=>p[2]),[2,2,2,2]);
  map.cells[12]=[7,-1];
  assert.deepEqual(step(map,[]).m.players.map(p=>p[2]),[2,0,0,0]);
  map.cells[12]=[7,0];
  assert.deepEqual(step(map,[]).m.players,map.players);
  // Death is checked after all four trees, including a later recovery.
  map.cells[12]=[7,-1];map.cells[22]=[7,1];
  assert.equal(step(map,[]).m.players[1][2],1);
}
console.log('OK match scoring and tree effects');
