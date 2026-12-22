const test=require("node:test");
const assert=require("node:assert/strict");
const A=require("../web/analysis.js");
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b)),a+" != "+b);
const header="timestamp,power_kw,temperature_c,power_uncertainty_kw,poa_w_m2";
const csv=rows=>[header,...rows.map(r=>Array.from({length:5},(_,i)=>r[i]??"").join(","))].join("\n");
const t=h=>"2026-01-01T"+String(h).padStart(2,"0")+":00:00Z";
const run=(rows,opts={})=>A.calculate(A.ingest(csv(rows)),{minutes:60,...opts});

test("constant and linear instantaneous power integrate in hours",()=>{
  close(run([[t(0),10,20,1,1000],[t(1),10,20,1,1000],[t(2),10,20,1,1000]]).energy,20);
  const r=run([[t(0),0,20,1,1000],[t(1),10,20,1,1000],[t(2),20,20,1,1000]]);
  close(r.energy,20);close(r.timeMean,10);close(r.duration,2);
});
test("irregular sampling, gap exclusion and coverage",()=>{
  const r=run([[t(0),10],[t(1),20],["2026-01-01T02:30:00Z",30],[t(8),40]]);
  close(r.energy,52.5);close(r.duration,2.5);close(r.excluded,5.5);close(r.coverage,2.5/8);
  close(r.mean,25);close(r.timeMean,21);assert.equal(r.gaps,1);
});
test("interval averages have explicit duration and no trapezoid",()=>{
  const r=run([[t(0),10],[t(1),20],[t(3),30]],{mode:"interval"});
  close(r.energy,60);close(r.duration,3);close(r.span,4);close(r.coverage,.75);
  const overlap=run([[t(0),10],["2026-01-01T00:30:00Z",20],[t(2),30]],{mode:"interval"});
  close(overlap.energy,30);assert.equal(overlap.overlap,1);
});
test("correlated uncertainty uses shared endpoint weights",()=>{
  const rows=[[t(0),10,20,2,1000],[t(1),10,20,2,1000],[t(2),10,20,2,1000]];
  close(run(rows,{rho:0}).uncertainty,Math.sqrt(6));
  close(run(rows,{rho:1}).uncertainty,4);
  close(run(rows,{rho:.5}).uncertainty,Math.sqrt(11));
  rows[1][3]="";assert.equal(run(rows).uncertainty,null);
});
test("PR uses POA irradiation and rated DC power",()=>{
  const r=run([[t(0),80,20,1,1000],[t(1),80,20,1,1000]],{ratedKw:100});
  close(r.pr,.8);close(r.poaKwh,1);
  assert.equal(run([[t(0),80,20,1,1000],[t(1),80,20,1,""]],{ratedKw:100}).pr,null);
  assert.equal(run([[t(0),0,20,1,0],[t(1),0,20,1,0]],{ratedKw:100}).pr,null);
});
test("strict calendar, offsets and DST repeated hour",()=>{
  for(const s of ["2026-02-30T00:00Z","2025-02-29T00:00Z","2026-01-01T24:00Z",
    "2026-01-01T00:00+14:30","01/02/2026","2026-01-01T00:00-00:00"]) assert.equal(A.timestamp(s),null,s);
  assert.equal(A.timestamp("2024-02-29T12:00Z").time,Date.UTC(2024,1,29,12));
  assert.equal(A.timestamp("2026-11-01T01:30-04:00").time+3600000,A.timestamp("2026-11-01T01:30-05:00").time);
  assert.equal(A.timestamp("2026-01-01 10:00").assumed,true);
});
test("CSV BOM, CRLF, escaped quotes, multiline and malformed input",()=>{
  const rows=[];A.parseCSV('\uFEFFa,b\r\n"hello,\r\nworld","a""b"\r\n',r=>rows.push(r));
  assert.deepEqual(rows,[["a","b"],["hello,\r\nworld",'a"b']]);
  for(const s of ['a,b\n"bad','a,b\nx"y,z','a,b\n"x"z,y']) assert.throws(()=>A.parseCSV(s,()=>{}));
  assert.throws(()=>A.ingest("timestamp,power_kw,power_kw\nx,1,2"));
});
test("invalid numbers, optional errors and conflicting duplicates",()=>{
  for(const s of ["0x10","Infinity","NaN","1e999","-1","1000000001"]) assert.equal(A.number(s,[0,1e9]),null);
  const input=A.ingest(csv([[t(0),10,20,1,500],[t(0),11,20,1,500],
    [t(1),10,"bad",-1,2500],[t(2),"0x10",20,1,500],[t(3),10,20,1,500]]));
  assert.equal(input.quality.conflicts,1);assert.equal(input.quality.invalid,1);
  assert.equal(input.quality.optionalInvalid,3);
  const r=A.calculate(input,{minutes:60});assert.equal(r.energy,null);assert.equal(r.uncertainty,null);
});
test("missing is not zero; valid zero remains zero",()=>{
  const single=run([[t(0),0]]);assert.equal(single.energy,null);assert.equal(single.timeMean,null);
  const zero=run([[t(0),0],[t(1),0]]);assert.equal(zero.energy,0);assert.equal(zero.uncertainty,null);
  assert.equal(zero.bins.length,0);
});
test("range and limits",()=>{
  const data=A.ingest(csv([[t(0),10],[t(1),20],[t(2),30]]));
  close(A.calculate(data,{minutes:60,start:Date.parse(t(0)),end:Date.parse(t(2))}).energy,15);
  assert.throws(()=>A.ingest(csv([[t(0),1],[t(1),1]]),{maxRows:1}));
  assert.throws(()=>A.calculate(data,{minutes:0}));
  assert.throws(()=>A.calculate(data,{rho:2}));
});
test("temperature comparison stratifies by POA",()=>{
  const r=run([[t(0),10,20,1,250],[t(1),20,21,1,750]]);
  assert.equal(r.bins.length,2);assert.notEqual(r.bins[0].poa,r.bins[1].poa);
});
test("exports escape formula text and preserve missing values",()=>{
  assert.equal(A.safeCell(" =1+1"),'"\' =1+1"');
  const r=run([[t(0),10],[t(1),20]]);
  const out=A.exportCSV(r.rows);assert.match(out,/energy_kwh/);assert.match(out,/15/);
  assert.equal(A.safeCell(null),"");
});
test("large input is analyzed fully while chart reduction retains a spike",()=>{
  const n=200000, base=Date.UTC(2026,0,1), lines=["timestamp,power_kw"];
  for(let i=0;i<n;i++) lines.push(new Date(base+i*60000).toISOString()+","+(i===12345?999:1));
  const r=A.calculate(A.ingest(lines.join("\n"),{maxRows:n}),{minutes:1});
  assert.equal(r.count,n);assert.equal(r.peak,999);
  assert.ok(A.reduce(r.rows).some(p=>p.power_kw===999));
  close(r.duration,(n-1)/60);
});
