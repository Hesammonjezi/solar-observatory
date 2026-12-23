const $=id=>document.getElementById(id);
const fmt=n=>n===null || n===undefined || !Number.isFinite(n)?"Unavailable":
  n.toLocaleString(undefined,{maximumFractionDigits:3});
const NS="http://www.w3.org/2000/svg";
let worker=null, file=null, summary=null, series=[], domain=null, full=null, focus=null, zone="UTC", pointPending=false;
function element(tag,text,cls) {
  const el=document.createElement(tag);
  if(text!==undefined) el.textContent=text;
  if(cls) el.className=cls;
  return el;
}
function shape(tag,attrs,text) {
  const el=document.createElementNS(NS,tag);
  for(const [k,v] of Object.entries(attrs)) el.setAttribute(k,String(v));
  if(text!==undefined) el.textContent=text;
  return el;
}
function displayTime(t) {
  return new Intl.DateTimeFormat("en-GB",{timeZone:zone,year:"numeric",month:"2-digit",
    day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(t);
}
function localParts(t,z) {
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:z,year:"numeric",month:"2-digit",
    day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(t);
  return Object.fromEntries(parts.filter(p=>p.type!=="literal").map(p=>[p.type,Number(p.value)]));
}
function partsUTC(p) {return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second||0);}
function filterTime(value,z) {
  if(!value) return null;
  const parsed=SolarAnalysis.timestamp(value+"Z");
  if(!parsed) throw Error("Invalid date range.");
  const nominal=parsed.time, offsets=new Set();
  for(const delta of [-86400000,0,86400000]) {
    const t=nominal+delta;
    offsets.add(partsUTC(localParts(t,z))-t);
  }
  const matches=[...offsets].map(o=>nominal-o).filter(t=>partsUTC(localParts(t,z))===nominal);
  if(matches.length!==1) throw Error("Date is ambiguous or does not exist in this time zone. Choose another time.");
  return matches[0];
}
function settings() {
  const numeric=id=>$(id).value.trim()===""?null:Number($(id).value);
  const minutes=numeric("minutes"), rho=numeric("rho"), ratedKw=numeric("rated");
  const limit=numeric("limit"), maxRows=numeric("rows"), z=$("zone").value;
  if(!Number.isFinite(minutes)||minutes<0.01||minutes>10080 || !Number.isFinite(rho)||rho<0||rho>1 ||
    (ratedKw!==null && (!Number.isFinite(ratedKw)||ratedKw<=0||ratedKw>1e9)) ||
    !Number.isInteger(limit)||limit<1||limit>50 || !Number.isInteger(maxRows)||maxRows<1||maxRows>500000)
    throw Error("Check the numeric settings.");
  const start=filterTime($("start").value,z), end=filterTime($("end").value,z);
  if(start!==null && end!==null && start>=end) throw Error("Range end must follow start.");
  return {zone:z,maxBytes:limit*1048576,options:{mode:$("mode").value,minutes,rho,ratedKw,maxRows,start,end}};
}
function stopWorker() {
  if(worker) worker.terminate();
  worker=null; pointPending=false;
}
function run() {
  stopWorker(); summary=null; series=[]; full=domain=focus=null;
  $("workspace").hidden=true; $("progress-row").hidden=true;
  if(!file) return;
  try {
    const config=settings(); zone=config.zone;
    if(file.size>config.maxBytes) throw Error("File exceeds the configured size limit.");
    $("status").textContent="Processing locally…";
    $("progress").value=0; $("progress-row").hidden=false;
    const active=new Worker("worker.js"); worker=active;
    active.onmessage=({data:m})=>{
      if(worker!==active) return;
      if(m.type==="progress") $("progress").value=m.value;
      else if(m.type==="done") {
        summary=m.summary; series=m.series;
        if(series.length) full=domain=[series[0].time,series.at(-1).time];
        $("progress-row").hidden=true;
        $("status").textContent=file.name+" · "+fmt(summary.count)+" valid samples";
        if($("settings-status").textContent==="Applying settings…") $("settings-status").textContent="Settings applied.";
        render();
      } else if(m.type==="view") {series=m.series; drawCharts();}
      else if(m.type==="point") {
        pointPending=false;
        const r=m.row;
        $("point").textContent=r?displayTime(r.time)+" "+zone+" ("+new Date(r.time).toISOString()+") · "+
          r.power_kw+" kW · "+(r.temperature_c??"Unavailable")+" °C · "+(r.poa_w_m2??"Unavailable")+" W/m²":"No sample.";
      } else if(m.type==="csv") download(new Blob([m.text],{type:"text/csv;charset=utf-8"}),"analysis.csv");
      else if(m.type==="error") fail(m.message);
    };
    active.onerror=()=>{if(worker===active) fail("Worker failed. Run the site through python app.py.");};
    active.postMessage({type:"run",file,options:config.options,maxBytes:config.maxBytes});
  } catch(e) {fail(e.message);}
}
function fail(message) {
  stopWorker(); summary=null; $("workspace").hidden=true; $("progress-row").hidden=true;
  if($("settings-status").textContent==="Applying settings…") $("settings-status").textContent="Check settings and try again.";
  $("status").textContent="Unable to analyze: "+message;
}
$("file").addEventListener("change",e=>{
  const selected=e.target.files[0]; e.target.value="";
  if(selected) {file=selected; run();}
});
$("cancel").onclick=()=>{
  stopWorker(); summary=null; $("workspace").hidden=true; $("progress-row").hidden=true;
  $("status").textContent="Processing canceled.";
};
for(const id of ["mode","minutes","rho","rated","zone","start","end","limit","rows"]) {
  $(id).addEventListener("input",()=>{$("settings-status").textContent="Settings changed. Apply to update results.";});
  $(id).addEventListener("change",()=>{$("settings-status").textContent="Settings changed. Apply to update results.";});
}
$("apply").onclick=()=>{
  $("settings-status").textContent=file?"Applying settings…":"Settings ready for the next file.";
  run();
};
function metric(label,value) {
  const box=element("div",undefined,"metric");
  box.append(element("small",label),element("strong",value)); return box;
}
function qualityRow(label,value) {
  const row=element("div",undefined,"quality-row");
  row.append(element("span",label),element("strong",value)); return row;
}
function qualityItems() {
  const s=summary,q=s.quality;
  return [["Input rows",q.input],["Invalid rows",q.invalid],["Duplicate rows",q.duplicates],
    ["Conflicting timestamps",q.conflicts],["Invalid optional values",q.optionalInvalid],
    ["Timestamps assumed UTC",q.assumedUTC],["Missing temperature",q.missingTemperature],
    ["Missing uncertainty",q.missingUncertainty],["Missing POA irradiance",q.missingPOA],
    ["Gaps",s.gaps],["Overlapping intervals",s.overlap],
    ["Observed span (h)",fmt(s.span)],["Valid duration (h)",fmt(s.duration)],
    ["Excluded duration (h)",fmt(s.excluded)],["Coverage",s.coverage===null?"Unavailable":fmt(s.coverage*100)+"%"],
    ["Energy standard uncertainty (kWh)",fmt(s.uncertainty)],["POA irradiation (kWh/m²)",fmt(s.poaKwh)],
    ["Method",s.mode==="instant"?"Trapezoidal":"Interval average"],["Expected interval (min)",fmt(s.minutes)],
    ["Error correlation ρ",fmt(s.rho)],["Rated DC power (kWp)",fmt(s.ratedKw)]];
}
function render() {
  const s=summary;
  $("metrics").replaceChildren(metric("Energy",fmt(s.energy)+" kWh"),metric("Peak power",fmt(s.peak)+" kW"),
    metric("Sample mean",fmt(s.mean)+" kW"),metric("Time-weighted mean",fmt(s.timeMean)+" kW"),
    metric("Coverage",s.coverage===null?"Unavailable":fmt(s.coverage*100)+"%"),
    metric("Performance ratio",s.pr===null?"Unavailable":fmt(s.pr*100)+"%"));
  if(s.pr===null) $("metrics").children[5].append(element("small","Requires rated DC power and complete POA irradiance."));
  const warnings=[];
  if(!s.count) warnings.push("No valid measurements in the selected range.");
  if(s.sparse) warnings.push("Few samples. Gap detection and coverage may be unreliable.");
  if(s.quality.invalid || s.quality.conflicts || s.gaps || s.overlap) warnings.push("Some data was excluded. Review Data quality.");
  if(s.quality.optionalInvalid) warnings.push("Invalid optional measurements were treated as missing.");
  if(s.quality.assumedUTC) warnings.push("Timestamps without an offset were interpreted as UTC.");
  if(s.uncertainty===null) warnings.push("Energy uncertainty unavailable without uncertainty for every contributing sample.");
  if(s.pr===null) warnings.push("PR requires rated DC power and complete POA irradiance over valid intervals.");
  $("warnings").replaceChildren(...warnings.map(w=>element("div",w,"warning")));
  $("quality-content").replaceChildren(...qualityItems().map(([k,v])=>qualityRow(k,typeof v==="number"?fmt(v):v)));
  for(const id of ["csv-export","power-export","report-export"]) $(id).disabled=!s.count;
  $("energy-export").disabled=s.energy===null;
  const target=$("temp-content");
  if(!s.bins.length) target.replaceChildren(element("p","No valid temperature data."));
  else {
    const table=element("table"), head=element("tr");
    ["Temperature band (°C)","POA band (W/m²)","Mean power (kW)","Samples"].forEach(x=>head.append(element("th",x)));
    table.append(head);
    for(const b of s.bins) {
      const row=element("tr");
      [b.temperature+" to <"+(b.temperature+5),b.poa==="unknown"?"Unavailable":b.poa+" to <"+(b.poa+100),
        fmt(b.sum/b.count),fmt(b.count)].forEach(x=>row.append(element("td",x)));
      table.append(row);
    }
    target.replaceChildren(table);
  }
  drawCharts(); $("workspace").hidden=false;
}
function chart(key) {
  const narrow=typeof window!=="undefined" && window.innerWidth<=650;
  const width=narrow?460:900;
  const svg=shape("svg",{viewBox:"0 0 "+width+" 320","data-right":width-22,role:"img","aria-label":key==="power_kw"?"Power chart":"Energy chart"});
  svg.append(shape("rect",{width,height:320,fill:"#172936",rx:12}));
  if(!domain || !series.length) {
    svg.append(shape("text",{x:450,y:160,"text-anchor":"middle",fill:"#b1c7d0","font-size":18},"No data in view"));
    return svg;
  }
  const [a,b]=domain,L=78,R=width-22,top=24,bottom=258;
  let max=0,min=0;
  const errors=key==="power_kw" && $("errors").checked;
  for(const r of series) if(r[key]!==null) {
    const u=errors?(r.power_uncertainty_kw||0):0;
    max=Math.max(max,r[key]+u);min=Math.min(min,r[key]-u);
  }
  if(max===min) max=min+1;
  const x=t=>L+(t-a)/(b-a||1)*(R-L), y=v=>bottom-(v-min)/(max-min)*(bottom-top);
  svg.append(shape("text",{x:12,y:15,fill:"#b1c7d0","font-size":13},key==="power_kw"?"kW":"kWh"));
  for(let i=0;i<=4;i++) {
    const v=min+(max-min)*i/4, py=y(v);
    svg.append(shape("path",{d:"M"+L+" "+py+"H"+R,stroke:"#304958"}));
    svg.append(shape("text",{x:L-8,y:py+4,"text-anchor":"end",fill:"#b1c7d0","font-size":12},fmt(v)));
    const t=a+(b-a)*i/4;
    if((!narrow || i%2===0) && (a!==b || i===0)) svg.append(shape("text",{x:x(t),y:bottom+21,"text-anchor":i===0?"start":i===4?"end":"middle",
      fill:"#b1c7d0","font-size":narrow?13:11},narrow?displayTime(t).slice(0,10):displayTime(t).slice(0,16)));
    if(narrow && i%2===0 && (a!==b || i===0)) svg.append(shape("text",{x:x(t),y:bottom+38,
      "text-anchor":i===0?"start":i===4?"end":"middle",fill:"#b1c7d0","font-size":13},displayTime(t).slice(11,16)));
  }
  let d="";
  for(const r of series) {
    if(r[key]===null) continue;
    const px=x(r.time),py=y(r[key]);
    d+=(r.gap || !d?"M":"L")+px.toFixed(2)+" "+py.toFixed(2)+" ";
    if(errors && r.power_uncertainty_kw!==null) {
      const u=r.power_uncertainty_kw;
      svg.append(shape("path",{d:"M"+px+" "+y(r[key]+u)+"V"+y(r[key]-u),stroke:"#a1d9d2",opacity:.55}));
    }
    if(r.gap || series.length===1) svg.append(shape("circle",{cx:px,cy:py,r:2.5,fill:"#65dfc8"}));
  }
  svg.append(shape("path",{d,fill:"none",stroke:key==="power_kw"?"#65dfc8":"#ffca70","stroke-width":2}));
  return svg;
}
function drawCharts() {
  $("power-chart").replaceChildren(chart("power_kw"));
  $("energy-chart").replaceChildren(chart("energy"));
}
function zoom(factor) {
  if(!domain || !full || full[0]===full[1] || !worker) return;
  const mid=focus??(domain[0]+domain[1])/2, half=Math.max(500,(domain[1]-domain[0])*factor/2);
  let a=mid-half,b=mid+half;
  if(a<full[0]) {b+=full[0]-a;a=full[0];}
  if(b>full[1]) {a-=b-full[1];b=full[1];}
  domain=[Math.max(full[0],a),Math.min(full[1],b)];
  worker.postMessage({type:"view",start:domain[0],end:domain[1]});
}
$("zoom-in").onclick=()=>zoom(.5);
$("zoom-out").onclick=()=>zoom(2);
$("reset").onclick=()=>{if(full && worker) {focus=null;domain=[...full];worker.postMessage({type:"view",start:full[0],end:full[1]});}};
$("errors").onchange=()=>{if(summary) drawCharts();};
$("power-chart").addEventListener("click",e=>{
  const svg=$("power-chart").querySelector("svg");
  if(!svg || !domain || !worker || pointPending) return;
  const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;
  const x=p.matrixTransform(svg.getScreenCTM().inverse()).x;
  const fraction=Math.max(0,Math.min(1,(x-78)/(Number(svg.getAttribute("data-right"))-78)));
  focus=domain[0]+fraction*(domain[1]-domain[0]);
  pointPending=true; worker.postMessage({type:"point",time:focus});
});
$("point-slider").addEventListener("input",()=>{
  if(!domain || !worker) return;
  focus=domain[0]+Number($("point-slider").value)/1000*(domain[1]-domain[0]);
  worker.postMessage({type:"point",time:focus});
});
if(typeof window!=="undefined") {
  let resizeTimer;
  window.addEventListener("resize",()=>{
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(()=>{if(summary) drawCharts();},150);
  });
}
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{
  document.querySelectorAll("[data-tab]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));
  document.querySelectorAll(".view").forEach(v=>v.hidden=v.id!==b.dataset.tab);
});
function download(blob,name) {
  const url=URL.createObjectURL(blob), a=element("a");
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function serialize(id) {return new XMLSerializer().serializeToString($(id).querySelector("svg"));}
function png(id,name) {
  if(!summary || !$(id).querySelector("svg")) return;
  const url=URL.createObjectURL(new Blob([serialize(id)],{type:"image/svg+xml"})), img=new Image();
  img.onload=()=>{
    try {
      const canvas=element("canvas");canvas.width=1800;canvas.height=640;
      canvas.getContext("2d").drawImage(img,0,0,1800,640);
      canvas.toBlob(b=>{if(b) download(b,name);else $("status").textContent="PNG export failed.";},"image/png");
    } catch { $("status").textContent="PNG export failed."; }
    finally {URL.revokeObjectURL(url);}
  };
  img.onerror=()=>{URL.revokeObjectURL(url);$("status").textContent="PNG export failed.";};
  img.src=url;
}
$("csv-export").onclick=()=>{if(worker && summary) worker.postMessage({type:"csv"});};
$("power-export").onclick=()=>png("power-chart","power.png");
$("energy-export").onclick=()=>png("energy-chart","energy.png");
$("report-export").onclick=()=>{
  if(!summary) return;
  const doc=document.implementation.createHTMLDocument("Solar Observatory report");
  const policy=doc.createElement("meta");
  policy.setAttribute("http-equiv","Content-Security-Policy");
  policy.setAttribute("content","default-src 'none'; base-uri 'none'; form-action 'none'");
  doc.head.append(policy);
  const add=(tag,text)=>{const n=doc.createElement(tag);n.textContent=text;doc.body.append(n);return n;};
  add("h1","Solar Observatory");add("p","hesam");
  for(const [k,v] of qualityItems()) add("p",k+" · "+v);
  add("p","Energy (kWh): "+fmt(summary.energy));
  add("p","Peak power (kW): "+fmt(summary.peak));
  add("p","Sample mean (kW): "+fmt(summary.mean));
  add("p","Time-weighted mean (kW): "+fmt(summary.timeMean));
  add("p","PR: "+fmt(summary.pr));
  add("p","Uncertainty assumes standard (1σ) power errors with a common nonnegative pairwise correlation.");
  add("p","Coverage is valid duration divided by the observed timestamp span, including the final interval in interval mode.");
  add("p","Charts show the current zoom. Time zone: "+zone);
  for(const id of ["power-chart","energy-chart"]) {
    const source=$(id).querySelector("svg"); if(source) doc.body.append(doc.importNode(source,true));
  }
  add("h2","Temperature and irradiance bands");
  for(const b of summary.bins) add("p",b.temperature+" °C · POA "+b.poa+" · "+fmt(b.sum/b.count)+" kW · n="+b.count);
  download(new Blob(["<!doctype html>"+doc.documentElement.outerHTML],{type:"text/html;charset=utf-8"}),"solar-report.html");
};
