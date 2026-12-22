importScripts("analysis.js");
let current=null;
self.onmessage=async ({data:m})=>{
  try {
    if(m.type==="run") {
      current=null;
      const {file,options,maxBytes}=m;
      if(!file || file.size>maxBytes) throw Error("File exceeds the configured size limit.");
      self.postMessage({type:"progress",value:0.03});
      const bytes=await file.arrayBuffer();
      const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
      let last=0;
      const input=SolarAnalysis.ingest(text,options,p=>{
        if(p-last>.025) {last=p;self.postMessage({type:"progress",value:.08+p});}
      });
      self.postMessage({type:"progress",value:.76});
      current=SolarAnalysis.calculate(input,options);
      const {rows,...summary}=current;
      const series=SolarAnalysis.reduce(rows.filter(r=>!r.blocked));
      self.postMessage({type:"done",summary,series});
    } else if(m.type==="csv" && current) {
      self.postMessage({type:"csv",text:SolarAnalysis.exportCSV(current.rows)});
    } else if(m.type==="view" && current) {
      const rows=current.rows.filter(r=>!r.blocked && r.time>=m.start && r.time<=m.end);
      self.postMessage({type:"view",series:SolarAnalysis.reduce(rows)});
    } else if(m.type==="point" && current) {
      const rows=current.rows;
      let lo=0,hi=rows.length;
      while(lo<hi) {const mid=(lo+hi)>>1;if(rows[mid].time<m.time) lo=mid+1;else hi=mid;}
      const candidates=[rows[lo],rows[lo-1]].filter(r=>r && !r.blocked);
      candidates.sort((a,b)=>Math.abs(a.time-m.time)-Math.abs(b.time-m.time));
      self.postMessage({type:"point",row:candidates[0]||null});
    }
  } catch(e) {self.postMessage({type:"error",message:e.message});}
};
