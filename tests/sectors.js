// Runs the Sectors tab's population (all 16 CISA sectors, defaults) under each shortage rule and prints results by sector.
const M = require('../src/engine.js');
const P = Object.assign(M.defaults(), { mode: 'adaptive' });
for (const alloc of ['prorata', 'priority']) {
  const st = new M.SectorStudy(P, M.sectorDefaults(), 100, 'weighted', 4, alloc);
  while (!st.done) st.step(20);
  console.log(`\n${alloc}: EHMR vs none, employer, $ per on-site worker per year`);
  for (const r of st.summary().sort((a, b) => b.netEmp[2].mean - a.netEmp[2].mean))
    console.log(r.sector.name.padEnd(40), r.netEmp[2].mean.toFixed(1).padStart(7), '+/-', (2 * r.netEmp[2].se).toFixed(1));
}
