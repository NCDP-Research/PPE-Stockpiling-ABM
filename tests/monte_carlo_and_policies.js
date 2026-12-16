const M = require('../src/engine.js');
let t0 = Date.now();
const mc = new M.MonteCarlo({}, 200, 'weighted'); while (!mc.done) mc.step(20);
const s = mc.summary();
console.log('MC weighted 200 runs ms', Date.now() - t0, JSON.stringify({ netEmp: s.netEmp.map(v=>+v.toFixed(2)), netSoc: s.netSoc.map(v=>+v.toFixed(2)), gain: s.shareFirmsGain.map(v=>+v.toFixed(2)), eventRuns: s.eventRuns }));
const mc2 = new M.MonteCarlo({}, 600, 'random'); t0 = Date.now(); while (!mc2.done) mc2.step(50);
const s2 = mc2.summary();
console.log('MC random 600 runs ms', Date.now() - t0, JSON.stringify({ netEmp: s2.netEmp.map(v=>+v.toFixed(2)), netSoc: s2.netSoc.map(v=>+v.toFixed(2)), eventRuns: s2.eventRuns }));
t0 = Date.now();
const pc = new M.PolicyCompare({ mode: 'adaptive' }, [
  { name: 'Status quo', over: {} }, { name: 'Credit $25', over: { credit: 25 } }, { name: 'Subsidy 50%', over: { subsidy_rate: 0.5 } },
  { name: 'Mandate 500+', over: { mandate_size: 500 } }], 100, 'weighted');
while (!pc.done) pc.step(10);
console.log('policy ms', Date.now() - t0);
pc.scen.forEach((sc, k) => {
  const f = (key, d) => { const st = pc.stat(k, key, d); return st.mean.toFixed(2) + '±' + st.se.toFixed(2); };
  console.log(sc.name.padEnd(14), 'covered', f('covered'), 'soc', f('societal'), 'dSoc', f('societal', true), 'gov', f('gov'), 'fill', f('fill'), 'deg', f('deg'));
});
