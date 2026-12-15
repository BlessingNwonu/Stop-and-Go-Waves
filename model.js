// The same model runs in a browser and in the Node verification suite.
function createWaveModel() {
  "use strict";
  const defaults = Object.freeze({L: 2000, N: 70, rho: 0.054, tau: 30, freeSpeed: 30,
    criticalDensity: 0.050, transitionWidth: 0.012, hesitation: 13, brakeFraction: 0.02,
    brakedCars: Object.freeze([0]), onsetFraction: 0.01, dt: 0.2, sampleEvery: 2, endTime: 3000});
  const equilibrium = (rho, p) => p.freeSpeed / (1 + Math.exp((rho - p.criticalDensity) / p.transitionWidth));
  const equilibriumSlope = (rho, p) => {
    const u = equilibrium(rho, p);
    return -u * (1 - u / p.freeSpeed) / p.transitionWidth;
  };
  const hesitationSlope = (rho, p) => p.hesitation / rho;

  function parameters(overrides) {
    const p = {...defaults, ...overrides};
    if (!Number.isSafeInteger(p.N) || p.N < 2) throw new Error("Enter a whole number of at least two cars.");
    if (p.massMode === "physical") p.rho = p.N / p.L;
    if (![p.L, p.rho].every(v => Number.isFinite(v) && v > 0))
      throw new Error("Ring length and mean density must be positive finite numbers.");
    p.mass = p.massMode === "physical" ? 1 : p.rho * p.L / p.N;
    return p;
  }

  // D = exp(i theta) - 1. Solve lambda^2 + (1/tau - aD)lambda - (b/tau)D = 0.
  function spectrum(overrides, modes) {
    const p = parameters(overrides);
    const a = p.rho ** 2 * hesitationSlope(p.rho, p) / p.mass;
    const b = -(p.rho ** 2) * equilibriumSlope(p.rho, p) / p.mass;
    return Array.from({length: modes ? modes.length : Math.floor(p.N / 2)}, (_, index) => {
      const m = modes ? modes[index] : index + 1, theta = 2 * Math.PI * m / p.N;
      const dr = -2 * Math.sin(theta / 2) ** 2, di = Math.sin(theta);
      const br = 1 / p.tau - a * dr, bi = -a * di;
      const zr = br * br - bi * bi + 4 * b * dr / p.tau;
      const zi = 2 * br * bi + 4 * b * di / p.tau;
      const rootReal = Math.sqrt(Math.max(0, (Math.hypot(zr, zi) + zr) / 2));
      return {m, k: 2 * Math.PI * m / p.L, sigma: (-br + rootReal) / 2};
    });
  }

  // In the frame moving at U(rho), z² + (d-iq)z + ic = 0.
  // Rationalize the slow root to retain small growth rates near k=0.
  function arzGrowth(p, k, nu = 0) {
    const d = (1 + nu*k*k) / p.tau;
    const q = k*p.rho*hesitationSlope(p.rho,p);
    const c = k*p.rho*equilibriumSlope(p.rho,p)/p.tau;
    const real = d*d-q*q, imag = -2*d*q-4*c, norm = Math.hypot(real,imag);
    const sr = real>=0 ? Math.sqrt((norm+real)/2) : Math.abs(imag)/Math.sqrt(2*(norm-real));
    const si = sr>0 ? imag/(2*sr) : Math.sqrt(Math.max(0,-real));
    const a = d+sr, b = si-q;
    return -2*c*b/(a*a+b*b);
  }

  // Bluestein's algorithm handles an arbitrary particle count using a padded convolution.
  // Cache the Fourier kernel and work arrays across the output frames of a run.
  function fourierPlan(N) {
    let n = 1;
    while (n < 2 * N - 1) n *= 2;
    const cos = new Float64Array(N), sin = new Float64Array(N);
    const kr = new Float64Array(n), ki = new Float64Array(n);
    const real = new Float64Array(n), imag = new Float64Array(n);
    const indices = new Uint32Array(n);
    for (let i = 1; i < n; i++) indices[i] = (indices[i >> 1] >> 1) + (i & 1) * (n >> 1);
    const twR = Float64Array.from({length:n / 2}, (_, i) => Math.cos(2 * Math.PI * i / n));
    const twI = Float64Array.from({length:n / 2}, (_, i) => Math.sin(2 * Math.PI * i / n));
    function fft(re, im, inverse) {
      for (let i = 0; i < n; i++) {
        const j = indices[i];
        if (i < j) {
          const a = re[i], b = im[i];
          re[i] = re[j]; im[i] = im[j]; re[j] = a; im[j] = b;
        }
      }
      for (let half = 1; half < n; half *= 2) {
        const hop = n / (2 * half);
        for (let start = 0; start < n; start += 2 * half) {
          for (let j = 0; j < half; j++) {
            const a = start + j, b = a + half;
            const wr = twR[j * hop], wi = inverse ? twI[j * hop] : -twI[j * hop];
            const tr = wr * re[b] - wi * im[b], ti = wr * im[b] + wi * re[b];
            re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          }
        }
      }
    }
    for (let j = 0; j < N; j++) {
      const a = Math.PI * ((j * j) % (2 * N)) / N;
      cos[j] = kr[j] = Math.cos(a); sin[j] = ki[j] = Math.sin(a);
      if (j > 0) {kr[n-j] = kr[j]; ki[n-j] = ki[j];}
    }
    fft(kr, ki, false);
    return values => {
      real.fill(0); imag.fill(0);
      for (let j = 0; j < N; j++) {real[j] = values[j] * cos[j]; imag[j] = -values[j] * sin[j];}
      fft(real, imag, false);
      for (let i = 0; i < n; i++) {
        const r = real[i] * kr[i] - imag[i] * ki[i];
        imag[i] = real[i] * ki[i] + imag[i] * kr[i]; real[i] = r;
      }
      fft(real, imag, true);
      return Float64Array.from({length: Math.floor(N/2)}, (_, i) => {
        const m = i + 1, scale = 2 * m === N ? 1 : 2;
        return scale * Math.hypot(real[m], imag[m]) / (n * N);
      });
    };
  }

  function trigTable(N) {
    if (N > 192) return fourierPlan(N);
    return Array.from({length: Math.floor(N / 2)}, (_, i) => {
      const phase = 2 * Math.PI * (i + 1) / N;
      return {cos: Float64Array.from({length: N}, (_, j) => Math.cos(phase * j)),
              sin: Float64Array.from({length: N}, (_, j) => Math.sin(phase * j))};
    });
  }

  function measure(speed, table) {
    const N = speed.length, mean = speed.reduce((s, u) => s + u, 0) / N;
    const centered = speed.map(u => u - mean);
    const rms = Math.sqrt(centered.reduce((s, u) => s + u * u, 0) / N);
    const amplitudes = typeof table === "function" ? table(centered) : table.map(({cos, sin}, i) => {
      let re = 0, im = 0;
      for (let j = 0; j < N; j++) {
        re += centered[j] * cos[j];
        im -= centered[j] * sin[j];
      }
      const scale = 2 * (i + 1) === N ? 1 : 2;
      return scale * Math.hypot(re, im) / N;
    });
    // Count connected slow regions on a periodic road. The cut scales with the signal.
    const cut = mean - 0.5 * rms;
    let bands = 0;
    for (let j = 0; j < N; j++) {
      if (speed[j] < cut && speed[(j + N - 1) % N] >= cut) bands++;
    }
    const maximum = Math.max(...amplitudes);
    const peak = amplitudes.indexOf(maximum);
    const tied = amplitudes.some((a,i) => i!==peak && maximum-a <= 1e-12*maximum);
    const dominant = maximum > 1e-10 && !tied ? peak + 1 : null;
    return {rms, amplitudes, dominant, bands, slowCut:cut};
  }

  function initialState(overrides = {}, brakeWeights = null, streamingPositions = false) {
    const p = parameters(overrides), {N, L, tau, rho, mass, dt, endTime, sampleEvery} = p;
    const stride = Math.round(sampleEvery / dt), steps = Math.ceil(endTime / dt);
    if (![L, tau, rho, dt, endTime, sampleEvery].every(v => Number.isFinite(v) && v > 0))
      throw new Error("Ring length, density and time settings must be positive finite numbers.");
    // Streaming keeps the RK4 workspace in memory and consumes each output frame immediately.
    const bytes = streamingPositions ? 112*N : (Math.ceil(endTime/sampleEvery)+1)*N*20;
    if (bytes > 192 * 1024 ** 2)
      throw new Error("The sampled run exceeds the browser memory budget. Shorten the end time or choose fewer cars.");
    if (!Array.isArray(p.brakedCars) || p.brakedCars.some(j => !Number.isInteger(j) || j < 0 || j >= N) ||
        new Set(p.brakedCars).size !== p.brakedCars.length)
      throw new Error("Enter distinct car IDs from 0 to " + (N - 1) + ".");
    if (!Number.isFinite(p.brakeFraction) || p.brakeFraction < 0 || p.brakeFraction > 1)
      throw new Error("The initial speed reduction must be between 0% and 100%.");
    if (stride < 1 || !Number.isSafeInteger(stride) || Math.abs(stride * dt - sampleEvery) > sampleEvery * 1e-10) {
      throw new Error("Choose a time step that divides the sampling interval.");
    }
    const u0 = equilibrium(rho, p), state = new Float64Array(2 * N);
    for (let j = 0; j < N; j++) {
      state[j] = j * L / N;
      state[N + j] = u0;
    }
    if (u0 < 1e-9) throw new Error("Equilibrium speed is numerically zero at this density. Increase ring length or reduce density.");
    if (brakeWeights) {
      if (brakeWeights.length !== N) throw new Error("The brake weights must match the particle count.");
      for (let j = 0; j < N; j++) state[N+j] -= p.brakeFraction * u0 * brakeWeights[j];
    } else {
      for (const j of p.brakedCars) state[N+j] -= p.brakeFraction * u0;
    }
    return {p, u0, mass, state, stride, steps};
  }

  function simulate(overrides = {}, positionsOnly = false, brakeWeights = null, onPositionFrame = null) {
    const streaming = positionsOnly && typeof onPositionFrame === "function";
    const {p, u0, mass, state, stride} = initialState(overrides, brakeWeights, streaming);
    const {N, L, tau, dt} = p;
    const ks = Array.from({length: 4}, () => new Float64Array(2 * N));
    const temp = new Float64Array(2 * N), table = positionsOnly ? null : trigTable(N);
    const frames = [];
    let onset = null;
    function rhs(y, out) {
      for (let j = 0; j < N; j++) {
        const next = (j + 1) % N;
        const gap = y[next] - y[j] + (next === 0 ? L : 0);
        if (!(gap > 0)) throw new Error("A nonpositive headway stopped the run. Reduce the time step.");
        const localDensity = mass / gap, u = y[N + j];
        out[j] = u;
        out[N + j] = (localDensity ** 2 * hesitationSlope(localDensity, p) / mass) *
          (y[N + next] - u) + (equilibrium(localDensity, p) - u) / tau;
      }
    }
    for (let sample = 0; ; sample++) {
      const t = Math.min(sample * p.sampleEvery, p.endTime);
      // A streamed view is valid for this callback only. Retained frames own a copy.
      const x = streaming ? state.subarray(0,N) : state.slice(0,N);
      if (streaming) {
        onPositionFrame({t,x},p);
      } else if (positionsOnly) {
        frames.push({t, x});
      } else {
        const u = state.slice(N), diagnostic = measure(u, table);
        if (!Number.isFinite(diagnostic.rms)) throw new Error("Nonfinite solution. Reduce the time step.");
        const frame = {t, x, u, ...diagnostic};
        if (onset === null && detectedWaves({p,u0},frame)>0) onset = frames.length;
        frames.push(frame);
      }
      if (t === p.endTime) break;

      const interval = Math.min(p.sampleEvery, p.endTime - t);
      for (let step = 0; step < stride && step * dt < interval; step++) {
        advance(interval === p.sampleEvery ? dt : Math.min(dt, interval - step * dt));
      }
    }
    function advance(stepLength) {
      // Keep the RK4 step small relative to the current following and closing times.
      for (let remaining = stepLength; remaining > stepLength * 1e-12;) {
        let hStep = remaining;
        for (let j = 0; j < N; j++) {
          const next = (j + 1) % N;
          const gap = state[next] - state[j] + (next === 0 ? L : 0);
          const rate = Math.max(p.hesitation, state[N + j] - state[N + next]);
          hStep = Math.min(hStep, 0.75 * gap / rate);
        }
        if (!(hStep > stepLength * 1e-10)) throw new Error("Headways are too small for this numerical experiment.");
        rkStep(hStep); remaining -= hStep;
      }
    }
    function rkStep(hStep) {
      rhs(state, ks[0]);
      for (let s = 1; s < 4; s++) {
        const h = s === 3 ? hStep : hStep / 2;
        for (let i = 0; i < state.length; i++) temp[i] = state[i] + h * ks[s - 1][i];
        rhs(temp, ks[s]);
      }
      for (let i = 0; i < state.length; i++) {
        state[i] += hStep * (ks[0][i] + 2 * ks[1][i] + 2 * ks[2][i] + ks[3][i]) / 6;
      }
    }
    if (positionsOnly) return {p, frames, u0};
    const modes = spectrum(p);
    const fastest = modes.reduce((a, b) => a.sigma > b.sigma ? a : b);
    return {p, frames, modes, u0, onset, fastest};
  }

  function detectedWaves(run, frame) {
    return frame.rms>1e-10 && frame.rms>=run.u0*run.p.onsetFraction ? frame.bands : 0;
  }

  function waveEvolution(run) {
    const {frames, onset, p} = run, last = frames.at(-1);
    const reference = frames[onset ?? 0];
    const peak = Math.max(...reference.amplitudes);
    const ranked = run.modes.filter(q => reference.amplitudes[q.m-1] > 1e-10)
      .sort((a,b) => {
        const diff=reference.amplitudes[b.m-1]-reference.amplitudes[a.m-1];
        return onset===null || Math.abs(diff)<=1e-12*peak ? b.sigma-a.sigma : diff;
      });
    const modes = ranked.slice(0,3).map(q => q.m);
    const count = detectedWaves(run,last);
    if (count && last.dominant!==null && !modes.includes(last.dominant)) modes.push(last.dominant);
    modes.sort((a,b) => a-b);

    const windowSeconds = 2*p.tau;
    let first = frames.length-1;
    while (first > 0 && frames[first].t > last.t-windowSeconds) first--;
    const from = frames[first].t;
    let status;
    if (!count) status = onset === null ? "unreached" : "faded";
    else if (last.t-from < windowSeconds || frames.length-first < 3) status = "short";
    else {
      let low = Infinity, high = 0, sameCount = true;
      for (let i=first; i<frames.length; i++) {
        const f = frames[i];
        if (detectedWaves(run,f) !== count) sameCount = false;
        low = Math.min(low,f.rms); high = Math.max(high,f.rms);
      }
      status = !sameCount ? "changingCount" : high-low > .05*high ? "changingStrength" : "persistent";
    }
    return {modes, count, from, windowSeconds, status};
  }

  function hasSpatialBrake(p) {
    return p.brakeFraction > 0 && p.brakedCars.length > 0 && p.brakedCars.length < p.N;
  }
  function fitRates(run, start, end) {
    if (!hasSpatialBrake(run.p)) return run.modes.map(() => null);
    const selected = run.frames.filter(f => f.t >= start && f.t <= end);
    return run.modes.map(({m}) => {
      if (selected.length < 3) return null;
      const values = selected.map(f => f.amplitudes[m - 1]);
      if (values.some(a => a <= 1e-10)) return null;
      const logs = values.map(Math.log);
      const meanT = selected.reduce((s, f) => s + f.t, 0) / selected.length;
      const meanY = logs.reduce((s, y) => s + y, 0) / logs.length;
      let tt = 0, ty = 0, yy = 0;
      selected.forEach((f, i) => {
        const t = f.t - meanT, y = logs[i] - meanY;
        tt += t * t; ty += t * y; yy += y * y;
      });
      return {slope: ty / tt, r2: yy > 0 ? Math.min(1, ty * ty / (tt * yy)) : null};
    });
  }
  return {defaults, equilibrium, equilibriumSlope, hesitationSlope, spectrum, arzGrowth, initialState, simulate, hasSpatialBrake, fitRates, trigTable, measure, detectedWaves, waveEvolution};
}
const WaveModel = createWaveModel();
if (typeof module !== "undefined" && module.exports) module.exports = WaveModel;
