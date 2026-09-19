"""Backend tests for BDG-style agency promotion endpoints."""
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://stake-clash-2.preview.emergentagent.com").rstrip("/")
EMAIL = "player@coinclash.io"
PASSWORD = "player123"


@pytest.fixture(scope="module")
def token():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": EMAIL, "password": PASSWORD}, timeout=30)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    tok = r.json().get("access_token") or r.json().get("token")
    assert tok
    return tok


@pytest.fixture(scope="module")
def h(token):
    return {"Authorization": f"Bearer {token}"}


def test_agency_overview(h):
    r = requests.get(f"{BASE_URL}/api/promotions/agency-overview", headers=h, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    assert "referral_code" in d
    for k in ("yesterday", "today", "week", "lifetime"):
        assert k in d and "amount" in d[k]
    for k in ("registered", "deposit_count", "deposit_amount", "first_deposit_count"):
        assert k in d["direct"], f"direct missing {k}"
        assert k in d["team"], f"team missing {k}"
    assert "l2" in d["team"] and "l3" in d["team"]
    assert d["rates"] == {"l1": 0.6, "l2": 0.2, "l3": 0.08}


@pytest.mark.parametrize("scope", ["direct", "team", "all"])
def test_subordinates_scopes(h, scope):
    r = requests.get(f"{BASE_URL}/api/promotions/subordinates", params={"scope": scope, "skip": 0, "limit": 5}, headers=h, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    assert isinstance(d.get("items"), list)
    assert "total" in d and "skip" in d and "limit" in d
    assert d["limit"] == 5
    for it in d["items"]:
        for k in ("id", "username", "level", "joined_at", "bets_played", "total_wagered",
                  "total_recharge", "total_withdrawn", "first_deposit_received", "commission_from"):
            assert k in it, f"item missing {k}"


@pytest.mark.parametrize("level", [0, 1, 2, 3])
def test_commission_detail(h, level):
    r = requests.get(f"{BASE_URL}/api/promotions/commission-detail", params={"level": level, "skip": 0, "limit": 10}, headers=h, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    assert isinstance(d.get("items"), list)
    assert "total" in d
    for it in d["items"]:
        for k in ("from_username", "level", "wager", "amount", "source", "date_key", "credited"):
            assert k in it


def test_rebate_ratios(h):
    r = requests.get(f"{BASE_URL}/api/promotions/rebate-ratios", headers=h, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    assert len(d["levels"]) == 3
    assert d["levels"][0]["rate"] == "0.6%"
    assert d["levels"][1]["rate"] == "0.2%"
    assert d["levels"][2]["rate"] == "0.08%"
    assert d.get("note")


def test_invitation_rules(h):
    r = requests.get(f"{BASE_URL}/api/promotions/invitation-rules", headers=h, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d.get("code")
    assert isinstance(d.get("rules"), list) and len(d["rules"]) >= 5
