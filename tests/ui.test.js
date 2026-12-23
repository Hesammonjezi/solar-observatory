// DOM and Worker doubles exercise UI state transitions without browser dependencies.
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const path=require("node:path");
const A=require("../web/analysis.js");
function harness() {
  const downloads=[], blobs=new Map(), draws=[];
  const escape=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  class Node {
    constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.events={};this.value="";this.hidden=false;}
    setAttribute(k,v){this.attrs[k]=v;}
    append(...n){this.children.push(...n);}
    replaceChildren(...n){this.children=n;}
    addEventListener(k,f){this.events[k]=f;}
    querySelector(tag){return this.children.find(n=>n.tag===tag)||null;}
    click(){if(this.href) downloads.push({name:this.download,blob:blobs.get(this.href)});if(this.onclick) this.onclick();}
    get outerHTML(){return "<"+this.tag+Object.entries(this.attrs).map(([k,v])=>' '+k+'="'+escape(v)+'"').join("")+
      ">"+escape(this.textContent??"")+this.children.map(n=>n.outerHTML).join("")+"</"+this.tag+">";}
    getContext(){return {drawImage:(...args)=>draws.push(args)};}
    toBlob(cb){cb(new Blob(["mock PNG"],{type:"image/png"}));}
  }
  const nodes=new Map();
  const get=id=>{if(!nodes.has(id)) nodes.set(id,new Node(id));return nodes.get(id);};
  for(const [k,v] of Object.entries({mode:"instant",minutes:"15",rho:"0",rated:"",zone:"UTC",limit:"20",rows:"200000"})) get(k).value=v;
  get("errors").checked=true;
  const workers=[];
  class Worker {
    constructor(){workers.push(this);this.messages=[];}
    postMessage(m){this.messages.push(m);}
    terminate(){this.terminated=true;}
    send(m){this.onmessage({data:m});}
  }
  const document={getElementById:get,createElement:t=>new Node(t),createElementNS:(_,t)=>new Node(t),
    querySelectorAll:()=>[],implementation:{createHTMLDocument:()=>{
      const root=new Node("html"),body=new Node("body"),head=new Node("head");root.append(head,body);
      return {documentElement:root,head,body,createElement:t=>new Node(t),importNode:n=>n};
    }}};
  class Image {set src(v){this.url=v;this.onload();}}
  class XMLSerializer {serializeToString(n){return n.outerHTML;}}
  const URL={createObjectURL:b=>{const key="blob:"+blobs.size;blobs.set(key,b);return key;},revokeObjectURL:()=>{}};
  const context=vm.createContext({document,Worker,SolarAnalysis:A,Intl,Date,Number,Math,Set,Map,console,
    Blob,URL,Image,XMLSerializer,setTimeout:()=>{}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../web/app.js"),"utf8"),context);
  return {get,workers,context,downloads,draws};
}
test("rapid file selection terminates old work and ignores stale responses",()=>{
  const {get,workers}=harness();
  const select=name=>get("file").events.change({target:{files:[{name,size:10}],value:""}});
  select("first.csv");const first=workers[0];
  select("second.csv");const second=workers[1];
  assert.equal(first.terminated,true);
  first.send({type:"error",message:"stale"});
  assert.match(get("status").textContent,/Processing/);
  const input=A.ingest("timestamp,power_kw\n2026-01-01T00:00Z,10\n2026-01-01T00:15Z,20");
  const result=A.calculate(input),{rows,...summary}=result;
  second.send({type:"done",summary,series:A.reduce(rows)});
  assert.match(get("status").textContent,/second.csv/);
  assert.equal(get("workspace").hidden,false);
  first.send({type:"error",message:"late"});
  assert.equal(get("workspace").hidden,false);
});
test("export actions produce safe HTML and request CSV and PNG downloads",async()=>{
  const {get,workers,downloads,draws}=harness();
  get("file").events.change({target:{files:[{name:"<script>alert(1)</script>.csv",size:10}]}});
  const input=A.ingest("timestamp,power_kw\n2026-01-01T00:00Z,10\n2026-01-01T00:15Z,20");
  const {rows,...summary}=A.calculate(input);
  workers[0].send({type:"done",summary,series:rows});
  get("csv-export").onclick();
  assert.equal(workers[0].messages.at(-1).type,"csv");
  workers[0].send({type:"csv",text:A.exportCSV(rows)});
  get("power-export").onclick();get("energy-export").onclick();get("report-export").onclick();
  assert.deepEqual(downloads.map(d=>d.name),["analysis.csv","power.png","energy.png","solar-report.html"]);
  assert.equal(draws.length,2);
  const html=await downloads[3].blob.text();
  assert.match(html,/Solar Observatory/);assert.doesNotMatch(html,/<script>/);
  assert.match(await downloads[0].blob.text(),/energy_kwh/);
});
test("cancel terminates work and prevents a later result",()=>{
  const {get,workers}=harness();
  get("file").events.change({target:{files:[{name:"a.csv",size:10}]}});
  get("cancel").onclick();
  assert.equal(workers[0].terminated,true);
  workers[0].send({type:"error",message:"late"});
  assert.equal(get("status").textContent,"Processing canceled.");
});

test("settings changes are marked and the chart slider queries the selected time",()=>{
  const {get,workers}=harness();
  get("minutes").events.input();
  assert.match(get("settings-status").textContent,/Settings changed/);
  get("file").events.change({target:{files:[{name:"a.csv",size:10}]}});
  const input=A.ingest("timestamp,power_kw\n2026-01-01T00:00Z,10\n2026-01-01T00:15Z,20");
  const {rows,...summary}=A.calculate(input);
  workers[0].send({type:"done",summary,series:rows});
  get("point-slider").value="500";
  get("point-slider").events.input();
  assert.equal(workers[0].messages.at(-1).type,"point");
  assert.equal(workers[0].messages.at(-1).time,(rows[0].time+rows[1].time)/2);
});
test("file limit and DST ambiguity are rejected before processing",()=>{
  const {get,workers,context}=harness();
  get("file").events.change({target:{files:[{name:"large.csv",size:21*1048576}]}});
  assert.equal(workers.length,0);
  assert.match(get("status").textContent,/size limit/);
  assert.throws(()=>vm.runInContext('filterTime("2026-11-01T01:30","America/New_York")',context));
  assert.throws(()=>vm.runInContext('filterTime("2026-03-08T02:30","America/New_York")',context));
  assert.equal(vm.runInContext('filterTime("2026-01-01T12:00","America/New_York")',context),Date.UTC(2026,0,1,17));
});
