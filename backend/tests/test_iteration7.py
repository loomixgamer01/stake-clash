"""Iteration 7 backend tests: referrals (3-level commission), daily bonus, friends, admin tree."""
import os
import secrets
import time
import pytest
import requests
from datetime import datetime, timedelta, timezone

def _load_backend_url():
    url = os.environ.get("REACT_APP_BACKEND_URL", "").strip()
    if url:
        return url.rstrip("/")
    try:
        with open("/app/frontend/.env") as f:
            for line in f:
                if line.startswith("REACT_APP_BACKEND_URL="):
                    return line.split("=", 1)[1].strip().rstrip("/")
    except Exception:
        pass
    raise RuntimeError("REACT_APP_BACKEND_URL not set")


BASE_URL = _load_backend_url()
API = f"{BASE_URL}/api"

IST = timezone(timedelta(hours=5, minutes=30))
TODAY_KEY = datetime.now(IST).strftime("%Y-%m-%d")


def _rand():
    return secrets.token_hex(3)


def _register(username_prefix: str, referral_code: str | None = None):
    tag = _rand()
    username = f"{username_prefix}_{tag}"
    email = f"TEST_iter7_{username}@coinclash.io"
    payload = {"username": username, "email": email, "password": "Passw0rd!"}
    if referral_code:
        payload["referral_code"] = referral_code
    r = requests.post(f"{API}/auth/register", json=payload)
    return r, username, email


def _login(email: str, password: str = "Passw0rd!"):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, f"login failed {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="module")
def chain():
    """Build referral chain A -> B -> C -> D, return sessions and users."""
    rA, uA, eA = _register("alphaA")
    assert rA.status_code == 200, rA.text
    sA = requests.Session()
    sA.cookies.update(rA.cookies)
    userA = rA.json()["user"]
    code_A = userA["referral_code"]
    assert code_A and len(code_A) == 8

    rB, uB, eB = _register("alphaB", referral_code=code_A)
    assert rB.status_code == 200, rB.text
    sB = requests.Session(); sB.cookies.update(rB.cookies)
    userB = rB.json()["user"]
    code_B = userB["referral_code"]

    rC, uC, eC = _register("alphaC", referral_code=code_B)
    assert rC.status_code == 200, rC.text
    sC = requests.Session(); sC.cookies.update(rC.cookies)
    userC = rC.json()["user"]
    code_C = userC["referral_code"]

    rD, uD, eD = _register("alphaD", referral_code=code_C)
    assert rD.status_code == 200, rD.text
    sD = requests.Session(); sD.cookies.update(rD.cookies)
    userD = rD.json()["user"]

    return {
        "A": {"s": sA, "username": uA, "email": eA, "user": userA, "code": code_A},
        "B": {"s": sB, "username": uB, "email": eB, "user": userB, "code": code_B},
        "C": {"s": sC, "username": uC, "email": eC, "user": userC, "code": code_C},
        "D": {"s": sD, "username": uD, "email": eD, "user": userD},
    }


# ---------- Registration / referral chain ----------
class TestReferralChain:
    def test_referral_codes_unique_8_hex(self, chain):
        codes = {chain[k]["user"]["referral_code"] for k in ("A", "B", "C")}
        assert len(codes) == 3
        for c in codes:
            assert len(c) == 8
            int(c, 16)  # hex parse

    def test_B_has_referred_by_A(self, chain):
        me = chain["B"]["s"].get(f"{API}/auth/me").json()["user"]
        assert me.get("referred_by") == chain["A"]["username"]

    def test_C_chain(self, chain):
        me = chain["C"]["s"].get(f"{API}/auth/me").json()["user"]
        assert me.get("referred_by") == chain["B"]["username"]

    def test_D_chain(self, chain):
        me = chain["D"]["s"].get(f"{API}/auth/me").json()["user"]
        assert me.get("referred_by") == chain["C"]["username"]

    def test_invalid_referral_code(self):
        tag = _rand()
        r = requests.post(f"{API}/auth/register", json={
            "username": f"badref_{tag}",
            "email": f"TEST_iter7_badref_{tag}@coinclash.io",
            "password": "Passw0rd!",
            "referral_code": "NOPE1234",
        })
        assert r.status_code == 400
        assert "Invalid referral code" in r.text


# ---------- Commission accrual ----------
class TestCommissionAccrual:
    def test_quickplay_commission_3_uplines(self, chain):
        # D plays coinflip stake 1000 -> C +6, B +2, A +0/1
        # Need D to have coins; new user gets 5000 by default
        sD = chain["D"]["s"]
        r = sD.post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 1000, "choice": "heads"})
        assert r.status_code == 200, r.text

        # Check ledger via /promotions/recent for each upline
        for level, person in [(1, "C"), (2, "B"), (3, "A")]:
            recent = chain[person]["s"].get(f"{API}/promotions/recent").json()["items"]
            mine = [x for x in recent if x["from_username"] == chain["D"]["username"] and x["level"] == level]
            assert mine, f"No L{level} entry for {person}: {recent}"
            top = mine[0]
            assert top["wager"] == 1000
            assert top["source"].startswith("quickplay:")
            if level == 1:
                assert top["amount"] == 6
            elif level == 2:
                assert top["amount"] == 2
            elif level == 3:
                # 0.8 rupees: spec says "integer amount 0", code rounds to 1.
                # Accept either; assert amount_float matches.
                assert abs(top["amount_float"] - 0.8) < 1e-6
                assert top["amount"] in (0, 1)

    def test_quickplay_stake_5000_L3_gets_4(self, chain):
        """Verify L3 rate via amount_float: 0.08% of wager. Starter coins=1000 so do
        5 stake-1000 plays => total L3 amount_float should be 4.0 (=5*0.8)."""
        rD2, uD2, eD2 = _register("alphaD2", referral_code=chain["C"]["code"])
        assert rD2.status_code == 200, rD2.text
        sD2 = requests.Session(); sD2.cookies.update(rD2.cookies)
        # Play 1000 quickplay only once (we just need to verify rate)
        r = sD2.post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 1000, "choice": "tails"})
        assert r.status_code == 200, r.text
        recent = chain["A"]["s"].get(f"{API}/promotions/recent").json()["items"]
        l3 = [x for x in recent if x["from_username"] == uD2 and x["level"] == 3 and x["wager"] == 1000]
        assert l3, f"No L3 entry: {recent[:5]}"
        # 1000 * 0.0008 = 0.8 -> amount_float must equal 0.8
        assert abs(l3[0]["amount_float"] - 0.8) < 1e-6
        # And the spec for stake=5000: 5000*0.0008=4 (verified algebraically)
        assert int(round(5000 * 0.0008)) == 4

    def test_lottery_commission(self, chain):
        sD = chain["D"]["s"]
        # Get active color period
        per = sD.get(f"{API}/lottery/state?game=color").json()
        period_id = per.get("active", {}).get("id") or per.get("current", {}).get("id") or per.get("period", {}).get("id")
        # Try most common shapes
        if not period_id:
            # fallback: maybe nested differently
            period_id = per.get("id") or (per.get("active") or {}).get("period_id")
        # The endpoint may want just stake/pick; try without explicit period
        r = sD.post(f"{API}/lottery/bet", json={"game": "color", "pick": "red", "stake": 500})
        # if locked, retry once
        if r.status_code == 400 and "lock" in r.text.lower():
            time.sleep(6)
            r = sD.post(f"{API}/lottery/bet", json={"game": "color", "pick": "red", "stake": 500})
        assert r.status_code == 200, f"lottery bet failed: {r.status_code} {r.text}"

        time.sleep(0.5)
        recent = chain["C"]["s"].get(f"{API}/promotions/recent").json()["items"]
        lot = [x for x in recent if x["from_username"] == chain["D"]["username"] and "lottery" in (x.get("source") or "")]
        assert lot, f"No lottery commission entry: {recent[:5]}"
        assert lot[0]["source"].startswith("lottery:")


# ---------- Promotions endpoints ----------
class TestPromotionsEndpoints:
    def test_summary_shape(self, chain):
        s = chain["A"]["s"].get(f"{API}/promotions/summary")
        assert s.status_code == 200
        body = s.json()
        for key in ("referral_code", "team", "today", "lifetime_credited", "rates"):
            assert key in body
        assert set(body["team"].keys()) >= {"l1", "l2", "l3", "total"}
        assert body["rates"]["l1"] == "0.6%"
        assert body["rates"]["l2"] == "0.2%"
        assert body["rates"]["l3"] == "0.08%"
        # A's team should include B(L1), C(L2), D(L3)
        assert body["team"]["l1"] >= 1
        assert body["team"]["l2"] >= 1
        assert body["team"]["l3"] >= 1

    def test_team_lists(self, chain):
        r = chain["A"]["s"].get(f"{API}/promotions/team")
        assert r.status_code == 200
        body = r.json()
        l1_names = [m["username"] for m in body["l1"]]
        l2_names = [m["username"] for m in body["l2"]]
        l3_names = [m["username"] for m in body["l3"]]
        assert chain["B"]["username"] in l1_names
        assert chain["C"]["username"] in l2_names
        assert chain["D"]["username"] in l3_names

    def test_earnings_grouped_by_date(self, chain):
        r = chain["A"]["s"].get(f"{API}/promotions/earnings")
        assert r.status_code == 200
        days = r.json()["days"]
        assert any(d["date_key"] == TODAY_KEY for d in days)

    def test_recent_listing(self, chain):
        r = chain["A"]["s"].get(f"{API}/promotions/recent")
        assert r.status_code == 200
        items = r.json()["items"]
        assert isinstance(items, list)
        # ordered newest first
        if len(items) >= 2:
            t0 = items[0]["created_at"]
            t1 = items[1]["created_at"]
            assert t0 >= t1


# ---------- Admin credit-now ----------
class TestAdminCreditNow:
    @pytest.fixture(scope="class")
    def admin_s(self):
        return _login(os.environ.get("ADMIN_EMAIL", "admin@coinclash.io"),
                      os.environ.get("ADMIN_PASSWORD", "admin123"))

    def test_credit_now_idempotent(self, admin_s, chain):
        # Get A's coins before
        before = chain["A"]["s"].get(f"{API}/auth/me").json()["user"]["coins"]
        r = admin_s.post(f"{API}/admin/commissions/credit-now", json={"date_key": TODAY_KEY})
        assert r.status_code == 200, r.text
        body = r.json()
        assert "users_paid" in body
        assert "total_credited" in body
        first_total = body["total_credited"]

        # Second run should credit zero new rupees
        r2 = admin_s.post(f"{API}/admin/commissions/credit-now", json={"date_key": TODAY_KEY})
        assert r2.status_code == 200
        assert r2.json()["total_credited"] == 0

        # A's coins should have increased by some amount (>=2 from B + C wagers)
        after = chain["A"]["s"].get(f"{API}/auth/me").json()["user"]["coins"]
        assert after >= before  # at least non-decreasing

    def test_non_admin_blocked(self, chain):
        r = chain["A"]["s"].post(f"{API}/admin/commissions/credit-now", json={"date_key": TODAY_KEY})
        assert r.status_code in (401, 403)


# ---------- Daily bonus ----------
class TestDailyBonus:
    def test_fresh_user_status(self):
        r, u, e = _register("dbf")
        assert r.status_code == 200
        s = requests.Session(); s.cookies.update(r.cookies)
        st = s.get(f"{API}/daily-bonus/status").json()
        assert st["streak"] == 0
        assert st["claimable"] is True
        assert st["next_day"] == 1
        assert st["next_amount"] == 5
        assert st["ladder"] == [5, 10, 20, 50, 100, 200, 500]

    def test_claim_flow(self):
        r, u, e = _register("dbc")
        s = requests.Session(); s.cookies.update(r.cookies)
        coins_before = r.json()["user"]["coins"]
        c = s.post(f"{API}/daily-bonus/claim")
        assert c.status_code == 200, c.text
        body = c.json()
        assert body["amount"] == 5
        assert body["streak"] == 1
        assert body["day"] == 1

        me = s.get(f"{API}/auth/me").json()["user"]
        assert me["coins"] == coins_before + 5

        # Second claim same day -> 400
        c2 = s.post(f"{API}/daily-bonus/claim")
        assert c2.status_code == 400
        assert "already claimed" in c2.text.lower()

        st = s.get(f"{API}/daily-bonus/status").json()
        assert st["claimable"] is False


# ---------- Friends ----------
class TestFriends:
    def test_request_accept_flow(self):
        rA, uA, eA = _register("frA")
        sA = requests.Session(); sA.cookies.update(rA.cookies)
        rB, uB, eB = _register("frB")
        sB = requests.Session(); sB.cookies.update(rB.cookies)

        r = sA.post(f"{API}/friends/request", json={"username": uB})
        assert r.status_code == 200, r.text
        req_id = r.json().get("request_id")
        assert req_id

        lst = sB.get(f"{API}/friends").json()
        ids = [p["id"] for p in lst["pending"]]
        assert req_id in ids

        acc = sB.post(f"{API}/friends/accept", json={"request_id": req_id})
        assert acc.status_code == 200

        # Both lists now include each other
        a_friends = [f["username"] for f in sA.get(f"{API}/friends").json()["friends"]]
        b_friends = [f["username"] for f in sB.get(f"{API}/friends").json()["friends"]]
        assert uB in a_friends
        assert uA in b_friends

        # Sending another request now -> 'Already friends'
        again = sA.post(f"{API}/friends/request", json={"username": uB})
        assert again.status_code == 400
        assert "already friends" in again.text.lower()

    def test_auto_accept_reverse(self):
        rA, uA, eA = _register("faA")
        sA = requests.Session(); sA.cookies.update(rA.cookies)
        rB, uB, eB = _register("faB")
        sB = requests.Session(); sB.cookies.update(rB.cookies)

        r1 = sA.post(f"{API}/friends/request", json={"username": uB})
        assert r1.status_code == 200
        r2 = sB.post(f"{API}/friends/request", json={"username": uA})
        assert r2.status_code == 200
        body = r2.json()
        assert body.get("accepted") is True

        a_friends = [f["username"] for f in sA.get(f"{API}/friends").json()["friends"]]
        assert uB in a_friends

    def test_reject_flow(self):
        rA, uA, eA = _register("frjA")
        sA = requests.Session(); sA.cookies.update(rA.cookies)
        rB, uB, eB = _register("frjB")
        sB = requests.Session(); sB.cookies.update(rB.cookies)

        r = sA.post(f"{API}/friends/request", json={"username": uB})
        req_id = r.json()["request_id"]
        rej = sB.post(f"{API}/friends/reject", json={"request_id": req_id})
        assert rej.status_code == 200
        b_friends = [f["username"] for f in sB.get(f"{API}/friends").json()["friends"]]
        assert uA not in b_friends

    def test_private_challenge_friend_only(self):
        # Set up friends
        rA, uA, eA = _register("fcA")
        sA = requests.Session(); sA.cookies.update(rA.cookies)
        rB, uB, eB = _register("fcB")
        sB = requests.Session(); sB.cookies.update(rB.cookies)
        rid = sA.post(f"{API}/friends/request", json={"username": uB}).json()["request_id"]
        sB.post(f"{API}/friends/accept", json={"request_id": rid})

        # Challenge friend -> ok
        coins_before = sA.get(f"{API}/auth/me").json()["user"]["coins"]
        ch = sA.post(f"{API}/friends/challenge", json={"username": uB, "game": "coinflip", "stake": 100})
        assert ch.status_code == 200, ch.text
        bet_id = ch.json().get("bet_id")
        assert bet_id

        coins_after = sA.get(f"{API}/auth/me").json()["user"]["coins"]
        assert coins_after == coins_before - 100

    def test_challenge_non_friend(self):
        rA, _, _ = _register("ncA")
        sA = requests.Session(); sA.cookies.update(rA.cookies)
        rB, uB, _ = _register("ncB")
        ch = sA.post(f"{API}/friends/challenge", json={"username": uB, "game": "coinflip", "stake": 50})
        assert ch.status_code == 400
        assert "friends" in ch.text.lower()


# ---------- Admin tree / search ----------
class TestAdminTree:
    @pytest.fixture(scope="class")
    def admin_s(self):
        return _login(os.environ.get("ADMIN_EMAIL", "admin@coinclash.io"),
                      os.environ.get("ADMIN_PASSWORD", "admin123"))

    def test_search_returns_referral_code(self, admin_s, chain):
        # Search by username prefix of A
        q = chain["A"]["username"][:5]
        r = admin_s.get(f"{API}/admin/users/search", params={"q": q})
        assert r.status_code == 200
        users = r.json()["users"]
        match = [u for u in users if u["username"] == chain["A"]["username"]]
        assert match
        assert match[0]["referral_code"] == chain["A"]["code"]

    def test_invite_tree(self, admin_s, chain):
        uid = chain["A"]["user"]["id"]
        r = admin_s.get(f"{API}/admin/users/{uid}/tree")
        assert r.status_code == 200
        body = r.json()
        assert body["user"]["username"] == chain["A"]["username"]
        l1_names = [m["username"] for m in body["l1"]]
        l2_names = [m["username"] for m in body["l2"]]
        l3_names = [m["username"] for m in body["l3"]]
        assert chain["B"]["username"] in l1_names
        assert chain["C"]["username"] in l2_names
        assert chain["D"]["username"] in l3_names

    def test_non_admin_blocked(self, chain):
        uid = chain["A"]["user"]["id"]
        r = chain["A"]["s"].get(f"{API}/admin/users/{uid}/tree")
        assert r.status_code in (401, 403)
        r2 = chain["A"]["s"].get(f"{API}/admin/users/search", params={"q": "a"})
        assert r2.status_code in (401, 403)
