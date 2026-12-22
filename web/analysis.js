/* Scientific calculations. No DOM or network access. */
const SolarAnalysis = (() => {
  const HOUR = 3600000;
  const limits = {power_kw:[0,1e9], temperature_c:[-100,150],
    power_uncertainty_kw:[0,1e9], poa_w_m2:[0,2000]};
  const fields = Object.keys(limits);
  const defaults = {mode:"instant", minutes:15, rho:0, ratedKw:null, start:null, end:null,
    maxRows:200000};
  function number(s, range) {
    if (s == null || !s.trim()) return null;
    s=s.trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) return null;
    const n=Number(s);
    return Number.isFinite(n) && n>=range[0] && n<=range[1] ? n : null;
  }
  function timestamp(s) {
    const m=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/.exec((s||"").trim());
    if (!m) return null;
    const [,ys,ms,ds,hs,ns,ss="0",frac="",zone="Z"]=m;
    const [y,mo,d,h,mi,se]=[ys,ms,ds,hs,ns,ss].map(Number);
    if(y<1900 || y>2100 || mo<1 || mo>12 || d<1 || h>23 || mi>59 || se>59) return null;
    const local=Date.UTC(y,mo-1,d,h,mi,se,Number(frac.padEnd(3,"0")));
    const check=new Date(local);
    if(check.getUTCFullYear()!==y || check.getUTCMonth()!==mo-1 || check.getUTCDate()!==d) return null;
    let offset=0;
    if(zone!=="Z") {
      const zh=Number(zone.slice(1,3)), zm=Number(zone.slice(4,6));
      if(zh>14 || zm>59 || (zh===14 && zm!==0) || zone==="-00:00") return null;
      offset=(zh*60+zm)*60000*(zone[0]==="+"?1:-1);
    }
    return {time:local-offset, assumed:!m[8]};
  }
  function parseCSV(text, onRow, maxRows=200000, progress=()=>{}) {
    text=text.replace(/^\uFEFF/,"");
    let row=[], field="", state=0, count=0;
    const emit=()=>{
      row.push(field);
      if(row.some(v=>v.trim())) {
        if(++count>maxRows+1) throw Error("Row limit exceeded.");
        onRow(row);
      }
      row=[]; field=""; state=0;
    };
    for(let i=0;i<text.length;i++) {
      if(i%262144===0) progress(i/text.length);
      const c=text[i];
      if(state===1) {
        if(c==='"' && text[i+1]==='"') {field+='"'; i++;}
        else if(c==='"') state=2;
        else field+=c;
      } else if(c===",") {row.push(field);field="";state=0;}
      else if(c==="\n" || c==="\r") {
        if(c==="\r" && text[i+1]==="\n") i++;
        emit();
      } else if(state===2) throw Error("Unexpected character after closing quote.");
      else if(c==='"') {
        if(field!=="") throw Error("Unexpected quote in CSV field.");
        state=1;
      } else field+=c;
    }
    if(state===1) throw Error("Unclosed quoted CSV field.");
    if(field!=="" || row.length || state===2) emit();
    if(!count) throw Error("Empty CSV.");
  }
  function ingest(text, options={}, progress=()=>{}) {
    const o={...defaults,...options};
    let header=null, input=0;
    const byTime=new Map();
    const q={input:0, invalid:0, duplicates:0, conflicts:0, optionalInvalid:0,
      assumedUTC:0, missingTemperature:0, missingUncertainty:0, missingPOA:0};
    parseCSV(text,row=>{
      if(!header) {
        header=row.map(s=>s.trim().toLowerCase());
        if(new Set(header).size!==header.length) throw Error("Duplicate column names.");
        if(!header.includes("timestamp") || !header.includes("power_kw")) throw Error("Required columns: timestamp, power_kw.");
        return;
      }
      input++;
      const stamp=timestamp(row[header.indexOf("timestamp")]);
      const r={time:stamp?.time};
      for(const f of fields) {
        const idx=header.indexOf(f);
        r[f]=idx<0?null:number(row[idx],limits[f]);
        if(f!=="power_kw" && idx>=0 && row[idx]?.trim() && r[f]===null) q.optionalInvalid++;
      }
      if(stamp?.assumed) q.assumedUTC++;
      const invalid=row.length!==header.length || !stamp || r.power_kw===null;
      if(invalid) q.invalid++;
      if(!stamp) return;
      // An invalid timestamped row is a barrier. Conflicts invalidate the entire timestamp.
      if(invalid) r.blocked=true;
      const old=byTime.get(r.time);
      if(old) {
        q.duplicates++;
        if(old.blocked || r.blocked || fields.some(f=>old[f]!==r[f])) {
          if(!old.conflict) q.conflicts++;
          old.blocked=true; old.conflict=true;
        }
      } else byTime.set(r.time,r);
    },o.maxRows,p=>progress(p*0.65));
    q.input=input;
    const rows=[...byTime.values()].sort((a,b)=>a.time-b.time);
    for(const r of rows) if(!r.blocked) {
      if(r.temperature_c===null) q.missingTemperature++;
      if(r.power_uncertainty_kw===null) q.missingUncertainty++;
      if(r.poa_w_m2===null) q.missingPOA++;
    }
    return {rows,quality:q};
  }
  function calculate(input, options={}) {
    const o={...defaults,...options};
    if(!["instant","interval"].includes(o.mode) || !Number.isFinite(o.minutes) || o.minutes<=0 ||
      o.minutes>10080 || !Number.isFinite(o.rho) || o.rho<0 || o.rho>1) throw Error("Invalid calculation settings.");
    if(o.ratedKw!==null && (!Number.isFinite(o.ratedKw) || o.ratedKw<=0 || o.ratedKw>1e9)) throw Error("Rated power must be positive.");
    if(o.start!==null && !Number.isFinite(o.start) || o.end!==null && !Number.isFinite(o.end) ||
       o.start!==null && o.end!==null && o.start>=o.end) throw Error("Invalid time range.");
    const rows=input.rows.filter(r=>(o.start===null || r.time>=o.start) && (o.end===null || r.time<o.end))
      .map(r=>({...r,energy:null, gap:false}));
    const expected=o.minutes/60, weights=new Float64Array(rows.length);
    const usable=rows.filter(r=>!r.blocked);
    let duration=0, energy=0, irradiance=0, poaComplete=true, gaps=0, intervals=0, peak=null, sum=0;
    let overlap=0;
    const add=(i,j,dt,wi,wj)=>{
      const a=rows[i], b=rows[j];
      duration+=dt; energy+=wi*a.power_kw+wj*b.power_kw;
      weights[i]+=wi; weights[j]+=wj; intervals++;
      if(a.poa_w_m2===null || b.poa_w_m2===null) poaComplete=false;
      else irradiance+=(wi*a.poa_w_m2+wj*b.poa_w_m2)/1000;
    };
    const overlapping=new Set();
    if(o.mode==="interval") for(let i=1;i<rows.length;i++) {
      if((rows[i].time-rows[i-1].time)/HOUR < expected-1e-9) {
        overlapping.add(i); overlapping.add(i-1); overlap++;
      }
    }
    let cumulative=0;
    for(let i=0;i<rows.length;i++) {
      const r=rows[i];
      if(!r.blocked) {sum+=r.power_kw; peak=peak===null?r.power_kw:Math.max(peak,r.power_kw);}
      if(o.mode==="interval") {
        if(!r.blocked && !overlapping.has(i)) {add(i,i,expected,expected,0); cumulative=energy; r.energy=cumulative;}
        else r.gap=true;
        if(i && (r.time-rows[i-1].time)/HOUR>expected+1e-9) {gaps++;r.gap=true;}
        if(i && (rows[i-1].blocked || overlapping.has(i-1))) r.gap=true;
      } else {
        if(i) {
          const prev=rows[i-1], dt=(r.time-prev.time)/HOUR;
          if(!r.blocked && !prev.blocked && dt>0 && dt<=expected*1.5) {
            add(i-1,i,dt,dt/2,dt/2); cumulative=energy;
          } else {r.gap=true;gaps++;}
        }
        if(!r.blocked) r.energy=cumulative;
      }
    }
    const span=rows.length ? (rows.at(-1).time-rows[0].time)/HOUR+(o.mode==="interval"?expected:0) : 0;
    let independent=0, correlated=0, sigmaComplete=true;
    for(let i=0;i<rows.length;i++) if(weights[i]>0) {
      const sigma=rows[i].power_uncertainty_kw;
      if(sigma===null) sigmaComplete=false;
      else {independent+=(weights[i]*sigma)**2; correlated+=weights[i]*sigma;}
    }
    const uncertainty=intervals && sigmaComplete ? Math.sqrt((1-o.rho)*independent+o.rho*correlated**2) : null;
    const tempBins=new Map();
    for(const r of usable) {
      if(r.temperature_c===null) continue;
      const t=Math.floor(r.temperature_c/5)*5;
      const p=r.poa_w_m2===null?"unknown":Math.floor(r.poa_w_m2/100)*100;
      const key=t+"|"+p;
      const b=tempBins.get(key)||{temperature:t,poa:p,count:0,sum:0};
      b.count++;b.sum+=r.power_kw;tempBins.set(key,b);
    }
    const energyValue=intervals?energy:null;
    if(!intervals) for(const r of rows) r.energy=null;
    return {rows,quality:input.quality, mode:o.mode, minutes:o.minutes, rho:o.rho, ratedKw:o.ratedKw,
      energy:energyValue, peak, mean:usable.length?sum/usable.length:null,
      timeMean:duration?energy/duration:null, duration, span,
      excluded:Math.max(0,span-duration), coverage:span>0?duration/span:null,
      uncertainty, pr:intervals && poaComplete && irradiance>0 && o.ratedKw ? energy/(o.ratedKw*irradiance):null,
      poaKwh:intervals && poaComplete?irradiance:null, gaps, overlap, intervals,
      count:usable.length, sparse:usable.length<3, bins:[...tempBins.values()].sort((a,b)=>a.temperature-b.temperature)};
  }
  function reduce(rows, max=1800) {
    if(rows.length<=max) return rows;
    // Keep extrema and gap boundaries in each time-ordered bucket.
    const size=Math.ceil(rows.length/Math.floor(max/4)), result=[];
    for(let i=0;i<rows.length;i+=size) {
      const end=Math.min(rows.length,i+size);
      let lo=i,hi=i, gap=false;
      for(let j=i;j<end;j++) {
        if(rows[j].power_kw<rows[lo].power_kw) lo=j;
        if(rows[j].power_kw>rows[hi].power_kw) hi=j;
        if(rows[j].gap || rows[j].blocked) gap=true;
      }
      const ids=[...new Set([i,lo,hi,end-1])].sort((a,b)=>a-b);
      ids.forEach(j=>result.push({...rows[j],gap:rows[j].gap || gap}));
    }
    return result;
  }
  function safeCell(v) {
    if(v===null || v===undefined) return "";
    if(typeof v==="number") return Number.isFinite(v)?String(v):"";
    let s=String(v);
    if(/^[\s\u0000-\u001f]*[=+@-]/.test(s)) s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  }
  function exportCSV(rows) {
    const head=["timestamp",...fields,"energy_kwh","gap"];
    return [head.join(","),...rows.filter(r=>!r.blocked).map(r=>
      [new Date(r.time).toISOString(),...fields.map(f=>r[f]),r.energy,String(r.gap)].map(safeCell).join(","))].join("\r\n");
  }
  return {timestamp,number,parseCSV,ingest,calculate,reduce,safeCell,exportCSV};
})();
if(typeof module!=="undefined" && module.exports) module.exports=SolarAnalysis;
