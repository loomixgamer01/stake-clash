"""Tests for new games: Aviator, Mines, Plinko (iteration 15)."""
import os
import uuid
import pytest
import requests

def _load_env_url():
    v = os.environ.get("REACT_APP_BACKEND_URL")
    if v:
        return v.rstrip("/")
    try:
        with open("/app/frontend/.env") as f:
            for line in f:
                if line.startswith("REACT_APP_BACKEND_URL="):
                    return line.split("=", 1)[1].strip().rstrip("/")
    except Exception:
        pass
    raise RuntimeError("REACT_APP_BACKEND_URL not set")

BASE_URL = _load_env_url()
API = f"{BASE_URL}/api"


def _register_fresh():
    tag = uuid.uuid4().hex[:10]
    email = f"TEST_{tag}@ex.com"
    username = f"tst{tag}"
    s = requests.Session()
    r = s.post(f"{API}/auth/register", json={
        "email": email, "username": username, "password": "Passw0rd!"
    })
    assert r.status_code in (200, 201), f"register failed {r.status_code} {r.text}"
    return s, email, username


def _me(s):
    r = s.get(f"{API}/auth/me")
    assert r.status_code == 200, r.text
    body = r.json()
    return body.get("user", body)


def _wagered(s):
    r = s.get(f"{API}/vip/status")
    if r.status_code != 200:
        return 0
    return r.json().get("total_wagered", 0)


# ---------------- Aviator ----------------
class TestAviator:
    def test_play_valid_and_wager(self):
        s, _, _ = _register_fresh()
        before = _me(s)
        r = s.post(f"{API}/games/aviator/play", json={"stake": 10, "auto_cashout": 2.0})
        assert r.status_code == 200, r.text
        d = r.json()
        for k in ["crash", "won", "payout", "auto_cashout", "stake"]:
            assert k in d
        assert d["stake"] == 10 and d["auto_cashout"] == 2.0
        after = _me(s)
        expected_delta = d["payout"] - 10
        assert after["coins"] == before["coins"] + expected_delta
        assert _wagered(s) >= 10

    def test_honeymoon_three_wins(self):
        s, _, _ = _register_fresh()
        target = 5.0
        for i in range(3):
            r = s.post(f"{API}/games/aviator/play", json={"stake": 10, "auto_cashout": target})
            assert r.status_code == 200, r.text
            d = r.json()
            assert d["crash"] >= target, f"honeymoon play {i}: crash={d['crash']} < {target}"
            assert d["won"] is True

    def test_insufficient_coins(self):
        s, _, _ = _register_fresh()
        r = s.post(f"{API}/games/aviator/play", json={"stake": 100000, "auto_cashout": 2.0})
        assert r.status_code == 400

    def test_validation_auto_cashout_too_low(self):
        s, _, _ = _register_fresh()
        r = s.post(f"{API}/games/aviator/play", json={"stake": 10, "auto_cashout": 1.0})
        assert r.status_code == 422

    def test_validation_auto_cashout_too_high(self):
        s, _, _ = _register_fresh()
        r = s.post(f"{API}/games/aviator/play", json={"stake": 10, "auto_cashout": 101.0})
        assert r.status_code == 422


# ---------------- Mines ----------------
class TestMines:
    def test_start_debits_and_returns_session(self):
        s, _, _ = _register_fresh()
        before = _me(s)
        r = s.post(f"{API}/games/mines/start", json={"stake": 20, "mines": 3})
        assert r.status_code == 200, r.text
        d = r.json()
        assert "session_id" in d and d["mines"] == 3 and d["board_size"] == 25
        after = _me(s)
        assert after["coins"] == before["coins"] - 20

    def test_honeymoon_reveal_shift(self):
        # In first 3 games, every reveal in first 3 clicks should be safe
        s, _, _ = _register_fresh()
        r = s.post(f"{API}/games/mines/start", json={"stake": 10, "mines": 20})
        sid = r.json()["session_id"]
        # Reveal 3 tiles — all should be safe due to honeymoon shifting
        safe_count = 0
        for idx in [0, 1, 2]:
            rr = s.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": idx})
            assert rr.status_code == 200, rr.text
            if rr.json().get("safe"):
                safe_count += 1
            else:
                break
        assert safe_count == 3, f"honeymoon shift failed; only {safe_count}/3 safe"

    def test_reveal_same_index_twice(self):
        s, _, _ = _register_fresh()
        r = s.post(f"{API}/games/mines/start", json={"stake": 10, "mines": 3})
        sid = r.json()["session_id"]
        s.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": 5})
        rr = s.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": 5})
        assert rr.status_code == 400

    def test_cashout_zero_reveals(self):
        s, _, _ = _register_fresh()
        r = s.post(f"{API}/games/mines/start", json={"stake": 10, "mines": 3})
        sid = r.json()["session_id"]
        rr = s.post(f"{API}/games/mines/cashout/{sid}")
        assert rr.status_code == 400

    def test_cashout_after_safe_reveal(self):
        s, _, _ = _register_fresh()
        before = _me(s)
        r = s.post(f"{API}/games/mines/start", json={"stake": 100, "mines": 3})
        sid = r.json()["session_id"]
        rr = s.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": 0})
        assert rr.json()["safe"] is True
        co = s.post(f"{API}/games/mines/cashout/{sid}")
        assert co.status_code == 200, co.text
        d = co.json()
        assert d["status"] == "cashed_out"
        assert d["payout"] >= 100  # 1 safe pick at 3 mines → mult > 1
        after = _me(s)
        # Net: -100 (start) + payout = payout - 100 delta from before
        assert after["coins"] == before["coins"] - 100 + d["payout"]

    def test_cross_user_access_denied(self):
        s1, _, _ = _register_fresh()
        s2, _, _ = _register_fresh()
        r = s1.post(f"{API}/games/mines/start", json={"stake": 10, "mines": 3})
        sid = r.json()["session_id"]
        r2 = s2.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": 0})
        assert r2.status_code == 404
        r3 = s2.post(f"{API}/games/mines/cashout/{sid}")
        assert r3.status_code == 404

    def test_reveal_on_busted_or_cashed(self):
        s, _, _ = _register_fresh()
        # Use 5 honeymoon-safe reveals then cash out then attempt reveal
        r = s.post(f"{API}/games/mines/start", json={"stake": 10, "mines": 3})
        sid = r.json()["session_id"]
        s.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": 0})
        s.post(f"{API}/games/mines/cashout/{sid}")
        rr = s.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": 1})
        assert rr.status_code == 400


# ---------------- Plinko ----------------
class TestPlinko:
    def test_play_valid(self):
        s, _, _ = _register_fresh()
        before = _me(s)
        r = s.post(f"{API}/games/plinko/play", json={"stake": 20, "rows": 8, "risk": "medium"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert isinstance(d["path"], list) and len(d["path"]) == 8
        assert 0 <= d["slot"] <= 8
        table = d["table"]
        assert d["multiplier"] == table[d["slot"]]
        assert d["payout"] == int(round(20 * d["multiplier"]))
        after = _me(s)
        assert after["coins"] == before["coins"] + (d["payout"] - 20)
        assert _wagered(s) >= 20

    def test_invalid_rows(self):
        s, _, _ = _register_fresh()
        r = s.post(f"{API}/games/plinko/play", json={"stake": 10, "rows": 10, "risk": "medium"})
        assert r.status_code == 422

    def test_invalid_risk(self):
        s, _, _ = _register_fresh()
        r = s.post(f"{API}/games/plinko/play", json={"stake": 10, "rows": 8, "risk": "insane"})
        assert r.status_code == 422

    def test_table_endpoint(self):
        r = requests.get(f"{API}/games/plinko/table", params={"rows": 8, "risk": "high"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["rows"] == 8 and d["risk"] == "high"
        assert len(d["table"]) == 9
        assert d["table"] == [29, 4, 1.5, 0.3, 0.2, 0.3, 1.5, 4, 29]
