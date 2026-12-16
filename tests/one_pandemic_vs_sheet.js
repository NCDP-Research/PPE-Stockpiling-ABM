const M = require('../src/engine.js'); const A = M.A;
const base = Object.assign(M.defaults(), { hetero: false, market_mode: 'fixed', vary_severity: false, smoke_days_prone: 0, n_firms: 200, size_median: 1000, years: 1, mode: 'fixed' });
const t0 = Date.now();
const sim = new M.Simulation(base, { seed: 7, timing: 'forced', forcedYear: 0 }).runToEnd();
console.log('ms', Date.now() - t0);
const b = sim.breakdown(); // per worker over horizon (PV/(W*af)) for money; per worker totals for counters
const af = sim.af, d = Math.pow(1.07, -1);
const perW = (s, k) => b[s][k] * (k < A.NPV ? af / d : 1); // undo annualizing and end-of-year discount -> per-event $ per worker
const sc = M.sheetCalc(base, M.sheetTraits(base), 1, base.f0, base.mult_surge, 1);
for (const [s, name] of [[1, 'n95'], [2, 'ehmr']]) {
  const o = sc[name];
  console.log(`\n${name}: ABM vs Sheet (per worker, per event)`);
  console.log(' work cases averted', (perW(0, A.WCASES) - perW(s, A.WCASES)).toFixed(4), 'sheet', o.cases.toFixed(4));
  console.log(' all cases averted ', (perW(0, A.CASES) - perW(s, A.CASES)).toFixed(4));
  console.log(' worker-days retained', (perW(0, A.ABSDAYS) - perW(s, A.ABSDAYS)).toFixed(3), 'sheet', ((o.Bdays + o.Bwill) / (base.comp_hr * 8 * 1.25)).toFixed(3));
  console.log(' $ absence avoided', (perW(0, A.ABS) - perW(s, A.ABS)).toFixed(1), 'sheet', (o.Bdays + o.Bwill).toFixed(1));
  console.log(' $ continuity avoided', (perW(0, A.CONT) - perW(s, A.CONT)).toFixed(1), 'sheet', o.Bcont.toFixed(1));
  console.log(' $ WC avoided', (perW(0, A.WC) - perW(s, A.WC)).toFixed(2), 'sheet', o.Bwc.toFixed(2));
  console.log(' $ market purchases none', perW(0, A.EVOPS).toFixed(1), ' (sheet jit 120 + onboarding of equipped workers)');
  console.log(' $ event ops strategy', perW(s, A.EVOPS).toFixed(1), 'sheet onboarding+clean', (name==='n95'? 87.445 : 87.445 + 281.34).toFixed(1));
  console.log(' degraded days none / strat', (perW(0, A.DEGDAYS)*1000/1000).toFixed(4), (perW(s, A.DEGDAYS)).toFixed(4));
}
console.log('\nnone absence days/worker', perW(0, A.ABSDAYS).toFixed(2), 'sheet', (120 * (0.01127 + 0.09673 + 0.05)).toFixed(2));
