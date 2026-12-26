// Run with node AutumnMatch.js. The first runner defends in the second half.
// Utilities are 1, 0, -1 for a win, draw and loss respectively.
'use strict';
const assert = require('node:assert/strict');
const {match, solve} = require('./AkiSolver.js')();
const map = require('./AkiDefence-rules-maps/maps/defualt.json');
const {grid, effects, players} = map;
const board = {
  rows:grid.length, cols:grid[0].length, count:2, round:0, limit:map.roundLimit, score:0,
  collision:effects.collisionDamage, attack:effects.throwDamage,
  heal:effects.eatRecovery, trap:effects.trapDamage,
  cells:grid.flat().map(t=>['.PS'.indexOf(t),0]),
  players:[players.minoriko,players.marisa].map(p=>[...p.position,p.hp,p.maxHp,p.potatoes,p.capacity])
};
assert(board.cells.every(([t])=>t>=0));
const run=match(board,()=>{},process.argv.includes('--dual'));
const {net,first,second,half}=run;
const scores=first.distribution(0);
let win=0,draw=0,loss=0;
const details=[];
for(const [score,p] of [...scores].sort(([a],[b])=>a-b)){
  const hist=second.distribution(-score);
  let w=0,d=0,l=0;
  for(const [margin,q] of hist){
    if(margin<0)w+=q;
    else if(margin>0)l+=q;
    else d+=q;
  }
  win+=p*w;draw+=p*d;loss+=p*l;
  details.push({score,p,w,d,l,points:w+d/2});
}
assert(Math.abs(net-win+loss)<1e-8);
const linear=half(s=>s);
assert(Math.abs(linear.root(0)-solve(board)(board).value)<1e-8);
assert(Math.abs(net-0.00270534474535)<1e-8);
console.table(details);
console.log({win,draw,loss,net,firstPoints:(1+net)/2,secondPoints:(1-net)/2,
  firstNodes:first.nodes,secondNodes:second.nodes,gap:run.gap});
const ordinary=linear.distribution(0);
const conventionalPoints=[...ordinary].reduce((total,[score,p])=>total+p*(1-second.root(-score))/2,0);
console.log({conventionalPoints,firstMean:[...scores].reduce((a,[k,p])=>a+k*p,0)});
