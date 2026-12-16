const M = require('../src/engine.js');
const P = M.defaults();
const t = M.sheetTraits(P);
const sc = M.sheetCalc(P, t, P.p_event, P.f0, P.mult_surge, 1);
const want = { n95: 38.28331894921691, ehmr: 47.897201787289276, n95b: 1.9053901030509452, ehmrb: 2.5007188488026224, pn: 0.0088991941929462, pe: 0.005202911512481445 };
console.log('Sheet check  N95 net', sc.n95.net.toFixed(4), 'want', want.n95.toFixed(4), '| EHMR net', sc.ehmr.net.toFixed(4), 'want', want.ehmr.toFixed(4));
console.log('BCR', (sc.n95.benefit/sc.n95.cost).toFixed(4), (sc.ehmr.benefit/sc.ehmr.cost).toFixed(4), 'want', want.n95b.toFixed(4), want.ehmrb.toFixed(4));
console.log('p*', sc.n95.pstar.toFixed(5), sc.ehmr.pstar.toFixed(5), 'want', want.pn.toFixed(5), want.pe.toFixed(5));
console.log('baseline peak', sc.baselinePeak.toFixed(4), 'want 0.3160');

// The annual program must reproduce the Sheet's updated base case (December 16, 2026)
{
  const Pa = Object.assign(M.defaults(), { fit_program: 'annual' });
  const sa = M.sheetCalc(Pa, M.sheetTraits(Pa), Pa.p_event, Pa.f0, Pa.mult_surge, 1);
  console.log('Annual program  N95', sa.n95.net.toFixed(2), 'want -24.21 | EHMR', sa.ehmr.net.toFixed(2), 'want -11.70');
  console.log('p*', (sa.n95.pstar * 100).toFixed(2) + '%', (sa.ehmr.pstar * 100).toFixed(2) + '%', 'want 2.68% 2.35%');
}
