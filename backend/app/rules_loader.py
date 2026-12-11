from __future__ import annotations

from copy import deepcopy
import json
from functools import lru_cache
from pathlib import Path
from typing import Any

RULES_DIR = Path(__file__).resolve().parents[2] / "data" / "sindh_rules"
JURISDICTIONS_DIR = Path(__file__).resolve().parents[2] / "data" / "jurisdictions"
VALID_JURISDICTIONS = ("sindh", "federal", "punjab", "kp", "balochistan")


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


@lru_cache(maxsize=8)
def load_jurisdiction_config(jurisdiction: str = "sindh") -> dict[str, Any]:
    j = jurisdiction if jurisdiction in VALID_JURISDICTIONS else "sindh"
    path = JURISDICTIONS_DIR / f"{j}.json"
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def list_jurisdictions() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for j in VALID_JURISDICTIONS:
        cfg = load_jurisdiction_config(j)
        items.append(
            {
                "id": cfg["id"],
                "display_name": cfg["display_name"],
                "short_name": cfg["short_name"],
                "accounts_office": cfg["accounts_office"],
                "active_pay_chart": cfg["active_pay_chart"],
                "pension": cfg["pension"],
                "leave": cfg["leave"],
                "grants": cfg["grants"],
            }
        )
    return items


@lru_cache(maxsize=8)
def load_rules_for_jurisdiction(jurisdiction: str = "sindh") -> dict[str, Any]:
    base = deepcopy(load_all_rules())
    j_cfg = load_jurisdiction_config(jurisdiction)
    base["jurisdiction_config"] = j_cfg

    extra_rules = j_cfg.get("symbolic_rules", [])
    if extra_rules:
        existing_ids = {r["id"] for r in base["symbolic_kb"]["rules"]}
        for r in extra_rules:
            if r["id"] not in existing_ids:
                base["symbolic_kb"]["rules"].append(r)
    return base


def reload_rules() -> dict[str, Any]:
    load_all_rules.cache_clear()
    load_jurisdiction_config.cache_clear()
    load_rules_for_jurisdiction.cache_clear()
    return load_all_rules()
