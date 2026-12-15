// Stable depth buckets followed by an exact insertion pass. Keep equal depths
// in input order and fall back to native sorting on skewed distributions.
function studioDepthSort(items){
 const n=items.length;
 if(n<512)return items.sort((a,b)=>a.depth-b.depth);
 let buf=studioDepthSort.buf;
 if(!buf||buf.keys.length<n){
  const size=Math.ceil(n/2048)*2048;
  buf=studioDepthSort.buf={keys:new Uint32Array(size),offset:new Uint32Array(4096),tmp:[]}
 }
 const {keys,offset,tmp}=buf;
 let lo=Infinity,hi=-Infinity;
 for(let i=0;i<n;i++){const z=items[i].depth;lo=Math.min(lo,z);hi=Math.max(hi,z)}
 if(hi===lo)return items;
 if(!Number.isFinite(hi-lo))return items.sort((a,b)=>a.depth-b.depth);
 const scale=4095/(hi-lo);
 offset.fill(0);
 for(let i=0;i<n;i++){const k=(items[i].depth-lo)*scale|0;keys[i]=k;offset[k]++}
 let total=0;
 for(let k=0;k<4096;k++){const count=offset[k];offset[k]=total;total+=count}
 for(let i=0;i<n;i++)tmp[offset[keys[i]]++]=items[i];
 let shifts=0;
 for(let i=0;i<n;i++){
  const x=tmp[i];tmp[i]=null;
  let j=i;
  while(j&&items[j-1].depth>x.depth){items[j]=items[j-1];j--;shifts++}
  items[j]=x;
  if(shifts>n*8){
   for(let k=i+1;k<n;k++){items[k]=tmp[k];tmp[k]=null}
   return items.sort((a,b)=>a.depth-b.depth)
  }
 }
 return items
}
