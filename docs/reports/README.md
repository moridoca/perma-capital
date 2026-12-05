# Report files: off-chain financials, anchored on-chain

Most of what investors need about the companies a fund owns is not on-chain: revenue, EBITDA, debt,
KPIs, how the GP values them. The GP publishes that as a file and records it in `ReportRegistry`
(`contracts/perma/ReportRegistry.sol`) with the **keccak256 hash of the file's exact bytes**, the
**portfolio value the report states** and, automatically, the fund's **on-chain investedValue** at that
moment. The dashboard (Reports › Portfolio companies) and the SDK (`Info.reports`) download the file,
hash it, and show:

- **hash verified**, or **FILE CHANGED** if the file no longer matches what was recorded
- a **reconciliation**: value stated in the report vs. investedValue at publication and now
- the companies' figures, with margins, multiple on cost and net debt / EBITDA computed from them
- flags: GP-reported, audited or not, example data

What it does **not** do: check the figures. They remain the GP's statements; an auditor's opinion can be
published as a file of its own. A correction is a new report for the same period; earlier ones stay listed.

## Where the file can live

- in this repo under `docs/reports/` → record it as `reports/<name>.json` (relative to the dashboard)
- on IPFS → `ipfs://<cid>` (shown through ipfs.io)
- any public `https://` URL

## Each quarter, step by step

1. **Build** the file in Funds › Manager › **Report builder**: start from the latest report (companies carried over,
   period moved on one quarter), update the figures, or paste a CSV (one row per company; the *CSV template* button
   gives the columns). The builder computes the portfolio value as the sum of the fair values, adds EBITDA margin and
   net debt / EBITDA, shows the change against the latest report, and checks the file. The draft stays in the browser.
2. **Download** the JSON and add it as `docs/reports/<fund>-<period>.json` (e.g. `pbuy-2026-q4.json`), or put it on IPFS.
3. **Publish**: *Fill Publish a report* enters period and file; the form downloads the file and checks it again before
   the transaction. It refuses a file that is not `perma-report/1`, is for another period or sub-fund, or whose fair
   values do not add up to `portfolioValue`, and warns when the value is more than 20% away from the on-chain
   valuation or the period is already recorded (then it is a correction).
4. **Present**: Reports › *Quarterly investor presentation* turns a recorded report into slides (cover, at a glance,
   highlights, portfolio, value bridge against the previous report, one slide per company, capital account, outlook and
   risks, where the figures come from). *Print / save as PDF* gives one 16:9 page per slide. Highlights, outlook and
   risks come from the report's `fundLevel` (filled in the builder); report figures and live on-chain figures are labelled apart.
5. **Status**: Reports › Portfolio companies shows every sub-fund with its latest period, whether the file still matches
   its hash, and whether the last ended quarter is covered.

## Format (`perma-report/1`, JSON)

```json
{
  "schema": "perma-report/1",
  "fund": "pBUY", "period": "2026-Q4", "asOf": "2026-12-31", "currency": "mUSDC",
  "preparedBy": "GP", "audited": false, "example": false,
  "portfolioValue": 400000,
  "companies": [{
    "name": "...", "sector": "...", "country": "DE", "acquired": "2026-11", "ownershipPct": 60,
    "cost": 400000, "fairValue": 400000, "valuationMethod": "...", "source": "Management accounts, unaudited",
    "pnl": { "period": "LTM", "revenue": 0, "ebitda": 0, "ebit": 0, "netIncome": 0 },
    "balanceSheet": { "totalAssets": 0, "netDebt": 0, "equity": 0, "cash": 0 },
    "kpis": { }
  }],
  "fundLevel": { "commentary": "...", "highlights": ["..."], "outlook": "...", "risks": ["..."] }
}
```

`portfolioValue` should equal the sum of the companies' `fairValue`; the dashboard flags a difference.
`pbuy-2026-q4-example.json` is made-up example data for the local test chain.

## Mass import

Funds › Manager › Report builder › **Import files** takes several files at once:

- **Report files** (`perma-report/1` JSON): each file goes into the draft of the sub-fund named in its `fund` field, so the files of all sub-funds can be loaded in one go. Everything in the file is kept, including statements, history, debt and status; the form shows the flat fields and wins where you change them.
- **Company CSV** (`CSV template`): one row per company with the flat fields.
- **Statements CSV** (`Statements template`): one row per company and quarter. Columns `company, period, beforePERMA`, then `is_*` (income statement, LTM), `bs_*` (balance sheet at quarter end), `cf_*` (cash flow of the quarter), `note` and `decisions` (separated by `|`). Quarters marked `beforePERMA` also fill the company history (the grey columns).

Each sub-fund's report is still published on its own (one transaction per sub-fund).
