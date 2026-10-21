# Iteration 25: flat turnover commission (0.7/0.5/0.3), per-member overrides, demo accounts, regressions
import os
import copy
import time
import uuid
import secrets
import pytest
import requests
import pymongo
from bson import ObjectId

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    for line in open("/app/frontend/.env"):
        if line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip()
BASE_URL = BASE_URL.rstrip("/")
API = f"{BASE_URL}/api"


def _env(key):
    for line in open("/app/backend/.env"):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


mdb = pymongo.MongoClient(_env("MONGO_URL"))[_env("DB_NAME")]

DEFAULT_CFG = {
    "commission_pct": {"1": 0.7, "2": 0.5, "3": 0.3},
    "milestones": [{"friends": 1, "reward": 30}, {"friends": 3, "reward": 100}, {"friends": 10, "reward": 400},
                   {"friends": 30, "reward": 1300}, {"friends": 100, "reward": 4800}],
    "valid_min_deposit": 300, "valid_min_edge": 250, "withdraw_min_deposit": 300,
}
CREATED, PAYMENTS = [], []


def _login(email, pw):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    s.headers["Authorization"] = f"Bearer {r.json()['token']}"
    return s


def _register(ref_code=None):
    tag = uuid.uuid4().hex[:8]
    s = requests.Session()
    body = {"email": f"test_{tag}@example.com", "username": f"TEST_{tag}", "password": "Passw0rd!x"}
    if ref_code:
        body["referral_code"] = ref_code
    r = s.post(f"{API}/auth/register", json=body)
    assert r.status_code == 200, r.text
    d = r.json()
    s.headers["Authorization"] = f"Bearer {d['token']}"
    CREATED.append(d["user"]["id"])
    return s, d["user"]["id"], d["user"]["referral_code"]


def _u(uid):
    return mdb.users.find_one({"_id": ObjectId(uid)})


def _topup(uid, n):
    mdb.users.update_one({"_id": ObjectId(uid)}, {"$inc": {"coins": n}})


def _lottery(s, game, pick, stake):
    r = None
    for _ in range(12):
        r = s.post(f"{API}/lottery/bet", json={"game": game, "pick": pick, "stake": stake})
        if r.status_code == 200 or "locked" not in r.text:
            return r
        time.sleep(3)
    return r


def _deposit_inr(s, amount):
    ch = mdb.payment_channels.find_one({"name": "Manual Recharge", "type": "manual_upi"})
    utr = str(secrets.randbelow(10 ** 12)).zfill(12)
    r = s.post(f"{API}/payments/manual/submit", json={"channel_id": str(ch["_id"]), "amount": amount, "utr": utr})
    assert r.status_code == 200, r.text
    PAYMENTS.append(r.json()["id"])
    return r.json()["id"]


def _latest(from_uid, source, level):
    return mdb.commission_ledger.find_one({"from_user_id": from_uid, "source": source, "level": level},
                                          sort=[("created_at", -1), ("_id", -1)])


@pytest.fixture(scope="module")
def admin():
    return _login("admin@coinclash.io", "admin123")


@pytest.fixture(scope="module", autouse=True)
def cleanup(admin):
    admin.put(f"{API}/admin/referral-program", json=DEFAULT_CFG)
    yield
    admin.put(f"{API}/admin/referral-program", json=DEFAULT_CFG)
    for pid in PAYMENTS:
        mdb.manual_payments.delete_one({"_id": ObjectId(pid)})
    for uid in CREATED:
        mdb.commission_ledger.delete_many({"$or": [{"user_id": uid}, {"from_user_id": uid}]})
        mdb.notifications.delete_many({"recipient_id": uid})
        mdb.withdrawals.delete_many({"user_id": uid})
        mdb.users.delete_one({"_id": ObjectId(uid)})


@pytest.fixture(scope="module")
def chain():
    a, aid, acode = _register()
    b, bid, bcode = _register(acode)
    c, cid, ccode = _register(bcode)
    d, did, _ = _register(ccode)
    _topup(did, 20000)
    return {"a": (a, aid), "b": (b, bid), "c": (c, cid), "d": (d, did)}


# --- Flat commission across games
class TestFlatCommission:
    def _check(self, chain, source, wager, rates=(0.7, 0.5, 0.3)):
        did = chain["d"][1]
        for lv, owner, rate in zip((1, 2, 3), ("c", "b", "a"), rates):
            e = _latest(did, source, lv)
            assert e, f"{source} L{lv} missing"
            assert e["user_id"] == chain[owner][1]
            assert abs(e["rate_pct"] - rate) < 1e-9, e
            assert e["wager"] == wager
            assert abs(e["amount_float"] - wager * rate / 100) < 1e-6, e
            assert e["amount"] == int(e["amount_float"])

    def test_quickplay_1000(self, chain):
        r = chain["d"][0].post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 1000, "choice": "heads"})
        assert r.status_code == 200, r.text
        self._check(chain, "quickplay:coinflip", 1000)
        e = _latest(chain["d"][1], "quickplay:coinflip", 1)
        assert e["amount_float"] == 7.0 and e["amount"] == 7

    def test_lottery_color_and_number(self, chain):
        r = _lottery(chain["d"][0], "color", "green", 100)
        assert r.status_code == 200, r.text
        self._check(chain, "lottery:color", 100)
        r = _lottery(chain["d"][0], "number", "3", 100)
        assert r.status_code == 200, r.text
        self._check(chain, "lottery:number", 100)

    def test_mines(self, chain):
        s = chain["d"][0]
        r = s.post(f"{API}/games/mines/start", json={"stake": 100, "mines": 24})
        assert r.status_code == 200, r.text
        sid = r.json().get("session_id") or r.json().get("id")
        r = s.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": 0})
        assert r.status_code == 200, r.text
        if r.json()["status"] == "active":
            s.post(f"{API}/games/mines/cashout/{sid}")
        self._check(chain, "mines", 100)

    def test_plinko(self, chain):
        r = chain["d"][0].post(f"{API}/games/plinko/play", json={"stake": 100, "rows": 12, "risk": "medium"})
        assert r.status_code == 200, r.text
        self._check(chain, "plinko", 100)

    def test_aviator(self, chain):
        r = chain["d"][0].post(f"{API}/games/aviator/play", json={"stake": 100, "auto_cashout": 2.0})
        assert r.status_code == 200, r.text
        self._check(chain, "aviator", 100)


# --- Per-member custom override
class TestCustomOverride:
    def test_override_then_clear(self, chain, admin):
        cid, did = chain["c"][1], chain["d"][1]
        r = admin.put(f"{API}/admin/users/{cid}", json={"custom_commission_pct": {"1": 3, "2": 1, "3": 0.5}})
        assert r.status_code == 200, r.text
        assert _u(cid)["custom_commission_pct"] == {"1": 3.0, "2": 1.0, "3": 0.5}
        prog = chain["c"][0].get(f"{API}/promotions/program").json()
        assert prog["custom_rate"] is True and prog["commission_pct"]["1"] == 3.0
        rr = chain["c"][0].get(f"{API}/promotions/rebate-ratios").json()
        assert rr["levels"][0]["rate"] == "3%" and rr["custom"] is True
        r = chain["d"][0].post(f"{API}/bets/quickplay", json={"game": "dice", "stake": 1000, "choice": "high"})
        assert r.status_code == 200, r.text
        e1 = _latest(did, "quickplay:dice", 1)
        assert e1["user_id"] == cid and e1["rate_pct"] == 3.0 and e1["amount_float"] == 30.0
        e2 = _latest(did, "quickplay:dice", 2)
        assert e2["rate_pct"] == 0.5  # B has no override -> global
        # all-users row shows override
        rows = admin.get(f"{API}/admin/users/all", params={"q": _u(cid)["username_lower"]}).json()
        row = next(x for x in (rows.get("users") or rows.get("items") or []) if x["id"] == cid)
        assert row["custom_commission_pct"]["1"] == 3.0
        # clear
        r = admin.put(f"{API}/admin/users/{cid}", json={"custom_commission_pct": {}})
        assert r.status_code == 200
        assert "custom_commission_pct" not in _u(cid)
        prog = chain["c"][0].get(f"{API}/promotions/program").json()
        assert prog["custom_rate"] is False and prog["commission_pct"]["1"] == 0.7
        r = chain["d"][0].post(f"{API}/bets/quickplay", json={"game": "dice", "stake": 1000, "choice": "low"})
        assert r.status_code == 200
        assert _latest(did, "quickplay:dice", 1)["amount_float"] == 7.0

    def test_override_clamped(self, chain, admin):
        cid = chain["c"][1]
        r = admin.put(f"{API}/admin/users/{cid}", json={"custom_commission_pct": {"1": 50}})
        assert r.status_code in (200, 400, 422)
        if r.status_code == 200:
            assert _u(cid)["custom_commission_pct"]["1"] <= 10
        admin.put(f"{API}/admin/users/{cid}", json={"custom_commission_pct": {}})


# --- Promotions endpoints text
class TestPromotions:
    def test_rebate_ratios(self, chain):
        d = chain["a"][0].get(f"{API}/promotions/rebate-ratios").json()
        assert [lv["rate"] for lv in d["levels"]] == ["0.7%", "0.5%", "0.3%"]
        assert [e["you_earn"] for e in d["examples"]] == [70, 350, 700]

    def test_program(self, chain):
        d = chain["a"][0].get(f"{API}/promotions/program").json()
        assert d["commission_pct"] == {"1": 0.7, "2": 0.5, "3": 0.3}
        assert len(d["milestones"]) == 5 and d["custom_rate"] is False

    def test_rules(self, chain):
        rules = " ".join(chain["a"][0].get(f"{API}/promotions/invitation-rules").json()["rules"])
        assert "0.7%" in rules and "0.5%" in rules and "0.3%" in rules and "₹300" in rules


# --- Admin referral-program config
class TestAdminConfig:
    def test_get(self, admin):
        d = admin.get(f"{API}/admin/referral-program").json()
        assert d["commission_pct"] == {"1": 0.7, "2": 0.5, "3": 0.3}
        assert d["valid_min_deposit"] == 300 and d["valid_min_edge"] == 250 and d["withdraw_min_deposit"] == 300
        assert len(d["milestones"]) == 5

    def test_reject_level_over_10(self, admin):
        cfg = copy.deepcopy(DEFAULT_CFG)
        cfg["commission_pct"]["1"] = 11
        assert admin.put(f"{API}/admin/referral-program", json=cfg).status_code == 400

    def test_reject_non_increasing(self, admin):
        cfg = copy.deepcopy(DEFAULT_CFG)
        cfg["milestones"][1]["friends"] = 1
        assert admin.put(f"{API}/admin/referral-program", json=cfg).status_code == 400

    def test_missing_reward_422(self, admin):
        cfg = copy.deepcopy(DEFAULT_CFG)
        cfg["milestones"] = [{"friends": 1}]
        assert admin.put(f"{API}/admin/referral-program", json=cfg).status_code == 422

    def test_save_and_restore(self, admin):
        cfg = copy.deepcopy(DEFAULT_CFG)
        cfg["commission_pct"]["1"] = 1.2
        r = admin.put(f"{API}/admin/referral-program", json=cfg)
        assert r.status_code == 200
        assert admin.get(f"{API}/admin/referral-program").json()["commission_pct"]["1"] == 1.2
        assert admin.put(f"{API}/admin/referral-program", json=DEFAULT_CFG).status_code == 200
        assert admin.get(f"{API}/admin/referral-program").json()["commission_pct"]["1"] == 0.7

    def test_non_admin_forbidden(self, chain):
        assert chain["a"][0].get(f"{API}/admin/referral-program").status_code in (401, 403)


# --- Demo accounts
class TestDemo:
    def test_demo_flow(self, admin):
        up_s, up_id, up_code = _register()
        s, uid, _ = _register(up_code)
        stats0 = admin.get(f"{API}/admin/stats").json()["stats"]
        u0 = _u(uid)
        r = admin.put(f"{API}/admin/users/{uid}", json={"is_demo": True, "demo_credit": 100000})
        assert r.status_code == 200, r.text
        u1 = _u(uid)
        assert u1["is_demo"] is True
        assert u1["coins"] - u0["coins"] == 100000
        assert u1.get("withdraw_unlock_required", 0) == u0.get("withdraw_unlock_required", 0)
        # stats exclusion
        stats1 = admin.get(f"{API}/admin/stats").json()["stats"]
        assert stats1["demo_users"] == stats0["demo_users"] + 1
        assert stats1["users"] == stats0["users"] - 1
        assert abs(stats1["coins_in_circulation"] - (stats0["coins_in_circulation"] - u0["coins"])) < 2000
        # all-users listing
        un = u1["username_lower"]
        def rows(inc):
            j = admin.get(f"{API}/admin/users/all", params={"q": un, "include_demo": inc}).json()
            return [x for x in (j.get("users") or j.get("items") or []) if x["id"] == uid]
        assert rows("false") == []
        rr = rows("true")
        assert len(rr) == 1 and rr[0]["is_demo"] is True
        # bets -> no commission, no edge_generated change
        rake0 = admin.get(f"{API}/admin/stats").json()["stats"]["house_rake_total"]
        r = s.post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 1000, "choice": "heads"})
        assert r.status_code == 200, r.text
        r = _lottery(s, "color", "red", 500)
        assert r.status_code == 200, r.text
        assert mdb.commission_ledger.count_documents({"from_user_id": uid}) == 0
        assert float(_u(uid).get("edge_generated", 0)) == float(u1.get("edge_generated", 0))
        rake1 = admin.get(f"{API}/admin/stats").json()["stats"]["house_rake_total"]
        print("rake before/after demo bet", rake0, rake1)
        # withdrawal auto-approves, zero deposits
        assert int(_u(uid).get("deposit_total", 0)) == 0
        r = s.post(f"{API}/withdrawals/submit", json={"amount": 500, "method": "upi", "upi_id": "raj@okhdfcbank",
                                                    "account_name": "Raj Kumar"})
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "approved"
        w = mdb.withdrawals.find_one({"_id": ObjectId(r.json()["id"])})
        assert w["is_demo"] is True and w["status"] == "approved"
        assert _u(up_id).get("valid_referrals_count", 0) == 0

    def test_non_demo_withdraw_blocked(self, admin):
        s, uid, _ = _register()
        _topup(uid, 1000)
        r = s.post(f"{API}/withdrawals/submit", json={"amount": 200, "method": "upi", "upi_id": "raj@okhdfcbank",
                                                    "account_name": "Raj Kumar"})
        assert r.status_code == 400 and "₹300" in r.json()["detail"]
        pid = _deposit_inr(s, 300)
        assert admin.post(f"{API}/admin/payments/manual/{pid}/approve", json={}).status_code == 200
        r = s.post(f"{API}/withdrawals/submit", json={"amount": 200, "method": "upi", "upi_id": "raj@okhdfcbank",
                                                    "account_name": "Raj Kumar"})
        assert r.status_code == 400 and "turnover" in r.json()["detail"].lower()


# --- Regression: valid referral milestone + USDT
class TestRegression:
    def test_valid_referral_milestone(self, admin):
        ref_s, ref_id, ref_code = _register()
        f_s, fid, _ = _register(ref_code)
        r0 = _u(ref_id)
        pid = _deposit_inr(f_s, 300)
        assert admin.post(f"{API}/admin/payments/manual/{pid}/approve", json={}).status_code == 200
        _topup(fid, 2000)
        r = _lottery(f_s, "color", "green", 1300)  # edge 0.20 -> 260
        assert r.status_code == 200, r.text
        assert _u(fid).get("valid_referral") is True
        r1 = _u(ref_id)
        assert r1["valid_referrals_count"] == 1
        assert r1["coins"] - r0["coins"] == 30
        r = _lottery(f_s, "color", "green", 10)
        assert _u(ref_id)["coins"] - r0["coins"] == 30

    def test_usdt_approve(self, admin):
        s, uid, _ = _register()
        ch = mdb.payment_channels.find_one({"name": "USDT TRC-20"})
        addr = ch.get("address") or ch.get("usdt_address")
        u0 = _u(uid)
        r = s.post(f"{API}/payments/manual/submit", json={"channel_id": str(ch["_id"]), "amount": 10,
                                                        "utr": secrets.token_hex(32)})
        assert r.status_code == 200, r.text
        PAYMENTS.append(r.json()["id"])
        assert admin.post(f"{API}/admin/payments/manual/{r.json()['id']}/approve", json={}).status_code == 200
        assert _u(uid)["coins"] - u0["coins"] == 847
        ch2 = mdb.payment_channels.find_one({"_id": ch["_id"]})
        assert (ch2.get("address") or ch2.get("usdt_address")) == addr == "TA1xLTz9YYcpDKgoZiCBZ81n6VPyPzLF3C"
