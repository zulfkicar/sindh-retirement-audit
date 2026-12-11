# Pakistan Civil Service Retirement & GP Fund Audit Platform

[![CI](https://github.com/zulfkicar/sindh-retirement-audit/actions/workflows/ci.yml/badge.svg)](https://github.com/zulfkicar/sindh-retirement-audit/actions/workflows/ci.yml)
[![Deploy Static Pyodide App to GitHub Pages](https://github.com/zulfkicar/sindh-retirement-audit/actions/workflows/pages.yml/badge.svg)](https://github.com/zulfkicar/sindh-retirement-audit/actions/workflows/pages.yml)

**Live Demos (Anonymized Demo Profiles, Zero Server PII):**
* **Static Browser-Only Demo (Pyodide WebAssembly — Zero Cold Start):** https://zulfkicar.github.io/sindh-retirement-audit/
* **Full-Stack Docker Demo (FastAPI on Render):** https://sindh-retirement-audit.onrender.com/

> A **neuro-symbolic financial audit, legal rule reasoning, and stochastic retirement planning platform** built for civil servants across **all five Pakistani government jurisdictions** (**Federal / AGPR**, **Sindh**, **Punjab**, **Khyber Pakhtunkhwa**, and **Balochistan**, grades **BPS-1 to BPS-22**).

---

## 1. Abstract & Research Motivation

Civil servants in Pakistan frequently discover multi-million-rupee discrepancies in their **General Provident (GP) Fund** ledgers near retirement due to unposted deductions ("missing credits"), manual-to-SAP migration gaps, or omitted annual compounding. Simultaneously, diverging **2022–2026 Federal and Provincial pension reforms** (e.g., Federal's 25% commutation cap and 24-month average pay rule, Punjab's initial-scale-pay leave encashment and 36-month average rule, Sindh's RBPS-2026 revision, and KP/Balochistan's statutory Group Insurance maturity payouts) make long-horizon retirement forecasting opaque.

**Why a pure LLM fails here:** Large Language Models hallucinate multi-decade compounding arithmetic, conflate provincial pension statutes, and cannot guarantee auditability before an Accountant General's office.

**Core Design Thesis:** Separate **exact symbolic & deterministic accounting** from **probabilistic uncertainty modeling** and **lightweight information retrieval**:
1. **Deterministic `Decimal` Accounting Core:** Exact rupee-level reconstruction of 30+ years of monthly ledgers, leave balances, and pension formulas.
2. **Declarative Multi-Jurisdiction Policy Registry:** All statutory parameters and 35+ legal rules live in versioned, citation-backed JSON files (`data/sindh_rules/` + `data/jurisdictions/`) rather than hardcoded branches.
3. **Empirical Stochastic Modeling & Global Sensitivity:** Fits a discrete-time **Vasicek / AR(1)** process to 26 years of historical GP Fund profit rates (`2000–01` to `2025–26`) and computes **Saltelli / Sobol variance-based sensitivity indices** alongside 1,000-path Monte Carlo convergence diagnostics.
4. **Offline Privacy-First Execution:** Compiles the entire Python engine into **WebAssembly via Pyodide** on GitHub Pages—personal salary slips and audit data never leave the user's browser.

---

## 2. System Architecture

```mermaid
flowchart LR
    subgraph Client["Browser Client (React + TypeScript + Tailwind + Recharts)"]
        UI["Audit, Household & Policy Comparator UI"]
        WIZ["3-Step Onboarding + SAP PDF Upload"]
        ADV["Offline BM25 Legal Advisor Drawer"]
        PY["Pyodide WASM Runtime\n(GitHub Pages 100% Static Mode)"]
        LS["Browser localStorage\n(Zero Server PII)"]
    end

    subgraph Backend["Python 3.13 Engine (FastAPI Local / Docker OR In-Browser Pyodide)"]
        SLIP["SAP Slip & Circular PDF Parsers\n(pypdf + Confidence Flags)"]
        DET["Deterministic Accounting Core\n(gp_fund · pension · leave · orchestrator)"]
        SYM["Forward-Chaining Symbolic Reasoner\n(35+ Statutory Rules)"]
        MC["Stochastic Engine\n(Vasicek AR(1) MLE + Monte Carlo + Sobol)"]
        EXP["Audit Packet Exports\n(5-Sheet Excel .xlsx + Print-Ready A4 Letter)"]
    end

    subgraph Data["Versioned Declarative Knowledge Registry"]
        BASE["data/sindh_rules/*.json\n(BPS 1-22 · 1989-2026 Rates · ARA Registry · Changelog)"]
        JUR["data/jurisdictions/*.json\n(Sindh · Federal · Punjab · KP · Balochistan)"]
    end

    WIZ --> SLIP
    UI --> DET & MC & EXP
    ADV --> SYM
    UI <--> LS
    UI -.-> PY
    PY --> DET & MC & SYM
    DET & SYM & MC & SLIP --> BASE & JUR
```

---

## 3. End-to-End Audit & Inference Workflow

```mermaid
flowchart TD
    A["1. Input Ingestion\nUpload SAP Salary Slip PDF or Enter Profile"] --> B["2. Jurisdiction & Scale Resolution\nAuto-detect Federal / Sindh / Punjab / KP / Balochistan\nMap RBPS-2022 -> RBPS-2026 Point-to-Point"]
    B --> C["3. Deterministic Ledger Reconstruction\nMonth-by-Month Decimal GP Fund (1989-2035)\nVacation/Non-Vacation Leave Account\nBasic Pay & ARA-Based RBPS Merger Trajectory"]
    C --> D["4. AG Discrepancy Attribution\nSeparate New FY Error from Compounded Carry-Over Error"]
    C --> E["5. Forward-Chaining Symbolic Reasoner\nEvaluate 35+ Statutory Predicates -> Citation-Backed Advisories"]
    C --> F["6. Calibrated Stochastic Simulation\n1,000 Correlated AR(1) Paths + Saltelli Sobol Indices"]
    D & E & F --> G["7. Decision & Action Outputs\n5-Sheet Audit Excel · Print-Ready AG Application\nHousehold Real-PKR Timeline · 5-Province Policy Comparator"]
```

---

## 4. Technical Methodology (Explained Simply)

### 4.1 GP Fund Compounding & Discrepancy Attribution
Under official Accountant General (AGPR / AG Sindh) accounting rules, annual GP Fund markup is **not** simple interest on year-end balance; it is computed on the sum of all 12 monthly closing balances within Pakistan's July–June Fiscal Year:

$$\text{Annual Profit}_{t} = \frac{\left(\sum_{m=1}^{12} B_{t,m}\right) \times r_t}{1200}$$

where $B_{t,m}$ is the closing balance at the end of month $m$ (after monthly BPS slab subscription, refundable advance recoveries, and withdrawals) and $r_t$ is the notified annual markup rate (%). All arithmetic uses Python `Decimal` (`ROUND_HALF_UP`).

**Isolating the Exact Error Year:** When an employee enters official AG annual slip balances $A_t$, the raw discrepancy $V_t = B_t - A_t$ mixes *old errors compounding forward* with *new mistakes made in year $t$*. To pinpoint the exact fiscal year where credits went missing, the audit engine computes the **incremental new error**:

$$\Delta E_t = V_t - V_{t-1}\left(1 + \frac{r_t}{100}\right)$$

If $\Delta E_t \approx 0$ while $V_t$ grows, the error occurred in an earlier year and is simply compounding; a large spike in $\Delta E_t$ pinpoints the exact fiscal year to dispute with the Accounts Office.

---

### 4.2 Declarative Multi-Jurisdiction Policy Modeling
Rather than scattering `if province == ...` branches across financial formulas, each of Pakistan's 5 jurisdictions declares its statutory parameters in `data/jurisdictions/{id}.json`:

| Policy Lever | Federal (AGPR) | Sindh | Punjab | KP | Balochistan |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Pension Pay Basis** | Last 24-mo avg | Last drawn pay | Last 36-mo avg | Last drawn pay | Last drawn pay |
| **Max Commutation** | 25% | 35% | 35% | 35% | 35% |
| **Senior Post Allowance in Pension** | Yes | Yes | Discontinued (Dec 2024) | Yes | Yes |
| **Early Retirement Penalty** | 3%/yr (cap 20%) | 2%/yr (cap 10%) | 3%/yr (cap 20%) | 2%/yr (cap 10%) | 2%/yr (cap 10%) |
| **Leave Encashment Basis** | Running pay | Running pay | **Initial scale pay** | Running pay | Running pay |
| **Group Insurance on Retirement** | Risk-only | Risk-only | Risk-only | **Paid (RB&DC + BF)** | **Paid (Sum Assured)** |
| **Defined Contribution Cutoff** | Jul 2024 (VPS) | Jul 2025 | Jan 2025 | Aug 2022 (CP Fund) | Legacy |

The **Compare Provinces** tab evaluates any employee's exact career across all 5 configs simultaneously, quantifying the exact rupee impact of Pakistan's diverging pension reforms.

---

### 4.3 Forward-Chaining Symbolic AI & Offline BM25 Advisor
* **Symbolic Rule Engine (`symbolic_reasoner.py` + `symbolic_kb.json`):** Evaluates **35+ declarative statutory rules** (27 core Sindh/national rules + jurisdiction-specific packs) against the employee's profile and computed ledger. Every advisory carries an exact rule ID, severity (`action_required`, `opportunity`, `warning`, `info`), statutory citation, and concrete rupee/day impact (e.g., flagging the **FR-22 December 1 Pay Fixation Option** for officers promoted between June 2 and November 30, or flagging **BPS max-stage stagnation** years before retirement).
* **Zero-API In-Browser Advisor (`AdvisorDrawer.tsx` + `localRuleSearch.ts`):** Uses client-side **Okapi BM25** ($k_1 = 1.5, b = 0.75$) over the symbolic knowledge base combined with live computed numbers—delivering instant, citation-backed Q&A with **zero LLM hallucination and zero API keys**.

---

### 4.4 Empirical Vasicek / AR(1) Calibration & Monte Carlo Simulation
Future GP Fund profit rates fluctuate with sovereign Treasury-bill and PIB yields. Instead of assuming a static rate, `calibration.py` fits a discrete-time mean-reverting **Vasicek / AR(1)** process via OLS/MLE on the modern post-bonus regime (`FY 2000–01` to `FY 2025–26`, $N = 25$ annual transitions):

$$r_t = \mu(1 - \phi) + \phi r_{t-1} + \varepsilon_t, \qquad \varepsilon_t \sim \mathcal{N}(0, \sigma_\varepsilon^2)$$

Empirical estimates directly from `gp_fund_profit_rates.json`:
* Long-run mean $\hat{\mu} = \mathbf{12.58\%} \pm 0.52\%$
* Persistence $\hat{\phi} = \mathbf{0.403} \pm 0.183$
* Innovation volatility $\hat{\sigma}_\varepsilon = \mathbf{1.54\%}$, $R^2 = \mathbf{0.174}$

Each of the **1,000 Monte Carlo trials** simulates a correlated future GP Fund rate path alongside stochastic **RBPS ARA merger timing**, **BPS-20 promotion timing**, and **policy toggles**, reporting distribution percentiles (`P10`, `P25`, `P50` Median, `Mean`, `Mode`, `P75`, `P90`) and a **running convergence diagnostic curve**.

---

### 4.5 Variance-Based Global Sensitivity (Saltelli / Sobol Indices)
Linear correlation ($r$) misses nonlinear interactions (e.g., *BPS-20 promotion × RBPS pay-scale merger × early retirement*). To properly attribute outcome uncertainty, `monte_carlo.py` implements **Saltelli's variance-based Sobol estimator** across $k = 5$ uncertain factors, computing both:
* **First-Order Index ($S_i$):** Fraction of total Net Cash variance explained by factor $X_i$ alone.
* **Total-Effect Index ($S_{Ti}$):** Fraction of total variance explained by $X_i$ *including all higher-order interactions* with other factors.

---

## 5. Interface Previews (Anonymized Demo Data)

| Overview & Symbolic Advisories | GP Fund Audit & Reconciliation |
| :---: | :---: |
| ![Overview Dashboard](docs/screenshots/overview.png) | ![GP Fund Audit](docs/screenshots/gp_audit.png) |

| Monte Carlo, AR(1) Calibration & Sobol Indices | Offline BM25 Legal Advisor Drawer |
| :---: | :---: |
| ![Monte Carlo Simulator](docs/screenshots/monte_carlo.png) | ![Symbolic Advisor](docs/screenshots/advisor.png) |

---

## 6. Verification, Benchmarks & Reproducibility

* **Automated Test Suite:** **`39 passed`** across 5 `pytest` modules (`test_engine.py`, `test_multi_jurisdiction.py`, `test_slip_parser.py`, `test_notification_parser.py`, `test_regressions_gate2.py`) verifying exact `Decimal` math, all 5 jurisdictions, SAP PDF parsing, notification circular extraction, empirical AR(1) parameter recovery, and Sobol sanity bounds.
* **Measured Performance (Local Python 3.13):**
  * Single full career reconstruction (30+ years monthly ledger + symbolic advisories): **~6 ms**
  * 1,000-path correlated Monte Carlo + Saltelli Sobol decomposition: **~1.1 s**
  * Offline SAP Salary Slip PDF extraction (`pypdf`): **< 40 ms**
* **Continuous Integration & Deployment:** Every push to `main` runs `.github/workflows/ci.yml` (`pytest`, `tsc --noEmit`, `vite build`) and `.github/workflows/pages.yml` (bundles Python + JSON rules into `pybundle.json` and deploys the static Pyodide app to GitHub Pages).

---

## 7. Running Locally

```powershell
# One-command launcher (FastAPI on :8000 + Vite React on :5173)
.\start.ps1

# Run full backend verification suite (39 tests)
cd backend
.\.venv\Scripts\pytest.exe -v

# Build 100% static Pyodide bundle locally
cd frontend
node scripts/bundle-pyodide.mjs
$env:VITE_STATIC_PYODIDE="true"
npm run build
```

> **Privacy Guarantee:** Personal profiles are never stored on any server and never committed to git (`data/local_profiles.json` is git-ignored). All demo profiles and test fixtures in this repository are 100% anonymized synthetic data.
