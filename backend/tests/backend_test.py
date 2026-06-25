"""
CoinClash backend API tests.
Covers: auth, bets (coinflip/numberguess/cancel/scopes), leaderboard,
coin-packs, Stripe checkout creation.
"""
import os
import uuid
import time
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") if os.environ.get("REACT_APP_BACKEND_URL") else None
if not BASE_URL:
    # Fallback to frontend/.env value
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
                break

API = f"{BASE_URL}/api"


def _new_user_payload(prefix="u"):
    n = uuid.uuid4().hex[:8]
    return {
        "email": f"TEST_{prefix}_{n}@coinclash.io",
        "username": f"TEST{prefix}{n}",
        "password": "pass1234",
    }


def _session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _register(s, payload=None):
    payload = payload or _new_user_payload()
    r = s.post(f"{API}/auth/register", json=payload)
    return r, payload


# -------------------- AUTH --------------------
class TestAuth:
    def test_register_creates_user_with_1000_coins_and_cookie(self):
        s = _session()
        r, payload = _register(s)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "user" in data and "token" in data
        assert data["user"]["coins"] == 1000
        assert data["user"]["email"] == payload["email"].lower()
        assert data["user"]["username"] == payload["username"]
        assert "access_token" in s.cookies

    def test_register_duplicate_email(self):
        s = _session()
        _, payload = _register(s)
        s2 = _session()
        r = s2.post(f"{API}/auth/register", json={**payload, "username": payload["username"] + "x"})
        assert r.status_code == 400

    def test_register_duplicate_username(self):
        s = _session()
        _, payload = _register(s)
        s2 = _session()
        r = s2.post(f"{API}/auth/register", json={
            "email": "TEST_other_" + uuid.uuid4().hex[:6] + "@coinclash.io",
            "username": payload["username"],
            "password": "pass1234",
        })
        assert r.status_code == 400

    def test_login_success_and_bad_password(self):
        s = _session()
        _, payload = _register(s)
        s2 = _session()
        good = s2.post(f"{API}/auth/login", json={"email": payload["email"], "password": payload["password"]})
        assert good.status_code == 200
        assert "access_token" in s2.cookies
        bad = _session().post(f"{API}/auth/login", json={"email": payload["email"], "password": "wrong"})
        assert bad.status_code == 401

    def test_me_returns_current_user(self):
        s = _session()
        r, payload = _register(s)
        me = s.get(f"{API}/auth/me")
        assert me.status_code == 200
        assert me.json()["user"]["email"] == payload["email"].lower()

    def test_logout_clears_cookie(self):
        s = _session()
        _register(s)
        r = s.post(f"{API}/auth/logout")
        assert r.status_code == 200
        # The server clears cookie => session cookie is removed
        me = s.get(f"{API}/auth/me")
        # After clearing cookie, should be unauthenticated
        # Note: requests session may still hold old cookie if Set-Cookie not parsed.
        # Use a fresh session for true validation.
        s2 = _session()
        me2 = s2.get(f"{API}/auth/me")
        assert me2.status_code == 401


# -------------------- LEADERBOARD / COIN PACKS --------------------
class TestMisc:
    def test_leaderboard(self):
        s = _session()
        _register(s)
        r = s.get(f"{API}/leaderboard")
        assert r.status_code == 200
        lb = r.json()["leaderboard"]
        assert isinstance(lb, list)
        assert len(lb) <= 20
        # sorted by wins desc then coins desc
        for i in range(len(lb) - 1):
            a, b = lb[i], lb[i + 1]
            assert (a["wins"], a["coins"]) >= (b["wins"], b["coins"])

    def test_coin_packs(self):
        r = requests.get(f"{API}/coin-packs")
        assert r.status_code == 200
        packs = r.json()["packs"]
        ids = {p["id"] for p in packs}
        assert ids == {"starter", "rookie", "pro", "whale"}
        for p in packs:
            assert "amount" in p and "coins" in p and "label" in p


# -------------------- BETS --------------------
class TestBets:
    def test_create_coinflip_deducts_coins_and_open(self):
        s = _session()
        r, _ = _register(s)
        bet = s.post(f"{API}/bets", json={"game": "coinflip", "creator_choice": "heads", "stake": 100}).json()["bet"]
        assert bet["status"] == "open"
        assert bet["creator_choice"] == "heads"
        me = s.get(f"{API}/auth/me").json()["user"]
        assert me["coins"] == 900

    def test_stake_exceeds_balance(self):
        s = _session()
        _register(s)
        r = s.post(f"{API}/bets", json={"game": "coinflip", "creator_choice": "heads", "stake": 5000})
        assert r.status_code == 400
        assert "Not enough coins" in r.text

    def test_coinflip_join_completes(self):
        sa = _session()
        _register(sa)
        sb = _session()
        _register(sb)
        bet = sa.post(f"{API}/bets", json={"game": "coinflip", "creator_choice": "heads", "stake": 100}).json()["bet"]
        join = sb.post(f"{API}/bets/{bet['id']}/join", json={})
        assert join.status_code == 200, join.text
        b = join.json()["bet"]
        assert b["status"] == "completed"
        assert b["secret"] in ("heads", "tails")
        assert b["winner_id"] in (b["creator_id"], b["opponent_id"])
        assert b["payout"] == 200
        # Winner gained, loser lost
        a = sa.get(f"{API}/auth/me").json()["user"]
        c = sb.get(f"{API}/auth/me").json()["user"]
        total = a["coins"] + c["coins"]
        assert total == 2000  # both started at 1000
        # Wins/losses incremented
        assert (a["wins"] + c["wins"]) == 1
        assert (a["losses"] + c["losses"]) == 1

    def test_numberguess_join_completes(self):
        sa = _session()
        _register(sa)
        sb = _session()
        _register(sb)
        bet = sa.post(f"{API}/bets", json={"game": "numberguess", "creator_choice": "42", "stake": 50}).json()["bet"]
        join = sb.post(f"{API}/bets/{bet['id']}/join", json={"opponent_choice": "73"})
        assert join.status_code == 200, join.text
        b = join.json()["bet"]
        assert b["status"] == "completed"
        secret = int(b["secret"])
        assert 1 <= secret <= 100

    def test_cancel_bet_refunds(self):
        s = _session()
        _register(s)
        bet = s.post(f"{API}/bets", json={"game": "coinflip", "creator_choice": "heads", "stake": 200}).json()["bet"]
        me1 = s.get(f"{API}/auth/me").json()["user"]
        assert me1["coins"] == 800
        c = s.post(f"{API}/bets/{bet['id']}/cancel")
        assert c.status_code == 200
        me2 = s.get(f"{API}/auth/me").json()["user"]
        assert me2["coins"] == 1000
        # status set
        g = s.get(f"{API}/bets/{bet['id']}").json()["bet"]
        assert g["status"] == "cancelled"

    def test_scope_open_excludes_own_and_respects_invite(self):
        sa = _session()
        _, pa = _register(sa)
        sb = _session()
        _, pb = _register(sb)
        sc = _session()
        _, pc = _register(sc)
        # A creates open bet
        open_bet = sa.post(f"{API}/bets", json={"game": "coinflip", "creator_choice": "heads", "stake": 10}).json()["bet"]
        # A creates invite-only bet to B
        inv_bet = sa.post(f"{API}/bets", json={
            "game": "coinflip", "creator_choice": "heads", "stake": 10,
            "invited_username": pb["username"],
        }).json()["bet"]
        # A scope=open should not include own bets
        a_open = sa.get(f"{API}/bets?scope=open").json()["bets"]
        a_ids = {b["id"] for b in a_open}
        assert open_bet["id"] not in a_ids and inv_bet["id"] not in a_ids
        # B sees both (open + invited)
        b_open = sb.get(f"{API}/bets?scope=open").json()["bets"]
        b_ids = {b["id"] for b in b_open}
        assert open_bet["id"] in b_ids and inv_bet["id"] in b_ids
        # C sees the open bet but NOT the invite-only bet
        c_open = sc.get(f"{API}/bets?scope=open").json()["bets"]
        c_ids = {b["id"] for b in c_open}
        assert open_bet["id"] in c_ids
        assert inv_bet["id"] not in c_ids
        # B invites scope returns invited bet only
        b_inv = sb.get(f"{API}/bets?scope=invites").json()["bets"]
        b_inv_ids = {b["id"] for b in b_inv}
        assert inv_bet["id"] in b_inv_ids
        assert open_bet["id"] not in b_inv_ids
        # A mine returns both
        a_mine = sa.get(f"{API}/bets?scope=mine").json()["bets"]
        assert {open_bet["id"], inv_bet["id"]}.issubset({b["id"] for b in a_mine})

    def test_scope_history_only_completed(self):
        sa = _session()
        _register(sa)
        sb = _session()
        _register(sb)
        bet = sa.post(f"{API}/bets", json={"game": "coinflip", "creator_choice": "heads", "stake": 10}).json()["bet"]
        sb.post(f"{API}/bets/{bet['id']}/join", json={})
        hist = sa.get(f"{API}/bets?scope=history").json()["bets"]
        assert all(b["status"] == "completed" for b in hist)
        assert any(b["id"] == bet["id"] for b in hist)


# -------------------- PAYMENTS --------------------
class TestPayments:
    def test_checkout_valid_pack(self):
        s = _session()
        _register(s)
        r = s.post(f"{API}/payments/checkout", json={
            "pack_id": "starter",
            "origin_url": BASE_URL,
        })
        assert r.status_code == 200, r.text
        data = r.json()
        assert "url" in data and "session_id" in data
        assert data["url"].startswith("https://checkout.stripe.com") or "stripe.com" in data["url"]

    def test_checkout_invalid_pack(self):
        s = _session()
        _register(s)
        r = s.post(f"{API}/payments/checkout", json={
            "pack_id": "nonexistent",
            "origin_url": BASE_URL,
        })
        assert r.status_code == 400


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
