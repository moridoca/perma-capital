# Seeding the demo: example companies and reports (Arbitrum Sepolia)

Six example report files give each sub-fund two quarters, so the status table, the report pages and the
quarterly investor presentation (with its value bridge) have something to show. All files carry
`"example": true`; the companies are fictional and the figures illustrative, but internally consistent
(each fair value follows from its stated multiple, EBITDA and net debt).

| Sub-fund | 2026-Q3 | 2026-Q4 | What happens |
|---|---|---|---|
| **pBUY** Buyout | Nordwerk Logistik 240,000 · Kurhaus Facility Services 50,000 = **290,000** | Nordwerk 283,200 · Hessen Dental Labs 180,000 = **463,200** | Succession buyouts; Kurhaus sold to management for 55,000 (cost 50,000) |
| **pGRO** Growth | Lumen Ledger 150,000 · VoltaGrid Storage 100,000 = **250,000** | Lumen 182,400 · VoltaGrid 92,000 · Kelpwise Bio 120,000 = **394,400** | Minority stakes; SaaS written up on ARR, storage written down 8% |
| **pAGR** Agriculture | Finca Las Encinas 260,000 · Hochland Weiderind 90,000 = **350,000** | Finca 252,000 · Hochland 97,500 · Omaruru Rangeland 75,000 = **424,500** | Orchard, grazing farm, savanna restoration with carbon credits |

The reports only show up once they are recorded on-chain, and the on-chain portfolio value should match
them. Fresh deployment (3 Dec 2026): no tokens sold, net assets 0. As the GP wallet, per sub-fund:

## 1. Fund the sub-fund (once)
1. Trade › *Get test mUSDC* / mint **1,260,000 mUSDC** (1,200,000 for the sale, 55,000 for the pBUY exit proceeds).
2. Buy **1,200,000 tokens** in the primary sale at $1.00.
3. Funds › Manager: *Close the sale, open the market*.

   Why 1,200,000: one deployment may be at most 25% of net assets (300,000 here; the largest is 260,000).

## 2. Quarter 3
Each deployment: *Announce a deployment* (any wallet you control as the recipient, memo = company name),
wait one voting period (3 minutes), then *Send the queued deployment*.

| Sub-fund | Deploy (at cost) | Then *Revalue the portfolio* | Then *Publish a report* |
|---|---|---|---|
| pBUY | 220,000 Nordwerk Logistik · 50,000 Kurhaus | to **290,000** (memo: Q3 valuation) | `2026-Q3` · `reports/pbuy-2026-q3.json` |
| pGRO | 150,000 Lumen Ledger · 100,000 VoltaGrid | not needed (250,000 = cost) | `2026-Q3` · `reports/pgro-2026-q3.json` |
| pAGR | 260,000 Finca Las Encinas · 90,000 Hochland | not needed (350,000 = cost) | `2026-Q3` · `reports/pagr-2026-q3.json` |

## 3. Quarter 4
| Sub-fund | Steps | Then *Publish a report* |
|---|---|---|
| pBUY | *Return exit proceeds* 55,000 with remaining portfolio value **240,000** (Kurhaus sold) · deploy 180,000 Hessen Dental Labs · revalue to **463,200** | `2026-Q4` · `reports/pbuy-2026-q4.json` |
| pGRO | deploy 120,000 Kelpwise Bio · revalue to **394,400** | `2026-Q4` · `reports/pgro-2026-q4.json` |
| pAGR | deploy 75,000 Omaruru Rangeland · revalue to **424,500** | `2026-Q4` · `reports/pagr-2026-q4.json` |

Revaluations stay inside the limit of 20% of net assets per voting period (the largest step is 43,200).
Publish Q3 before Q4: the registry keeps the order, and each record stores the on-chain valuation at that moment.

Afterwards: Reports › Portfolio companies shows the status of all three sub-funds, and *Quarterly investor
presentation* builds the Q4 deck with the bridge from Q3.

Note: the Q4 files are dated 2026-12-31, ahead of the demo date; they are example data for showing the flow.
