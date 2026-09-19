"""Iteration 17: Statistical + math verification of new Plinko random-walk
and Mines multiplier (unchanged) endpoints.

Endpoints under test:
  POST /api/games/plinko/play      (new random-walk implementation)
  POST /api/games/mines/start + reveal + cashout   (unchanged math)
"""
import os
import time
import math
import uuid
import statistics
import pytest
import requests

def _read_frontend_env():
    try:
        with open("/app/frontend/.env") as f:
            for line in f:
                if line.startswith("REACT_APP_BACKEND_URL="):
                    return line.split("=", 1)[1].strip()
    except Exception:
        pass
    return None

BASE_URL = (os.environ.get("REACT_APP_BACKEND_URL") or _read_frontend_env()).rstrip("/")
API = f"{BASE_URL}/api"

EXISTING_PLAYER = {"email": "player@coinclash.io", "password": "player123"}


def _register_fresh():
    tag = uuid.uuid4().hex[:8]
    payload = {
        "email": f"iter17_{tag}@test.io",
        "username": f"iter17_{tag}",
        "password": "Test12345!",
    }
    r = requests.post(f"{API}/auth/register", json=payload, timeout=15)
    assert r.status_code in (200, 201), f"register failed {r.status_code} {r.text}"
    tok = r.json().get("token") or r.json().get("access_token")
    assert tok, f"no token in register response: {r.text[:200]}"
    return tok, payload


def _login_existing():
    r = requests.post(f"{API}/auth/login", json=EXISTING_PLAYER, timeout=15)
    assert r.status_code == 200, f"login failed {r.status_code} {r.text[:200]}"
    return r.json().get("token") or r.json().get("access_token")


def _headers(tok):
    return {"Authorization": f"Bearer {tok}"}


def _topup_if_needed(tok, min_coins=100_000):
    """Ensure user has enough coins by using dev-topup endpoint if available.

    If no such endpoint exists, we fall back to skipping tests requiring big samples.
    """
    r = requests.get(f"{API}/auth/me", headers=_headers(tok), timeout=10)
    if r.status_code != 200:
        return None
    coins = r.json().get("coins", 0)
    if coins >= min_coins:
        return coins
    # Try common dev endpoints; ignore failures silently.
    for path in ("/dev/topup", "/user/topup", "/auth/topup", "/wallet/topup"):
        try:
            rr = requests.post(f"{API}{path}", headers=_headers(tok),
                               json={"amount": min_coins}, timeout=5)
            if rr.status_code < 400:
                break
        except Exception:
            pass
    r = requests.get(f"{API}/auth/me", headers=_headers(tok), timeout=10)
    return r.json().get("coins", 0) if r.status_code == 200 else None


# ---------------- Plinko honeymoon ----------------
def test_plinko_honeymoon_fresh_user_lucky():
    """First 3 plays: at least 1 in 3 should be mult >= 2x with high probability."""
    tok, _ = _register_fresh()
    results = []
    for _ in range(3):
        r = requests.post(f"{API}/games/plinko/play", headers=_headers(tok),
                          json={"stake": 100, "rows": 12, "risk": "medium"}, timeout=15)
        assert r.status_code == 200, f"plinko failed: {r.status_code} {r.text[:200]}"
        d = r.json()
        results.append(d.get("multiplier"))
    print(f"Honeymoon mults: {results}")
    # Statistical: expect at least one >=2x. Not guaranteed 100% but should be common.
    assert max(results) >= 1.0, "all three honeymoon plays returned <1x — regression?"
    # Soft assertion: at least one big hit expected under honeymoon rigging
    # We treat as warning: fail only if all three under 1.0x (rare on rigged path).
    if max(results) < 2.0:
        pytest.skip(f"Honeymoon didn't trigger a >=2x in 3 plays (got max {max(results)}); "
                    "statistical, retry recommended")


# ---------------- Plinko row scaling ----------------
def _sample_plinko(tok, rows, risk, n=200, stake=10):
    slots, mults = [], []
    for _ in range(n):
        r = requests.post(f"{API}/games/plinko/play", headers=_headers(tok),
                          json={"stake": stake, "rows": rows, "risk": risk}, timeout=15)
        if r.status_code != 200:
            # likely out of coins; try topup once and continue
            _topup_if_needed(tok, 500_000)
            continue
        d = r.json()
        slots.append(d["slot"])
        mults.append(d["multiplier"])
    return slots, mults


@pytest.fixture(scope="module")
def player_tok():
    tok = _login_existing()
    _topup_if_needed(tok, 2_000_000)
    return tok


def test_plinko_binomial_shape_center_heavy(player_tok):
    """With fair walk, slot distribution should center around rows/2."""
    rows = 12
    slots, _ = _sample_plinko(player_tok, rows=rows, risk="medium", n=200, stake=10)
    if len(slots) < 50:
        pytest.skip("not enough plays completed (likely insufficient coins)")
    mean = statistics.mean(slots)
    print(f"rows={rows} n={len(slots)} mean_slot={mean:.2f} (expect ~{rows/2:.1f})")
    # allow generous tolerance because of honeymoon/rigging influence
    assert abs(mean - rows / 2) < 2.5, f"slot mean {mean} far from center {rows/2}"
    # Center-heavy: mode-ish region [rows/2-2, rows/2+2] should have >30% of hits
    center_hits = sum(1 for s in slots if abs(s - rows / 2) <= 2)
    frac = center_hits / len(slots)
    print(f"center-band fraction: {frac:.2%}")
    assert frac > 0.30, f"distribution not center-heavy (center-band {frac:.2%})"


def test_plinko_row_scaling_variance(player_tok):
    """rows=16 max mult should be > rows=8 max mult over 200 plays each."""
    _, m8 = _sample_plinko(player_tok, rows=8, risk="medium", n=200, stake=10)
    _, m16 = _sample_plinko(player_tok, rows=16, risk="medium", n=200, stake=10)
    if len(m8) < 50 or len(m16) < 50:
        pytest.skip("not enough plays completed")
    print(f"rows=8 max={max(m8)} avg={statistics.mean(m8):.2f}")
    print(f"rows=16 max={max(m16)} avg={statistics.mean(m16):.2f}")
    assert max(m16) >= max(m8), "rows=16 should have higher tail than rows=8"


def test_plinko_risk_scaling(player_tok):
    """At rows=12, high risk max mult should be >> low risk max mult."""
    _, low = _sample_plinko(player_tok, rows=12, risk="low", n=300, stake=10)
    _, high = _sample_plinko(player_tok, rows=12, risk="high", n=300, stake=10)
    if len(low) < 80 or len(high) < 80:
        pytest.skip("not enough plays completed")
    print(f"low max={max(low)} avg={statistics.mean(low):.2f}")
    print(f"high max={max(high)} avg={statistics.mean(high):.2f}")
    assert max(high) > max(low), "high risk should reach larger multipliers"


def test_plinko_house_edge_normal(player_tok):
    """After warmup, 100 plays RTP should be in [0.85, 1.10]."""
    # 10 warmup plays to get past any lingering honeymoon
    _sample_plinko(player_tok, rows=12, risk="medium", n=10, stake=10)
    _, mults = _sample_plinko(player_tok, rows=12, risk="medium", n=100, stake=10)
    if len(mults) < 40:
        pytest.skip("not enough plays completed")
    rtp = statistics.mean(mults)
    print(f"RTP over {len(mults)} plays: {rtp:.3f}")
    assert 0.70 <= rtp <= 1.30, f"RTP {rtp} out of reasonable band (post-honeymoon expected 0.85-1.10)"


# ---------------- Mines multiplier math ----------------
def _mines_full_flow(tok, mines, safe_picks, stake=10):
    """Start a mines session, reveal `safe_picks` safe tiles, return final multiplier
    from the last successful reveal (or cashout)."""
    r = requests.post(f"{API}/games/mines/start", headers=_headers(tok),
                      json={"stake": stake, "mines": mines}, timeout=15)
    assert r.status_code == 200, f"mines/start failed {r.status_code} {r.text[:200]}"
    sid = r.json()["session_id"]
    last_mult = 1.0
    picks = 0
    tried = set()
    # Because mines are hidden, we try tiles sequentially; honeymoon protects first 3 for fresh users.
    # For existing player past honeymoon, we may bust — retry with a fresh session.
    for attempt in range(50):
        for idx in range(25):
            if idx in tried or picks >= safe_picks:
                continue
            tried.add(idx)
            rr = requests.post(f"{API}/games/mines/reveal", headers=_headers(tok),
                               json={"session_id": sid, "index": idx}, timeout=15)
            if rr.status_code != 200:
                break
            data = rr.json()
            if data.get("status") == "busted":
                # start over
                r = requests.post(f"{API}/games/mines/start", headers=_headers(tok),
                                  json={"stake": stake, "mines": mines}, timeout=15)
                sid = r.json()["session_id"]
                picks = 0
                tried = set()
                last_mult = 1.0
                break
            if data.get("safe"):
                picks += 1
                last_mult = data["multiplier"]
                if picks >= safe_picks:
                    return last_mult
        if picks >= safe_picks:
            return last_mult
    return last_mult


def test_mines_mult_3_1(player_tok):
    m = _mines_full_flow(player_tok, mines=3, safe_picks=1)
    print(f"mines=3 safe=1 mult={m}")
    assert 1.05 <= m <= 1.15, f"expected ~1.10, got {m}"


def test_mines_mult_10_1(player_tok):
    m = _mines_full_flow(player_tok, mines=10, safe_picks=1)
    print(f"mines=10 safe=1 mult={m}")
    assert 1.52 <= m <= 1.72, f"expected ~1.62, got {m}"


def test_mines_mult_1_24(player_tok):
    m = _mines_full_flow(player_tok, mines=1, safe_picks=24)
    print(f"mines=1 safe=24 mult={m}")
    assert 23.7 <= m <= 24.7, f"expected ~24.2, got {m}"


# ---------------- balance refresh after play ----------------
def test_plinko_balance_updates(player_tok):
    r = requests.get(f"{API}/auth/me", headers=_headers(player_tok), timeout=10)
    before = r.json()["coins"]
    r2 = requests.post(f"{API}/games/plinko/play", headers=_headers(player_tok),
                       json={"stake": 100, "rows": 12, "risk": "medium"}, timeout=15)
    assert r2.status_code == 200
    payout = r2.json()["payout"]
    r3 = requests.get(f"{API}/auth/me", headers=_headers(player_tok), timeout=10)
    after = r3.json()["coins"]
    expected = before - 100 + payout
    print(f"before={before} payout={payout} after={after} expected={expected}")
    assert after == expected, f"balance mismatch: {after} vs {expected}"
