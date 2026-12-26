// Aki Defence · two-player finite-horizon zero-sum solver (MIT)
// Self-contained factory so the same code runs in Node and a file:// Blob worker.
function AkiSolver() {
  'use strict';
  const EPS = 1e-11, MAX = 24;
  const a = new Float64Array(MAX*MAX), tab = new Float64Array((MAX+1)**2);
  const basic = new Int32Array(MAX), free = new Int32Array(MAX);
  const rowMax = new Float64Array(MAX), colMin = new Float64Array(MAX);

  // Row minimizes, column maximizes. First try a pure saddle point.
  // Otherwise negate, shift and scale to 1 <= B <= 2. Solve max sum(y) with
  // B y <= 1, y >= 0. Normalizing the primal and dual gives both policies.
  function minimax(r,c,policy=false,saddleOnly=false) {
    colMin.fill(Infinity,0,c);
    let hi=Infinity,lo=-Infinity,min=Infinity,max=-Infinity;
    for(let i=0,k=0;i<r;i++){
      let best=-Infinity;
      for(let j=0;j<c;j++){
        const v=a[k++];
        if(v<colMin[j])colMin[j]=v;
        if(v>best)best=v;
      }
      rowMax[i]=best;
      if(best<hi)hi=best;
      if(best>max)max=best;
    }
    for(let j=0;j<c;j++){
      if(colMin[j]>lo)lo=colMin[j];
      if(colMin[j]<min)min=colMin[j];
    }
    if(hi<=lo+EPS){
      if(!policy)return hi;
      const uniform=(n,test)=>{
        const p=Array.from({length:n},(_,i)=>+test(i));
        const sum=p.reduce((s,x)=>s+x,0);
        return p.map(x=>x/sum);
      };
      return {value:hi,rows:uniform(r,i=>rowMax[i]<=hi),cols:uniform(c,j=>colMin[j]>=lo)};
    }
    if(saddleOnly)return;
    const w=c+1,obj=r*w,range=max-min;
    for(let i=0,k=0;i<r;i++){
      basic[i]=c+i;
      for(let j=0;j<c;j++)tab[i*w+j]=1+(max-a[k++])/range;
      tab[i*w+c]=1;
    }
    for(let j=0;j<c;j++){free[j]=j;tab[obj+j]=-1}
    tab[obj+c]=0;
    // Dictionary pivot with Bland's rule for degenerate games.
    for(let n=0;;n++){
      let q=-1,p=-1;
      for(let j=0;j<c;j++)if(tab[obj+j]<-EPS&&(q<0||free[j]<free[q]))q=j;
      if(q<0)break;
      let ratio=Infinity;
      for(let i=0;i<r;i++)if(tab[i*w+q]>EPS){
        const t=tab[i*w+c]/tab[i*w+q];
        if(t<ratio || (t===ratio && basic[i]<basic[p])){p=i;ratio=t}
      }
      if(p<0||n>2000)throw Error('矩阵求解未收敛');
      const pivot=p*w,inv=1/tab[pivot+q];
      tab[pivot+q]=1;
      for(let j=0;j<=c;j++)tab[pivot+j]*=inv;
      for(let b=0;b<=obj;b+=w)if(b!==pivot){
        const f=tab[b+q];
        tab[b+q]=0;
        for(let j=0;j<=c;j++)tab[b+j]-=f*tab[pivot+j];
      }
      const id=basic[p];basic[p]=free[q];free[q]=id;
    }
    const scale=1/tab[obj+c],value=Math.min(hi,Math.max(lo,max-(scale-1)*range));
    if(!policy)return value;
    const rows=Array(r).fill(0),cols=Array(c).fill(0);
    for(let i=0;i<r;i++)if(basic[i]<c)cols[basic[i]]=Math.max(0,tab[i*w+c]*scale);
    for(let j=0;j<c;j++)if(free[j]>=c)rows[free[j]-c]=Math.max(0,tab[obj+j]*scale);
    return {value,rows,cols};
  }

  // Compile terrain and action effects once. Position N represents a dead defender.
  function engine(m){
    if(m.count!==2)throw Error('仅支持二人地图');
    const {cells,cols,players:[d,b]}=m,N=cells.length;
    const pos=p=>p[2]?p[0]*cols+p[1]:N;
    const width=(b[5]+1)*b[3]*N+1;
    const size=((d[5]+1)*d[3]*N+1)*width;
    if(!Number.isSafeInteger(size)||size>12000000)throw Error('地图状态空间过大，请降低血量、容量或地图尺寸');
    const encode=(x,h,n,cap)=>h>0?1+x+N*((h-1)*(cap+1)+n):0;
    const key=([u,v])=>encode(pos(u),u[2],u[4],d[5])*width+encode(pos(v),v[2],v[4],b[5]);
    function decode(k,p){
      const idx=Math.floor((k-1)/N);
      return {x:k?(k-1)%N:N,h:k?1+Math.floor(idx/(p[5]+1)):0,n:k?idx%(p[5]+1):0};
    }
    const type=cells.map(z=>z[0]),label=cells.map(z=>z[1]);
    const near=(x,y)=>y<N && Math.abs(x%cols-y%cols)+Math.abs(Math.floor(x/cols)-Math.floor(y/cols))<=1;
    const trees=[],paths=[];
    for(let x=0;x<N;x++){
      const edges=paths[x]=[],effects=trees[x]=[];
      for(const [dir,delta,steps] of [['U',-cols,Math.floor(x/cols)],['D',cols,m.rows-1-Math.floor(x/cols)],['L',-1,x%cols],['R',1,cols-1-x%cols]]){
        if(!steps)continue;
        const y=x+delta;
        if(type[y]===7)effects.push(label[y]);
        edges.push({dir,y,far:steps>=2?y+delta:-1});
      }
    }
    const active=(x,y)=>type[y]===6&&label[x]===label[y];
    function moves({x,h,n},other,p,runner){
      const actions=[];
      function add(name,y=x,target=-1){
        const op=name[0];
        actions.push({name,y,target,h:op==='E'?Math.min(h+m.heal,p[3]):h,
          n:n+(op==='G')-(op==='E'||op==='P'||op==='F'),point:op==='P'});
      }
      add('W');
      if(!h)return actions;
      if(n&&h<p[3])add('E');
      for(const {dir,y,far} of paths[x]){
        const t=type[y];
        if(t===1&&n<p[5])add('G'+dir);
        if(t===2&&runner&&n)add('P'+dir);
        if(t===0||t===4||t===6||t===5&&(other===y||!active(y,x)&&!active(y,other)))add(dir,y);
        if(n&&other<N){
          if(t!==2&&t!==3&&t!==7&&near(y,other))add('F'+dir+1,x,y);
          const f=type[far];
          if(far>=0&&f!==2&&f!==3&&f!==7&&near(far,other))add('F'+dir+2,x,far);
        }
      }
      return actions;
    }
    function state(k){
      const u=decode(Math.floor(k/width),d),v=decode(k%width,b);
      return {x:u.x,y:v.x,left:moves(u,v.x,d,false),right:moves(v,u.x,b,true)};
    }
    function tree(x,h,cap){
      if(h<=0)return 0;
      const list=trees[x];
      for(let j=0;j<list.length;j++)h=Math.min(cap,h+list[j]);
      return h;
    }
    // A negative successor denotes a successful delivery. Zero is terminal.
    function next(s,i,j){
      let x=i.y,y=j.y,h=i.h,g=j.h;
      if(x===y||x===s.y&&y===s.x){
        x=s.x;y=s.y;h-=m.collision;g-=m.collision;
      }
      h=tree(x,h,d[3]);g=tree(y,g,b[3]);
      if(g<=0)return 0;
      if(h>0){
        if(i.target===y)g-=m.attack;
        if(j.target===x)h-=m.attack;
        if(g<=0)return 0;
        if(h>0){
          if(type[x]===4&&active(x,y))h-=m.trap;
          if(type[y]===4&&active(y,x))g-=m.trap;
        }
      }
      if(g<=0)return 0;
      const k=encode(x,h,i.n,d[5])*width+encode(y,g,j.n,b[5]);
      return j.point?-k:k;
    }
    return {key,state,next,size,width,paths};
  }

  function buildGraph(m,progress){
    const rules=engine(m),{key,state,next,size}=rules,T=m.limit-m.round;
    if(T<1||T>2000||!m.players[1][2])throw Error('需要 1 至 2000 个剩余回合且搬运方存活');
    const ids=new Int32Array(size),limit=Math.min(size,2000001);
    const keys=new Uint32Array(limit),offset=new Uint32Array(limit),r=new Uint8Array(limit),c=new Uint8Array(limit);
    let count=1,nodes=0,last=-Infinity;
    function report(stage,layer,force=false){
      const now=performance.now();
      if(force||now-last>120){last=now;progress({stage,layer,total:T,nodes,states:count})}
    }
    // Breadth first: every state's first discovery fixes its maximum remaining horizon.
    const ends=[1],chunks=[],shift=18,block=1<<shift;
    let cursor=0,head=1,work=0;
    ids[keys[1]=key(m.players)]=1;
    for(let depth=0;depth<T;depth++){
      const end=ends[depth];
      work+=end;
      if(work>65000000)throw Error('可达节点过多，请缩短回合数');
      for(;head<=end;head++){
        if((head&2047)===1)report('建图',depth);
        const s=state(keys[head]);
        r[head]=s.left.length;c[head]=s.right.length;
        if((cursor%block)+r[head]*c[head]>block)cursor+=block-cursor%block;
        const chunk=cursor>>>shift;
        if(chunk>=260)throw Error('转移表过大，请缩小地图');
        const edges=chunks[chunk]??=new Int32Array(block);
        offset[head]=cursor;
        let t=cursor%block;
        for(const i of s.left)for(const j of s.right){
          const k=next(s,i,j),abs=Math.abs(k);
          let id=ids[abs];
          if(abs&&!id&&depth+1<T){
            if(++count>=limit)throw Error('可达局面过多，请缩小地图');
            ids[keys[count]=abs]=count;id=count;
          }
          edges[t++]=k<0?~id:id;
        }
        cursor+=r[head]*c[head];
      }
      ends.push(count);
    }
    return {rules,T,ids,keys,offset,r,c,chunks,shift,block,ends,count};
  }

  function solve(m,progress=()=>{}){
    const {rules:{key,state},T,ids,keys,offset,r,c,chunks,shift,block,ends,count}=buildGraph(m,progress);
    let nodes=0,last=-Infinity;
    function report(stage,layer,force=false){
      const now=performance.now();
      if(force||now-last>120){last=now;progress({stage,layer,total:T,nodes,states:count})}
    }
    const layers=[new Float64Array(1)];
    function fill(id,left){
      const start=offset[id],edges=chunks[start>>>shift],base=start%block;
      const prev=layers[left-1],n=r[id]*c[id];
      for(let k=0;k<n;k++){
        const e=edges[base+k];
        a[k]=left===1?+(e<0):e<0?1+prev[~e]:prev[e];
      }
    }
    for(let left=1;left<=T;left++){
      const end=ends[T-left],values=new Float64Array(end+1);
      for(let id=1;id<=end;id++){
        fill(id,left);
        values[id]=minimax(r[id],c[id]);
        if((++nodes&8191)===0)report('逆推',left);
      }
      layers.push(values);
    }
    report('完成',T,true);
    return function inspect(position){
      const id=ids[key(position.players)],left=m.limit-position.round;
      if(!id||!layers[left]||id>=layers[left].length||left<1)throw Error('局面超出求解范围');
      const s=state(keys[id]);
      fill(id,left);
      const result=minimax(r[id],c[id],true);
      result.value+=position.score;
      result.matrix=Array.from(a.subarray(0,r[id]*c[id]),v=>v+position.score);
      result.actions=[s.left,s.right].map(list=>list.map(x=>x.name));
      return result;
    };
  }
  // In a two-half match, the first runner becomes the second defender.
  // The worker and the CLI use the same game tree and equilibrium checks.
  function match(board,progress=()=>{},dual=false){
    const {rules:{key,state,width,paths},T,ids,keys,offset,r,c,chunks,shift,block,count}=
      buildGraph(board,s=>progress({...s,match:true}));
    const start=1,size=count+1;
    let nodes=0,last=-Infinity,pages=0;
    function report(stage){
      const now=performance.now();
      if(stage==='完成'||now-last>=120){
        last=now;
        progress({nodes,states:count,stage,match:true});
      }
    }
    // Maximum deliveries without a defender, walls that can close, or
    // damage. Dropping cargo cannot improve this bound. Every real route
    // can be followed (waiting on bounces and skipping surplus pickups).
    const N=board.cells.length,cap=board.players[1][5],span=N*(cap+1);
    const bound=span*(T+1)<=10000000?new Uint16Array(span*(T+1)):null;
    if(bound){
      for(let t=1;t<=T;t++){
        const prev=(t-1)*span;
        for(let n=0;n<=cap;n++)for(let x=0;x<N;x++){
          const idx=prev+n*N+x;
          let best=bound[idx];
          for(const {y} of paths[x]){
            const tile=board.cells[y][0];
            if(tile===1&&n<cap)best=Math.max(best,bound[idx+N]);
            if(tile===2&&n)best=Math.max(best,1+bound[idx-N]);
            if(tile===0||tile>=4&&tile<=6)best=Math.max(best,bound[idx+y-x]);
          }
          bound[idx+span]=best;
        }
      }
    }
    // The low part of the key encodes Marisa. HP is irrelevant to the
    // transport upper bound. Keep the cell and load components only.
    const runner=new Uint32Array(size);
    for(let k=1;k<size;k++)runner[k]=(keys[k]%width-1)%span;
    // Decoded edges for inspection and probability propagation. The last
    // layer can deliver into terminal ID 0. Use -size to avoid negative zero.
    function transitions(k){
      const begin=offset[k],edges=chunks[begin>>>shift];
      let i=begin%block;
      return Array.from({length:r[k]},()=>Array.from({length:c[k]},()=>{
        const e=edges[i++];return e<0?-(~e||size):e;
      }));
    }
    const dot=(x,y)=>x.reduce((s,v,i)=>s+v*y[i],0);
    let gap=0;
    function equilibrium(matrix){
      // Retry with a different pivot order if a nearly degenerate LP
      // fails the primal/dual certificate or probability checks.
      for(let shift=0;shift<matrix[0].length;shift++){
        try{
          const rotated=shift?matrix.map(row=>row.slice(shift).concat(row.slice(0,shift))):matrix;
          let value,rows,cols;
          if(dual){
            const transposed=rotated[0].map((_,j)=>rotated.map(row=>-row[j]));
            const other=game(transposed);
            value=-other.value;rows=other.cols;cols=other.rows;
          }else ({value,rows,cols}=game(rotated));
          if(shift)cols.unshift(...cols.splice(-shift));
          let err=0;
          for(const p of [rows,cols])err=Math.max(err,Math.abs(p.reduce((a,b)=>a+b,0)-1));
          for(const row of matrix)err=Math.max(err,value-dot(row,cols));
          for(let j=0;j<cols.length;j++){
            let payoff=0;
            for(let i=0;i<rows.length;i++)payoff+=rows[i]*matrix[i][j];
            err=Math.max(err,payoff-value);
          }
          if(err<1e-10){
            gap=Math.max(gap,err);
            return {value,rows,cols};
          }
        }catch(error){
          if(error.message!=='矩阵求解未收敛')throw error;
        }
      }
      throw Error('矩阵精度检查未通过');
    }

    // k=0 is elimination. A negative edge delivers one potato. The matrix
    // solver always maximizes the utility of the current runner (column).
    function half(terminal,chasing=false){
      // Lazy pages avoid allocating the full (score, time, state) product.
      let visits=0;
      const layers=Array.from({length:T+1},()=>[]);
      const scratch=Array.from({length:T+1},()=>new Float64Array(MAX*MAX));
      function value(k,left,score){
        if(!k||!left)return terminal(score);
        const gain=bound?bound[left*span+runner[k]]:left;
        if(!gain||chasing&&(score>0||score+gain<0))return terminal(score);
        const layer=layers[left][score+T]??=[];
        let page=layer[k>>>9];
        if(!page){
          if(++pages>175000)throw Error('比赛缓存已满，请缩短时限或选择电脑陪练');
          page=layer[k>>>9]=new Float64Array(512).fill(NaN);
        }
        const index=k&511;
        if(!Number.isNaN(page[index]))return page[index];
        nodes++;visits++;
        if((nodes&8191)===1)report(chasing?'下半场':'上半场');
        const begin=offset[k],edges=chunks[begin>>>shift],base=begin%block;
        const R=r[k],C=c[k],len=R*C,buf=scratch[left];
        for(let i=0;i<len;i++){
          const e=edges[base+i];
          buf[i]=e<0?value(~e,left-1,score+1):value(e,left-1,score);
        }
        let result;
        if(!dual){
          for(let i=0;i<len;i++)a[i]=buf[i];
          result=minimax(R,C,false,true);
        }
        if(result===undefined){
          const matrix=Array.from({length:R},(_,i)=>Array.from(buf.subarray(i*C,(i+1)*C)));
          result=equilibrium(matrix).value;
        }
        page[index]=result;
        return result;
      }
      function policy(k,left,score){
        const matrix=transitions(k).map(row=>row.map(e=>
          value(Math.abs(e),left-1,score+(e<0))));
        return {...equilibrium(matrix),matrix};
      }
      // Propagate probabilities exactly along the equilibrium support.
      function distribution(initialScore){
        const hist=new Map();
        let mass=new Map([[(initialScore+T)*size+start,1]]);
        for(let left=T;left>0;left--){
          const out=new Map();
          for(const [id,p] of mass){
            const k=id%size,score=Math.floor(id/size)-T;
            if(chasing && (score>0||score+left<0)){
              hist.set(score,(hist.get(score)||0)+p);
              continue;
            }
            const {rows,cols}=policy(k,left,score);
            const edges=transitions(k);
            rows.forEach((x,i)=>cols.forEach((y,j)=>{
              const q=p*x*y;
              if(!q)return;
              const e=edges[i][j],s=score+(e<0);
              if(left===1||!e)hist.set(s,(hist.get(s)||0)+q);
              else {
                const idx=(s+T)*size+Math.abs(e);
                out.set(idx,(out.get(idx)||0)+q);
              }
            }));
          }
          mass=out;
        }
        const total=[...hist.values()].reduce((a,b)=>a+b,0);
        const expected=[...hist].reduce((a,[s,p])=>a+p*terminal(s),0);
        if(Math.abs(total-1)>1e-8||Math.abs(expected-value(start,T,initialScore))>1e-8)
          throw Error('比分分布校验失败');
        return hist;
      }
      return {root:s=>value(start,T,s),distribution,get nodes(){return visits},policy};
    }

    // At half-time use the known score as a deficit for the second runner.
    const second=half(Math.sign,true);
    const first=half(s=>-second.root(-s));
    report('上半场');
    const net=first.root(0);
    report('完成');
    function inspect(position){
      const k=ids[key(position.players)],left=board.limit-position.round;
      if(!k||left<1||left>T||position.half===2&&!Number.isInteger(position.target))
        throw Error('请检查比赛局面和上半场成绩');
      const s=state(keys[k]),chasing=position.half===2;
      const score=position.score-(chasing?position.target:board.score);
      const result=(chasing?second:first).policy(k,left,score);
      result.matrix=result.matrix.flat();
      result.actions=[s.left,s.right].map(list=>list.map(a=>a.name));
      return result;
    }
    return {inspect,net,first,second,half,get gap(){return gap}};
  }

  function worker(){
    let inspect;
    self.onmessage=({data})=>{
      try{
        if(data.start){
          const update=stats=>self.postMessage({stats});
          inspect=data.match?match(data.start,update).inspect:solve(data.start,update);
        }
        if(data.position)self.postMessage({id:data.id,result:inspect(data.position)});
      }catch(e){self.postMessage({error:e.message})}
    };
  }
  function game(matrix){
    a.set(matrix.flat());return minimax(matrix.length,matrix[0].length,true);
  }
  return {solve,engine,worker,game,match};
}
if(typeof module!=='undefined')module.exports=AkiSolver;
