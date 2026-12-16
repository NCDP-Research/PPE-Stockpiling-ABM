# PPE stockpiling agent-based model

> **Status: draft working model, not a released or reviewed product.** Working research code for internal use on the project below. Several inputs are placeholder assumptions pending the project's Phase 2 interviews, so results are illustrations of model behavior, not estimates to act on.

An agent-based model of private-sector companies that stockpile N95 respirators, stockpile reusable elastomeric half-mask respirators (EHMRs), or hold nothing, run through rare pandemics and yearly wildfire smoke seasons. Built for the NCDP / Blueprint Biosecurity private-sector PPE stockpiling project as a companion to the project's cost-benefit spreadsheet.

## Run it

Open `index.html` in any current browser. It is one self-contained file and works offline (it loads a web font when online and falls back to system fonts otherwise).

Tabs:

- **Single run**: an animated 20-year history of 200 firms with a pandemic in a chosen year; select any firm for its details.
- **One company**: describe a company (workforce, wages, absence it can absorb, cost of disruption, smoke exposure, routine respirator use, perceived risk) and see its results for N95s, EHMRs and no stockpile, per worker or as company totals.
- **Many runs**: Monte Carlo over many histories, with firm-level distributions.
- **Compare incentives**: tax credits or grants, EHMR-only grants, low-interest loans, buybacks of expiring stock, annual per-worker credits, size-based mandates, a liability shield and an N95 subscription (vendor-managed inventory), each run against the same histories as the status quo.
- **Sectors**: a separate population built from CISA's 16 critical infrastructure sectors, with an editable sector table (wages from BLS ECEC June 2026 and on-site shares from Dingel and Neiman 2020; other sector values are placeholders), a choice of shortage rule (equal shares, sector priority, largest buyers first) and sector-targeted incentives. It does not use or change the other tabs' firms or strategy mix.
- **Parameters**: every input, with sources; values marked with a Sheet key match the cost-benefit spreadsheet's Base column.
- **How the model works**: method, comparison with the spreadsheet, assumptions and limits.

## How it works

- **Agents are firms.** Each has a workforce, wage, absenteeism tolerance, value lost per disrupted worker-day, smoke exposure, routine respirator use and its own perception of pandemic risk. Workers inside a firm are counts with daily random draws, not individual agents.
- **Shared respirator market.** During a pandemic, firms without enough stock buy N95s from one supply-limited market that ramps up over about five months; price rises with unmet demand.
- **Paired counterfactuals.** Every firm is also simulated as if it had held no stockpile, N95s or EHMRs throughout, on the same random draws.
- **Adaptive decisions (optional).** Firms decide when stock expires (or on periodic review) using the spreadsheet's formulas with their own traits, a biased and fading sense of risk, and any incentives, through a two-step logit choice.
- **Accounting.** Employer and societal perspectives, present value at the chosen discount rate, reported per worker per year (annualized) or as company totals.

## Code

| Path | What it is |
| --- | --- |
| `src/engine.js` | Simulation engine; plain JavaScript, runs in the browser (`window.PPEABM`) and in Node.js (`require`) |
| `src/app.js` | Browser interface |
| `src/shell.html` | Page layout and styles |
| `build.py` | Rebuilds `index.html` from the three files above (`python3 build.py`) |
| `tests/` | Node scripts that check the engine against the spreadsheet and time the Monte Carlo runs (`node tests/sheet_match.js`) |

Batch runs in Node.js:

```js
const M = require('./src/engine.js');
const mc = new M.MonteCarlo({ mode: 'adaptive', credit: 25 }, 300, 'weighted');
while (!mc.done) mc.step(50);
console.log(mc.summary());
```

## Checks against the spreadsheet

- The engine's copy of the spreadsheet formulas reproduces its base case exactly ($38.28 N95, $47.90 EHMR per worker per year).
- With identical firms and a fixed market, one simulated pandemic matches the spreadsheet's cases averted, comp claims and willingness-to-work days within about 3%, and yearly holding costs within about $0.50 per worker.
- The continuity benefit per pandemic is about 2.3 times the spreadsheet's, because absence follows a daily curve rather than a flat 20-day peak.

## Status

Working model, December 2026. Several inputs are assumptions to be calibrated with the project's Phase 2 interviews; see the Parameters and "How the model works" tabs.
