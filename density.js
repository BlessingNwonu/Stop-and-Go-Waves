// Integrate the particle headway density over a common periodic grid.
function reconstructDensity(run, cells, brakeWeight) {
  const {p, frames} = run, dx = p.L / cells;
  const micro = new Float32Array(frames.length * cells);
  const selected = new Set(p.brakedCars);
  const row = new Float64Array(cells);
  // Integrate the piecewise constant headway field exactly over each road cell, including the seam.
  for (let t = 0; t < frames.length; t++) {
    const x = frames[t].x, offset = Math.floor(x[0] / p.L) * p.L;
    row.fill(0);
    for (let j = 0; j < p.N; j++) {
      const left = (x[j] - offset) / dx;
      const right = ((j + 1 === p.N ? x[0] + p.L : x[j+1]) - offset) / dx;
      const rho = (p.mass / dx) / (right - left);
      for (let k = Math.floor(left); k < Math.ceil(right); k++) {
        const weight = Math.min(right, k+1) - Math.max(left, k);
        const bin = (k % cells + cells) % cells;
        row[bin] += weight * rho;
        if (t === 0 && brakeWeight && selected.has(j)) brakeWeight[bin] += weight;
      }
    }
    micro.set(row, t * cells);
  }
  return micro;
}

// The two models share their initial data and evolve independently.
function solveArzDensity(p, u0, times, equilibrium, brakeWeight, nu = 0) {
  const cells = brakeWeight.length, dx = p.L/cells, c = p.hesitation;
  const macro = new Float32Array(times.length*cells);
  // Conservative relaxed ARZ: Q=(rho, rho*w), F=u*Q, w=u+c*log(rho/rhoBar).
  // Changing the reference density just adds a constant to w.
  const density = new Float64Array(cells).fill(p.rho), z = new Float64Array(cells);
  const rho1 = new Float64Array(cells), z1 = new Float64Array(cells);
  const massFlux = new Float64Array(cells), zFlux = new Float64Array(cells);
  const w = new Float64Array(cells), slopeR = new Float64Array(cells), slopeW = new Float64Array(cells);
  const inversePivot = nu>0 ? new Float64Array(cells) : null;
  const seam = nu>0 ? new Float64Array(cells) : null;
  for (let i = 0; i < cells; i++) z[i] = p.rho * u0 * (1 - p.brakeFraction * brakeWeight[i]);
  macro.set(density);
  function minmod(a, b) {
    return a*b <= 0 ? 0 : (a > 0 ? Math.min(a,b) : Math.max(a,b));
  }
  function flux(r, y) {
    for (let i = 0; i < cells; i++) w[i] = y[i] / r[i];
    for (let i = 0; i < cells; i++) {
      const l = i === 0 ? cells-1 : i-1, n = i+1 === cells ? 0 : i+1;
      slopeR[i] = .5 * minmod(r[i]-r[l], r[n]-r[i]);
      slopeW[i] = .5 * minmod(w[i]-w[l], w[n]-w[i]);
    }
    let maxSpeed = 0;
    for (let i = 0; i < cells; i++) {
      const n = i+1 === cells ? 0 : i+1;
      const rl = r[i]+slopeR[i], rr = r[n]-slopeR[n], wl = w[i]+slopeW[i], wr = w[n]-slopeW[n];
      const ul = wl-c*Math.log(rl/p.rho), ur = wr-c*Math.log(rr/p.rho);
      const speed = Math.max(Math.abs(ul),Math.abs(ur),Math.abs(ul-c),Math.abs(ur-c));
      maxSpeed = Math.max(maxSpeed,speed);
      massFlux[i] = .5 * (ul*rl + ur*rr - speed*(rr-rl));
      zFlux[i] = .5 * (ul*rl*wl + ur*rr*wr - speed*(rr*wr-rl*wl));
    }
    return maxSpeed;
  }
  function relax(r, y, dt) {
    const factor = -Math.expm1(-dt / p.tau);
    for (let i = 0; i < cells; i++) {
      const target = r[i] * (equilibrium(r[i],p) + c*Math.log(r[i]/p.rho));
      y[i] += factor * (target - y[i]);
    }
  }
  function diffuseVelocity(dt) {
    // Backward Euler for u_t=(nu/tau)u_xx at fixed density. Factor the
    // tridiagonal zero-flux matrix, then restore the periodic seam via rank one.
    const a = (nu/p.tau)*dt/(dx*dx), last = cells-1;
    for (let i=0; i<cells; i++) {
      w[i] = z[i]/density[i] - c*Math.log(density[i]/p.rho);
      const diagonal = 1 + (i===0 || i===last ? a : 2*a);
      inversePivot[i] = 1/(diagonal - (i ? a*a*inversePivot[i-1] : 0));
      seam[i] = i===0 ? a : i===last ? -a : 0;
      if (i) {
        w[i] += a*inversePivot[i-1]*w[i-1];
        seam[i] += a*inversePivot[i-1]*seam[i-1];
      }
    }
    for (let i=last; i>=0; i--) {
      w[i] = inversePivot[i]*(w[i]+(i<last ? a*w[i+1] : 0));
      seam[i] = inversePivot[i]*(seam[i]+(i<last ? a*seam[i+1] : 0));
    }
    const jump = (w[0]-w[last])/(1+seam[0]-seam[last]);
    for (let i=0; i<cells; i++)
      z[i] = density[i]*(w[i]-jump*seam[i]+c*Math.log(density[i]/p.rho));
  }
  function advance(to, from) {
    let time = from;
    while (time < to) {
      const speed = flux(density,z);
      const dt = Math.min(to-time, .35*dx/speed);
      if (!(dt > 0 && time+dt > time)) throw new Error("The ARZ solver could not advance at this resolution.");
      const s = dt/dx;
      for (let i = 0; i < cells; i++) {
        const l = i === 0 ? cells-1 : i-1;
        rho1[i] = density[i] - s*(massFlux[i]-massFlux[l]);
        z1[i] = z[i] - s*(zFlux[i]-zFlux[l]);
      }
      flux(rho1,z1);
      for (let i = 0; i < cells; i++) {
        const l = i === 0 ? cells-1 : i-1;
        density[i] = .5*(density[i]+rho1[i]-s*(massFlux[i]-massFlux[l]));
        z[i] = .5*(z[i]+z1[i]-s*(zFlux[i]-zFlux[l]));
        if (!(density[i] > 0 && Number.isFinite(z[i]))) throw new Error("The ARZ solver lost a finite positive state.");
      }
      relax(density,z,dt);
      if (nu>0) diffuseVelocity(dt);
      time += dt;
    }
  }
  const uniform = !p.brakedCars.length || !p.brakeFraction || p.brakedCars.length === p.N;
  for (let t = 1; t < times.length; t++) {
    if (!uniform) advance(times[t], times[t-1]);
    macro.set(density,t*cells);
  }
  return macro;
}

function buildDensityFields(run, equilibrium, cells = 384) {
  const {p, frames, u0} = run, dx = p.L/cells;
  const brakeWeight = new Float64Array(cells);
  const micro = reconstructDensity(run, cells, brakeWeight);
  const macro = solveArzDensity(p, u0, frames.map(f => f.t), equilibrium, brakeWeight);
  let low = p.rho, high = p.rho;
  for (let i = 0; i < macro.length; i++) {
    low = Math.min(low,micro[i],macro[i]); high = Math.max(high,micro[i],macro[i]);
  }
  // Roundoff in a spatially constant solution must not fill the entire color scale.
  if (high-low < 1e-6*p.rho) { low = p.rho; high = p.rho; }
  return {cells,dx,micro,macro,low,high};
}
if (typeof module !== "undefined" && module.exports) module.exports = buildDensityFields;

// Fraction of each target headway covered by the original braked intervals.
function projectBrake(base, count) {
  const weights = new Float64Array(count);
  for (const j of base.brakedCars) {
    const left = j*count/base.N, right = (j+1)*count/base.N;
    for (let i=Math.floor(left); i<Math.ceil(right); i++) {
      weights[i] += Math.min(i+1,right)-Math.max(i,left);
    }
  }
  return weights;
}

// Emit time-major blocks on the same sampling schedule as simulate(). This
// runs in a worker so new rows can be displayed while later times integrate.
function streamParticleDensity(model, base, N, cells, sampleEvery, onRows) {
  const p = {...base,N,sampleEvery,massMode:"fixedDensity",brakedCars:[]};
  const weights = projectBrake(base,N);
  let start = 0, count = 0, block = new Float32Array(cells);
  model.simulate(p,true,weights,(frame,params)=>{
    const row = reconstructDensity({p:params,frames:[frame]},cells);
    block.set(row,count*cells);
    count++;
    if (count*cells === block.length || frame.t === params.endTime) {
      const rows = count*cells === block.length ? block : block.slice(0,count*cells);
      onRows({start,rows});
      start += count;
      count = 0;
      // Deliver t=0 and the first evolved row separately, then batch messages.
      block = new Float32Array((start===1 ? 1 : 4)*cells);
    }
  });
}

if (typeof module !== "undefined" && module.exports)
  Object.assign(module.exports,{streamParticleDensity,reconstructDensity});

function refinementSchedule(p, cells, counts) {
  if (counts.length!==7 || counts.some((n,i)=>!Number.isSafeInteger(n) || n<2 || (i && n<=counts[i-1])))
    throw new Error("Enter seven increasing whole particle counts, each at least 2.");
  const sampleEvery = p.sampleEvery * Math.max(1, Math.ceil(p.endTime/(600*p.sampleEvery)));
  const samples = Math.ceil(p.endTime/sampleEvery)+1;
  if (112*counts[6]+samples*cells*14*8>192*1024**2)
    throw new Error("These maps exceed the browser memory budget. Use fewer particles or a shorter window.");
  const times = Array.from({length:samples}, (_,j)=>Math.min(j*sampleEvery,p.endTime));
  return {times,sampleEvery};
}

function compareDensityRefinements(model, base, cells, counts, emit, omitCounts = []) {
  const p = {...model.defaults,...base};
  const {times,sampleEvery} = refinementSchedule(p,cells,counts);
  emit({times});
  emit({status:"Computing ARZ…"});
  const reference = solveArzDensity(p,model.equilibrium(p.rho,p),times,model.equilibrium,projectBrake(p,cells));
  emit({index:7,density:reference});
  for (const [index,N] of counts.entries()) {
    if (omitCounts.includes(N)) continue;
    emit({status:"Computing N = "+N.toLocaleString("en-US")+"…"});
    const run = model.simulate({...p,N,sampleEvery,massMode:"fixedDensity",brakedCars:[]},true,projectBrake(p,N));
    emit({index,density:reconstructDensity(run,cells)});
  }
}
if (typeof module !== "undefined" && module.exports)
  Object.assign(module.exports,{refinementSchedule,compareDensityRefinements,projectBrake,solveArzDensity});
