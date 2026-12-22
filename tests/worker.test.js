const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const path=require("node:path");
test("worker processes a file, exports CSV and queries actual points",async()=>{
  const messages=[];
  const context=vm.createContext({TextDecoder,Date,console,self:{postMessage:m=>messages.push(m)}});
  context.importScripts=name=>vm.runInContext(fs.readFileSync(path.join(__dirname,"../web",name),"utf8"),context);
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../web/worker.js"),"utf8"),context);
  const bytes=new TextEncoder().encode("timestamp,power_kw\n2026-01-01T00:00Z,10\n2026-01-01T00:15Z,20");
  await context.self.onmessage({data:{type:"run",file:{size:bytes.length,arrayBuffer:async()=>bytes.buffer},
    maxBytes:10000,options:{minutes:15}}});
  const done=messages.find(m=>m.type==="done");
  assert.ok(done);assert.equal(done.summary.energy,3.75);
  await context.self.onmessage({data:{type:"csv"}});
  assert.match(messages.at(-1).text,/energy_kwh/);
  await context.self.onmessage({data:{type:"point",time:Date.UTC(2026,0,1,0,15)}});
  assert.equal(messages.at(-1).row.power_kw,20);
  await context.self.onmessage({data:{type:"view",start:0,end:1}});
  assert.equal(messages.at(-1).series.length,0);
});
test("invalid UTF-8 is rejected",async()=>{
  const messages=[];
  const context=vm.createContext({TextDecoder,Date,self:{postMessage:m=>messages.push(m)}});
  context.importScripts=name=>vm.runInContext(fs.readFileSync(path.join(__dirname,"../web",name),"utf8"),context);
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../web/worker.js"),"utf8"),context);
  await context.self.onmessage({data:{type:"run",file:{size:1,arrayBuffer:async()=>Uint8Array.of(255).buffer},
    maxBytes:100,options:{}}});
  assert.equal(messages.at(-1).type,"error");
});
