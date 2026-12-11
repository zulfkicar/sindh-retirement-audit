# Sindh Government Retirement & GP Fund Audit Platform

A deterministic civic financial audit engine and neuro-symbolic / stochastic retirement analytics platform built for **Government of Sindh civil servants (BPS-1 to BPS-22)** under RBPS-2022 / RBPS-2026, Sindh GP Fund Rules, Sindh Civil Servants Leave Rules (1986), and West Pakistan Civil Services Pension Rules (as applied in Sindh).

> **Privacy First:** Real employee records live exclusively in a git-ignored `data/local_profiles.json` file (or browser `localStorage`). When absent, the API automatically serves strictly anonymized synthetic demo presets (`Demo Officer A — BPS-19 College Faculty` and `Demo Officer B — BPS-17 Secretariat`) with zero PII.

---

## Live Dashboard Previews

| Overview & Lump-Sum Breakdown | GP Fund Audit & AG Sindh Discrepancy |
| :---: | :---: |
| ![Overview Dashboard](docs/screenshots/overview_dashboard.png) | ![GP Fund Audit](docs/screenshots/gp_fund_audit.png) |

| Vasicek AR(1) & Saltelli Sobol Sensitivity | Offline BM25 Sindh Rule Advisor |
| :---: | :---: |
| ![Monte Carlo Sobol and AR(1)](docs/screenshots/monte_carlo_sobol_ar1.png) | ![Offline BM25 Rule Advisor Drawer](docs/screenshots/advisor_drawer.png) |

---

## System Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend — React 18 · TypeScript · Vite · Tailwind · Recharts"]
        UI["Dashboard Tabs (Overview · Pay Audit · GP Audit · Leave · Monte Carlo · Profile · Rules)"]
        Wizard["3-Step Profile Wizard + JSON Import/Export"]
        Advisor["In-Browser AdvisorDrawer (BM25 k1=1.5, b=0.75)"]
    end

    subgraph API["Backend — FastAPI · Pydantic v2 · Python 3.13"]
        EP_CALC["POST /api/calculate"]
        EP_SIM["POST /api/simulate"]
        EP_CAL["GET /api/calibration"]
        EP_SLIP["POST /api/parse-slip"]
        EP_RULES["GET /api/rules · GET /api/kb"]
        EP_XLSX["POST /api/export/excel"]
        EP_LETTER["POST /api/export/reconciliation-letter"]
    end

    subgraph Engines["Deterministic, Neuro-Symbolic & Stochastic Engines"]
        E_DEC["Decimal Engine (ROUND_HALF_UP)\ngp_fund.py · leave.py · pension.py · orchestrator.py"]
        E_SYM["Symbolic Rule Reasoner (27 Rules)\nsymbolic_reasoner.py"]
        E_PDF["AG Sindh SAP APPM 4.6.12.9 Parser (pypdf)\nslip_parser.py"]
        E_MC["Vasicek AR(1) Calibration & Saltelli Sobol MC\ncalibration.py · monte_carlo.py"]
        E_EXP["Audit Exports\nexport_excel.py (.xlsx) · export_letter.py (HTML/PDF)"]
    end

    subgraph Data["Versioned Rule Tables (data/sindh_rules/)"]
        D_JSON["pay_scales.json (BPS-1..22) · gp_fund_profit_rates.json\ngp_fund_subscriptions.json · pension_and_grants.json\ncommutation_table.json · symbolic_kb.json (27 rules)"]
        D_LOCAL["data/local_profiles.json (git-ignored)\nFallback: Anonymized Demo Presets"]
    end

    UI --> EP_CALC
    UI --> EP_SIM
    UI --> EP_CAL
    UI --> EP_XLSX
    UI --> EP_LETTER
    Wizard --> EP_SLIP
    Advisor --> EP_RULES
    Advisor -. "Live CalculationResult + advisories[]" .-> UI

    EP_CALC --> E_DEC
    EP_CALC --> E_SYM
    EP_SIM --> E_MC
    EP_CAL --> E_MC
    EP_SLIP --> E_PDF
    EP_XLSX --> E_EXP
    EP_LETTER --> E_EXP

    E_DEC --> D_JSON
    E_DEC --> D_LOCAL
    E_SYM --> D_JSON
    E_PDF --> D_JSON
    E_MC --> D_JSON
```

---

## Core Capabilities

1. **Universal Sindh Civil Service Core (`BPS-1` to `BPS-22`):**
   - Complete `RBPS-2022` and `RBPS-2026` pay-scale charts (`initial + stages × increment = max`), GP Fund subscription slabs (`3%` BPS-1, `5%` BPS-2..11, `8%` BPS-12..22), Group Insurance sums assured, and pension Medical Allowance split (`25%` for BPS-1..15, `20%` for BPS-16..22).
   - Supports both `vacation` (1 day/month) and `non_vacation` (4 days/month) departments under the Sindh Civil Servants Leave Rules, 1986.
2. **GP Fund Month-by-Month Reconstruction & AG Sindh Audit:**
   - Reconstructs monthly subscriptions, refundable/non-refundable advances, recoveries, and annual compound profit from start of service to retirement, pinpointing exact discrepancy years against entered AG Sindh annual broadsheets.
   - Generates a print-ready HTML/PDF **AG Sindh Discrepancy Reconciliation Packet** (`POST /api/export/reconciliation-letter`) routed through the employee's DDO with full HTML escaping and an official attachment checklist, plus a 5-sheet `.xlsx` audit workbook (`POST /api/export/excel`).
3. **Deterministic AG Sindh SAP Salary Slip Parser (`POST /api/parse-slip`):**
   - Offline `pypdf` extraction for AG Sindh SAP salary statements (`APPM 4.6.12.9`), emitting per-field confidence flags (`extracted`, `inferred`, `missing`) and point-to-point `RBPS-2022` → `RBPS-2026` stage mapping for pre-July 2026 slips.
4. **27-Rule Neuro-Symbolic Reasoner & Offline In-Browser BM25 Advisor:**
   - Deterministic Python rule evaluator (`SINDH-GPF-AUDIT-01`, `SINDH-GPF-MULT-01`, `SINDH-SVC-REG-01`, `SINDH-PEN-REST-01`, `SINDH-PEN-FAM-01`, `SINDH-TAX-01`, `SINDH-LEAVE-OPT-01`, `SINDH-LEAVE-VAC-01`, etc.) paired with a zero-API-key in-browser BM25 advisor (`AdvisorDrawer`) grounded in live PKR calculations.
5. **Empirical Vasicek AR(1) Calibration & Saltelli Sobol Sensitivity:**
   - Fits a discrete-time mean-reverting AR(1) process on post-2000 Sindh GP Fund profit rates (`2000-01` to `2025-26`) with delta-method standard errors, and decomposes terminal net-cash uncertainty across 5 stochastic factors using Common Random Numbers (CRN) Saltelli Sobol indices ($S_i$, $S_{Ti}$, and nonlinear interaction $S_{Ti} - S_i$).

---

## Mathematical Formulations

### 1. GP Fund Monthly Balance Compounding & Variance Attribution
All GP Fund, leave, and pension accounting executes in exact decimal arithmetic (`Decimal`, `ROUND_HALF_UP`). For each service month $(y, m)$ from `joining_ym` to `retirement_ym`:

$$B_{y,m} = \max\Big(0,\; B_{y,m-1} + S_{y,m} + R_{y,m} - A_{y,m}\Big)$$

where $S_{y,m}$ is the monthly subscription (from the active Sindh slab table, pay-slip override, or zeroed inside the pre-retirement deduction stop window), $R_{y,m}$ is refundable advance recovery, and $A_{y,m}$ is any advance disbursed. At the end of each July–June fiscal year $\text{FY}$ with notified rate $r_{\text{FY}}$ (% p.a.):

$$\text{Profit}_{\text{FY}} = \frac{\left(\sum_{m \in \text{FY}} B_{y,m}\right) \times r_{\text{FY}}}{1200}, \qquad B_{\text{FY, close}} = B_{\text{FY, pre-profit}} + \text{Profit}_{\text{FY}}$$

When an official AG Sindh broadsheet figure $G_t$ is entered for fiscal year $t$, total variance $V_t = B_t - G_t$ is decomposed into carried-forward compounded prior error and incremental new error:

$$\Delta_{\text{new}, t} = V_t - V_{t-1}\left(1 + \frac{r_t}{100}\right)$$

---

### 2. Sindh Pension (`7/300`), Rule 3.5 Early Penalty & Commutation
Let $M_{\text{svc}}$ be net service months after deducting Extraordinary Leave (EOL). Under Sindh pension rules, a remainder $\ge 6$ months rounds up to a full year, capped at 30 years:

$$Q = \min\left(30,\; \left\lfloor \frac{M_{\text{svc}}}{12} \right\rfloor + \mathbb{I}\big[(M_{\text{svc}} \bmod 12) \ge 6\big]\right)$$

With pensionable emoluments $E = P_{\text{basis}} + P_{\text{add}} + \text{SPA}_{\ge \text{BPS-20}}$ (where $P_{\text{basis}}$ is Last Drawn Basic Pay or 36-Month Average Basic Pay):

$$\text{Gross Pension} = \left(\frac{E \times Q \times 7}{300}\right) \times \Big(1 - \pi_{\text{early}}(\text{age})\Big)$$

where $\pi_{\text{early}}(\text{age})$ enforces the West Pakistan Civil Services Pension Rules (Sindh Rule 3.5) early-retirement penalty ($10\%$ at age $\le 55$, $8\%$ at $56$, $6\%$ at $57$, $4\%$ at $58$, $2\%$ at $59$, $0\%$ at $60$). For commutation fraction $c \in [0, 0.35]$ and Age-Next-Birthday factor $F(\text{ANB})$:

$$\text{Commutation Lump Sum} = (c \cdot \text{Gross Pension}) \times 12 \times F(\text{ANB}), \qquad \text{Net Base Pension} = (1 - c)\cdot \text{Gross Pension}$$

Total monthly pension adds Medical Allowance ($25\%$ of Net Base for `BPS-1..15`, $20\%$ for `BPS-16..22`), applicable pension increases, and BPS-20+ Orderly Allowance. Leave encashment is $\min(365,\, L_{\text{net}}) \times \frac{P_{\text{final}} + \text{SPA}}{30}$.

---

### 3. Empirical Vasicek / AR(1) Calibration (`2000-01` – `2025-26`)
To avoid the pre-2000 30%-bonus structural break (`11` excluded fiscal years), `calibration.py` fits the discrete-time Ornstein–Uhlenbeck / Vasicek AR(1) model via OLS/MLE on the `N = 26` post-2000 GP Fund profit rates (`n = 25` transitions):

$$r_t = \alpha + \phi\, r_{t-1} + \varepsilon_t, \qquad \varepsilon_t \sim \mathcal{N}(0, \sigma_\varepsilon^2)$$

Closed-form estimators and continuous-time mean-reversion speed $\hat{\kappa}$:

$$\hat{\phi} = \frac{\sum_{t}(x_t - \bar{x})(y_t - \bar{y})}{\sum_{t}(x_t - \bar{x})^2}, \qquad \hat{\alpha} = \bar{y} - \hat{\phi}\bar{x}, \qquad \hat{\mu} = \frac{\hat{\alpha}}{1 - \hat{\phi}}, \qquad \hat{\kappa} = -\ln(\hat{\phi})$$

$$\hat{\sigma}_\varepsilon = \sqrt{\frac{\text{SSR}}{n - 2}}, \qquad \hat{\sigma}_{\text{MLE}} = \sqrt{\frac{\text{SSR}}{n}}, \qquad R^2 = 1 - \frac{\text{SSR}}{\text{SST}}$$

Because $\text{Cov}(\hat{\alpha}, \hat{\phi}) = -\bar{x}\,\text{Var}(\hat{\phi})$, the exact first-order delta-method standard error of the long-run equilibrium rate $\hat{\mu}$ is:

$$\text{SE}(\hat{\mu}) = \frac{1}{|1 - \hat{\phi}|}\sqrt{\frac{\hat{\sigma}_\varepsilon^2}{n} + (\hat{\mu} - \bar{x})^2\,\text{SE}(\hat{\phi})^2}$$

On the official Sindh `2000-01`–`2025-26` series, this yields **$\hat{\mu} = 12.58\% \pm 0.52\%$**, **$\hat{\phi} = 0.403 \pm 0.183$**, **$\hat{\sigma}_\varepsilon = 1.54\%$**, **$\hat{\kappa} = 0.910\text{ yr}^{-1}$**, and **$R^2 = 0.174$**.

---

### 4. Saltelli Sobol Variance Decomposition ($S_i$ & $S_{Ti}$) with CRN
Across the $d = 5$ stochastic drivers (`RBPS Pay-Scale Merger`, `Future GP Fund Profit Rates`, `BPS-20 Promotion`, `36-Month Avg Pay Rule`, `Group Insurance Payout`), `monte_carlo.py` constructs two independent fixed-dimension Common Random Number (CRN) sample matrices $A, B \in \mathbb{R}^{N_s \times d}$ and cross-sampled matrices $A_B^{(i)}$ (replacing column $i$ of $A$ with column $i$ of $B$). Pooling $Y_{\text{all}} = Y_A \cup Y_B$ of size $2N_s$ with mean $\bar{Y}$, sample variance $\widehat{V}(Y)$, and centered outputs $\tilde{Y} = Y - \bar{Y}$:

$$S_i = \frac{\frac{1}{N_s}\sum_{m=1}^{N_s} \tilde{Y}_B^{(m)}\left(\tilde{Y}_{A_B^{(i)}}^{(m)} - \tilde{Y}_A^{(m)}\right)}{\widehat{V}(Y)}, \qquad S_{Ti} = \frac{\frac{1}{2N_s}\sum_{m=1}^{N_s}\left(\tilde{Y}_A^{(m)} - \tilde{Y}_{A_B^{(i)}}^{(m)}\right)^2}{\widehat{V}(Y)}$$

Here $S_i$ is the Saltelli First-Order direct variance share, $S_{Ti}$ is the Jansen Total-Effect estimator (inherently non-negative), and $\max(0, S_{Ti} - S_i)$ isolates nonlinear multi-factor interaction effects (such as compounding between RBPS pay-scale mergers and BPS-20 promotion timing) that linear Pearson $r$ cannot detect.

---

### 5. In-Browser BM25 Symbolic Retrieval
`AdvisorDrawer` indexes the 27-rule Sindh Knowledge Base (`GET /api/kb`) client-side using Okapi BM25 ($k_1 = 1.5$, $b = 0.75$) and injects live `CalculationResult` quantities and active `advisories[]` into grounded responses with exact rule IDs, authorities, and computed PKR impacts.

---

## Measured Benchmarks

Measured directly on the current codebase (Windows 11, Python 3.13.7, Node 24 / TypeScript 5.7 / Vite 6.4.6, `Demo Officer A — BPS-19` 288-month service profile):

| Workload / Endpoint | Configuration | Measured Time |
| :--- | :--- | :---: |
| `pytest -v` (Full Backend Suite) | 27 unit + integration + parser + Sobol/AR(1) tests | **8.54 s** |
| `npx tsc --noEmit` | Full frontend strict TypeScript check | **5.27 s** |
| `npm run build` | Production Vite bundle (`tsc && vite build`, 2,005 modules) | **13.42 s** |
| `GET /api/calibration` | Vasicek AR(1) OLS/MLE fit (`2000-01`–`2025-26`, median of 10 runs) | **4.83 ms** |
| `POST /api/parse-slip` | `pypdf` SAP `APPM 4.6.12.9` extraction + RBPS-26 map (median of 10 runs) | **3.92 ms** |
| `POST /api/calculate` | 288-mo GP ledger + 3 scenarios + leave + pension + 27-rule audit (median of 10) | **11.91 ms** |
| `POST /api/export/reconciliation-letter` | HTML-escaped print-ready DDO/AG Sindh packet (median of 5 runs) | **6.61 ms** |
| `POST /api/export/excel` | 5-sheet formatted `.xlsx` audit workbook (median of 5 runs) | **102.27 ms** |
| `POST /api/simulate` | 1,000 MC paths + 256 Saltelli Sobol CRN samples (`1,792` Sobol evals) + AR(1) (median of 3) | **1,493.16 ms** |

---

## Project Structure

- `data/sindh_rules/` — Versioned Sindh statutory & financial tables (`pay_scales.json`, `gp_fund_profit_rates.json`, `gp_fund_subscriptions.json`, `pension_and_grants.json`, `commutation_table.json`, `symbolic_kb.json`).
- `backend/` — FastAPI + Pydantic v2 + pure-Python `Decimal` accounting engine, `pypdf` SAP slip parser, Vasicek AR(1) + Saltelli Sobol simulator, `openpyxl` & HTML/PDF reconciliation exports, and `pytest` suite.
- `frontend/` — React + TypeScript + Vite + Tailwind CSS + Recharts dashboard with 3-step Profile Wizard, JSON Import/Export, and offline BM25 `AdvisorDrawer`.
- `.github/workflows/ci.yml` — GitHub Actions CI running `pytest -v`, `tsc --noEmit`, and `vite build` on every push and PR to `main`.

---

## Running Locally

Launch both servers with one PowerShell command:

```powershell
.\start.ps1
```

Or run them separately:

```powershell
# Terminal 1: Backend API (http://127.0.0.1:8000)
cd backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000

# Terminal 2: Frontend Dashboard (http://localhost:5173)
cd frontend
npm run dev
```

## Verification & CI

```powershell
# Backend tests (27 tests)
cd backend
.\.venv\Scripts\python.exe -m pytest -v

# Frontend type-check & production build
cd frontend
npx tsc --noEmit
npm run build
```
