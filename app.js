"use strict";
const $ = id => document.getElementById(id);
let run, fits, frameIndex = 0, playing = false, previousTime = 0, animation;
let unit = $("unit").value, worker = null, selectedCars = new Set();
const unitsPerMetre = () => unit === "km" ? .001 : 1;
const number = x => Number(x.toPrecision(5)).toString();
let revision = 0, recalcTimer, activeKey = "";
let lastSpectrum = null, comparison = null, selectedTime = 0;
let densityImages = null, probeCell = null, historyCache = null;
let fitKey = "";
const distance = metres => number(metres * unitsPerMetre());
const palette = ["#e7895a","#edac7c","#e0caa2","#ccd7b6","#8cccc0","#55baa4","#27998e"];
function color(u) {
  const d = u / run.u0 - 1;
  const level = d < -.08 ? 0 : d < -.012 ? 1 : d < -.002 ? 2 : d < .002 ? 3 : d < .012 ? 4 : d < .08 ? 5 : 6;
  return palette[level];
}
function surface(id) {
  const canvas = $(id), W = canvas.clientWidth, H = canvas.clientHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(W * ratio) || canvas.height !== Math.round(H * ratio)) {
    canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(W ? canvas.width/W : ratio, 0, 0, H ? canvas.height/H : ratio, 0, 0);
  ctx.clearRect(0, 0, W, H);
  return {ctx, W, H};
}
function stroke(c, x, y, xx, yy, ink, width = 1) {
  c.beginPath(); c.strokeStyle = ink; c.lineWidth = width; c.moveTo(x, y); c.lineTo(xx, yy); c.stroke();
}
function dot(c, x, y, r, fill, outline) {
  c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fillStyle = fill; c.fill();
  if (outline) {c.strokeStyle = outline; c.lineWidth = 2; c.stroke();}
}
function label(c, str, x, y, align = "left", ink = "#536858", font = "11px system-ui") {
  c.font = font; c.textAlign = align; c.fillStyle = ink; c.fillText(str, x, y);
}
function ring() {
  const {ctx: c, W, H} = surface("ring"), f = run.frames[frameIndex];
  const x = W / 2, y = H / 2, r = Math.min(W / 2 - 21, H / 2 - 20);
  for (const offset of [-9, 9]) {
    c.strokeStyle = "#4b6557"; c.lineWidth = 1;
    c.beginPath(); c.arc(x, y, r + offset, 0, 2 * Math.PI); c.stroke();
  }
  if (run.evolution && WaveModel.detectedWaves(run,f)) {
    const angle = position => 2*Math.PI*position/run.p.L - Math.PI/2;
    c.strokeStyle="#ffcf71"; c.lineWidth=4; c.beginPath();
    for (let j=0; j<run.p.N; j++) {
      if (f.u[j]>=f.slowCut) continue;
      const start=angle(f.x[j]), end=angle(j+1<run.p.N ? f.x[j+1] : f.x[0]+run.p.L);
      c.moveTo(x+(r+12)*Math.cos(start),y+(r+12)*Math.sin(start));
      c.arc(x,y,r+12,start,end);
    }
    c.stroke();
  }
  for (let i = 0; i < 60; i++) {
    const a = i * Math.PI / 30;
    stroke(c, x + (r - 13) * Math.cos(a), y + (r - 13) * Math.sin(a),
      x + (r - (i % 5 === 0 ? 18 : 15)) * Math.cos(a), y + (r - (i % 5 === 0 ? 18 : 15)) * Math.sin(a), "#516e60");
  }
  function drawCar(j, selected) {
    const a = 2 * Math.PI * f.x[j] / run.p.L - Math.PI / 2;
    dot(c, x + r * Math.cos(a), y + r * Math.sin(a), selected ? 4.7 : Math.max(1, Math.min(4.2, 200 / run.p.N)),
      color(f.u[j]), selected ? "#ffffff" : undefined);
  }
  for (let j = 0; j < run.p.N; j++) if (!selectedCars.has(j)) drawCar(j, false);
  for (const j of selectedCars) drawCar(j, true);
  label(c, f.t + " s", x, y + 4, "center", "#f5f2d9", "36px Georgia");
  label(c, "SIMULATION TIME", x, y + 24, "center", "#bed1c3", "10px ui-monospace, monospace");
}

function pickCar(event) {
  if (!run) return;
  const canvas = $("ring"), box = canvas.getBoundingClientRect();
  const x = event.clientX - box.left - box.width / 2, y = event.clientY - box.top - box.height / 2;
  const radius = Math.min(box.width / 2 - 21, box.height / 2 - 20);
  let bestDistance = 14, chosen = null;
  run.frames[frameIndex].x.forEach((position, j) => {
    const angle = 2 * Math.PI * position / run.p.L - Math.PI / 2;
    const d = Math.hypot(x - radius * Math.cos(angle), y - radius * Math.sin(angle));
    if (d < bestDistance) {chosen = j; bestDistance = d;}
  });
  if (chosen === null) return;
  const ids = new Set($("brakedCars").value.split(",").map(v => v.trim()).filter(Boolean).map(Number));
  if (ids.has(chosen)) ids.delete(chosen); else ids.add(chosen);
  $("brakedCars").value = Array.from(ids).sort((a,b) => a-b).join(", ");
  refreshSettings($("brakedCars"));
}
function plotWindow(W,H,windowValue) {
  const {p,frames} = run, t = frames[frameIndex].t;
  const duration = windowValue === "full" ? p.endTime : Math.min(Number(windowValue),p.endTime);
  const tMin = Math.max(0,t-duration), tMax = tMin+duration;
  const left = W<270 ? 42 : 62, right = W-(W<270 ? 12 : 19), top = 12, bottom = H-40;
  const timeX = time => left + (right-left)*(time-tMin)/duration;
  const positionY = position => bottom - (bottom-top)*position/p.L;
  return {left,right,top,bottom,t,tMin,tMax,timeX,positionY};
}
// The final output interval may be shorter than the regular sampling interval.
function sampleCoordinate(time) {
  const {frames,p} = run, last = frames.length - 1;
  if (last === 0) return 0;
  const before = frames[last-1].t;
  if (time <= before) return Math.max(0,time) / p.sampleEvery;
  return last - 1 + Math.min(1,(time-before)/(frames[last].t-before));
}
function spaceTimeAxes(c,W,H,view,grid,roadLength=run.p.L) {
  const {left,right,top,bottom,tMin,tMax,timeX,positionY} = view;
  const ticks=W<270 ? 2 : 4;
  for (let i = 0; i <= ticks; i++) {
    const pos=i*roadLength/ticks, time=tMin+i*(tMax-tMin)/ticks;
    const x=timeX(time), y=positionY(pos);
    if (grid) {stroke(c,x,top,x,bottom,"#dde2d6"); stroke(c,left,y,right,y,"#dde2d6");}
    label(c,number(time),x,bottom+15,"center");
    label(c,distance(pos),left-6,y+3,"right");
  }
  c.save(); c.translate(W<270 ? 9 : 14,(top+bottom)/2); c.rotate(-Math.PI/2);
  label(c,"Road position ("+unit+")",0,0,"center"); c.restore();
  label(c,"Time (s)",(left+right)/2,H-5,"center");
}
function historyPlot() {
  const {ctx:c,W,H}=surface("history"), {p,frames}=run;
  const windowValue=$("trajectoryWindow").value, view=plotWindow(W,H,windowValue);
  const {left,right,top,bottom,t,tMin,tMax,timeX,positionY}=view;
  $("historyWindow").textContent = tMin + "–" + tMax + " s";
  if (!W || !H) return;
  spaceTimeAxes(c,W,H,view,true);
  const canvas=$("history");
  let paths=c, first=Math.floor(sampleCoordinate(tMin));
  if (tMin===0) {
    // Append paths to their own bitmap. The visible plot is never copied back into history.
    if (!historyCache || historyCache.run!==run || historyCache.tMax!==tMax ||
        historyCache.windowValue!==windowValue || historyCache.width!==W || historyCache.height!==H ||
        historyCache.image.width!==canvas.width || historyCache.image.height!==canvas.height || historyCache.last>frameIndex) {
      const image=document.createElement("canvas");
      image.width=canvas.width; image.height=canvas.height;
      historyCache={run,tMax,width:W,height:H,last:0,image,windowValue};
    }
    paths=historyCache.image.getContext("2d");
    paths.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);
    first=historyCache.last;
  }

  const every=Math.max(1,Math.round(p.N/65));
  const shown=[];
  for (let j=0; j<p.N; j+=every) if (!selectedCars.has(j)) shown.push(j);
  for (const j of selectedCars) shown.push(j);
  // Compress the strokes with the time axis while keeping the same car IDs in every window.
  const laps=run.u0*(tMax-tMin)/p.L;
  const pixelsBetweenPasses=(right-left)/(shown.length*laps);
  const lineWidth=windowValue==="full" ? Math.max(.25,Math.min(1.05,.75*pixelsBetweenPasses)) : 1.05;
  $("trajectoryNote").textContent=shown.length<p.N
    ? "Showing "+shown.length+" of "+p.N+" trajectories. Dots mark the current time."
    : "Dots follow the cars at the current time.";

  paths.save(); paths.beginPath(); paths.rect(left,top,right-left,bottom-top); paths.clip();
  for (let i = first + 1; i <= frameIndex; i++) {
    const before = frames[i - 1], after = frames[i], startX = timeX(before.t), endX = timeX(after.t);
    for (const j of shown) {
      const x1 = ((before.x[j] % p.L) + p.L) % p.L;
      const x2 = x1 + after.x[j] - before.x[j];
      const ink = selectedCars.has(j) ? "#193c35" : color(after.u[j]), w = selectedCars.has(j) ? 1.7 : lineWidth;
      const turns = Math.floor(x2 / p.L);
      for (let turn = Math.min(0, turns); turn <= Math.max(0, turns); turn++) {
        stroke(paths,startX,positionY(x1-turn*p.L),endX,positionY(x2-turn*p.L),ink,w);
      }
    }
  }
  paths.restore();
  if (tMin===0) {
    historyCache.last=frameIndex;
    // A native-pixel copy avoids resampling at fractional device pixel ratios.
    c.save(); c.setTransform(1,0,0,1,0,0);
    c.drawImage(historyCache.image,0,0); c.restore();
  }
  const nowX=timeX(t);
  stroke(c,nowX,top,nowX,bottom,"#8b432c",1.3);
  const current=frames[frameIndex];
  for (const j of shown) {
    const x=(current.x[j]%p.L+p.L)%p.L, selected=selectedCars.has(j);
    dot(c,nowX,positionY(x),selected ? 3.7 : 1.9,color(current.u[j]),selected ? "#193c35" : undefined);
  }
}
const densityColors = [[247,249,226],[144,210,177],[54,157,151],[31,97,131],[34,39,85]];
const colorTable = Array.from({length:256},(_,i) => {
  const x=i*(densityColors.length-1)/255, k=Math.min(Math.floor(x),densityColors.length-2);
  return densityColors[k].map((v,j)=>Math.round(v+(x-k)*(densityColors[k+1][j]-v)));
});
const densityTileWidth = 2048;
function densityTiles(data,fields) {
  const tiles=[];
  for (let first=0; first<run.frames.length; first+=densityTileWidth) {
    tiles.push(densityImage(data,fields,first,Math.min(densityTileWidth,run.frames.length-first)));
  }
  return tiles;
}
function densityImage(data,fields,first,width) {
  const canvas=document.createElement("canvas");
  canvas.width=width; canvas.height=fields.cells;
  const ctx=canvas.getContext("2d"), image=ctx.createImageData(canvas.width,canvas.height);
  for (let t=0; t<canvas.width; t++) {
    for (let i=0; i<fields.cells; i++) {
      const rho=data[(first+t)*fields.cells+i];
      const idx=fields.high===fields.low ? 128 : Math.max(0,Math.min(255,Math.round(255*(rho-fields.low)/(fields.high-fields.low))));
      const color=colorTable[idx], pixel=4*((fields.cells-1-i)*canvas.width+t);
      image.data[pixel]=color[0]; image.data[pixel+1]=color[1]; image.data[pixel+2]=color[2]; image.data[pixel+3]=255;
    }
  }
  ctx.putImageData(image,0,0);
  return canvas;
}
const densityText = rho => number(rho / unitsPerMetre());
function drawDensities() {
  const fields=run.densities;
  for (const [id,key] of [["microDensity","micro"],["macroDensity","macro"]]) {
    const {ctx:c,W,H}=surface(id), view=plotWindow(W,H,$("densityWindow").value);
    const {top,bottom,t,tMin,timeX,positionY}=view;
    if (densityImages) {
      const tiles=densityImages[key];
      c.imageSmoothingEnabled=false;
      function drawInterval(from,to) {
        if (to<=from) return;
        const start=sampleCoordinate(from)+.5, end=sampleCoordinate(to)+.5;
        const left=timeX(from), scale=(timeX(to)-left)/(end-start);
        for (let column=start; column<end;) {
          const tileIndex=Math.floor(column/densityTileWidth), img=tiles[tileIndex];
          const next=Math.min(end,(tileIndex+1)*densityTileWidth);
          c.drawImage(img,column-tileIndex*densityTileWidth,0,next-column,img.height,
            left+(column-start)*scale,top,(next-column)*scale,bottom-top);
          column=next;
        }
      }
      const last=run.frames.length-1;
      if (frameIndex===last && t % run.p.sampleEvery !== 0) {
        const split=run.frames[last-1].t;
        drawInterval(tMin,split); drawInterval(Math.max(tMin,split),t);
      } else drawInterval(tMin,t);
      // Show the actual latest sample even when little history is available.
      const x=timeX(t), img=tiles[Math.floor(frameIndex/densityTileWidth)];
      c.drawImage(img,frameIndex%densityTileWidth,0,1,img.height,x-1.5,top,3,bottom-top);
      if (probeCell!==null) dot(c,x,positionY((probeCell+.5)*fields.dx),3,"#fff","#843d28");
    }
    spaceTimeAxes(c,W,H,view,false);
  }
  $("densityUnits").textContent=fields ? "Density (veh/"+unit+")" : "";
  $("densityLow").textContent=fields ? densityText(fields.low) : "";
  $("densityHigh").textContent=fields && fields.low!==fields.high ? densityText(fields.high) : "";
  $("densityRamp").style.background=!fields ? "none" : fields.low===fields.high ? "rgb("+colorTable[128]+")" :
    "linear-gradient(90deg,"+densityColors.map(rgb=>"rgb("+rgb+")").join(",")+")";
  if (!fields) $("densityProbe").textContent=run.densityError || "Computing density fields…";
  else if (probeCell===null) $("densityProbe").textContent="Tap either map to compare both densities at the same position and time.";
  else {
    const sample=frameIndex*fields.cells+probeCell;
    $("densityProbe").textContent="x = "+distance((probeCell+.5)*fields.dx)+" "+unit+" · t = "+run.frames[frameIndex].t+
      " s · Microscopic "+densityText(fields.micro[sample])+" veh/"+unit+" · ARZ "+densityText(fields.macro[sample])+" veh/"+unit;
  }
}
function selectDensityPoint(e) {
  if (!run?.densities) return;
  const box=e.currentTarget.getBoundingClientRect(), view=plotWindow(box.width,box.height,$("densityWindow").value);
  const x=e.clientX-box.left, y=e.clientY-box.top;
  if (x<view.left || x>view.right || y<view.top || y>view.bottom) return;
  const cells=run.densities.cells;
  probeCell=Math.min(cells-1,Math.floor(cells*(view.bottom-y)/(view.bottom-view.top)));
  const t=view.tMin+(x-view.left)*(view.tMax-view.tMin)/(view.right-view.left);
  stop(); frameIndex=Math.round(sampleCoordinate(t)); renderTime();
}
function graph() {
  if (!run || $("simulator").hidden) return;
  const {ctx: c, W, H} = surface("dispersion"), left = 58, right = W - 20, top = 22, bottom = H - 37;
  const visible = r => $("allModes").checked ? r.modes : r.modes.slice(0, Math.max(10, r.fastest.m * 3));
  const current = visible(run), prior = comparison ? visible(comparison) : [];
  const physical = $("modeAxis").value === "k";
  const axis = q => physical ? q.k / unitsPerMetre() : q.m;
  const xmax = Math.max(axis(current.at(-1)), prior.length ? axis(prior.at(-1)) : 0);
  const vals = [0, ...current.map(q => q.sigma), ...prior.map(q => q.sigma), ...fits.slice(0, current.length).filter(Boolean).map(f => f.slope)];
  const low = Math.min(...vals), high = Math.max(...vals), pad = Math.max(.001, (high - low) * .09);
  const ymin = low - pad, ymax = high + pad;
  const X = x => left + (right - left) * x / xmax;
  const Y = val => bottom - (bottom - top) * (val - ymin) / (ymax - ymin);
  label(c, "Growth rate (1/s)", left, 12);
  const raw = (ymax - ymin) / 4, pow = 10 ** Math.floor(Math.log10(raw));
  const interval = (raw / pow < 1.5 ? 1 : raw / pow < 3 ? 2 : raw / pow < 7 ? 5 : 10) * pow;
  for (let y = Math.ceil(ymin / interval) * interval; y <= ymax; y += interval) {
    stroke(c, left, Y(y), right, Y(y), Math.abs(y) < 1e-10 ? "#919f92" : "#dce2d7");
    label(c, y.toFixed(3), left - 6, Y(y) + 4, "right");
  }
  const ticks = W > 630 ? 8 : 4, step = physical ? xmax / ticks : Math.max(1, Math.ceil(xmax / ticks));
  for (let i = 0; i * step <= xmax * (1 + 1e-12); i++) {
    label(c, String(Number((i * step).toPrecision(3))), X(i * step), bottom + 16, "center");
  }
  function curve(modes, ink, dashed) {
    if (!modes.length) return;
    c.beginPath(); c.strokeStyle = ink; c.lineWidth = dashed ? 1.6 : 2;
    c.setLineDash(dashed ? [5, 4] : []);
    modes.forEach((q,i) => {
      if (i === 0) c.moveTo(X(axis(q)), Y(q.sigma));
      else c.lineTo(X(axis(q)), Y(q.sigma));
    });
    c.stroke(); c.setLineDash([]);
    if (!dashed || modes.length === 1) for (const q of modes) dot(c, X(axis(q)), Y(q.sigma), 2.3, ink);
  }
  curve(prior, "#7d8378", true);
  curve(current, "#177d72", false);
  for (const q of current) if (fits[q.m-1]) dot(c, X(axis(q)), Y(fits[q.m-1].slope), 3.2, "#fdfcf6", "#ad5134");
  label(c, physical ? "Wavenumber (rad/" + unit + ")" : "Mode number, m", (left + right) / 2, H - 4, "center");
}
const slowRegions = n => n+" slow region"+(n===1 ? "" : "s");
function summarizeWaves() {
  const {frames,evolution:e,onset}=run, last=frames.at(-1), first=frames[onset];
  $("observed").textContent=first ? (first.dominant===null ? "Tied modes" : "m = "+first.dominant) : "Undetected";
  $("observedNote").textContent=first ? slowRegions(first.bands)+" at "+first.t+" s" :
    "Below threshold through "+last.t+" s";
  $("endLabel").textContent="At end · "+last.t+" s";
  $("endWaves").textContent=e.status==="persistent" ? e.count+" persistent wave"+(e.count===1 ? "" : "s") :
    e.count ? slowRegions(e.count) : "None detected";
  const window=e.from+"–"+last.t+" s";
  const notes={
    persistent:"Count and strength persist over "+window+".",
    changingCount:"Count changes over "+window+".",
    changingStrength:"Count holds, strength varies over "+window+".",
    short:"The persistence check needs "+e.windowSeconds+" s of samples.",
    faded:"The disturbance fell below the detection threshold.",
    unreached:"Speed variation stayed below the detection threshold."
  };
  $("endNote").textContent=notes[e.status];
}
function renderTime() {
  const t=run.frames[frameIndex].t;
  $("time").value=t;
  $("clock").textContent=t+" s";
  if (run.frames.length>1) {
    selectedTime=t;
    updateFits();
    const f=run.frames[frameIndex], count=WaveModel.detectedWaves(run,f);
    $("waveClock").textContent="At playback · "+f.t+" s";
    $("bands").textContent=slowRegions(count);
    $("bandsNote").textContent=count ? (f.dominant===null ? "Several speed modes tied" : "Dominant mode m = "+f.dominant) : "Below the detection threshold";
  }
  if (!$("simulator").hidden) {ring(); historyPlot(); drawDensities();}
}
function fitInterval() {
  const value=$("fit").value;
  if (value==="full") return [0,run.p.endTime];
  const [start,end]=value.split(",").map(Number);
  return [start,Math.min(end,run.p.endTime)];
}
function rateText(rate) {
  const small = rate !== 0 && Math.abs(rate) < 0.00001;
  return (small ? rate.toExponential(2) : rate.toFixed(5)) + " s⁻¹";
}
function showPredictedRate() {
  const {m, sigma} = run.fastest;
  $("rateMode").textContent = "Mode " + m + (sigma > 0 ? " · Fastest predicted growth" :
    sigma < 0 ? " · Slowest predicted decay" : " · Neutral in linear theory");
  $("predictedRate").textContent = rateText(sigma);
}
function updateFits() {
  if (!run || run.frames.length < 2) return;
  const [start, end] = fitInterval();
  const through=Math.min(end,run.frames[frameIndex].t);
  const thirdIndex=Math.ceil(start/run.p.sampleEvery)+2;
  const firstFitTime=run.frames[thirdIndex]?.t;
  const enoughSamples=firstFitTime!==undefined && firstFitTime<=end;
  const ready=enoughSamples && through>=firstFitTime;
  const key=[start,end,ready ? through : "waiting"].join("/");
  if (key===fitKey) return;
  fitKey=key;
  fits = ready ? WaveModel.fitRates(run,start,through) : run.modes.map(()=>null);
  const {m, sigma} = run.fastest, fit = fits[m - 1];
  const spatialBrake = WaveModel.hasSpatialBrake(run.p);
  let display, note;
  if (!enoughSamples) {
    display = "Too few samples";
    note = "Fewer than three samples in this fit window by " + run.p.endTime + " s.";
  } else if (!spatialBrake) {
    display = "No speed variation to fit";
    note = "The initial speeds are identical, so the brake does not excite a spatial mode.";
  } else if (!ready) {
    display = "Waiting for samples";
    note = "Play or move the time slider to " + firstFitTime + " s for the first estimate, or to " + end + " s for the full fit window.";
  } else {
    display = fit ? rateText(fit.slope) : "Too small to fit";
    note = fit ? "Slope of log speed amplitude from " + start + " to " + through + " s" +
      (fit.r2 == null ? "." : " (R² = " + fit.r2.toFixed(4) + ").") :
      "Mode " + m + " falls below the amplitude threshold for fitting in this window.";
    if (run.onset !== null && through >= run.frames[run.onset].t) note += " This window includes samples at or after wave onset.";
  }
  $("measuredRate").textContent = display;
  $("rateNote").textContent = note;
  const initial = run.frames[0].amplitudes;
  const seeded = run.modes.filter(q => q.sigma > 0 && initial[q.m - 1] > 1e-10)
    .reduce((best, q) => !best || q.sigma > best.sigma ? q : best, null);
  if (spatialBrake && sigma > 0 && seeded?.m !== m) {
    $("rateNote").textContent += seeded ? " The fastest growing mode seeded by this brake pattern is m = " +
      seeded.m + "." : " This initial condition has no growing speed mode above the amplitude floor.";
  }
  graph();
}
function stop() {
  cancelAnimationFrame(animation); playing = false;
  $("play").textContent = "Play"; $("play").setAttribute("aria-label", "Play from selected time");
}
function start() {
  if (frameIndex === run.frames.length - 1) frameIndex = 0;
  previousTime = performance.now(); playing = true; $("play").textContent = "Pause"; $("play").setAttribute("aria-label", "Pause playback");
  function tick(now) {
    const steps = Math.floor((now - previousTime) / 80);
    if (steps > 0) {
      frameIndex = Math.min(run.frames.length - 1, frameIndex + steps);
      previousTime += steps * 80; renderTime();
    }
    if (frameIndex === run.frames.length - 1) stop();
    else animation = requestAnimationFrame(tick);
  }
  renderTime(); animation = requestAnimationFrame(tick);
}
function renderUnits() {
  if (!run) return;
  showPredictedRate();
  const {p,u0} = run, gap = p.L / p.N, fast = run.fastest;
  $("gap").textContent = number(gap) + " m" + (unit === "km" ? " · " + distance(gap) + " km" : "");
  const speed = u => number(u) + " m/s" + (unit === "km" ? " · " + distance(u) + " km/s" : "");
  $("free").textContent = speed(u0);
  $("slowed").textContent = selectedCars.size ? speed((1 - p.brakeFraction) * u0) : "No cars selected";
  $("mass").textContent = number(p.mass) + " veh/particle";
  $("ringScale").textContent = p.N + (p.massMode === "physical" ? " cars · " : " particles · ") + distance(p.L) + " " + unit;
  $("predictionNote").textContent = fast.sigma > 0 ? "Wavelength " + distance(p.L / fast.m) + " " + unit :
    fast.sigma < 0 ? "All nonzero modes decay" : "Largest growth rate is zero";
  $("brakeHint").textContent = "Tap cars on the ring or enter IDs 0–" + (p.N-1) + ". " + selectedCars.size + " selected.";
  const prev = comparison?.p;
  $("comparison").textContent = prev ? "Dashed line · Previous prediction for N = " + prev.N + ", L = " +
    distance(prev.L) + " " + unit + ", ρ̄ = " + number(prev.rho / unitsPerMetre()) + " veh/" + unit : "";
  graph(); renderTime();
}
function setStatus(message, error = false) {
  $("status").textContent = message;
  $("status").className = error ? "error" : "";
}
function setPlaybackAvailable(available) {
  for (const id of ["brake","play","time","fit","export","goEnd"]) $(id).disabled = !available;
  $("jump").disabled = !available || run.onset === null;
}
function cancelCalculation() {
  ++revision;
  clearTimeout(recalcTimer);
  if (worker) {worker.onmessage = null; worker.onerror = null; worker.terminate(); worker = null;}
  $("cancel").hidden = true;
}
function clearWaveSummary() {
  $("waveClock").textContent="At playback time"; $("endLabel").textContent="At end of run";
  $("endWaves").textContent="—"; $("endNote").textContent="";
}
function clearRun(message) {
  clearWaveSummary();
  run = null; activeKey = ""; selectedCars.clear();
  historyCache=null; densityImages=null; probeCell=null;
  setPlaybackAvailable(false);
  for (const id of ["prediction","observed","bands","gap","free","slowed","mass","clock","predictedRate","measuredRate"]) $(id).textContent = "—";
  $("rateMode").textContent = "Growth-rate comparison";
  for (const id of ["predictionNote","observedNote","bandsNote","rateNote","ringScale","historyWindow","comparison"]) $(id).textContent = "";
  $("brakeHint").textContent = "Enter valid settings to select cars on the ring.";
  $("time").value = 0;
  for (const id of ["ring","history","dispersion","microDensity","macroDensity"]) surface(id);
  for (const id of ["densityUnits","densityLow","densityHigh","densityProbe"]) $(id).textContent="";
  $("densityRamp").style.background="none";
  setStatus(message, true);
}
const fieldNumber = value => Number(value.toPrecision(15)).toString();
function linkFields(changed, committed = false) {
  const physical = $("massMode").value === "physical", n = Number($("particles").value);
  $("countLabel").textContent = physical ? "Number of cars" : "Number of particles";
  $("lengthLabel").textContent = "Ring length (" + unit + ")";
  $("densityLabel").textContent = "Mean density (veh/" + unit + ")";
  $("holdControl").hidden = !physical;
  $("relation").textContent = physical ? "Mean density = car count ÷ ring length. Each car represents one vehicle." :
    "Choose the mean density. At fixed ring length, changing particle count changes the mass each particle represents.";
  $("densityFeedback").textContent = "";
  if (!physical) return;
  const length = $("length"), density = $("density");
  if (changed === density) {
    const requested = Number(density.value);
    if ($("densityHold").value === "count") {
      length.value = Number.isSafeInteger(n) && n >= 2 && requested > 0 ? fieldNumber(n / requested) : "";
    } else if (requested > 0 && Number(length.value) > 0) {
      const count = Math.max(2, Math.round(requested * Number(length.value)));
      if (!Number.isSafeInteger(count)) throw new Error("The requested car count is too large.");
      $("particles").value = String(count);
      const realized = count / Number(length.value);
      if (Math.abs(realized - requested) > 1e-12 * realized) {
        $("densityFeedback").textContent = count + " whole cars give " + fieldNumber(realized) + " veh/" + unit +
          " on this ring (requested " + fieldNumber(requested) + ").";
      }
      if (committed) density.value = fieldNumber(realized);
    } else {
      throw new Error("Enter a positive ring length and mean density.");
    }
  } else {
    density.value = Number.isInteger(n) && n >= 2 && Number(length.value) > 0 ? fieldNumber(n / Number(length.value)) : "";
  }
}
function switchUnit() {
  const newUnit = $("unit").value;
  if (unit === newUnit) return;
  const factor = newUnit === "km" ? .001 : 1;
  const length = $("length"), density = $("density");
  if (length.value) length.value = fieldNumber(Number(length.value) * factor / unitsPerMetre());
  if (density.value) density.value = fieldNumber(Number(density.value) * unitsPerMetre() / factor);
  unit = newUnit;
  linkFields(); renderUnits();
}
function previewExperiment(settings) {
  clearWaveSummary();
  const {p, u0, state} = WaveModel.initialState(settings), modes = WaveModel.spectrum(p);
  const fastest = modes.reduce((a,b) => a.sigma > b.sigma ? a : b);
  if (lastSpectrum) {
    const prev = lastSpectrum.p;
    if (p.N !== prev.N || p.L !== prev.L || p.rho !== prev.rho) comparison = lastSpectrum;
    else if (p.brakeFraction !== prev.brakeFraction || String(p.brakedCars) !== String(prev.brakedCars)) comparison = null;
  }
  run = {p,u0,modes,fastest,onset:null,frames:[{t:0,x:state.subarray(0,p.N),u:state.subarray(p.N)}]};
  historyCache=null; densityImages=null; probeCell=null;
  selectedCars = new Set(p.brakedCars); frameIndex = 0; fits = modes.map(() => null);
  fitKey="";
  $("measuredRate").textContent = "Calculating…";
  $("prediction").textContent = fastest.sigma > 0 ? "m = " + fastest.m : "None";
  for (const id of ["observed","bands"]) $(id).textContent = "…";
  for (const id of ["observedNote","bandsNote","rateNote"]) $(id).textContent = "";
  $("brake").textContent = !selectedCars.size || p.brakeFraction===0 ? "Run uniform flow" :
    selectedCars.size===1 ? "Brake one car" : "Brake "+selectedCars.size+" cars";
  $("time").max=p.endTime; $("time").step=p.endTime % p.sampleEvery === 0 ? p.sampleEvery : "any";
  setPlaybackAvailable(false); renderUnits();
  setStatus("Updating trajectories and measured growth rates…");
}
function finishExperiment(result) {
  run = result;
  run.evolution = WaveModel.waveEvolution(run);
  summarizeWaves();
  if (run.densities) densityImages={micro:densityTiles(run.densities.micro,run.densities),macro:densityTiles(run.densities.macro,run.densities)};
  lastSpectrum = {p:run.p, modes:run.modes, fastest:run.fastest};
  frameIndex = Math.round(sampleCoordinate(selectedTime));
  const fitSelect=$("fit");
  for (const option of fitSelect.options) {
    if (option.value==="full") continue;
    const [start,end]=option.value.split(",").map(Number);
    const through=Math.min(end,run.p.endTime);
    option.disabled=!(run.frames[Math.ceil(start/run.p.sampleEvery)+2]?.t <= through);
    option.textContent=start+"–"+(option.disabled ? end : through)+" s";
  }
  if (fitSelect.selectedOptions[0].disabled) fitSelect.value="full";
  setPlaybackAvailable(true); renderUnits(); setStatus("");
}
function computeExperiment(model,settings) {
  const result=model.simulate(settings);
  try {result.densities=buildDensityFields(result,model.equilibrium);}
  catch (err) {result.densityError=err.message;}
  return result;
}
function simulateSettings(settings, version) {
  if (version !== revision) return;
  const success = result => {
    if (version !== revision) return;
    cancelCalculation(); finishExperiment(result);
  };
  const fail = message => {
    if (version !== revision) return;
    cancelCalculation(); clearRun(message);
  };
  function fallback(message) {
    if (version!==revision) return;
    if (settings.N>192 || settings.L/settings.N<5) {fail(message);return;}
    try {success(computeExperiment(WaveModel,settings));} catch (err) {fail(err.message);}
  }
  if (typeof Worker === "undefined") {fallback("This run needs a browser with background worker support."); return;}
  let url;
  try {
    const source = [createWaveModel,reconstructDensity,solveArzDensity,buildDensityFields,computeExperiment].map(f=>f.toString()).join("\n")+
      "\nself.onmessage = e => {try {const r = computeExperiment(createWaveModel(),e.data);" +
      "const buffers = r.frames.flatMap(f => [f.x.buffer, f.u.buffer, ...(f.amplitudes.buffer ? [f.amplitudes.buffer] : [])]);" +
      "if(r.densities) buffers.push(r.densities.micro.buffer,r.densities.macro.buffer);" +
      "self.postMessage({run:r}, buffers);} catch (err) {self.postMessage({error:err.message});}}";
    url = URL.createObjectURL(new Blob([source], {type:"text/javascript"}));
    worker = new Worker(url);
    worker.onmessage = e => e.data.error ? fail(e.data.error) : success(e.data.run);
    worker.onerror = e => fallback(e.message || "The simulation could not finish.");
    worker.postMessage(settings); $("cancel").hidden = false;
  } catch (err) {fallback(err.message);}
  finally {if (url) URL.revokeObjectURL(url);}
}
function refreshSettings(changed, immediate = false, committed = false) {
  try {
    linkFields(changed, committed);
    const N = Number($("particles").value), L = Number($("length").value) / unitsPerMetre();
    const massMode = $("massMode").value;
    const rho = massMode === "physical" ? N/L : Number($("density").value) * unitsPerMetre();
    const ids = $("brakedCars").value.trim();
    if (ids && !/^\d+(?:\s*,\s*\d+)*\s*,?$/.test(ids)) throw new Error("Separate whole car IDs with commas.");
    let brakedCars = ids.split(",").map(s => s.trim()).filter(Boolean).map(Number);
    const countEdited = changed === $("particles") || (changed === $("density") && massMode === "physical" && $("densityHold").value === "length");
    if (countEdited && N >= 2 && Number.isSafeInteger(N) && brakedCars.some(id => id >= N)) {
      const removed = brakedCars.filter(id => id >= N);
      brakedCars = brakedCars.filter(id => id < N);
      if (committed) {
        $("brakedCars").value = brakedCars.join(", ");
        $("densityFeedback").textContent += " Removed brake IDs outside the new car count: " + removed.join(", ") + ".";
      }
    }
    if ($("reduction").value === "") throw new Error("Enter a speed reduction between 0% and 100%.");
    const endTime=Number($("endTime").value);
    if (!Number.isFinite(endTime) || endTime<=0) throw new Error("Enter an end time greater than zero seconds.");
    const frameCount=Math.ceil(endTime/WaveModel.defaults.sampleEvery)+1;
    // Include both floating-point density fields and their RGBA canvas copies.
    if (frameCount*(N*20+384*16)>192*1024**2) throw new Error("This run exceeds the browser memory budget. Shorten the end time or choose fewer cars.");
    const settings = {N,L,rho,massMode,brakedCars,endTime,brakeFraction:Number($("reduction").value)/100};
    const key = JSON.stringify(settings);
    if (activeKey === key) return;
    stop(); cancelCalculation(); previewExperiment(settings); activeKey = key;
    const version = revision;
    if (immediate) simulateSettings(settings,version);
    else recalcTimer = setTimeout(() => simulateSettings(settings,version),160);
  } catch (err) {
    stop(); cancelCalculation(); clearRun(err.message);
  }
}
function csv() {
  const [fitStart, fitEnd] = fitInterval();
  const fullFits=WaveModel.fitRates(run,fitStart,fitEnd);
  const params = Object.keys(run.p);
  const columns = ["time_s","mode","k_rad_per_m","predicted_per_s","amplitude_m_per_s","fit_start_s","fit_end_s",
    "fitted_per_s","r_squared","speed_std_m_per_s","dominant_mode","slow_regions","onset_sample",...params];
  const config = params.map(key => key === "brakedCars" ? run.p.brakedCars.join(" ") : run.p[key]).join(",");
  const chunks = [columns.join(",") + "\n"];
  run.frames.forEach((f, i) => {
    const rows = run.modes.map(({m,k,sigma}, j) => [f.t,m,k,sigma,f.amplitudes[j],fitStart,fitEnd,
      fullFits[j]?.slope,fullFits[j]?.r2,f.rms,f.dominant,f.bands,i === run.onset ? 1 : 0,config].join(","));
    chunks.push(new Blob([rows.join("\n") + "\n"]));
  });
  const url = URL.createObjectURL(new Blob(chunks, {type:"text/csv;charset=utf-8"}));
  const a = document.createElement("a"); a.href = url; a.download = "ring-N" + run.p.N + "-rho" + run.p.rho + ".csv";
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
$("brake").onclick = () => {stop(); frameIndex = 0; start();};
$("play").onclick = () => playing ? stop() : start();
$("time").oninput = () => {stop(); frameIndex = Math.round(sampleCoordinate(Number($("time").value))); renderTime();};
$("time").onkeydown = e => {
  const offset={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1}[e.key];
  if (!offset || !run || $("time").disabled) return;
  e.preventDefault(); stop();
  frameIndex=Math.max(0,Math.min(run.frames.length-1,frameIndex+offset)); renderTime();
};
$("jump").onclick = () => {if (run.onset !== null) {stop(); frameIndex = run.onset; renderTime();}};
$("goEnd").onclick = () => {stop(); frameIndex=run.frames.length-1; renderTime();};
$("setup").onsubmit = e => {e.preventDefault(); refreshSettings(document.activeElement, false, true);};
function editSettings(e) {
  if (e.target === $("unit")) switchUnit();
  else refreshSettings(e.target, false, e.type === "change");
}
$("setup").oninput = editSettings;
$("setup").onchange = editSettings;
$("cancel").onclick = () => {
  cancelCalculation(); clearRun("Calculation cancelled. Edit a value or press Enter in a field to recalculate.");
};
$("modeAxis").onchange = graph; $("ring").onclick = pickCar;
$("trajectoryWindow").onchange=()=>{if(run) historyPlot();};
$("densityWindow").onchange=()=>{if(run) drawDensities();};
$("microDensity").onclick=selectDensityPoint; $("macroDensity").onclick=selectDensityPoint;
$("fit").onchange = updateFits; $("allModes").onchange = graph; $("export").onclick = csv;
window.addEventListener("resize", () => {if (run) {renderTime(); graph();}});
refreshSettings(null, true);

const tabPanels = ["simulator","convergence","methods"];
let refinement = null, refinementKey = "";

let viscosity = null, viscosityWorker = null;
const curveColors = ["#087c74","#b6512c","#5558a3","#9b7215","#b04578","#366998","#71873d"];
const particleLabel = n => "N = "+n.toLocaleString("en-US");

function createMapPanels(prefix,names) {
  $(prefix+"Maps").innerHTML = names.map((name,i)=>'<section class="light card"><div class="panelhead"><h3>'+
    name+'</h3></div><canvas role="img" id="'+prefix+'Map'+i+'" aria-label="'+name+
    ' density, time on the horizontal axis and road position on the vertical axis"></canvas></section>').join("");
}
function densityMap(density) {
  let min=Infinity, max=-Infinity;
  for (const rho of density) {min=Math.min(min,rho); max=Math.max(max,rho);}
  return {density,min,max};
}
function plotModes(limit) {
  // Keep every low mode, then sample exact integer modes across very long spectra.
  const modes=Array.from({length:Math.min(100,limit)},(_,i)=>i+1);
  const extra=Math.min(500,limit-modes.length);
  for (let j=1;j<=extra;j++) modes.push(100+Math.round((limit-100)*j/extra));
  return modes;
}
function drawGrowth(prefix) {
  if (!refinement || $("convergence").hidden) return;
  const all = prefix==="refine", {settings:p,counts} = refinement;
  if (!all && !viscosity) return;
  const ns = all ? counts : [Number($("viscCount").value)];
  const highest = Math.floor(ns.at(-1)/2);
  const range = $(prefix+"Range").value;
  const limit = range==="all" ? highest : Math.min(Number(range),highest);
  const kMax = 2*Math.PI*limit/p.L;
  const curves = ns.map((N,i)=>({
    name:particleLabel(N),ink:all ? curveColors[i] : "#173d35",dash:!all,
    points:WaveModel.spectrum({...p,N,massMode:"fixedDensity"},plotModes(Math.min(limit,Math.floor(N/2))))
  }));
  const modes = plotModes(limit);
  (all ? [0] : viscosity.values).forEach((nu,i)=>{
    curves.push({name:all ? "ARZ" : "ν = "+nu,ink:all ? "#173d35" : curveColors[i],dash:all,
      points:modes.map(m=>{const k=2*Math.PI*m/p.L; return {k,sigma:WaveModel.arzGrowth(p,k,nu)};})});
  });
  $(prefix+"Legend").innerHTML=curves.map(v=>'<span><i style="border-color:'+v.ink+
    ';border-top-style:'+(v.dash ? 'dashed' : 'solid')+'"></i>'+v.name+'</span>').join("");
  const {ctx:c,W,H}=surface(prefix+"Growth");
  if (!W || !H) return;
  let low=0,high=0;
  for (const curve of curves) for (const {sigma} of curve.points) {
    low=Math.min(low,sigma); high=Math.max(high,sigma);
  }
  const pad=Math.max(1e-10,(high-low)*.06);
  low-=pad; high+=pad;
  const left=W<440 ? 69 : 80, right=W-24, top=15, bottom=H-44;
  const xx=k=>left+(right-left)*k/kMax, yy=a=>bottom-(bottom-top)*(a-low)/(high-low);
  const tick=v=>Number(v.toPrecision(3)).toString(), steps=W<440 ? 3 : 5;
  for (let j=0;j<=steps;j++) {
    const k=kMax*j/steps, x=xx(k);
    stroke(c,x,top,x,bottom,"#e0e4db");
    label(c,tick(k/unitsPerMetre()),x,bottom+16,"center");
  }
  for (let j=0;j<=4;j++) {
    const v=low+(high-low)*j/4, y=yy(v);
    stroke(c,left,y,right,y,"#e0e4db"); label(c,tick(v),left-7,y+4,"right");
  }
  stroke(c,left,yy(0),right,yy(0),"#728273",1.2);
  label(c,"Wavenumber (rad/"+unit+")",(left+right)/2,H-7,"center");
  c.save(); c.translate(13,(top+bottom)/2); c.rotate(-Math.PI/2);
  label(c,"Growth rate (s⁻¹)",0,0,"center"); c.restore();
  for (const curve of curves) {
    c.strokeStyle=curve.ink; c.lineWidth=curve.dash ? 2.5 : 1.8;
    c.setLineDash(curve.dash ? [7,4] : []); c.beginPath(); c.moveTo(xx(0),yy(0));
    for (const point of curve.points) c.lineTo(xx(point.k),yy(point.sigma));
    c.stroke(); c.setLineDash([]);
  }
}
function drawViscousMaps() {
  if (!viscosity || !refinement?.times) return;
  const index=refinement.counts.indexOf(Number($("viscCount").value));
  drawMapSet({...refinement,maps:[refinement.maps[index],...viscosity.maps]},"visc");
}
function drawRefinement() {
  drawGrowth("refine"); drawMapSet(refinement,"refine");
  drawGrowth("visc"); drawViscousMaps();
}
function resetViscosity() {
  if (viscosityWorker) viscosityWorker.terminate();
  viscosityWorker=null; viscosity=null;
  $("viscResults").hidden=true; $("viscStatus").textContent="";
}
function computeViscousMaps({settings,cells,times,values},emit) {
  const model=createWaveModel(), weights=projectBrake(settings,cells), u0=model.equilibrium(settings.rho,settings);
  for (const [index,nu] of values.entries()) {
    emit({status:"Computing viscous ARZ density for ν = "+nu+" m²…"});
    emit({index,density:solveArzDensity(settings,u0,times,model.equilibrium,weights,nu)});
  }
}
function updateViscosity() {
  if (!refinement) return;
  const entries=$("viscValues").value.trim().split(/[,\s]+/), values=entries.map(Number);
  if (values.length!==5 || entries.includes("") || values.some(v=>!Number.isFinite(v) || v<0) || new Set(values).size!==5) {
    resetViscosity(); $("viscStatus").textContent="Enter five distinct, finite, nonnegative values for ν in m²."; return;
  }
  const key=JSON.stringify(values);
  if (viscosity?.key!==key) {
    resetViscosity();
    viscosity={key,values,maps:values.map(()=>({})),started:false};
  }
  const N=Number($("viscCount").value);
  if (viscosity.count!==N) {
    viscosity.count=N;
    createMapPanels("visc",["Microscopic · "+particleLabel(N),...values.map(nu=>"Viscous ARZ · ν = "+nu+" m²")]);
  }
  $("viscResults").hidden=false;
  drawGrowth("visc"); drawViscousMaps();
  if (!refinement.times || viscosity.started) return;
  viscosity.started=true;
  const {settings,cells,times}=refinement;
  let url;
  function fail(message) {
    if (viscosityWorker) viscosityWorker.terminate();
    viscosityWorker=null; viscosity.started=false;
    $("viscStatus").textContent=message+" Edit a viscosity value to recalculate.";
  }
  try {
    const source=[createWaveModel,projectBrake,solveArzDensity,computeViscousMaps].map(f=>f.toString()).join("\n")+
      '\nself.onmessage=({data})=>{try {computeViscousMaps(data,part=>self.postMessage(part,part.density ? [part.density.buffer] : []));'+
      'self.postMessage({done:true});} catch(e) {self.postMessage({error:e.message});}}';
    url=URL.createObjectURL(new Blob([source],{type:"text/javascript"}));
    const job=new Worker(url); viscosityWorker=job;
    job.onmessage=({data})=>{
      if (job!==viscosityWorker) return;
      if (data.error) {fail(data.error); return;}
      if (data.done) {job.terminate(); viscosityWorker=null; $("viscStatus").textContent=""; return;}
      if (data.status) {$("viscStatus").textContent=data.status; return;}
      viscosity.maps[data.index]=densityMap(data.density); drawViscousMaps();
    };
    job.onerror=e=>{if (job===viscosityWorker) fail(e.message || "The viscous solver stopped.");};
    job.postMessage({settings,cells,times,values});
  } catch (err) {fail(err.message);}
  finally {if (url) URL.revokeObjectURL(url);}
}
$("viscValues").onchange=updateViscosity; $("viscCount").onchange=updateViscosity;
$("refineRange").onchange=()=>drawGrowth("refine"); $("viscRange").onchange=()=>drawGrowth("visc");

function drawMapSet(data,prefix) {
  if (!data || $("convergence").hidden || !data.times) return;
  const {times,L,cells,rho,maps} = data, end = times.at(-1);
  const low = Math.min(rho,...maps.map(map=>map.min ?? rho));
  const high = Math.max(rho,...maps.map(map=>map.max ?? rho));
  const uniform = high-low < rho*1e-6;
  const scale = {cells,low:uniform ? rho : low,high:uniform ? rho : high};
  $(prefix+"Key").hidden = !maps.some(m=>m.density);
  $(prefix+"Units").textContent = "Density (veh/"+unit+")";
  $(prefix+"Low").textContent = densityText(scale.low);
  $(prefix+"High").textContent = uniform ? "" : densityText(high);
  $(prefix+"Ramp").style.background = uniform ? "rgb("+colorTable[128]+")" :
    "linear-gradient(90deg,"+densityColors.map(rgb=>"rgb("+rgb+")").join(",")+")";
  for (const [i,map] of maps.entries()) {
    const {ctx:c,W,H} = surface(prefix+"Map"+i);
    if (!W || !H) continue;
    const left=W<310 ? 45 : 57, right=W-20, top=12, bottom=H-40;
    const timeX = t=>left+(right-left)*t/end;
    const positionY = x=>bottom-(bottom-top)*x/L;
    if (map.density) {
      const received=map.received ?? times.length;
      if (!map.image || map.low!==scale.low || map.high!==scale.high) {
        map.image = densityImage(map.density,scale,0,received);
        map.low = scale.low; map.high = scale.high;
      }
      c.imageSmoothingEnabled=false;
      // Draw only the computed interval. A shorter final step has its own width.
      const last=received-1;
      if (!last) c.drawImage(map.image,left,top,1,bottom-top);
      else {
        const split=times[last-1];
        if (last>1) c.drawImage(map.image,.5,0,last-1,cells,left,top,timeX(split)-left,bottom-top);
        c.drawImage(map.image,last-.5,0,1,cells,timeX(split),top,timeX(times[last])-timeX(split),bottom-top);
      }
    } else label(c,"Waiting for calculation…",(left+right)/2,(top+bottom)/2,"center");
    spaceTimeAxes(c,W,H,{left,right,top,bottom,tMin:0,tMax:end,timeX,positionY},false,L);
  }
}
// Saved fields are returned only for the physical experiment and output times
// used to produce them. Custom brake footprints run the particle model.
async function presetParticleField(settings,N,cells,times) {
  if (N!==10000 || settings.N!==108 || settings.brakedCars.length!==1 || settings.brakedCars[0]!==0 ||
      settings.L!==2000 || settings.rho!==.054 || settings.tau!==30 || settings.freeSpeed!==30 ||
      settings.criticalDensity!==.05 || settings.transitionWidth!==.012 || settings.hesitation!==13 ||
      settings.brakeFraction!==.02 || settings.dt!==.2 || settings.sampleEvery!==2 ||
      times.at(-1)>3000 || !times.every(t=>Number.isInteger(t/2)) ||
      typeof DecompressionStream==="undefined" || typeof defaultDensityGzip==="undefined" || !defaultDensityGzip[cells]) return null;
  try {
    const binary=atob(defaultDensityGzip[cells]);
    const compressed=new Uint8Array(binary.length);
    for (let i=0;i<binary.length;i++) compressed[i]=binary.charCodeAt(i);
    const decoded=new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
    const bytes=new Uint8Array(await new Response(decoded).arrayBuffer()), plane=1501*cells;
    if (bytes.length!==4*plane) return null;
    const result=new Float32Array(times.length*cells);
    const bits=new Uint32Array(result.buffer);
    // The four byte planes compress independently. Reassemble only the requested rows.
    times.forEach((t,i)=>{
      const start=(t/2)*cells;
      for (let j=0;j<cells;j++) {
        const k=start+j;
        bits[i*cells+j]=bytes[k] | (bytes[k+plane]<<8) | (bytes[k+2*plane]<<16) | (bytes[k+3*plane]<<24);
      }
    });
    return result;
  } catch {return null;}
}

function stopRefinement() {
  if (!refinement) return;
  for (const job of refinement.workers) job.terminate();
  refinement.workers.clear();
  if (refinement.paint) cancelAnimationFrame(refinement.paint);
}
function showRefinementError(message) {
  stopRefinement();
  refinementKey = ""; refinement = null;
  resetViscosity();
  $("refineFields").hidden = true; $("refineResults").hidden = true;
  $("refineStatus").textContent = message;
  $("refineAction").textContent = "Retry"; $("refineAction").hidden = !run;
}

function paintRefinement(state) {
  if (state.paint || $("convergence").hidden) return;
  state.paint=requestAnimationFrame(()=>{
    state.paint=0;
    if (state!==refinement) return;
    drawMapSet(state,"refine"); drawViscousMaps();
  });
}
function comparisonWorkerTask({settings,cells,counts,large,missing,sampleEvery},emit) {
  const model=createWaveModel();
  if (!missing) {
    compareDensityRefinements(model,settings,cells,counts,emit,large);
    return;
  }
  for (const N of missing) {
    const index=counts.indexOf(N);
    streamParticleDensity(model,settings,N,cells,sampleEvery,part=>emit({...part,index}));
  }
}

function setRefinementStatus(state,side,message) {
  state.status[side]=message;
  $("refineStatus").textContent=state.status.filter(Boolean).join(" · ");
  $("refineAction").hidden=!state.status.some(Boolean);
}
function startFieldWorker(state,side,missing) {
  const {settings,cells,counts,large,sampleEvery,times}=state;
  let url;
  try {
    const source=[createWaveModel,reconstructDensity,solveArzDensity,projectBrake,
      refinementSchedule,compareDensityRefinements,streamParticleDensity,comparisonWorkerTask].map(f=>f.toString()).join("\n")+
      '\nself.onmessage=({data})=>{try{comparisonWorkerTask(data,part=>{const buffer=part.density || part.rows;'+
      'self.postMessage(part,buffer ? [buffer.buffer] : []);});self.postMessage({done:true});}'+
      'catch(e){self.postMessage({error:e.message});}}';
    url=URL.createObjectURL(new Blob([source],{type:"text/javascript"}));
    const job=new Worker(url);
    state.workers.add(job);
    job.onmessage=({data})=>{
      if (state!==refinement) return;
      if (data.error) {showRefinementError(data.error); return;}
      if (data.done) {
        job.terminate(); state.workers.delete(job); setRefinementStatus(state,side,""); return;
      }
      if (data.status) {setRefinementStatus(state,side,data.status); return;}
      if (data.density) state.maps[data.index]=densityMap(data.density);
      else if (data.rows) {
        const map=state.maps[data.index], N=counts[data.index];
        if (!map.density) map.density=new Float32Array(times.length*cells);
        map.density.set(data.rows,data.start*cells);
        for (const value of data.rows) {map.min=Math.min(map.min ?? settings.rho,value); map.max=Math.max(map.max ?? settings.rho,value);}
        map.received=data.start+data.rows.length/cells;
        map.image=null;
        setRefinementStatus(state,side,particleLabel(N)+" · "+times[map.received-1]+" / "+settings.endTime+" s");
        if (map.received===times.length)
          void DensityMapCache.put(DensityMapCache.key(settings,cells,N),map.density);
      } else return;
      paintRefinement(state);
    };
    job.onerror=e=>{if (refinement===state) showRefinementError(e.message || "The comparison could not finish.");};
    job.postMessage({settings,cells,counts,large,missing,sampleEvery});
  } catch (err) {if (state===refinement) showRefinementError(err.message);}
  finally {if (url) URL.revokeObjectURL(url);}
}
async function loadLargeFields(state) {
  const {settings,cells,times,counts,large}=state;
  const size=cells*times.length;
  const missing=await Promise.all(large.map(async N=>{
    let field;
    if (!settings.brakeFraction || !settings.brakedCars.length || settings.brakedCars.length===settings.N) {
      field=new Float32Array(size).fill(settings.rho);
    } else {
      field=await presetParticleField(settings,N,cells,times);
      if (!field) field=await DensityMapCache.get(DensityMapCache.key(settings,cells,N),size);
    }
    if (field && state===refinement) {state.maps[counts.indexOf(N)]=densityMap(field); paintRefinement(state);}
    return field ? null : N;
  }));
  if (state!==refinement) return;
  const pending=missing.filter(n=>n!==null);
  const selected=Number($("viscCount").value);
  const position=pending.indexOf(selected);
  if (position>0) pending.unshift(...pending.splice(position,1));
  if (pending.length) startFieldWorker(state,1,pending);
  else setRefinementStatus(state,1,"");
}
function updateRefinement() {
  if (!run) {
    $("refineSetup").textContent = "";
    showRefinementError("Enter valid experiment settings in the Simulator tab.");
    return;
  }
  const p = run.p, windowValue = $("refineWindow").value;
  const endTime = windowValue==="full" ? p.endTime : Math.min(p.endTime, Number(windowValue));
  const settings = {...p, endTime}, cells = Number($("refineGrid").value);
  const counts = $("refineCounts").value.trim().split(/[,\s]+/).map(Number);
  let schedule;
  try {schedule=refinementSchedule(settings,cells,counts);}
  catch (err) {showRefinementError(err.message); return;}
  const key = JSON.stringify([settings,cells,counts]);
  $("refineSetup").textContent = distance(p.L)+" "+unit+" ring · "+densityText(p.rho)+" veh/"+unit+" · 0–"+endTime+" s.";
  if (key===refinementKey) {drawRefinement(); return;}
  stopRefinement(); resetViscosity(); refinementKey = key;
  const names = [...counts.map(particleLabel),"ARZ"];
  if (!refinement || counts.some((n,i)=>n!==refinement.counts[i])) {
    const countSelect = $("viscCount");
    countSelect.innerHTML = counts.map(n=>'<option value="'+n+'">'+n.toLocaleString("en-US")+'</option>').join("");
    countSelect.value = String(counts.at(-1));
  }
  const large=counts.filter(n=>n>=2000);
  const state={...schedule,L:p.L,rho:p.rho,cells,settings,counts,large,maps:names.map(()=>({})),
    workers:new Set(),status:["Computing density maps…",large.length ? "Loading particle density…" : ""]};
  refinement=state;
  createMapPanels("refine",names);
  $("refineResults").hidden = false; $("refineFields").hidden = false; $("refineKey").hidden = true;
  drawGrowth("refine");
  updateViscosity();
  $("refineAction").textContent = "Cancel";
  setRefinementStatus(state,0,state.status[0]);
  startFieldWorker(state,0,null);
  if (state===refinement && large.length) void loadLargeFields(state);
}
$("refineWindow").onchange = updateRefinement; $("refineGrid").onchange = updateRefinement;
$("refineCounts").onchange = updateRefinement;
$("refineAction").onclick = () => {
  if (refinement) showRefinementError("Comparison cancelled.");
  else updateRefinement();
};

function showTab(name) {
  const panel = tabPanels.includes(name) ? name : "simulator";
  for (const id of tabPanels) {
    const active = id===panel, button = $(id+"Tab");
    $(id).hidden = !active; button.tabIndex = active ? 0 : -1;
    button.setAttribute("aria-selected",String(active));
  }
  if (panel==="simulator") {
    if (run) {renderTime(); graph();}
  } else {
    if (playing) stop();
    if (panel==="convergence") updateRefinement();
  }
}
function navigateTab(name) {
  showTab(name);
  if (window.location.hash!=="#"+name) window.history.pushState(null,"","#"+name);
}
for (const [index,name] of tabPanels.entries()) {
  const button = $(name+"Tab");
  button.onclick = () => navigateTab(name);
  button.onkeydown = e => {
    const n = tabPanels.length;
    const next = {ArrowLeft:(index+n-1)%n, ArrowRight:(index+1)%n, Home:0, End:n-1}[e.key];
    if (next===undefined) return;
    e.preventDefault(); $(tabPanels[next]+"Tab").focus(); navigateTab(tabPanels[next]);
  };
}
window.addEventListener("popstate",()=>showTab(window.location.hash.slice(1)));
window.addEventListener("hashchange",()=>showTab(window.location.hash.slice(1)));
window.addEventListener("resize",drawRefinement);
if (window.location?.hash) showTab(window.location.hash.slice(1));
