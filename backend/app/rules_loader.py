from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

RULES_DIR = Path(__file__).resolve().parents[2] / "data" / "sindh_rules"


@lru_cache(maxsize=1)
def load_all_rules() -> dict[str, Any]:
    files = {
        "gp_fund_profit_rates": "gp_fund_profit_rates.json",
        "gp_fund_subscriptions": "gp_fund_subscriptions.json",
        "pay_scales": "pay_scales.json",
        "commutation_table": "commutation_table.json",
        "pension_and_grants": "pension_and_grants.json",
        "adhoc_allowances": "adhoc_allowances.json",
        "changelog": "changelog.json",
        "symbolic_kb": "symbolic_kb.json",
    }
    data: dict[str, Any] = {}
    for key, filename in files.items():
        path = RULES_DIR / filename
        with path.open("r", encoding="utf-8") as fh:
            data[key] = json.load(fh)
    return data


def reload_rules() -> dict[str, Any]:
    load_all_rules.cache_clear()
    return load_all_rules()
