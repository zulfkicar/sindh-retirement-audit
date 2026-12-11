# Government of Sindh Retirement & GP Fund Audit Dashboard

A deterministic financial audit & retirement projection dashboard built for **Government of Sindh — College Education Department** employees (BPS-17 to BPS-20), designed for:

1. **GP Fund Full Reconstruction & AG Sindh Audit (Start of Service → Retirement):** Reconstructs month-by-month subscriptions, refundable/non-refundable advances, and annual compounding profit (`Sum of 12 Monthly Closing Balances × Annual Rate / 1200`), then compares against official **AG Sindh Annual GP Fund Slips** to pinpoint the exact fiscal year(s) where AG Sindh's numbers diverged.
2. **Leave Account & LPR Calculator (Sindh Civil Servants Leave Rules, 1986):** Accounts for College Education Department's **Vacation Department** rules (1 day/month for teaching years, 4 days/month for Principal/administrative postings, proportionate credit for partial vacation duty) and compares **Work & Encash LPR** vs. **Take LPR Off**.
3. **Pension, 35% Commutation & Grants Projection (RBPS-2026):** Computes Gross Pension, 35% Commutation lump sum, 65% Net Monthly Pension + Medical Allowance, Benevolent Fund Farewell Grant, and Scenario Ranges (Conservative / Baseline / Optimistic).
4. **AG Sindh Audit Excel Export (`.xlsx`):** Downloads a formatted multi-sheet workbook (`Retirement Summary`, `GP Fund Yearly Audit`, `GP Fund Monthly Ledger`, `Leave Account`) ready for AG Sindh discrepancy representations.

## Project Structure

- `data/sindh_rules/` — Versioned official Sindh rate tables (RBPS-2026 pay scales, 1989–2026 GP Fund profit rates, 1994–2026 Sindh GP Fund monthly subscription slabs, Commutation Years Purchase table).
- `backend/` — Python FastAPI + Pydantic v2 + exact `Decimal` calculation engine + `openpyxl` Excel export + `pytest` unit tests. Ready for adding Python AI Agents (e.g., `finance.gos.pk` notification scraper, AG Sindh PDF slip parser).
- `frontend/` — React + TypeScript + Vite + Tailwind CSS + Recharts interactive dashboard.

## Running Locally

Run both servers with one command from PowerShell:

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

## Running Backend Tests

```powershell
cd backend
.\.venv\Scripts\pytest.exe -v
```
