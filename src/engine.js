/* PPE stockpiling agent-based model: simulation engine.
   Firms are the agents. Each firm holds no stockpile, an N95 stockpile or a reusable
   elastomeric (EHMR) stockpile, and is simulated under all three strategies at once
   ("shadow" runs) so its own counterfactuals are paired on the same random events.
   Firms without enough stock buy N95s from one shared, supply-constrained market.
   Works in a browser (window.PPEABM) and in Node (module.exports). */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- RNG
  function xmur3(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return function () { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return (h ^= h >>> 16) >>> 0; };
  }
  function sfc32(a, b, c, d) {
    return function () {
      a |= 0; b |= 0; c |= 0; d |= 0;
      const t = (((a + b) | 0) + d) | 0; d = (d + 1) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11); c = (c + t) | 0; return (t >>> 0) / 4294967296;
    };
  }
  class Rng {
    constructor(seed) { const s = xmur3(String(seed)); this.u = sfc32(s(), s(), s(), s()); for (let i = 0; i < 12; i++) this.u(); this._z = null; }
    normal() {
      if (this._z !== null) { const z = this._z; this._z = null; return z; }
      let u, v, s; do { u = 2 * this.u() - 1; v = 2 * this.u() - 1; s = u * u + v * v; } while (s >= 1 || s === 0);
      const m = Math.sqrt(-2 * Math.log(s) / s); this._z = v * m; return u * m;
    }
    poisson(l) {
      if (!(l > 0)) return 0;
      if (l < 30) { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= this.u(); } while (p > L); return k - 1; }
      const x = Math.round(l + Math.sqrt(l) * this.normal()); return x < 0 ? 0 : x;
    }
    binom(n, p) {
      if (n <= 0 || p <= 0) return 0; if (p >= 1) return n;
      if (n <= 40) { let k = 0; for (let i = 0; i < n; i++) if (this.u() < p) k++; return k; }
      const np = n * p, nq = n - np;
      if (np < 12) { const k = this.poisson(np); return k > n ? n : k; }
      if (nq < 12) { const k = this.poisson(nq); return n - (k > n ? n : k); }
      const x = Math.round(np + Math.sqrt(np * (1 - p)) * this.normal()); return x < 0 ? 0 : (x > n ? n : x);
    }
    tri(a, m, b) {
      if (!(b > a)) return m; const u = this.u(), c = (m - a) / (b - a);
      return u < c ? a + Math.sqrt(u * (b - a) * (m - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - m));
    }
    lognormal(median, sigma) { return median * Math.exp(sigma * this.normal()); }
    gamma(shape) {
      if (shape < 1) return this.gamma(shape + 1) * Math.pow(this.u(), 1 / shape);
      const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
      for (;;) {
        let x, v; do { x = this.normal(); v = 1 + c * x; } while (v <= 0); v = v * v * v;
        const u = this.u();
        if (u < 1 - 0.0331 * x * x * x * x) return d * v;
        if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
      }
    }
  }

  // ---------------------------------------------------------------- Parameters
  // kind: num | pct (stored as share, shown as %) | usd | int | select | bool
  // sheet: the matching key on the cost-benefit Sheet's Inputs tab, if any.
  const PARAMS = [
    // Simulation
    { key: 'n_firms', group: 'Simulation', label: 'Number of firms', value: 200, kind: 'int', min: 10, max: 2000, step: 10, unit: 'firms', note: 'Each firm is one agent.' },
    { key: 'years', group: 'Simulation', label: 'Years simulated', value: 20, kind: 'int', min: 5, max: 50, step: 1, unit: 'years', note: 'Horizon for costs and benefits. 20 years spans whole N95 and EHMR replacement cycles.' },
    { key: 'mode', group: 'Simulation', label: 'How firms choose a strategy', value: 'fixed', kind: 'select', options: [['fixed', 'Fixed mix (assigned at random)'], ['adaptive', 'Firms decide each year']], note: 'Fixed: firms are assigned a strategy at random and keep it. Adaptive: firms choose and re-choose when stock expires, using their own risk perception and any incentives.' },
    { key: 'hetero', group: 'Simulation', label: 'Firms differ from one another', value: true, kind: 'bool', note: 'Off: every firm gets the Base values (useful for checking against the Sheet). On: size, wages, absenteeism tolerance, value of lost output, smoke exposure, routine respirator use and risk perception vary by firm.' },

    // Strategy mix
    { key: 'mix_n95', group: 'Strategy mix (fixed mode)', label: 'Share of firms with an N95 stockpile', value: 1 / 3, kind: 'pct', min: 0, max: 1, step: 0.01 },
    { key: 'mix_ehmr', group: 'Strategy mix (fixed mode)', label: 'Share of firms with an EHMR stockpile', value: 1 / 3, kind: 'pct', min: 0, max: 1, step: 0.01, note: 'The rest hold no stockpile.' },

    // Firm population
    { key: 'size_median', group: 'Firms', label: 'Median firm size (covered workers)', value: 250, kind: 'int', min: 20, max: 20000, step: 10, unit: 'workers' },
    { key: 'size_sigma', group: 'Firms', label: 'Spread of firm size (log scale)', value: 1.0, kind: 'num', min: 0, max: 2.5, step: 0.05, note: 'Lognormal sigma. 1.0 puts the middle 50% of firms between about half and twice the median.' },
    { key: 'smoke_prone_share', group: 'Firms', label: 'Share of firms in smoke-prone regions', value: 0.5, kind: 'pct', min: 0, max: 1, step: 0.05 },
    { key: 'routine_share', group: 'Firms', label: 'Share of firms that use respirators routinely', value: 0.15, kind: 'pct', min: 0, max: 1, step: 0.05, note: 'These firms can rotate stock into daily use before it expires (Sheet High values: 50% of N95s, 25% of EHMRs).' },

    // Decisions (adaptive)
    { key: 'init_n95', group: 'Firm decisions (adaptive mode)', label: 'Firms holding N95 stock at the start', value: 0.10, kind: 'pct', min: 0, max: 1, step: 0.01, note: 'Assumption to be checked against interviews.' },
    { key: 'init_ehmr', group: 'Firm decisions (adaptive mode)', label: 'Firms holding EHMR stock at the start', value: 0.02, kind: 'pct', min: 0, max: 1, step: 0.01 },
    { key: 'perc_median', group: 'Firm decisions (adaptive mode)', label: 'Typical perceived pandemic risk, as a share of the true risk', value: 0.5, kind: 'pct', min: 0.05, max: 3, step: 0.05, note: 'Assumption. Below 100% means firms underrate the risk, as the interview guide expects after COVID-era urgency faded.' },
    { key: 'perc_sigma', group: 'Firm decisions (adaptive mode)', label: 'Spread of perceived risk across firms (log scale)', value: 0.75, kind: 'num', min: 0, max: 2, step: 0.05 },
    { key: 'sal_boost', group: 'Firm decisions (adaptive mode)', label: 'Perceived risk right after a pandemic, as a multiple', value: 3, kind: 'num', min: 1, max: 10, step: 0.5, note: 'Assumption: risk salience jumps after an event, then fades.' },
    { key: 'sal_degraded', group: 'Firm decisions (adaptive mode)', label: 'Extra multiple for firms whose operations were disrupted', value: 1.5, kind: 'num', min: 1, max: 5, step: 0.25 },
    { key: 'sal_halflife', group: 'Firm decisions (adaptive mode)', label: 'Half-life of that boost', value: 3, kind: 'num', min: 0.5, max: 20, step: 0.5, unit: 'years' },
    { key: 'review_rate', group: 'Firm decisions (adaptive mode)', label: 'Chance a firm without stock reconsiders in a given year', value: 0.25, kind: 'pct', min: 0, max: 1, step: 0.05, note: 'Firms with stock reconsider when it expires (N95s) or when facepieces expire (EHMRs).' },
    { key: 'choice_noise', group: 'Firm decisions (adaptive mode)', label: 'Decision noise', value: 10, kind: 'usd', min: 1, max: 200, step: 1, unit: '$/worker/yr', note: 'Logit scale. Firms first choose whether to stockpile, then which type. Larger values make choices less driven by expected net benefit.' },
    { key: 'inertia', group: 'Firm decisions (adaptive mode)', label: 'Preference for keeping the current choice', value: 10, kind: 'usd', min: 0, max: 200, step: 1, unit: '$/worker/yr' },
    { key: 'recognition', group: 'Firm decisions (adaptive mode)', label: 'Share of willingness and continuity benefits firms count', value: 0.25, kind: 'pct', min: 0, max: 1, step: 0.05, note: 'Calibration assumption. Firms may not credit fear-driven absence or disruption when they decide; 25% keeps adoption low without incentives, as the Pathway Policy report and the literature describe. Outcomes always count the full benefit.' },
    { key: 'ehmr_penalty', group: 'Firm decisions (adaptive mode)', label: 'Reluctance toward unfamiliar EHMRs', value: 0, kind: 'usd', min: 0, max: 200, step: 1, unit: '$/worker/yr' },
    { key: 'peer_bonus', group: 'Firm decisions (adaptive mode)', label: 'Peer effect when every other firm stockpiles', value: 0, kind: 'usd', min: 0, max: 200, step: 1, unit: '$/worker/yr', note: 'Scaled by the share of workers already covered.' },
    { key: 'peak_days', group: 'Firm decisions (adaptive mode)', label: 'Working days at peak (firms’ own estimate)', value: 20, kind: 'num', min: 0, max: 60, step: 1, unit: 'days', sheet: 'peak_days' },

    // Policy
    { key: 'subsidy_rate', group: 'Incentives and rules', label: 'Purchase subsidy or tax credit', value: 0, kind: 'pct', min: 0, max: 1, step: 0.05, note: 'Share of stockpile purchases paid by government.' },
    { key: 'subsidy_target', group: 'Incentives and rules', label: 'Subsidy applies to', value: 'both', kind: 'select', options: [['both', 'N95 and EHMR'], ['ehmr', 'EHMR only'], ['n95', 'N95 only']] },
    { key: 'credit', group: 'Incentives and rules', label: 'Annual credit per covered worker (e.g., insurance premium credit)', value: 0, kind: 'usd', min: 0, max: 200, step: 1, unit: '$/worker/yr' },
    { key: 'loan_on', group: 'Incentives and rules', label: 'Low-interest loans for stockpile purchases', value: false, kind: 'bool', note: 'Modeled as the equivalent subsidy: the value of paying over the shelf life at the loan rate instead of the firm’s discount rate.' },
    { key: 'loan_rate', group: 'Incentives and rules', label: 'Loan interest rate', value: 0.01, kind: 'pct', min: 0, max: 0.2, step: 0.005 },
    { key: 'buyback', group: 'Incentives and rules', label: 'Buyback of unused stock at expiry (market guarantee), share of price', value: 0, kind: 'pct', min: 0, max: 1, step: 0.05, note: 'Government reimburses firms for stock that expires unused, as Pathway Policy describes for a BioShield-style guarantee.' },
    { key: 'mandate_size', group: 'Incentives and rules', label: 'Mandate: firms at or above this size must stockpile (0 = off)', value: 0, kind: 'int', min: 0, max: 20000, step: 50, unit: 'workers', note: 'Stands in for a worker protection standard, agency rule or state requirement.' },
    { key: 'mandate_compliance', group: 'Incentives and rules', label: 'Mandate compliance', value: 0.9, kind: 'pct', min: 0, max: 1, step: 0.05 },
    { key: 'legal_cost', group: 'Incentives and rules', label: 'Expected legal cost per work-acquired case', value: 0, kind: 'usd', min: 0, max: 100000, step: 500, unit: '$/case', note: 'Assumption; 0 by default because no estimate is in hand. Paid by every firm unless the liability shield applies.' },
    { key: 'liability_shield', group: 'Incentives and rules', label: 'Liability shield for firms that hold a stockpile', value: false, kind: 'bool' },
    { key: 'vmi_on', group: 'Incentives and rules', label: 'N95 subscription (vendor-managed inventory) available', value: false, kind: 'bool', note: 'The firm pays an annual fee; the vendor stores and rotates the N95s, so nothing expires on the firm’s books. Respirators used in an event or on smoke days are still paid for.' },
    { key: 'vmi_fee', group: 'Incentives and rules', label: 'Subscription fee, share of stock value per year', value: 0.15, kind: 'pct', min: 0, max: 1, step: 0.01, note: 'Assumption: the vendor’s cost of capital, storage and handling.' },

    // Market
    { key: 'market_mode', group: 'Respirator market during a pandemic', label: 'Market model', value: 'shared', kind: 'select', options: [['shared', 'Shared market: supply and price respond to demand'], ['fixed', 'Fixed, as in the Sheet']], note: 'Fixed uses the Sheet’s share obtainable and price multiple for every firm.' },
    { key: 'supply_start', group: 'Respirator market during a pandemic', label: 'Supply on day 1, as a share of all firms’ daily need', value: 0.05, kind: 'pct', min: 0, max: 2, step: 0.01, note: 'What reaches these firms after healthcare is served. Assumption; with the defaults a firm with no stock obtains about 25% of its need over the event, near the Sheet’s 20%.' },
    { key: 'supply_end', group: 'Respirator market during a pandemic', label: 'Supply after ramp-up, as a share of daily need', value: 0.40, kind: 'pct', min: 0, max: 3, step: 0.01 },
    { key: 'ramp_days', group: 'Respirator market during a pandemic', label: 'Working days for supply to ramp up', value: 105, kind: 'int', min: 1, max: 400, step: 5, unit: 'days', note: 'Blueprint Biosecurity: domestic makers could take up to five months to meet a demand spike.' },
    { key: 'price_cap', group: 'Respirator market during a pandemic', label: 'Highest price multiple when nothing can be supplied', value: 6, kind: 'num', min: 1, max: 30, step: 0.5, unit: 'x', note: 'Price multiple = 1 + (cap − 1) × unmet share of demand. At 20% fill this gives 5x, the Sheet’s value.' },
    { key: 'allocation', group: 'Respirator market during a pandemic', label: 'Who gets scarce supply', value: 'prorata', kind: 'select', options: [['prorata', 'Everyone gets the same share'], ['largeFirst', 'Largest buyers first']] },
    { key: 'f0', group: 'Respirator market during a pandemic', label: 'Share of need obtainable without a stockpile (fixed market)', value: 0.2, kind: 'pct', min: 0, max: 1, step: 0.05, sheet: 'f0' },
    { key: 'mult_surge', group: 'Respirator market during a pandemic', label: 'Price multiple at time of need (fixed market)', value: 5, kind: 'num', min: 1, max: 30, step: 0.5, unit: 'x', sheet: 'mult_surge' },

    // Pandemic
    { key: 'p_event', group: 'Pandemic', label: 'Annual probability of a severe respiratory pandemic', value: 0.02, kind: 'pct', min: 0, max: 0.5, step: 0.005, sheet: 'p_event' },
    { key: 'D_event', group: 'Pandemic', label: 'Working days respirators are needed per event', value: 120, kind: 'int', min: 20, max: 500, step: 5, unit: 'days', sheet: 'D_event' },
    { key: 'waves', group: 'Pandemic', label: 'Number of waves', value: 2, kind: 'int', min: 1, max: 4, step: 1, note: 'OSHA 2008 planned for two 12-week waves.' },
    { key: 'peak_ratio', group: 'Pandemic', label: 'Peak-to-average absenteeism', value: 2, kind: 'num', min: 1.1, max: 6, step: 0.1, sheet: 'peak_ratio', note: 'Sets how sharply each wave peaks. Illness, fear-driven and other absence all follow the wave.' },
    { key: 'vary_severity', group: 'Pandemic', label: 'Attack rate varies from event to event', value: true, kind: 'bool', note: 'Drawn from a triangular distribution between the Sheet’s Low and High values, peaking at Base.' },
    { key: 'AR', group: 'Pandemic', label: 'Clinical attack rate among working adults, without respirators', value: 0.2, kind: 'pct', min: 0.01, max: 0.9, step: 0.01, sheet: 'AR' },
    { key: 'AR_lo', group: 'Pandemic', label: 'Lowest attack rate', value: 0.1, kind: 'pct', min: 0, max: 0.9, step: 0.01 },
    { key: 'AR_hi', group: 'Pandemic', label: 'Highest attack rate', value: 0.35, kind: 'pct', min: 0, max: 0.95, step: 0.01 },
    { key: 'w_share', group: 'Pandemic', label: 'Share of worker infections acquired at work', value: 0.3, kind: 'pct', min: 0, max: 1, step: 0.05, sheet: 'w_share' },
    { key: 'days_case', group: 'Pandemic', label: 'Workdays lost per clinical case', value: 7, kind: 'int', min: 1, max: 30, step: 1, unit: 'days', sheet: 'days_case' },
    { key: 'eff_n95', group: 'Pandemic', label: 'N95: protection against work-acquired infection while worn', value: 0.7, kind: 'pct', min: 0, max: 1, step: 0.05, sheet: 'eff_n95' },
    { key: 'eff_ehmr', group: 'Pandemic', label: 'EHMR: protection against work-acquired infection while worn', value: 0.75, kind: 'pct', min: 0, max: 1, step: 0.05, sheet: 'eff_ehmr' },
    { key: 'adh_n95', group: 'Pandemic', label: 'N95: share of exposure time actually worn', value: 0.8, kind: 'pct', min: 0, max: 1, step: 0.05, sheet: 'adh_n95' },
    { key: 'adh_ehmr', group: 'Pandemic', label: 'EHMR: share of exposure time actually worn', value: 0.7, kind: 'pct', min: 0, max: 1, step: 0.05, sheet: 'adh_ehmr' },
    { key: 'W0', group: 'Pandemic', label: 'Willingness to work without assured protection', value: 0.65, kind: 'pct', min: 0, max: 1, step: 0.01, sheet: 'W0' },
    { key: 'OR_n95', group: 'Pandemic', label: 'Odds ratio for willingness with assured N95s', value: 2, kind: 'num', min: 1, max: 10, step: 0.1, sheet: 'OR_n95' },
    { key: 'OR_ehmr', group: 'Pandemic', label: 'Odds ratio for willingness with assured EHMRs', value: 2, kind: 'num', min: 1, max: 10, step: 0.1, sheet: 'OR_ehmr' },
    { key: 'conv', group: 'Pandemic', label: 'Share of stated unwillingness that becomes absence', value: 0.3, kind: 'pct', min: 0, max: 1, step: 0.05, sheet: 'conv' },
    { key: 'other_abs', group: 'Pandemic', label: 'Other event absenteeism (caregiving, closures), average', value: 0.05, kind: 'pct', min: 0, max: 0.5, step: 0.01, sheet: 'other_abs' },
    { key: 'tol', group: 'Pandemic', label: 'Absenteeism a firm absorbs before output falls (typical)', value: 0.15, kind: 'pct', min: 0, max: 0.6, step: 0.01, sheet: 'tol', note: 'Varies by firm between the Sheet’s Low (10%) and High (25%) when firms differ.' },
    { key: 'var_mult', group: 'Pandemic', label: 'Value lost per worker-day above that level, x daily pay (typical)', value: 3, kind: 'num', min: 0, max: 15, step: 0.5, unit: 'x', sheet: 'var_mult', note: 'Varies by firm between 1.5 and 6 when firms differ.' },
    { key: 'wc_rate', group: 'Pandemic', label: 'Share of work-acquired cases that become paid comp claims', value: 0.1, kind: 'pct', min: 0, max: 1, step: 0.01, sheet: 'wc_rate' },
    { key: 'wc_cost', group: 'Pandemic', label: 'Average paid workers’ comp claim', value: 9600, kind: 'usd', min: 0, max: 100000, step: 100, unit: '$/claim', sheet: 'wc_cost' },

    // Economics
    { key: 'comp_hr', group: 'Wages and discounting', label: 'Employer compensation cost per hour (typical)', value: 46.89, kind: 'usd', min: 5, max: 200, step: 0.01, unit: '$/hour', sheet: 'comp_hr', note: 'BLS ECEC, June 2026. Varies by firm between $25.20 and $54.00 when firms differ.' },
    { key: 'hours_day', group: 'Wages and discounting', label: 'Paid hours per workday', value: 8, kind: 'num', min: 1, max: 24, step: 0.5, unit: 'hours', sheet: 'hours_day' },
    { key: 'prod_mult', group: 'Wages and discounting', label: 'Output value of a worker-day, x compensation', value: 1.25, kind: 'num', min: 0.5, max: 5, step: 0.05, unit: 'x', sheet: 'prod_mult' },
    { key: 'disc', group: 'Wages and discounting', label: 'Discount rate (real, annual)', value: 0.07, kind: 'pct', min: 0, max: 0.3, step: 0.005, sheet: 'disc' },

    // Stockpile
    { key: 'p_n95', group: 'Stockpile design and costs', label: 'N95 unit price', value: 1, kind: 'usd', min: 0.1, max: 10, step: 0.05, unit: '$/unit', sheet: 'p_n95' },
    { key: 'p_face', group: 'Stockpile design and costs', label: 'EHMR facepiece price', value: 30, kind: 'usd', min: 1, max: 300, step: 1, unit: '$/unit', sheet: 'p_face' },
    { key: 'p_filt', group: 'Stockpile design and costs', label: 'P100 filter pair price', value: 12, kind: 'usd', min: 1, max: 100, step: 0.5, unit: '$/pair', sheet: 'p_filt' },
    { key: 'L_n95', group: 'Stockpile design and costs', label: 'N95 shelf life', value: 5, kind: 'int', min: 1, max: 20, step: 1, unit: 'years', sheet: 'L_n95' },
    { key: 'L_face', group: 'Stockpile design and costs', label: 'EHMR facepiece shelf life', value: 10, kind: 'int', min: 1, max: 30, step: 1, unit: 'years', sheet: 'L_face' },
    { key: 'L_filt', group: 'Stockpile design and costs', label: 'P100 filter shelf life', value: 5, kind: 'int', min: 1, max: 20, step: 1, unit: 'years', sheet: 'L_filt' },
    { key: 'v_n95', group: 'Stockpile design and costs', label: 'Storage volume per N95, cased', value: 0.0075, kind: 'num', min: 0.001, max: 0.05, step: 0.0005, unit: 'cu ft', sheet: 'v_n95' },
    { key: 'v_face', group: 'Stockpile design and costs', label: 'Storage volume per boxed EHMR facepiece', value: 0.09, kind: 'num', min: 0.01, max: 0.5, step: 0.01, unit: 'cu ft', sheet: 'v_face' },
    { key: 'v_filt', group: 'Stockpile design and costs', label: 'Storage volume per filter pair', value: 0.012, kind: 'num', min: 0.001, max: 0.1, step: 0.001, unit: 'cu ft', sheet: 'v_filt' },
    { key: 'c_store', group: 'Stockpile design and costs', label: 'Warehouse storage cost', value: 5.52, kind: 'usd', min: 0, max: 30, step: 0.01, unit: '$/cu ft/yr', sheet: 'c_store' },
    { key: 'mgmt', group: 'Stockpile design and costs', label: 'Inventory management and insurance', value: 0.02, kind: 'pct', min: 0, max: 0.2, step: 0.005, unit: 'of stock value/yr', sheet: 'mgmt' },
    { key: 'Ds_n95', group: 'Stockpile design and costs', label: 'Days of protection stocked, N95', value: 120, kind: 'int', min: 10, max: 500, step: 5, unit: 'days', sheet: 'Ds_n95' },
    { key: 'Ds_ehmr', group: 'Stockpile design and costs', label: 'Days of protection stocked, EHMR', value: 120, kind: 'int', min: 10, max: 500, step: 5, unit: 'days', sheet: 'Ds_ehmr' },
    { key: 'n95_day', group: 'Stockpile design and costs', label: 'N95s used per worker per day', value: 1, kind: 'num', min: 0.25, max: 6, step: 0.25, unit: 'units', sheet: 'n95_day' },
    { key: 'filt_days', group: 'Stockpile design and costs', label: 'Working days per P100 filter pair', value: 40, kind: 'int', min: 1, max: 200, step: 1, unit: 'days', sheet: 'filt_days' },
    { key: 'spare', group: 'Stockpile design and costs', label: 'Extra EHMR facepieces for sizing and breakage', value: 0.1, kind: 'pct', min: 0, max: 1, step: 0.01, sheet: 'spare' },
    { key: 'c_med', group: 'Stockpile design and costs', label: 'Medical evaluation per worker', value: 29, kind: 'usd', min: 0, max: 300, step: 1, unit: '$/worker', sheet: 'c_med' },
    { key: 'c_fit', group: 'Stockpile design and costs', label: 'Fit test per worker', value: 35, kind: 'usd', min: 0, max: 300, step: 1, unit: '$/worker', sheet: 'c_fit' },
    { key: 't_train', group: 'Stockpile design and costs', label: 'Training time per worker', value: 0.5, kind: 'num', min: 0, max: 8, step: 0.25, unit: 'hours', sheet: 't_train' },
    { key: 'fit_program', group: 'Stockpile design and costs', label: 'Fit testing and training program', value: 'jit', kind: 'select', options: [['jit', 'Just in time: fit test and train when a pandemic starts'], ['annual', 'Annual: every worker kept fit-tested and trained'], ['none', 'None: no fit testing or training']], note: 'Sheet key: ready (just in time = 0%, annual = 100%). The Sheet\u2019s base case uses the annual program as of December 16, 2026; choosing Annual here reproduces it. With None, nothing is spent on medical evaluations, fit tests or training, but respirators protect less. Sector firms with routine respirator use already run a program and are unaffected by None.' },
    { key: 'unfitted_eff', group: 'Stockpile design and costs', label: 'Protection kept without fit testing, share of fitted protection', value: 0.7, kind: 'pct', min: 0.1, max: 1, step: 0.05, note: 'Used only when the program is None. Assumption: respirators that are not fit tested leak more; only about half of first-time wearers pass a quantitative fit test.' },
    { key: 'reeval', group: 'Stockpile design and costs', label: 'Years between medical re-evaluations', value: 5, kind: 'num', min: 1, max: 20, step: 1, unit: 'years', sheet: 'reeval' },
    { key: 'fixed_firm_cost', group: 'Stockpile design and costs', label: 'Fixed cost per company of running a stockpile', value: 0, kind: 'usd', min: 0, max: 100000, step: 100, unit: '$/company/yr', note: 'Assumption; $0 by default. Costs that do not grow with the workforce, such as administering the program or a minimum storage lease. Above $0, stockpiling costs small firms more per worker.' },
    { key: 't_clean', group: 'Stockpile design and costs', label: 'EHMR cleaning time per worker per day', value: 3, kind: 'num', min: 0, max: 30, step: 0.5, unit: 'minutes', sheet: 't_clean' },

    // Smoke
    { key: 'smoke_days_prone', group: 'Wildfire smoke', label: 'Smoke days a year in a smoke-prone region (average)', value: 6, kind: 'num', min: 0, max: 60, step: 0.5, unit: 'days', note: 'With half of firms smoke-prone, the average firm sees 3 days, the Sheet’s Base.' },
    { key: 'smoke_cv', group: 'Wildfire smoke', label: 'Year-to-year variation in smoke (coefficient of variation)', value: 0.8, kind: 'num', min: 0, max: 3, step: 0.1 },
    { key: 'smoke_share', group: 'Wildfire smoke', label: 'Share of covered workers exposed on smoke days (typical)', value: 0.5, kind: 'pct', min: 0, max: 1, step: 0.05, sheet: 'smoke_share' },
    { key: 'smoke_loss', group: 'Wildfire smoke', label: 'Output lost per exposed worker per smoke day', value: 0.063, kind: 'num', min: 0, max: 0.5, step: 0.001, unit: 'share of a day', sheet: 'smoke_loss' },
    { key: 'smoke_avert', group: 'Wildfire smoke', label: 'Share of that loss a respirator prevents', value: 0.3, kind: 'pct', min: 0, max: 1, step: 0.05, sheet: 'smoke_avert' },
    { key: 'smoke_filt', group: 'Wildfire smoke', label: 'Smoke days per P100 filter pair', value: 10, kind: 'num', min: 1, max: 60, step: 1, unit: 'days', sheet: 'smoke_filt' },

    // Society
    { key: 'med_cost', group: 'Societal perspective', label: 'Medical cost per clinical case', value: 1000, kind: 'usd', min: 0, max: 50000, step: 50, unit: '$/case', sheet: 'med_cost' },
    { key: 'cfr', group: 'Societal perspective', label: 'Deaths per clinical case, working-age', value: 0.002, kind: 'pct', min: 0, max: 0.1, step: 0.0005, sheet: 'cfr' },
    { key: 'vsl', group: 'Societal perspective', label: 'Value per statistical life', value: 13600000, kind: 'usd', min: 0, max: 50000000, step: 100000, unit: '$', sheet: 'vsl' },
    { key: 'onward', group: 'Societal perspective', label: 'Further cases per work-acquired case', value: 0.5, kind: 'num', min: 0, max: 5, step: 0.1, unit: 'cases', sheet: 'onward' }
  ];

  function defaults() { const P = {}; for (const p of PARAMS) P[p.key] = p.value; return P; }

  // The fit-testing program choice, folded into the Sheet inputs: annual sets ready = 1, just in time sets
  // ready = 0, and none drops the costs but cuts protection by the unfitted share.
  function fitNorm(P) {
    const fp = P.fit_program || 'jit';
    if (fp === 'annual') return Object.assign({}, P, { ready: 1 });
    if (fp === 'none') return Object.assign({}, P, { ready: 0, c_med: 0, c_fit: 0, t_train: 0, eff_n95: P.eff_n95 * P.unfitted_eff, eff_ehmr: P.eff_ehmr * P.unfitted_eff });
    return Object.assign({}, P, { ready: 0 });
  }

  // ---------------------------------------------------------------- Sheet formulas
  // Reproduces the cost-benefit Sheet (Model tab, column D) for one worker. Firms use it,
  // with their own traits and perceived risk, to decide; the app also shows it for reference.
  function sheetCalc(P, t, p, f0, mult, recog, inc) {
    if (recog === undefined) recog = 1;
    P = fitNorm(P);
    inc = Object.assign({ sub: [0, 0, 0], subFilt: 0, subPlain: [0, 0, 0], buyback: 0, credit: 0, legal: 0, shield: false, vmi: false }, inc || {});
    const comp = t.comp_hr, day_comp = comp * P.hours_day, day_val = day_comp * P.prod_mult, r = P.disc;
    const crf = L => (r > 0 ? r / (1 - Math.pow(1 + r, -L)) : 1 / L);
    const ready_ann = P.ready * (P.c_fit + P.t_train * comp + P.c_med / P.reeval) + (P.fixed_firm_cost && t.N ? P.fixed_firm_cost / t.N : 0);
    const onboard = (1 - P.ready) * (P.c_med + P.c_fit + P.t_train * comp);
    const D = P.D_event, sd = t.smoke_days, ss = t.smoke_share;
    const odds0 = P.W0 / (1 - P.W0);
    const W1n = odds0 * P.OR_n95 / (1 + odds0 * P.OR_n95), W1e = odds0 * P.OR_ehmr / (1 + odds0 * P.OR_ehmr);
    const b_jit = D * f0 * P.n95_day * P.p_n95 * mult;
    const b_pi = P.eff_n95 * P.adh_n95 * f0;
    const b_W = P.W0 + (W1n - P.W0) * f0, b_fear = (1 - b_W) * P.conv;
    const b_ill = P.AR * (1 - P.w_share * b_pi) * P.days_case / D;
    const b_peak = Math.min(1, (b_ill + b_fear + P.other_abs) * P.peak_ratio);
    const b_loss = P.peak_days * Math.max(0, b_peak - t.tol) * t.var_mult * day_comp;
    const b_work = P.AR * P.w_share * (1 - b_pi);
    const out = {};
    // N95
    {
      const rot = t.rot_n95, units = P.Ds_n95 * P.n95_day, init = units * P.p_n95, vol = units * P.v_n95;
      const cov = Math.min(1, P.Ds_n95 / D), share = cov + (1 - cov) * f0;
      const sub = inc.sub[1];
      let cap, store, mg;
      if (inc.vmi) { cap = P.vmi_fee * init * (1 - inc.subPlain[1]); store = 0; mg = 0; }
      else {
        cap = init * (rot * r + (1 - rot) * crf(P.L_n95)) * (1 - sub) - inc.buyback * init * (1 - rot) * (crf(P.L_n95) - r);
        store = vol * P.c_store; mg = init * P.mgmt;
      }
      const jit = D * (1 - cov) * f0 * P.n95_day * P.p_n95 * mult;
      const replen = Math.min(P.Ds_n95, D) * P.n95_day * P.p_n95 * (1 - sub);
      const evc = onboard + replen, smc = sd * ss * P.p_n95 * (1 - sub);
      const fixed = cap + store + mg + ready_ann, cost = fixed + p * evc + smc;
      const pi = P.eff_n95 * P.adh_n95 * share, cases = P.AR * P.w_share * (pi - b_pi);
      const Bdays = cases * P.days_case * day_val, Bwc = cases * P.wc_rate * P.wc_cost;
      const W = P.W0 + (W1n - P.W0) * share, fear = (1 - W) * P.conv;
      const Bwill = (b_fear - fear) * D * day_val;
      const ill = P.AR * (1 - P.w_share * pi) * P.days_case / D, peak = Math.min(1, (ill + fear + P.other_abs) * P.peak_ratio);
      const loss = P.peak_days * Math.max(0, peak - t.tol) * t.var_mult * day_comp, Bcont = b_loss - loss;
      const Bjit = b_jit - jit;
      const Blegal = inc.legal * (b_work - (inc.shield ? 0 : P.AR * P.w_share * (1 - pi)));
      const Bev = Bdays + Bwc + recog * (Bwill + Bcont) + Bjit + Blegal;
      const Bsm = sd * ss * P.smoke_loss * P.smoke_avert * P.eff_n95 * P.adh_n95 * day_val;
      const benefit = p * Bev + Bsm + inc.credit;
      out.n95 = { net: benefit - cost, cost, benefit, fixed, eventCost: evc, eventBenefit: Bev, smokeB: Bsm, smokeC: smc, cap,
        Bdays, Bwc, Bwill, Bcont, Bjit, Blegal, cases, peak, init, vol };
    }
    // EHMR
    {
      const rot = t.rot_ehmr, faces = 1 + P.spare, fpw = Math.ceil(P.Ds_ehmr / P.filt_days - 1e-9), filt = fpw;
      const faceVal = faces * P.p_face, filtVal = filt * P.p_filt, init = faceVal + filtVal, vol = faces * P.v_face + filt * P.v_filt;
      const cov = Math.min(1, fpw * P.filt_days / D), share = cov + (1 - cov) * f0;
      const sF = inc.sub[2], sP = inc.subFilt;
      const cap = faceVal * (rot * r + (1 - rot) * crf(P.L_face)) * (1 - sF) + filtVal * (rot * r + (1 - rot) * crf(P.L_filt)) * (1 - sP)
        - inc.buyback * (1 - rot) * (faceVal * (crf(P.L_face) - r) + filtVal * (crf(P.L_filt) - r));
      const store = vol * P.c_store, mg = init * P.mgmt;
      const jit = D * (1 - cov) * f0 / P.filt_days * P.p_filt * mult;
      const replen = Math.min(fpw, D / P.filt_days) * P.p_filt * (1 - sP);
      const clean = D * share * P.t_clean / 60 * comp;
      const evc = onboard + replen + clean;
      const smc = sd * ss * (P.p_filt / P.smoke_filt * (1 - sP) + P.t_clean / 60 * comp) + (sd > 0 ? ss * (1 - P.ready) * P.c_med / P.reeval : 0);
      const fixed = cap + store + mg + ready_ann, cost = fixed + p * evc + smc;
      const pi = P.eff_ehmr * P.adh_ehmr * share, cases = P.AR * P.w_share * (pi - b_pi);
      const Bdays = cases * P.days_case * day_val, Bwc = cases * P.wc_rate * P.wc_cost;
      const W = P.W0 + (W1e - P.W0) * share, fear = (1 - W) * P.conv;
      const Bwill = (b_fear - fear) * D * day_val;
      const ill = P.AR * (1 - P.w_share * pi) * P.days_case / D, peak = Math.min(1, (ill + fear + P.other_abs) * P.peak_ratio);
      const loss = P.peak_days * Math.max(0, peak - t.tol) * t.var_mult * day_comp, Bcont = b_loss - loss;
      const Bjit = b_jit - jit;
      const Blegal = inc.legal * (b_work - (inc.shield ? 0 : P.AR * P.w_share * (1 - pi)));
      const Bev = Bdays + Bwc + recog * (Bwill + Bcont) + Bjit + Blegal;
      const Bsm = sd * ss * P.smoke_loss * P.smoke_avert * P.eff_ehmr * P.adh_ehmr * day_val;
      const benefit = p * Bev + Bsm + inc.credit;
      out.ehmr = { net: benefit - cost, cost, benefit, fixed, eventCost: evc, eventBenefit: Bev, smokeB: Bsm, smokeC: smc, cap,
        Bdays, Bwc, Bwill, Bcont, Bjit, Blegal, cases, peak, init, vol };
    }
    out.baselinePeak = b_peak;
    // break-even annual pandemic probability, as on the Sheet
    for (const k of ['n95', 'ehmr']) { const o = out[k]; o.pstar = (o.eventBenefit - o.eventCost) > 0 ? Math.max(0, (o.fixed + o.smokeC - o.smokeB - inc.credit) / (o.eventBenefit - o.eventCost)) : NaN; }
    return out;
  }
  function sheetTraits(P) {
    return { comp_hr: P.comp_hr, tol: P.tol, var_mult: P.var_mult, smoke_days: P.smoke_days_prone * P.smoke_prone_share,
      smoke_share: P.smoke_share, rot_n95: 0, rot_ehmr: 0 };
  }

  // Each wave follows sin(pi x)^(2k). Its peak-to-average ratio is sqrt(pi) G(k+1) / G(k+1/2);
  // solve for the k that gives the requested ratio (k = 1 gives a ratio of 2).
  function lgamma(x) { // Lanczos
    const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let y = x, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp); let ser = 1.000000000190015;
    for (let j = 0; j < 6; j++) ser += c[j] / ++y; return -tmp + Math.log(2.5066282746310005 * ser / x);
  }
  function waveRatio(k) { return Math.exp(0.5 * Math.log(Math.PI) + lgamma(k + 1) - lgamma(k + 0.5)); }
  function shapePower(ratio) {
    if (!(ratio > 1.0001)) return 0.0001;
    let lo = 0.0001, hi = 200; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (waveRatio(m) < ratio) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  // ---------------------------------------------------------------- Accounts
  // Present-value accumulators (0-14) and undiscounted counters (15+).
  const A = {
    PURCH: 0, HOLD: 1, CREDIT: 2, EVOPS: 3, ABS: 4, CONT: 5, WC: 6, SMOPS: 7, SMLOSS: 8, RESID: 9, LEGAL: 10, BUYBACK: 11,
    GOVSUB: 12, GOVCRED: 13, GOVBUY: 14, MED: 15, DEATH: 16, ONWARD: 17, NPV: 18,
    CASES: 18, WCASES: 19, ABSDAYS: 20, DEGDAYS: 21, DEATHS: 22, MKTUNITS: 23, WRITEOFF: 24, PROTDAYS: 25, EXPOSDAYS: 26, N: 27
  };
  const EMP_CATS = [A.PURCH, A.HOLD, A.CREDIT, A.EVOPS, A.ABS, A.CONT, A.WC, A.SMOPS, A.SMLOSS, A.RESID, A.LEGAL, A.BUYBACK];
  function employerTotal(a) { let s = 0; for (const k of EMP_CATS) s += a[k]; return s; }
  // Society: remove transfers (comp claims, legal payouts, credits, buybacks), add back subsidies, add health costs.
  function societalTotal(a) { return employerTotal(a) - a[A.WC] - a[A.LEGAL] - a[A.CREDIT] - a[A.BUYBACK] + a[A.GOVSUB] + a[A.MED] + a[A.DEATH] + a[A.ONWARD]; }
  function govTotal(a) { return a[A.GOVSUB] + a[A.GOVCRED] + a[A.GOVBUY]; }

  const STRATS = ['none', 'n95', 'ehmr'];

  // ---------------------------------------------------------------- Incentives
  const crfOf = (rate, L) => (rate > 0 ? rate / (1 - Math.pow(1 + rate, -L)) : 1 / L);
  // share of a purchase the government bears: subsidy or tax credit, plus the subsidy value of a cheap loan
  function subRateOf(P, s, L) {
    if (s === 0) return 0;
    let sub = 0;
    if (P.subsidy_target === 'both' || (P.subsidy_target === 'ehmr' && s === 2) || (P.subsidy_target === 'n95' && s === 1)) sub = P.subsidy_rate;
    const loan = P.loan_on && L ? Math.max(0, 1 - crfOf(P.loan_rate, L) / crfOf(P.disc, L)) : 0;
    return 1 - (1 - sub) * (1 - loan);
  }
  function incentivesOf(P) {
    return { sub: [0, subRateOf(P, 1, P.L_n95), subRateOf(P, 2, P.L_face)], subFilt: subRateOf(P, 2, P.L_filt), subPlain: [0, subRateOf(P, 1), subRateOf(P, 2)],
      buyback: P.buyback, credit: P.credit, legal: P.legal_cost, shield: P.liability_shield, vmi: P.vmi_on };
  }

  // ---------------------------------------------------------------- One company
  // t: {N, comp_hr, tol, var_mult, smokeMean, smoke_share, routine, bias}
  function companySpec(P, t) {
    P = fitNorm(P);
    const N = t.N, rotN = t.routine ? 0.5 : 0, rotE = t.routine ? 0.25 : 0;
    const units = N * P.Ds_n95 * P.n95_day, nVal = units * P.p_n95, nVol = units * P.v_n95;
    const faces = Math.ceil(N * (1 + P.spare) - 1e-9), fpw = Math.ceil(P.Ds_ehmr / P.filt_days - 1e-9), pairs = N * fpw;
    const faceVal = faces * P.p_face, filtVal = pairs * P.p_filt, eVal = faceVal + filtVal, eVol = faces * P.v_face + pairs * P.v_filt;
    const ready = N * P.ready * (P.c_fit + P.t_train * t.comp_hr + P.c_med / P.reeval) + (P.fixed_firm_cost || 0), r = P.disc;
    return {
      n95: { units, upfront: nVal, vol: nVol, pallets: nVol / 55, hold: P.vmi_on ? P.vmi_fee * nVal + ready : nVol * P.c_store + nVal * P.mgmt + ready,
        replace: P.vmi_on ? 0 : nVal * (rotN * r + (1 - rotN) * crfOf(r, P.L_n95)) },
      ehmr: { faces, pairs, units: faces + pairs, upfront: eVal, vol: eVol, pallets: eVol / 55, hold: eVol * P.c_store + eVal * P.mgmt + ready,
        replace: faceVal * (rotE * r + (1 - rotE) * crfOf(r, P.L_face)) + filtVal * (rotE * r + (1 - rotE) * crfOf(r, P.L_filt)) },
      onboard: N * (1 - P.ready) * (P.c_med + P.c_fit + P.t_train * t.comp_hr)
    };
  }
  // what the company itself would estimate and choose, the way firms decide in adaptive mode
  function companyView(P, t) {
    const tr = { N: t.N, comp_hr: t.comp_hr, tol: t.tol, var_mult: t.var_mult, smoke_days: t.smokeMean, smoke_share: t.smoke_share, rot_n95: t.routine ? 0.5 : 0, rot_ehmr: t.routine ? 0.25 : 0 };
    const inc = incentivesOf(P);
    const perceived = sheetCalc(P, tr, P.p_event * t.bias, P.f0, P.mult_surge, P.recognition, inc);
    const full = sheetCalc(P, tr, P.p_event, P.f0, P.mult_surge, 1, inc);
    const U1 = perceived.n95.net, U2 = perceived.ehmr.net - P.ehmr_penalty, best = Math.max(U1, U2), sig = Math.max(1e-6, P.choice_noise);
    const mandated = P.mandate_size > 0 && t.N >= P.mandate_size;
    const pStock = mandated ? P.mandate_compliance + (1 - P.mandate_compliance) / (1 + Math.exp((P.inertia - best) / sig)) : 1 / (1 + Math.exp((P.inertia - best) / sig));
    const pEhmr = 1 / (1 + Math.exp((U1 - U2) / sig));
    return { perceived, full, pStock, pEhmr, mandated, creditToBreakEven: Math.max(0, -best), creditForEvenOdds: Math.max(0, P.inertia - best) };
  }

  // ---------------------------------------------------------------- Simulation
  class Simulation {
    constructor(params, opts) {
      opts = opts || {};
      this.P = Object.assign(defaults(), params || {});
      const P = this.P;
      this.seed = opts.seed !== undefined ? opts.seed : 1;
      this.timing = opts.timing || 'random'; // random | forced | none
      this.forcedYear = opts.forcedYear !== undefined ? opts.forcedYear : 3;
      this.eventYears = opts.eventYears ? new Set(opts.eventYears) : null; // timing 'list'
      this.record = !!opts.record; // keep per-firm daily series for the UI
      this.sectors = opts.sectors || null; // the Sectors tab builds its own population from these
      this.alloc = opts.allocation || this.P.allocation;
      this.rEnv = new Rng(this.seed + '|env');
      this.rDec = new Rng(this.seed + '|dec');
      this.rEpi = new Rng(this.seed + '|epi');
      this.H = Math.max(1, Math.round(P.years));
      this.year = 0; this.phase = 'year'; this.done = false;
      this.dayComp = 0;
      this.af = 0; for (let y = 1; y <= this.H; y++) this.af += Math.pow(1 + P.disc, -y);
      this.dc = Math.max(1, Math.round(P.days_case));
      const odds0 = P.W0 / (1 - P.W0);
      this.W1 = [P.W0, odds0 * P.OR_n95 / (1 + odds0 * P.OR_n95), odds0 * P.OR_ehmr / (1 + odds0 * P.OR_ehmr)];
      this.effAdh = [0, P.eff_n95 * P.adh_n95, P.eff_ehmr * P.adh_ehmr];
      const fp = P.fit_program || 'jit';
      this.readyP = fp === 'annual' ? 1 : 0; this.fitNone = fp === 'none';
      this.effAdhU = this.fitNone ? [0, this.effAdh[1] * P.unfitted_eff, this.effAdh[2] * P.unfitted_eff] : this.effAdh;
      this.history = [];
      this.events = [];
      this.gov = new Float64Array(A.N); // system-level public outlays (actual path)
      this.lastEvent = null;
      this.expPhi = P.market_mode === 'fixed' ? P.f0 : P.f0; // firms' expectation of market access
      this.expMult = P.mult_surge;
      this._makeFirms();
      this._initStrategies();
      this.totalNeedDaily = 0; for (const f of this.firms) this.totalNeedDaily += f.N * P.n95_day;
      // Observers: companies examined one at a time. They face the same pandemics, smoke seasons and market,
      // take no part in it (no demand, no decisions), and draw from their own random stream, so adding them
      // changes nothing for the other firms.
      this.rObs = new Rng(this.seed + '|obs');
      this.obs = (opts.observers || []).map((t, i) => {
        const f = this._firmObj(-1 - i, t.N, t.comp_hr, t.tol, t.var_mult, t.smoke_share, t.smokeMean > 0, t.smokeMean, !!t.routine, t.bias === undefined ? 1 : t.bias, false);
        f.observer = true; f.rng = new Rng(this.seed + '|obs'); // same stream for every copy, so sizes are compared on matched draws
        f.shadowLots[1] = this._newLots(1, 0, 0); this._buyStock(f, 1, 1, 0, false);
        f.shadowLots[2] = this._newLots(2, 0, 0); this._buyStock(f, 2, 2, 0, false);
        return f;
      });
      this.all = this.firms.concat(this.obs);
    }
    // Sectors tab: firms are built sector by sector. Within a sector, firms share the sector's wage, on-site share,
    // work-acquired infection share, tolerance, disruption cost, outdoor exposure, shortage priority and eligibility;
    // size, smoke region, routine respirator use and perceived risk still vary.
    _makeSectorFirms() {
      const P = this.P, r = this.rEnv, n = Math.max(1, Math.round(P.n_firms));
      const S = this.sectors.map((s, i) => Object.assign({ idx: i }, s)).filter(s => s.include && s.weight > 0);
      const wsum = S.reduce((a, s) => a + s.weight, 0) || 1;
      const firms = []; let id = 0;
      for (const s of S) {
        const count = Math.max(1, Math.round(n * s.weight / wsum));
        for (let j = 0; j < count; j++) {
          const emp = P.hetero ? Math.min(20000, Math.max(20, Math.round(r.lognormal(P.size_median, P.size_sigma)))) : Math.max(1, Math.round(P.size_median));
          const N = Math.max(1, Math.round(emp * s.onsite));
          const prone = P.hetero ? r.u() < P.smoke_prone_share : true;
          const smokeMean = P.hetero ? (prone ? P.smoke_days_prone : 0) : P.smoke_days_prone * P.smoke_prone_share;
          const routine = r.u() < s.routine;
          const bias = P.hetero ? r.lognormal(P.perc_median, P.perc_sigma) : P.perc_median;
          const complies = r.u() < P.mandate_compliance;
          const f = this._firmObj(id++, N, s.wage, s.tol, s.var_mult, Math.min(1, s.outdoor), prone, smokeMean, routine, bias, complies);
          f.sector = s.idx; f.ws = s.ws; f.priority = s.priority; f.elig = s.elig !== false; f.program = routine; f.employees = emp;
          f.spec = this._spec(f);
          firms.push(f);
        }
      }
      firms.sort((a, b) => b.N - a.N); firms.forEach((f, i) => { f.rank = i; }); firms.sort((a, b) => a.id - b.id);
      this.firms = firms;
    }
    _firmObj(id, N, comp_hr, tol, var_mult, smoke_share, prone, smokeMean, routine, bias, complies) {
      const P = this.P;
      const f = {
        id, N, comp_hr, tol, var_mult, smoke_share, smokeProne: prone, smokeMean, routine,
        rot: [0, routine ? 0.5 : 0, routine ? 0.25 : 0], bias, salience: 1, complies,
        strat: 0, stratHist: new Int8Array(this.H),
        lots: null, shadowLots: [null, null, null],
        acc: [new Float64Array(A.N), new Float64Array(A.N), new Float64Array(A.N)],
        accA: new Float64Array(A.N),
        ev: null, lastDegraded: 0, series: null, choices: 0, switches: 0, observer: false
      };
      f.dayComp = comp_hr * P.hours_day; f.dayVal = f.dayComp * P.prod_mult;
      f.spec = this._spec(f);
      return f;
    }

    _makeFirms() {
      if (this.sectors) return this._makeSectorFirms();
      const P = this.P, r = this.rEnv, n = Math.max(1, Math.round(P.n_firms));
      const firms = [];
      for (let i = 0; i < n; i++) {
        const het = P.hetero;
        const N = het ? Math.min(20000, Math.max(20, Math.round(r.lognormal(P.size_median, P.size_sigma)))) : Math.max(1, Math.round(P.size_median));
        const comp_hr = het ? r.tri(Math.min(25.2, P.comp_hr), P.comp_hr, Math.max(54, P.comp_hr)) : P.comp_hr;
        const tol = het ? r.tri(Math.min(0.10, P.tol), P.tol, Math.max(0.25, P.tol)) : P.tol;
        const var_mult = het ? r.tri(Math.min(1.5, P.var_mult), P.var_mult, Math.max(6, P.var_mult)) : P.var_mult;
        const smoke_share = het ? Math.min(1, r.tri(Math.min(0.2, P.smoke_share), P.smoke_share, Math.max(1, P.smoke_share))) : P.smoke_share;
        const prone = het ? r.u() < P.smoke_prone_share : true;
        const smokeMean = het ? (prone ? P.smoke_days_prone : 0) : P.smoke_days_prone * P.smoke_prone_share;
        const routine = het ? r.u() < P.routine_share : false;
        const bias = het ? r.lognormal(P.perc_median, P.perc_sigma) : P.perc_median;
        const complies = r.u() < P.mandate_compliance;
        firms.push(this._firmObj(i, N, comp_hr, tol, var_mult, smoke_share, prone, smokeMean, routine, bias, complies));
      }
      firms.sort((a, b) => b.N - a.N);
      firms.forEach((f, i) => { f.rank = i; });
      firms.sort((a, b) => a.id - b.id);
      this.firms = firms;
    }

    _spec(f) {
      const P = this.P, N = f.N;
      const n95units = N * P.Ds_n95 * P.n95_day;
      const faces = Math.ceil(N * (1 + P.spare) - 1e-9), fpw = Math.ceil(P.Ds_ehmr / P.filt_days - 1e-9), pairs = N * fpw;
      return {
        n95: { units: n95units, value: n95units * P.p_n95, vol: n95units * P.v_n95 },
        ehmr: { faces, pairs, fpw, faceVal: faces * P.p_face, filtVal: pairs * P.p_filt, value: faces * P.p_face + pairs * P.p_filt, vol: faces * P.v_face + pairs * P.v_filt },
        onboard: f.program || this.fitNone ? 0 : (1 - this.readyP) * (P.c_med + P.c_fit + P.t_train * f.comp_hr),
        readyAnn: (f.program || this.fitNone ? 0 : N * this.readyP * (P.c_fit + P.t_train * f.comp_hr + P.c_med / P.reeval)) + (P.fixed_firm_cost || 0)
      };
    }

    _subRate(s, L) { return subRateOf(this.P, s, L); }
    _vmi(s) { return s === 1 && this.P.vmi_on; }
    _dStart(y) { return Math.pow(1 + this.P.disc, -y); }
    _dEnd(y) { return Math.pow(1 + this.P.disc, -(y + 1)); }

    // purchases: target is a shadow index (0-2) or 'A' for the actual account
    _buy(f, target, s, gross, disc, L) {
      const sub = f.elig === false ? 0 : this._subRate(s, L), acc = target === 'A' ? f.accA : f.acc[target];
      acc[A.PURCH] += gross * (1 - sub) * disc; acc[A.GOVSUB] += gross * sub * disc;
      if (target === 'A') this.gov[A.GOVSUB] += gross * sub * disc;
    }
    // stock reaching its expiry date: count the write-off and pay any buyback
    _expire(f, target, s, part, y) {
      const sp = f.spec, rot = f.rot[s], acc = target === 'A' ? f.accA : f.acc[target];
      let units, value;
      if (s === 1) { units = sp.n95.units; value = sp.n95.value; }
      else if (part === 'face') { units = sp.ehmr.faces; value = sp.ehmr.faceVal; }
      else { units = sp.ehmr.pairs; value = sp.ehmr.filtVal; }
      acc[A.WRITEOFF] += units * (1 - rot);
      const bb = (f.elig === false ? 0 : this.P.buyback) * value * (1 - rot) * this._dStart(y);
      if (bb > 0) { acc[A.BUYBACK] -= bb; acc[A.GOVBUY] += bb; if (target === 'A') this.gov[A.GOVBUY] += bb; }
    }
    // flows shared by the shadow and, if the firm actually holds s, the actual account
    _add(f, s, k, v) { f.acc[s][k] += v; if (f.strat === s) f.accA[k] += v; }

    _newLots(s, y, age) { // age: years already elapsed on an existing lot
      const P = this.P; age = age || 0;
      if (s === 1) return { s, n95Exp: this._vmi(1) ? Infinity : y + P.L_n95 - age, bought: y - age };
      if (s === 2) return { s, faceExp: y + P.L_face - age, filtExp: y + P.L_filt - (age % P.L_filt), bought: y - age };
      return null;
    }

    _initStrategies() {
      const P = this.P, n = this.firms.length, r = this.rDec;
      const order = []; for (let i = 0; i < n; i++) order.push(i);
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(r.u() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
      let a, b;
      if (P.mode === 'fixed') { a = Math.round(n * P.mix_n95); b = Math.round(n * Math.min(P.mix_ehmr, 1 - P.mix_n95)); }
      else { a = Math.round(n * P.init_n95); b = Math.round(n * Math.min(P.init_ehmr, 1 - P.init_n95)); }
      for (let k = 0; k < n; k++) {
        const f = this.firms[order[k]];
        f.strat = k < a ? 1 : (k < a + b ? 2 : 0);
        if (f.strat > 0) {
          if (P.mode === 'fixed') { f.lots = this._newLots(f.strat, 0, 0); this._buyStock(f, 'A', f.strat, 0, false); }
          else { const L = f.strat === 1 ? P.L_n95 : P.L_face; const age = Math.floor(r.u() * L); f.lots = this._newLots(f.strat, 0, age); }
        }
        f.initStrat = f.strat;
      }
      // shadows: "always none", "always N95", "always EHMR", all bought at year 0
      for (const f of this.firms) {
        f.shadowLots[1] = this._newLots(1, 0, 0); this._buyStock(f, 1, 1, 0, false);
        f.shadowLots[2] = this._newLots(2, 0, 0); this._buyStock(f, 2, 2, 0, false);
      }
    }

    // full stock purchase (replacement = true applies routine-use rotation)
    _buyStock(f, target, s, y, replacement, part) {
      const P = this.P, sp = f.spec, d = this._dStart(y), rot = replacement ? f.rot[s] : 0;
      if (s === 1) { if (!this._vmi(1)) this._buy(f, target, 1, sp.n95.value * (1 - rot), d, P.L_n95); }
      else if (s === 2) {
        if (!part || part === 'face') this._buy(f, target, 2, sp.ehmr.faceVal * (1 - rot), d, P.L_face);
        if (!part || part === 'filt') this._buy(f, target, 2, sp.ehmr.filtVal * (1 - rot), d, P.L_filt);
      }
    }

    // ------------------------------------------------ yearly steps
    perceivedRisk(f) { return this.P.p_event * f.bias * f.salience; }
    incentives() { return incentivesOf(this.P); }

    _decide(f, y, prevShareCovered) {
      const P = this.P;
      const t = { N: f.N, comp_hr: f.comp_hr, tol: f.tol, var_mult: f.var_mult, smoke_days: f.smokeMean, smoke_share: f.smoke_share, rot_n95: f.rot[1], rot_ehmr: f.rot[2] };
      const inc = f.elig === false ? (this._incNone || (this._incNone = Object.assign({}, this.incentives(), { sub: [0, 0, 0], subFilt: 0, subPlain: [0, 0, 0], buyback: 0, credit: 0, shield: false })))
        : (this._inc || (this._inc = this.incentives()));
      const t2 = f.program ? Object.assign({}, P, { c_med: 0, c_fit: 0, t_train: 0, fit_program: P.fit_program === 'annual' ? 'annual' : 'jit' }) : P;
      const Pd = f.ws !== undefined ? Object.assign({}, t2, { w_share: f.ws }) : t2;
      // after a pandemic, firms in a priority tier expect the access that tier actually had
      const phiE = this.expTier && f.priority ? this.expTier[f.priority] : this.expPhi;
      const sc = sheetCalc(Pd, t, this.perceivedRisk(f), phiE, this.expMult, P.recognition, inc);
      const U = [0, sc.n95.net, sc.ehmr.net];
      U[1] += P.peer_bonus * prevShareCovered; U[2] += P.peer_bonus * prevShareCovered;
      U[2] -= P.ehmr_penalty;
      U[f.strat] += P.inertia;
      const mandated = P.mandate_size > 0 && f.N >= P.mandate_size && f.complies && f.elig !== false && y >= 1;
      // two-step (nested) logit: first whether to stockpile, then which type
      const sig = Math.max(1e-6, P.choice_noise);
      const best = Math.max(U[1], U[2]);
      const pStock = mandated ? 1 : 1 / (1 + Math.exp((U[0] - best) / sig));
      const pEhmr = 1 / (1 + Math.exp((U[1] - U[2]) / sig));
      let pick = 0;
      if (this.rDec.u() < pStock) pick = this.rDec.u() < pEhmr ? 2 : 1;
      f.lastU = U; f.mandated = mandated; f.lastPStock = pStock;
      return pick;
    }

    startYear() {
      const P = this.P, y = this.year;
      // share of workers covered last year (for the peer effect)
      let cov = 0, all = 0; for (const f of this.firms) { all += f.N; if (f.strat > 0) cov += f.N; }
      const prevShare = all ? cov / all : 0;
      // 1. actual strategies: expiry, decisions, purchases
      for (const f of this.firms) {
        const L = f.lots;
        let expired = false;
        if (f.strat === 1 && L.n95Exp <= y) { expired = true; this._expire(f, 'A', 1, null, y); }
        if (f.strat === 2 && L.faceExp <= y) {
          expired = true; this._expire(f, 'A', 2, 'face', y);
          if (L.filtExp <= y) { this._expire(f, 'A', 2, 'filt', y); L.filtExp = Infinity; }
        }
        let choose = false;
        if (P.mode === 'adaptive') {
          if (f.strat === 0) {
            const mandated = P.mandate_size > 0 && f.N >= P.mandate_size && f.complies && f.elig !== false && y >= 1;
            choose = mandated || this.rDec.u() < P.review_rate;
          } else if (expired) choose = true;
        } else if (expired) { // fixed mode: replace
          const keepFilt = f.strat === 2 && f.lots.filtExp > y && f.lots.filtExp !== Infinity ? f.lots.filtExp : null;
          f.lots = this._newLots(f.strat, y, 0);
          if (keepFilt !== null) { f.lots.filtExp = keepFilt; this._buyStock(f, 'A', 2, y, true, 'face'); }
          else this._buyStock(f, 'A', f.strat, y, true);
        }
        if (choose) {
          const prev = f.strat, pick = this._decide(f, y, prevShare);
          f.choices++;
          if (pick !== prev) f.switches++;
          if (pick > 0) {
            // an EHMR holder replacing facepieces keeps filters that are still in date
            const keepFilt = pick === 2 && prev === 2 && f.lots && f.lots.filtExp > y && f.lots.filtExp !== Infinity ? f.lots.filtExp : null;
            f.lots = this._newLots(pick, y, 0);
            if (keepFilt !== null) { f.lots.filtExp = keepFilt; this._buyStock(f, 'A', 2, y, true, 'face'); }
            else this._buyStock(f, 'A', pick, y, pick === prev);
          } else f.lots = null;
          f.strat = pick;
        }
        // EHMR filters expiring while facepieces are still good
        if (f.strat === 2 && f.lots.filtExp <= y) {
          this._expire(f, 'A', 2, 'filt', y);
          f.lots.filtExp = y + P.L_filt; this._buyStock(f, 'A', 2, y, true, 'filt');
        }
        f.stratHist[y] = f.strat;
      }
      // shadows ("always" strategies), for every firm and every examined company
      for (const f of this.all) {
        const s1 = f.shadowLots[1];
        if (s1.n95Exp <= y) { this._expire(f, 1, 1, null, y); s1.n95Exp = y + P.L_n95; this._buyStock(f, 1, 1, y, true); }
        const s2 = f.shadowLots[2];
        if (s2.faceExp <= y) { this._expire(f, 2, 2, 'face', y); s2.faceExp = y + P.L_face; this._buyStock(f, 2, 2, y, true, 'face'); }
        if (s2.filtExp <= y) { this._expire(f, 2, 2, 'filt', y); s2.filtExp = y + P.L_filt; this._buyStock(f, 2, 2, y, true, 'filt'); }
      }
      // 2. holding costs, readiness, credits, subscription fees (end of year)
      const de = this._dEnd(y);
      for (const f of this.all) {
        for (let s = 1; s <= 2; s++) {
          const sp = s === 1 ? f.spec.n95 : f.spec.ehmr;
          if (this._vmi(s)) {
            const fee = P.vmi_fee * sp.value, sub = f.elig === false ? 0 : this._subRate(s);
            this._add(f, s, A.HOLD, (fee * (1 - sub) + f.spec.readyAnn) * de);
            this._add(f, s, A.GOVSUB, fee * sub * de);
            if (f.strat === s) this.gov[A.GOVSUB] += fee * sub * de;
          } else this._add(f, s, A.HOLD, (sp.vol * P.c_store + sp.value * P.mgmt + f.spec.readyAnn) * de);
          if (P.credit > 0 && f.elig !== false) {
            this._add(f, s, A.CREDIT, -P.credit * f.N * de);
            this._add(f, s, A.GOVCRED, P.credit * f.N * de);
            if (f.strat === s) this.gov[A.GOVCRED] += P.credit * f.N * de;
          }
        }
      }
      // 3. environment draws (always drawn, so scenarios share the same events)
      const draw = this.rEnv.u(), sev = this.rEnv.u();
      let isEvent = false;
      if (this.timing === 'random') isEvent = draw < P.p_event;
      else if (this.timing === 'forced') isEvent = y === this.forcedYear;
      else if (this.timing === 'list') isEvent = this.eventYears.has(y);
      this.yearRec = { year: y, event: isEvent };
      if (isEvent) {
        const AR = P.vary_severity ? this._triInv(sev, Math.min(P.AR_lo, P.AR), P.AR, Math.max(P.AR_hi, P.AR)) : P.AR;
        this._startEvent(y, AR);
        this.phase = 'event';
      } else {
        this.phase = 'endyear';
      }
    }
    _triInv(u, a, m, b) { if (!(b > a)) return m; const c = (m - a) / (b - a); return u < c ? a + Math.sqrt(u * (b - a) * (m - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - m)); }

    _startEvent(y, AR) {
      const P = this.P, D = Math.max(1, Math.round(P.D_event)), W = Math.max(1, Math.round(P.waves));
      const g = new Float64Array(D), pw = 2 * shapePower(P.peak_ratio);
      let sum = 0;
      for (let t = 0; t < D; t++) {
        const len = D / W, k = Math.min(W - 1, Math.floor(t / len)), x = (t + 0.5 - k * len) / len;
        g[t] = Math.pow(Math.sin(Math.PI * x), pw); sum += g[t];
      }
      for (let t = 0; t < D; t++) g[t] /= sum;
      const E = {
        year: y, AR, Hz: -Math.log(1 - Math.min(0.999, AR)), D, day: 0, g,
        phi: new Float64Array(D), mult: new Float64Array(D), supply: new Float64Array(D), demand: new Float64Array(D),
        grpAbs: [new Float64Array(D), new Float64Array(D), new Float64Array(D)],
        grpCov: [new Float64Array(D), new Float64Array(D), new Float64Array(D)],
        grpN: [0, 0, 0], grpFirms: [0, 0, 0], grpDegFirms: [0, 0, 0], grpDegDays: [0, 0, 0], grpPeakAbs: [0, 0, 0],
        reqs: null
      };
      const de = this._dEnd(y);
      for (const f of this.all) {
        f.ev = [];
        for (let s = 0; s < 3; s++) {
          let stock0 = 0;
          if (s === 1) stock0 = f.spec.n95.units;
          if (s === 2) stock0 = f.spec.ehmr.pairs * P.filt_days; // worker-days of filter capacity
          f.ev.push({ S: f.N, ring: new Int32Array(this.dc), ri: 0, sick: 0, covPrev: s === 0 ? P.supply_start : 1,
            stock: stock0, stock0, maxEq: 0, atWork: 0, absent: 0, stockCover: 0, short: 0, fill: 0, degraded: 0, peakAbs: 0, cases: 0 });
          if (s > 0) this._add(f, s, A.EVOPS, f.N * f.spec.onboard * de);
        }
        if (!f.observer) { E.grpN[f.strat] += f.N; E.grpFirms[f.strat]++; }
        f.lastDegraded = 0;
        if (this.record) f.series = [new Float32Array(D), new Float32Array(D), new Float32Array(D)];
      }
      this.E = E;
    }

    eventDay() {
      const P = this.P, E = this.E, t = E.day, firms = this.all, de = this._dEnd(E.year);
      const kappa = E.g[t] * E.D; // mean 1 over the event
      const fearBase = P.conv * kappa, other = P.other_abs * kappa;
      // pass 1: who is at work, what stock covers, what each actual firm requests
      let demand = 0; const tierDem = [0, 0, 0, 0];
      for (const f of firms) {
        const r = f.observer ? f.rng : this.rEpi;
        for (let s = 0; s < 3; s++) {
          const st = f.ev[s];
          const W = P.W0 + (this.W1[s === 0 ? 1 : s] - P.W0) * st.covPrev;
          const pa = Math.min(1, (1 - W) * fearBase + other);
          const nonSick = f.N - st.sick;
          const away = r.binom(nonSick, pa);
          st.atWork = nonSick - away; st.absent = st.sick + away;
          let sc = 0;
          if (s === 1) sc = Math.min(st.atWork, Math.floor(st.stock / P.n95_day + 1e-9));
          else if (s === 2) sc = Math.min(st.atWork, Math.floor(st.stock + 1e-9));
          st.stockCover = sc; st.short = st.atWork - sc;
          if (s === f.strat && !f.observer) { demand += st.short * P.n95_day; tierDem[f.priority || 2] += st.short * P.n95_day; }
        }
      }
      // market
      let phi, mult, supply;
      if (P.market_mode === 'fixed') { phi = P.f0; mult = P.mult_surge; supply = NaN; }
      else {
        const share = P.supply_start + (P.supply_end - P.supply_start) * Math.min(1, t / Math.max(1, P.ramp_days));
        supply = this.totalNeedDaily * share;
        phi = demand > 0 ? Math.min(1, supply / demand) : 1;
        mult = 1 + (P.price_cap - 1) * (1 - phi);
      }
      E.phi[t] = phi; E.mult[t] = mult; E.supply[t] = supply; E.demand[t] = demand;
      // allocation rule
      let fillOf;
      if (P.market_mode === 'shared' && this.alloc === 'priority') {
        // sectors served in priority order (1 first); pro rata within a tier
        let rem = supply; const tierFill = [1, 1, 1, 1];
        for (let k = 1; k <= 3; k++) {
          const d = tierDem[k];
          if (d > 0) { tierFill[k] = Math.max(0, Math.min(1, rem / d)); rem = Math.max(0, rem - d); } else tierFill[k] = rem > 0 ? 1 : 0;
        }
        E.tierFill = E.tierFill || [null, new Float64Array(E.D), new Float64Array(E.D), new Float64Array(E.D)];
        for (let k = 1; k <= 3; k++) E.tierFill[k][t] = tierFill[k];
        fillOf = f => tierFill[f.priority || 2];
      } else if (P.market_mode === 'shared' && this.alloc === 'largeFirst' && demand > supply) {
        const req = [];
        for (const f of this.firms) { const q = f.ev[f.strat].short * P.n95_day; if (q > 0) req.push([f.N, q, f]); }
        req.sort((a, b) => b[0] - a[0]);
        const Ns = new Float64Array(req.length), cum = new Float64Array(req.length + 1);
        for (let i = 0; i < req.length; i++) { Ns[i] = req[i][0]; cum[i + 1] = cum[i] + req[i][1]; }
        const actualFill = new Map();
        for (let i = 0; i < req.length; i++) actualFill.set(req[i][2], Math.max(0, Math.min(1, (supply - cum[i]) / req[i][1])));
        fillOf = (f, s, q) => {
          if (q <= 0) return 1;
          if (s === f.strat && !f.observer) return actualFill.has(f) ? actualFill.get(f) : 1;
          // insert a hypothetical request of size q after all strictly larger firms
          let lo = 0, hi = Ns.length; while (lo < hi) { const m = (lo + hi) >> 1; if (Ns[m] > f.N) lo = m + 1; else hi = m; }
          return Math.max(0, Math.min(1, (supply - cum[lo]) / q));
        };
      } else fillOf = () => phi;
      // pass 2: allocate, infect, count costs and losses
      const Hg = E.Hz * E.g[t];
      for (const f of firms) {
        const r = f.observer ? f.rng : this.rEpi, ws = f.ws !== undefined ? f.ws : P.w_share, ea = f.program ? this.effAdh : this.effAdhU;
        for (let s = 0; s < 3; s++) {
          const st = f.ev[s];
          const q = st.short * P.n95_day;
          const fill = st.short > 0 ? fillOf(f, s, q) : 1;
          const mc = Math.min(st.short, Math.round(st.short * fill));
          const covered = st.stockCover + mc;
          st.covPrev = st.atWork > 0 ? covered / st.atWork : st.covPrev;
          st.fill = fill;
          // stock use
          if (s === 1) st.stock -= st.stockCover * P.n95_day;
          else if (s === 2) st.stock -= st.stockCover;
          // purchases at time of need, onboarding of newly equipped workers, cleaning
          if (mc > 0) {
            this._add(f, s, A.EVOPS, mc * P.n95_day * P.p_n95 * mult * de);
            this._add(f, s, A.MKTUNITS, mc * P.n95_day);
            if (s === 0 && mc > st.maxEq) { this._add(f, s, A.EVOPS, (mc - st.maxEq) * f.spec.onboard * de); st.maxEq = mc; }
          }
          if (s === 2 && st.stockCover > 0) this._add(f, s, A.EVOPS, st.stockCover * P.t_clean / 60 * f.comp_hr * de);
          // protection among workers at work
          const pi = st.atWork > 0 ? (st.stockCover * ea[s] + mc * ea[1]) / st.atWork : 0;
          this._add(f, s, A.PROTDAYS, covered); this._add(f, s, A.EXPOSDAYS, st.atWork);
          // infection
          const lam = Hg * (1 - ws * pi);
          const nw = r.binom(st.S, 1 - Math.exp(-lam));
          st.S -= nw;
          const workShare = lam > 0 ? Hg * ws * (1 - pi) / lam : 0;
          const nwWork = nw * workShare; // expected work-acquired share
          // absence and losses today
          const absent = st.absent;
          this._add(f, s, A.ABS, absent * f.dayVal * de);
          this._add(f, s, A.ABSDAYS, absent);
          const excess = absent - f.tol * f.N;
          if (excess > 0) { this._add(f, s, A.CONT, excess * f.var_mult * f.dayComp * de); this._add(f, s, A.DEGDAYS, 1); st.degraded++; }
          const ar = absent / f.N; if (ar > st.peakAbs) st.peakAbs = ar;
          // cases: comp claims, medical, deaths, onward
          if (nw > 0) {
            this._add(f, s, A.WC, nwWork * P.wc_rate * P.wc_cost * de);
            if (P.legal_cost > 0 && !(P.liability_shield && s > 0 && f.elig !== false)) this._add(f, s, A.LEGAL, nwWork * P.legal_cost * de);
            this._add(f, s, A.MED, nw * P.med_cost * de);
            this._add(f, s, A.DEATH, nw * P.cfr * P.vsl * de);
            this._add(f, s, A.ONWARD, nwWork * P.onward * (P.med_cost + P.cfr * P.vsl + P.days_case * f.dayComp) * de);
            this._add(f, s, A.CASES, nw); this._add(f, s, A.WCASES, nwWork); this._add(f, s, A.DEATHS, nw * P.cfr);
            st.cases += nw;
          }
          // sickness ring: today's cases are away for the next dc days
          st.sick -= st.ring[st.ri]; st.ring[st.ri] = nw; st.sick += nw; st.ri = (st.ri + 1) % this.dc;
          if (s === f.strat && !f.observer) { E.grpAbs[s][t] += absent; E.grpCov[s][t] += covered; }
          if (this.record) f.series[s][t] = absent / f.N;
        }
      }
      E.day++;
      if (E.day >= E.D) this._endEvent();
    }

    _endEvent() {
      const P = this.P, E = this.E, de = this._dEnd(E.year);
      let degradedAny = 0;
      for (const f of this.all) {
        // restock what was used, at normal prices
        for (let s = 1; s <= 2; s++) {
          const st = f.ev[s], used = st.stock0 - st.stock;
          if (used > 0) {
            const gross = s === 1 ? used * P.p_n95 : used / P.filt_days * P.p_filt, L = s === 1 ? P.L_n95 : P.L_filt;
            this._buy(f, s, s, gross, de, L);
            if (f.strat === s) this._buy(f, 'A', s, gross, de, L);
          }
        }
        f.lastEventSummary = f.ev.map(st => ({ degraded: st.degraded, peakAbs: st.peakAbs, cases: st.cases, maxEq: st.maxEq }));
        if (f.observer) {
          f.evCount = (f.evCount || 0) + 1; f.degTot = f.degTot || [0, 0, 0]; f.peakTot = f.peakTot || [0, 0, 0];
          f.ev.forEach((st, k) => { f.degTot[k] += st.degraded; f.peakTot[k] += st.peakAbs; });
          continue;
        }
        const sa = f.ev[f.strat];
        f.lastDegraded = sa.degraded;
        if (sa.degraded > 0) { E.grpDegFirms[f.strat]++; degradedAny++; }
        E.grpDegDays[f.strat] += sa.degraded;
        E.grpPeakAbs[f.strat] = Math.max(E.grpPeakAbs[f.strat], sa.peakAbs);
        // salience
        const boost = this.P.sal_boost * (sa.degraded > 0 ? this.P.sal_degraded : 1);
        f.salience = Math.max(f.salience, boost);
      }
      // what firms now expect of the market
      let sp = 0, sm = 0; for (let t = 0; t < E.D; t++) { sp += E.phi[t]; sm += E.mult[t]; }
      E.meanPhi = sp / E.D; E.meanMult = sm / E.D;
      let mx = 0; for (let t = 0; t < E.D; t++) mx = Math.max(mx, E.mult[t]); E.maxMult = mx;
      if (P.market_mode === 'shared') { this.expPhi = E.meanPhi; this.expMult = E.meanMult; }
      if (E.tierFill) { this.expTier = [null]; for (let k = 1; k <= 3; k++) this.expTier.push(E.tierFill[k].reduce((a, v) => a + v, 0) / E.D); }
      E.degradedFirms = degradedAny;
      const ev = {
        year: E.year, AR: E.AR, meanPhi: E.meanPhi, meanMult: E.meanMult, maxMult: E.maxMult, degradedFirms: degradedAny,
        grpFirms: E.grpFirms.slice(), grpDegFirms: E.grpDegFirms.slice(), grpN: E.grpN.slice(), grpDegDays: E.grpDegDays.slice(),
        degDaysPerFirm: E.grpDegDays.reduce((a, b) => a + b, 0) / this.firms.length
      };
      this.events.push(ev);
      this.lastEvent = E;
      for (const f of this.all) f.ev = null;
      this.phase = 'endyear';
    }

    endYear() {
      const P = this.P, y = this.year, de = this._dEnd(y);
      // wildfire smoke season
      const cv = P.smoke_cv, shock = cv > 0 ? this.rEnv.gamma(1 / (cv * cv)) * cv * cv : 1;
      for (const f of this.all) {
        const days = (f.observer ? f.rng : this.rEnv).poisson(f.smokeMean * shock);
        if (days <= 0) continue;
        const exposed = f.N * f.smoke_share, base = days * exposed * P.smoke_loss * f.dayVal;
        for (let s = 0; s < 3; s++) {
          let loss = base;
          if (s > 0) loss *= 1 - P.smoke_avert * (f.program ? this.effAdh : this.effAdhU)[s];
          this._add(f, s, A.SMLOSS, loss * de);
          if (s === 1) {
            const gross = days * exposed * P.p_n95;
            this._buy(f, 1, 1, gross, de, P.L_n95); if (f.strat === 1) this._buy(f, 'A', 1, gross, de, P.L_n95);
          } else if (s === 2) {
            const gross = days * exposed / P.smoke_filt * P.p_filt;
            this._buy(f, 2, 2, gross, de, P.L_filt); if (f.strat === 2) this._buy(f, 'A', 2, gross, de, P.L_filt);
            this._add(f, 2, A.SMOPS, (days * exposed * P.t_clean / 60 * f.comp_hr + (f.program || this.fitNone ? 0 : exposed * (1 - this.readyP) * P.c_med / P.reeval)) * de);
          }
        }
      }
      // salience fades
      const decay = Math.pow(0.5, 1 / Math.max(0.01, P.sal_halflife));
      for (const f of this.firms) f.salience = 1 + (f.salience - 1) * decay;
      // record the year
      const rec = this.yearRec;
      rec.firms = [0, 0, 0]; rec.workers = [0, 0, 0]; let all = 0, pr = 0;
      for (const f of this.firms) { rec.firms[f.strat]++; rec.workers[f.strat] += f.N; all += f.N; pr += this.perceivedRisk(f) * f.N; }
      rec.totalWorkers = all; rec.meanPerceived = pr / all;
      rec.gov = govTotal(this.gov);
      this.history.push(rec);
      this.year++;
      if (this.year >= this.H) { this._finish(); this.phase = 'done'; this.done = true; }
      else this.phase = 'year';
    }

    _finish() {
      const P = this.P, H = this.H, d = Math.pow(1 + P.disc, -H);
      const resid = (f, lots, s) => {
        if (!lots) return 0; const sp = f.spec, rot = f.rot[s];
        if (s === 1) return this._vmi(1) ? 0 : sp.n95.value * (rot + (1 - rot) * Math.max(0, lots.n95Exp - H) / P.L_n95);
        return sp.ehmr.faceVal * (rot + (1 - rot) * Math.max(0, lots.faceExp - H) / P.L_face) +
          sp.ehmr.filtVal * (rot + (1 - rot) * Math.max(0, lots.filtExp - H) / P.L_filt);
      };
      for (const f of this.all) {
        f.acc[1][A.RESID] -= resid(f, f.shadowLots[1], 1) * d;
        f.acc[2][A.RESID] -= resid(f, f.shadowLots[2], 2) * d;
        if (f.strat > 0) f.accA[A.RESID] -= resid(f, f.lots, f.strat) * d;
      }
    }

    // one call = one atomic step; returns a short description for the UI
    advance() {
      if (this.done) return 'done';
      if (this.phase === 'year') { this.startYear(); return this.phase === 'event' ? 'eventStart' : 'yearStarted'; }
      if (this.phase === 'event') { this.eventDay(); return this.phase === 'event' ? 'eventDay' : 'eventEnd'; }
      if (this.phase === 'endyear') { this.endYear(); return this.done ? 'done' : 'yearEnd'; }
      return 'done';
    }
    runToEnd() { let guard = 0; while (!this.done && guard++ < 1e7) this.advance(); return this; }

    // ------------------------------------------------ results
    firmResults() {
      const af = this.af;
      return this.firms.map(f => {
        const e = f.acc.map(employerTotal), so = f.acc.map(societalTotal);
        const per = f.N * af;
        return {
          id: f.id, N: f.N, strat: f.strat, initStrat: f.initStrat, comp_hr: f.comp_hr, tol: f.tol, var_mult: f.var_mult,
          smokeProne: f.smokeProne, routine: f.routine, bias: f.bias,
          empAnn: e.map(v => v / per), socAnn: so.map(v => v / per),
          netEmp: [0, (e[0] - e[1]) / per, (e[0] - e[2]) / per],
          netSoc: [0, (so[0] - so[1]) / per, (so[0] - so[2]) / per],
          actualEmpAnn: employerTotal(f.accA) / per, choices: f.choices, switches: f.switches
        };
      });
    }
    // worker-weighted annualized $/worker/yr by category for each shadow strategy
    breakdown() {
      const af = this.af, out = [new Float64Array(A.N), new Float64Array(A.N), new Float64Array(A.N)];
      let W = 0;
      for (const f of this.firms) { W += f.N; for (let s = 0; s < 3; s++) for (let k = 0; k < A.N; k++) out[s][k] += f.acc[s][k]; }
      for (let s = 0; s < 3; s++) for (let k = 0; k < A.N; k++) out[s][k] /= (k < A.NPV ? W * af : W);
      return out;
    }
    // the examined companies: per worker per year (present value, annualized) under each strategy
    observerResults() {
      const af = this.af;
      return this.obs.map(f => {
        const per = f.N * af, bd = f.acc.map(a => Array.from(a, (v, k) => k < A.NPV ? v / per : v / f.N));
        const e = f.acc.map(employerTotal).map(v => v / per), so = f.acc.map(societalTotal).map(v => v / per);
        return { N: f.N, emp: e, soc: so, netEmp: [0, e[0] - e[1], e[0] - e[2]], netSoc: [0, so[0] - so[1], so[0] - so[2]], bd,
          events: f.evCount || 0, degDays: f.degTot ? f.degTot.map(v => v / f.evCount) : null, peakAbs: f.peakTot ? f.peakTot.map(v => v / f.evCount) : null };
      });
    }
    systemResults() {
      const af = this.af, acc = new Float64Array(A.N); let W = 0;
      for (const f of this.firms) { W += f.N; for (let k = 0; k < A.N; k++) acc[k] += f.accA[k]; }
      return { workers: W, employer: employerTotal(acc), societal: societalTotal(acc), gov: govTotal(acc), acc, af,
        workerYearsCovered: this.history.reduce((s, h) => s + h.workers[1] + h.workers[2], 0) };
    }
  }

  // ---------------------------------------------------------------- Monte Carlo
  // timing: 'random' (annual probability), 'weighted' (half the runs with no pandemic, half with one
  // pandemic in a random year, weighted by their probabilities), 'forced' (one pandemic in forcedYear), 'none'.
  function runPlan(P, R, timing, forcedYear) {
    const H = Math.max(1, Math.round(P.years)), plan = [];
    const p0 = Math.pow(1 - P.p_event, H);
    if (timing === 'weighted') {
      // exact stratification on "any pandemic": years in the second stratum are drawn from the
      // annual probability, conditional on at least one pandemic, so runs can hold two or more.
      const nNone = Math.ceil(R / 2), nEv = R - nNone, pick = new Rng('yearpick');
      for (let r = 0; r < R; r++) {
        if (r % 2 === 0 || nEv === 0 || !(P.p_event > 0)) plan.push({ seed: 'run' + r, timing: 'none', weight: (nEv === 0 || !(P.p_event > 0) ? 1 / R : p0 / nNone), stratum: 0 });
        else {
          let years = [];
          for (let tries = 0; tries < 100000 && years.length === 0; tries++) { years = []; for (let y = 0; y < H; y++) if (pick.u() < P.p_event) years.push(y); }
          if (!years.length) years = [Math.floor(pick.u() * H)];
          plan.push({ seed: 'run' + r, timing: 'list', eventYears: years, weight: (1 - p0) / nEv, stratum: 1 });
        }
      }
    } else for (let r = 0; r < R; r++) plan.push({ seed: 'run' + r, timing, forcedYear, weight: 1 / R, stratum: 0 });
    return plan;
  }

  class MonteCarlo {
    constructor(params, R, timing, forcedYear) {
      this.P = Object.assign(defaults(), params || {}); this.R = R; this.timing = timing;
      this.plan = runPlan(this.P, R, timing, forcedYear); this.i = 0;
      const H = Math.max(1, Math.round(this.P.years));
      this.H = H;
      this.firmRecs = []; // [weight, N, netEmp1, netEmp2, netSoc1, netSoc2, hadEvent, strat]
      this.cover = []; this.runs = [];
      this.breakdown = [new Float64Array(A.N), new Float64Array(A.N), new Float64Array(A.N)];
      this.done = false;
    }
    step(n) {
      const end = Math.min(this.plan.length, this.i + n);
      for (; this.i < end; this.i++) {
        const pl = this.plan[this.i];
        const sim = new Simulation(this.P, { seed: pl.seed, timing: pl.timing, forcedYear: pl.forcedYear, eventYears: pl.eventYears }).runToEnd();
        const had = sim.events.length > 0 ? 1 : 0;
        for (const f of sim.firmResults()) this.firmRecs.push([pl.weight, f.N, f.netEmp[1], f.netEmp[2], f.netSoc[1], f.netSoc[2], had, f.strat]);
        const bd = sim.breakdown();
        for (let s = 0; s < 3; s++) for (let k = 0; k < A.N; k++) this.breakdown[s][k] += bd[s][k] * pl.weight;
        const sr = sim.systemResults(), per = sr.workers * sr.af;
        const cov = sim.history.map(h => [(h.workers[1]) / h.totalWorkers, (h.workers[2]) / h.totalWorkers]);
        const ev = sim.events;
        this.runs.push({ weight: pl.weight, stratum: pl.stratum, events: ev.length,
          employer: sr.employer / per, societal: sr.societal / per, gov: sr.gov / per,
          covered: sr.workerYearsCovered / (sr.workers * this.H), coverEnd: cov[cov.length - 1][0] + cov[cov.length - 1][1],
          ehmrEnd: cov[cov.length - 1][1] / Math.max(1e-9, cov[cov.length - 1][0] + cov[cov.length - 1][1]),
          cov, meanPhi: ev.length ? ev[0].meanPhi : NaN, maxMult: ev.length ? ev[0].maxMult : NaN,
          degraded: ev.length ? ev[0].grpDegDays.map((d, k) => ev[0].grpFirms[k] ? d / ev[0].grpFirms[k] : NaN) : null,
          deaths: sr.acc[A.DEATHS] / sr.workers * 1e5, cases: sr.acc[A.CASES] / sr.workers * 1000 });
      }
      if (this.i >= this.plan.length) this.done = true;
      return this.i / this.plan.length;
    }
    summary() {
      const wsum = this.runs.reduce((s, r) => s + r.weight, 0) || 1;
      const mean = key => this.runs.reduce((s, r) => s + r.weight * r[key], 0) / wsum;
      const covMean = [];
      for (let y = 0; y < this.H; y++) {
        let a = 0, b = 0; for (const r of this.runs) { a += r.weight * r.cov[y][0]; b += r.weight * r.cov[y][1]; }
        covMean.push([a / wsum, b / wsum]);
      }
      // worker-weighted firm results
      let W = 0; const m = [0, 0, 0, 0]; const pos = [0, 0];
      for (const fr of this.firmRecs) { const w = fr[0] * fr[1]; W += w; for (let j = 0; j < 4; j++) m[j] += w * fr[2 + j]; if (fr[2] > 0) pos[0] += fr[0]; if (fr[3] > 0) pos[1] += fr[0]; }
      const nFirmW = this.firmRecs.reduce((s, fr) => s + fr[0], 0) || 1;
      const bd = this.breakdown.map(a => Array.from(a, v => v / wsum));
      return { netEmp: [0, m[0] / W, m[1] / W], netSoc: [0, m[2] / W, m[3] / W], shareFirmsGain: [0, pos[0] / nFirmW, pos[1] / nFirmW],
        employer: mean('employer'), societal: mean('societal'), gov: mean('gov'), covered: mean('covered'), coverEnd: mean('coverEnd'),
        covMean, breakdown: bd, runs: this.runs.length, eventRuns: this.runs.filter(r => r.events > 0).length };
    }
  }

  // Scenarios share random numbers: run r uses the same seed, firms and pandemic timing in every scenario.
  class PolicyCompare {
    constructor(baseParams, scenarios, R, timing, forcedYear) {
      this.base = Object.assign(defaults(), baseParams || {});
      this.scen = scenarios.map(s => ({ name: s.name, over: s.over, P: Object.assign({}, this.base, s.over), res: [] }));
      this.plan = runPlan(this.base, R, timing, forcedYear); this.i = 0; this.done = false;
    }
    step(n) {
      const end = Math.min(this.plan.length, this.i + n);
      for (; this.i < end; this.i++) {
        const pl = this.plan[this.i];
        for (const sc of this.scen) {
          const sim = new Simulation(sc.P, { seed: pl.seed, timing: pl.timing, forcedYear: pl.forcedYear, eventYears: pl.eventYears }).runToEnd();
          const sr = sim.systemResults(), per = sr.workers * sr.af, H = sim.H;
          const last = sim.history[H - 1];
          let fill = NaN, deg = NaN;
          if (sim.events.length) {
            const e = sim.events[0]; fill = e.meanPhi;
            deg = e.degDaysPerFirm;
          }
          sc.res.push({ w: pl.weight, h: pl.stratum, employer: sr.employer / per, societal: sr.societal / per, gov: sr.gov / per,
            covered: sr.workerYearsCovered / (sr.workers * H), coverEnd: (last.workers[1] + last.workers[2]) / last.totalWorkers,
            ehmrEnd: last.workers[2] / Math.max(1, last.workers[1] + last.workers[2]), fill, deg,
            deaths: sr.acc[A.DEATHS] / sr.workers * 1e5 });
        }
      }
      if (this.i >= this.plan.length) this.done = true;
      return this.i / this.plan.length;
    }
    // weighted mean and standard error, by stratum, of a metric or of its difference from scenario 0
    stat(k, key, diff) {
      const a = this.scen[k].res, b = this.scen[0].res;
      const strata = {};
      a.forEach((r, i) => {
        let v = r[key]; if (diff) v -= b[i][key];
        if (!isFinite(v)) return;
        (strata[r.h] = strata[r.h] || { w: 0, xs: [] }); strata[r.h].w += r.w; strata[r.h].xs.push(v);
      });
      let mean = 0, varr = 0, W = 0;
      for (const h in strata) {
        const st = strata[h], n = st.xs.length, mu = st.xs.reduce((s, v) => s + v, 0) / n;
        const s2 = n > 1 ? st.xs.reduce((s, v) => s + (v - mu) * (v - mu), 0) / (n - 1) : 0;
        mean += st.w * mu; varr += st.w * st.w * s2 / n; W += st.w;
      }
      return W > 0 ? { mean: mean / W, se: Math.sqrt(varr) / W } : { mean: NaN, se: NaN };
    }
  }

  // One company (and copies of it at other workforce sizes) run through many histories of the same market.
  class CompanyStudy {
    constructor(params, traits, R, timing, forcedYear, sizes) {
      this.P = Object.assign(defaults(), params || {}); this.traits = traits; this.sizes = sizes || [];
      this.obsList = [traits].concat(this.sizes.map(N => Object.assign({}, traits, { N })));
      this.plan = runPlan(this.P, R, timing, forcedYear); this.i = 0; this.res = []; this.sample = null; this.done = false;
    }
    step(n) {
      const end = Math.min(this.plan.length, this.i + n);
      for (; this.i < end; this.i++) {
        const pl = this.plan[this.i];
        const sim = new Simulation(this.P, { seed: pl.seed, timing: pl.timing, forcedYear: pl.forcedYear, eventYears: pl.eventYears, observers: this.obsList, record: !this.sample }).runToEnd();
        if (!this.sample && sim.events.length) {
          const f = sim.obs[0], E = sim.lastEvent;
          this.sample = { series: f.series.map(a => Array.from(a)), tol: f.tol, year: E.year, AR: E.AR, phi: Array.from(E.phi), D: E.D, deg: f.lastEventSummary.map(x => x.degraded) };
        }
        this.res.push({ w: pl.weight, h: pl.stratum, obs: sim.observerResults(), af: sim.af });
      }
      if (this.i >= this.plan.length) this.done = true;
      return this.i / this.plan.length;
    }
    // weighted mean and standard error (by stratum) of f(result) over runs, skipping non-finite values
    stat(fn) {
      const strata = {};
      for (const r of this.res) { const v = fn(r); if (!isFinite(v)) continue; (strata[r.h] = strata[r.h] || { w: 0, xs: [] }); strata[r.h].w += r.w; strata[r.h].xs.push(v); }
      let mean = 0, varr = 0, W = 0;
      for (const h in strata) {
        const st = strata[h], n = st.xs.length, mu = st.xs.reduce((a, b) => a + b, 0) / n;
        const s2 = n > 1 ? st.xs.reduce((a, b) => a + (b - mu) * (b - mu), 0) / (n - 1) : 0;
        mean += st.w * mu; varr += st.w * st.w * s2 / n; W += st.w;
      }
      return W > 0 ? { mean: mean / W, se: Math.sqrt(varr) / W } : { mean: NaN, se: NaN };
    }
    summary() {
      const o = k => r => r.obs[k], f0 = r => r.obs[0];
      const mean = fn => this.stat(fn).mean;
      const bd = [0, 1, 2].map(s => Array.from({ length: A.N }, (_, k) => mean(r => f0(r).bd[s][k])));
      const evRuns = this.res.filter(r => f0(r).events > 0);
      const evW = evRuns.reduce((a, r) => a + r.w, 0) || 1;
      const deg = f0(this.res[0]) && evRuns.length ? [0, 1, 2].map(s => evRuns.reduce((a, r) => a + r.w * f0(r).degDays[s], 0) / evW) : null;
      const totW = this.res.reduce((a, r) => a + r.w, 0) || 1;
      const gain = [0, 1, 2].map(s => s ? this.res.reduce((a, r) => a + (f0(r).netEmp[s] > 0 ? r.w : 0), 0) / totW : 0);
      return {
        netEmp: [0, 1, 2].map(s => this.stat(r => f0(r).netEmp[s])), netSoc: [0, 1, 2].map(s => this.stat(r => f0(r).netSoc[s])),
        bd, deg, gain, af: this.res.length ? this.res[0].af : 1,
        dist: { w: this.res.map(r => r.w), n95: this.res.map(r => f0(r).netEmp[1]), ehmr: this.res.map(r => f0(r).netEmp[2]) },
        sizes: this.sizes.map((N, j) => ({ N, n95: this.stat(r => o(j + 1)(r).netEmp[1]), ehmr: this.stat(r => o(j + 1)(r).netEmp[2]) })),
        runs: this.res.length, eventRuns: evRuns.length, sample: this.sample
      };
    }
  }

  // ---------------------------------------------------------------- Sectors
  // CISA's 16 critical infrastructure sectors. Wages: BLS Employer Costs for Employee Compensation, June 2026,
  // nearest private industry (Emergency Services and Government Facilities: state and local government, March 2026).
  // On-site share: 1 minus the share of jobs that can be done at home in the nearest NAICS sector (Dingel and Neiman 2020);
  // Emergency Services is a judgment. All other columns are placeholders to calibrate with interviews.
  const SECTORS = [
    { id: 'chemical', name: 'Chemical', wage: 48.62, wageSrc: 'Manufacturing', onsite: 0.78, onsiteSrc: 'Manufacturing', ws: 0.30, tol: 0.15, var_mult: 4, routine: 0.6, outdoor: 0.3, priority: 2, weight: 1, include: true, elig: true },
    { id: 'commercial', name: 'Commercial Facilities', wage: 27.07, wageSrc: 'Retail trade', onsite: 0.86, onsiteSrc: 'Retail trade', ws: 0.40, tol: 0.20, var_mult: 2, routine: 0.05, outdoor: 0.2, priority: 3, weight: 1, include: true, elig: true },
    { id: 'communications', name: 'Communications', wage: 84.28, wageSrc: 'Information', onsite: 0.28, onsiteSrc: 'Information', ws: 0.25, tol: 0.15, var_mult: 5, routine: 0.1, outdoor: 0.3, priority: 2, weight: 1, include: true, elig: true },
    { id: 'critmfg', name: 'Critical Manufacturing', wage: 48.62, wageSrc: 'Manufacturing', onsite: 0.78, onsiteSrc: 'Manufacturing', ws: 0.30, tol: 0.15, var_mult: 3, routine: 0.3, outdoor: 0.2, priority: 2, weight: 1, include: true, elig: true },
    { id: 'dams', name: 'Dams', wage: 87.12, wageSrc: 'Utilities', onsite: 0.63, onsiteSrc: 'Utilities', ws: 0.20, tol: 0.15, var_mult: 4, routine: 0.2, outdoor: 0.4, priority: 2, weight: 1, include: true, elig: true, publicNote: 'Largely public' },
    { id: 'dib', name: 'Defense Industrial Base', wage: 48.62, wageSrc: 'Manufacturing', onsite: 0.78, onsiteSrc: 'Manufacturing', ws: 0.30, tol: 0.15, var_mult: 3, routine: 0.3, outdoor: 0.2, priority: 2, weight: 1, include: true, elig: true },
    { id: 'emergency', name: 'Emergency Services', wage: 66.41, wageSrc: 'State and local government (March 2026)', onsite: 0.95, onsiteSrc: 'Judgment', ws: 0.45, tol: 0.10, var_mult: 6, routine: 0.7, outdoor: 0.6, priority: 1, weight: 1, include: true, elig: true, publicNote: 'Mostly public' },
    { id: 'energy', name: 'Energy', wage: 87.12, wageSrc: 'Utilities', onsite: 0.63, onsiteSrc: 'Utilities', ws: 0.25, tol: 0.12, var_mult: 6, routine: 0.3, outdoor: 0.5, priority: 1, weight: 1, include: true, elig: true },
    { id: 'financial', name: 'Financial Services', wage: 73.92, wageSrc: 'Finance and insurance', onsite: 0.24, onsiteSrc: 'Finance and insurance', ws: 0.20, tol: 0.20, var_mult: 3, routine: 0, outdoor: 0.05, priority: 3, weight: 1, include: true, elig: true },
    { id: 'food', name: 'Food and Agriculture', wage: 48.62, wageSrc: 'Manufacturing (no farm line in the BLS series; likely high)', onsite: 0.92, onsiteSrc: 'Agriculture', ws: 0.40, tol: 0.15, var_mult: 4, routine: 0.5, outdoor: 0.7, priority: 2, weight: 1, include: true, elig: true },
    { id: 'government', name: 'Government Facilities', wage: 66.41, wageSrc: 'State and local government (March 2026)', onsite: 0.59, onsiteSrc: 'Government', ws: 0.30, tol: 0.20, var_mult: 3, routine: 0.1, outdoor: 0.2, priority: 2, weight: 1, include: false, elig: true, publicNote: 'Public' },
    { id: 'healthcare', name: 'Healthcare and Public Health', wage: 49.93, wageSrc: 'Health care and social assistance', onsite: 0.75, onsiteSrc: 'Health care and social assistance', ws: 0.45, tol: 0.10, var_mult: 5, routine: 0.8, outdoor: 0.1, priority: 1, weight: 1, include: true, elig: true },
    { id: 'it', name: 'Information Technology', wage: 75.98, wageSrc: 'Professional and technical services', onsite: 0.20, onsiteSrc: 'Professional, scientific and technical services', ws: 0.15, tol: 0.20, var_mult: 3, routine: 0, outdoor: 0.05, priority: 3, weight: 1, include: true, elig: true },
    { id: 'nuclear', name: 'Nuclear Reactors, Materials, and Waste', wage: 87.12, wageSrc: 'Utilities', onsite: 0.63, onsiteSrc: 'Utilities', ws: 0.25, tol: 0.10, var_mult: 6, routine: 0.6, outdoor: 0.2, priority: 1, weight: 1, include: true, elig: true },
    { id: 'transport', name: 'Transportation Systems', wage: 49.85, wageSrc: 'Transportation and warehousing', onsite: 0.81, onsiteSrc: 'Transportation and warehousing', ws: 0.40, tol: 0.12, var_mult: 4, routine: 0.1, outdoor: 0.5, priority: 2, weight: 1, include: true, elig: true },
    { id: 'water', name: 'Water and Wastewater Systems', wage: 87.12, wageSrc: 'Utilities', onsite: 0.63, onsiteSrc: 'Utilities', ws: 0.25, tol: 0.12, var_mult: 5, routine: 0.3, outdoor: 0.4, priority: 1, weight: 1, include: true, elig: true, publicNote: 'Mostly public' }
  ];
  function sectorDefaults() { return SECTORS.map(s => Object.assign({}, s)); }

  // weighted mean and standard error by stratum
  function wstat(rows, fn) {
    const strata = {};
    for (const r of rows) { const v = fn(r); if (!isFinite(v)) continue; (strata[r.h] = strata[r.h] || { w: 0, xs: [] }); strata[r.h].w += r.w; strata[r.h].xs.push(v); }
    let mean = 0, varr = 0, W = 0;
    for (const h in strata) {
      const st = strata[h], n = st.xs.length, mu = st.xs.reduce((a, b) => a + b, 0) / n;
      const s2 = n > 1 ? st.xs.reduce((a, b) => a + (b - mu) * (b - mu), 0) / (n - 1) : 0;
      mean += st.w * mu; varr += st.w * st.w * s2 / n; W += st.w;
    }
    return W > 0 ? { mean: mean / W, se: Math.sqrt(varr) / W } : { mean: NaN, se: NaN };
  }

  // What a typical firm in a sector would estimate for itself (no simulation): the credit that makes stockpiling break even.
  function sectorView(P, s) {
    const base = { N: Math.max(1, Math.round(P.size_median * s.onsite)), comp_hr: s.wage, tol: s.tol, var_mult: s.var_mult,
      smokeMean: P.smoke_days_prone * P.smoke_prone_share, smoke_share: Math.min(1, s.outdoor), bias: P.perc_median };
    const Pw = Object.assign({}, P, { w_share: s.ws });
    const plain = companyView(Pw, Object.assign({}, base, { routine: false }));
    const prog = companyView(Object.assign({}, Pw, { c_med: 0, c_fit: 0, t_train: 0, fit_program: Pw.fit_program === 'annual' ? 'annual' : 'jit' }), Object.assign({}, base, { routine: true }));
    const mix = k => s.routine * prog.perceived[k].net + (1 - s.routine) * plain.perceived[k].net;
    const full = k => s.routine * prog.full[k].net + (1 - s.routine) * plain.full[k].net;
    const best = Math.max(mix('n95'), mix('ehmr') - P.ehmr_penalty);
    return { perceived: { n95: mix('n95'), ehmr: mix('ehmr') }, sheet: { n95: full('n95'), ehmr: full('ehmr') }, creditToBreakEven: Math.max(0, -best) };
  }

  // Many runs of the sector population. Results are kept by sector, per on-site (covered) worker per year.
  class SectorStudy {
    constructor(params, sectors, R, timing, forcedYear, allocation) {
      this.P = Object.assign(defaults(), params || {}); this.sectors = sectors; this.allocation = allocation;
      this.plan = runPlan(this.P, R, timing, forcedYear); this.i = 0; this.rows = []; this.done = false; this.tier = null;
    }
    step(n) {
      const end = Math.min(this.plan.length, this.i + n);
      for (; this.i < end; this.i++) {
        const pl = this.plan[this.i];
        const sim = new Simulation(this.P, { seed: pl.seed, timing: pl.timing, forcedYear: pl.forcedYear, eventYears: pl.eventYears, sectors: this.sectors, allocation: this.allocation }).runToEnd();
        const H = sim.H, af = sim.af, ev = sim.events.length, by = {};
        for (const f of sim.firms) {
          const k = f.sector, b = by[k] || (by[k] = { W: 0, emp: 0, e: [0, 0, 0], so: [0, 0, 0], firms: 0, gain: [0, 0, 0], deg: [0, 0, 0], cov: 0, end: 0, endE: 0 });
          const e = f.acc.map(employerTotal), so = f.acc.map(societalTotal);
          b.W += f.N; b.emp += f.employees || f.N; b.firms++;
          for (let s = 0; s < 3; s++) { b.e[s] += e[s]; b.so[s] += so[s]; if (ev) b.deg[s] += f.acc[s][A.DEGDAYS] / ev; }
          if (e[0] - e[1] > 0) b.gain[1]++; if (e[0] - e[2] > 0) b.gain[2]++;
          let yrs = 0; for (let y = 0; y < H; y++) if (f.stratHist[y] > 0) yrs++;
          b.cov += f.N * yrs / H; if (f.strat > 0) b.end += f.N; if (f.strat === 2) b.endE += f.N;
        }
        const out = {};
        for (const k in by) {
          const b = by[k], per = b.W * af;
          out[k] = { netEmp: [0, (b.e[0] - b.e[1]) / per, (b.e[0] - b.e[2]) / per], netSoc: [0, (b.so[0] - b.so[1]) / per, (b.so[0] - b.so[2]) / per],
            gain: [0, b.gain[1] / b.firms, b.gain[2] / b.firms], deg: ev ? b.deg.map(v => v / b.firms) : null,
            cov: b.cov / b.W, end: b.end / b.W, ehmrEnd: b.end > 0 ? b.endE / b.end : NaN, W: b.W, emp: b.emp, firms: b.firms, events: ev };
        }
        if (ev && sim.lastEvent && sim.lastEvent.tierFill && !this.tier) {
          const E = sim.lastEvent, m = k => E.tierFill[k].reduce((a, v) => a + v, 0) / E.D;
          this.tier = [null, m(1), m(2), m(3)];
        }
        this.rows.push({ w: pl.weight, h: pl.stratum, by: out });
      }
      if (this.i >= this.plan.length) this.done = true;
      return this.i / this.plan.length;
    }
    summary() {
      const keys = new Set(); this.rows.forEach(r => Object.keys(r.by).forEach(k => keys.add(+k)));
      return Array.from(keys).sort((a, b) => a - b).map(k => {
        const g = fn => wstat(this.rows, r => r.by[k] ? fn(r.by[k]) : NaN);
        const evRows = this.rows.filter(r => r.by[k] && r.by[k].deg);
        const ew = evRows.reduce((a, r) => a + r.w, 0);
        const deg = ew ? [0, 1, 2].map(s => evRows.reduce((a, r) => a + r.w * r.by[k].deg[s], 0) / ew) : null;
        const first = this.rows.find(r => r.by[k]).by[k];
        return { k, sector: this.sectors[k], firms: first.firms, onsiteWorkers: first.W, employees: first.emp,
          netEmp: [null, g(b => b.netEmp[1]), g(b => b.netEmp[2])], netSoc: [null, g(b => b.netSoc[1]), g(b => b.netSoc[2])],
          gain: [0, g(b => b.gain[1]).mean, g(b => b.gain[2]).mean], deg, cov: g(b => b.cov).mean, end: g(b => b.end).mean, ehmrEnd: g(b => b.ehmrEnd).mean };
      });
    }
  }

  const api = { SECTORS, sectorDefaults, sectorView, SectorStudy, wstat, CompanyStudy, companySpec, companyView, incentivesOf, MonteCarlo, PolicyCompare, runPlan, shapePower, waveRatio, Rng, PARAMS, defaults, sheetCalc, sheetTraits, Simulation, A, employerTotal, societalTotal, govTotal, STRATS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PPEABM = api;
})(typeof window !== 'undefined' ? window : this);
