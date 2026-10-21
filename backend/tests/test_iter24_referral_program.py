# Iteration 24: revenue-share referral program, valid-referral milestones, withdraw deposit lock, USDT admin approve
import os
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
    "rev_share_pct": {"1": 30, "2": 10, "3": 5},
    "milestones": [{"friends": 1, "reward": 30}, {"friends": 3, "reward": 100}, {"friends": 10, "reward": 400},
                   {"friends": 30, "reward": 1300}, {"friends": 100, "reward": 4800}],
    "valid_min_deposit": 300, "valid_min_edge": 250, "withdraw_min_deposit": 300,
}
CREATED = []
PAYMENTS = []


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
    uid = d["user"]["id"]
    CREATED.append(uid)
    return s, uid, d["user"]["referral_code"]


def _u(uid):
    return mdb.users.find_one({"_id": ObjectId(uid)})


def _lottery(s, game, pick, stake):
    for _ in range(12):
        r = s.post(f"{API}/lottery/bet", json={"game": game, "pick": pick, "stake": stake})
        if r.status_code == 200:
            return r
        if "locked" in r.text:
            time.sleep(3)
            continue
        return r
    return r


def _deposit_inr(s, admin, amount):
    ch = mdb.payment_channels.find_one({"name": "Manual Recharge", "type": "manual_upi"})
    utr = str(secrets.randbelow(10 ** 12)).zfill(12)
    r = s.post(f"{API}/payments/manual/submit", json={"channel_id": str(ch["_id"]), "amount": amount, "utr": utr})
    assert r.status_code == 200, r.text
    pid = r.json()["id"]
    PAYMENTS.append(pid)
    return pid


@pytest.fixture(scope="module")
def admin():
    return _login("admin@coinclash.io", "admin123")


@pytest.fixture(scope="module")
def chain(admin):
    # ensure defaults
    admin.put(f"{API}/admin/referral-program", json=DEFAULT_CFG)
    a, aid, acode = _register()
    b, bid, bcode = _register(acode)
    c, cid, ccode = _register(bcode)
    d, did, dcode = _register(ccode)
    yield {"a": (a, aid), "b": (b, bid), "c": (c, cid), "d": (d, did)}
    # cleanup
    admin.put(f"{API}/admin/referral-program", json=DEFAULT_CFG)
    for pid in PAYMENTS:
        mdb.manual_payments.delete_one({"_id": ObjectId(pid)})
    for uid in CREATED:
        mdb.commission_ledger.delete_many({"$or": [{"user_id": uid}, {"from_user_id": uid}]})
        mdb.notifications.delete_many({"recipient_id": uid})
        mdb.users.delete_one({"_id": ObjectId(uid)})


# --- Commission chain & per-game edges
class TestCommission:
    def test_chain_links(self, chain):
        d = _u(chain["d"][1])
        assert d["referred_by_user_id"] == chain["c"][1]
        assert d["upline_l2_user_id"] == chain["b"][1]
        assert d["upline_l3_user_id"] == chain["a"][1]

    def _entries(self, chain, source):
        did = chain["d"][1]
        return {e["level"]: e for e in mdb.commission_ledger.find({"from_user_id": did, "source": source})}

    def _check(self, chain, source, wager, edge, tol=1e-3):
        ents = self._entries(chain, source)
        assert set(ents) == {1, 2, 3}, f"{source}: levels {list(ents)}"
        for lv, owner, share in ((1, "c", 30), (2, "b", 10), (3, "a", 5)):
            e = ents[lv]
            assert e["user_id"] == chain[owner][1]
            assert e["share_pct"] == share
            assert abs(e["edge"] - edge) < tol, f"{source} edge {e['edge']} != {edge}"
            assert abs(e["amount_float"] - wager * e["edge"] * share / 100) < 1e-3
        return ents

    def test_quickplay(self, chain):
        s = chain["d"][0]
        before = float(_u(chain["d"][1]).get("edge_generated", 0))
        r = s.post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 100, "choice": "heads"})
        assert r.status_code == 200, r.text
        self._check(chain, "quickplay:coinflip", 100, 0.02)
        after = float(_u(chain["d"][1]).get("edge_generated", 0))
        assert abs(after - before - 2.0) < 1e-6
        r = s.post(f"{API}/bets/quickplay", json={"game": "dice", "stake": 50, "choice": "high"})
        assert r.status_code == 200, r.text
        self._check(chain, "quickplay:dice", 50, 0.02)
        r = s.post(f"{API}/bets/quickplay", json={"game": "numberguess", "stake": 50, "choice": "42"})
        assert r.status_code == 200, r.text
        self._check(chain, "quickplay:numberguess", 50, 0.02)

    def test_aviator(self, chain):
        r = chain["d"][0].post(f"{API}/games/aviator/play", json={"stake": 20, "auto_cashout": 2.0})
        assert r.status_code == 200, r.text
        self._check(chain, "aviator", 20, 0.03)

    def test_mines(self, chain):
        s = chain["d"][0]
        r = s.post(f"{API}/games/mines/start", json={"stake": 20, "mines": 24})
        assert r.status_code == 200, r.text
        sid = r.json().get("session_id") or r.json().get("id")
        r = s.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": 0})
        assert r.status_code == 200, r.text
        if r.json()["status"] == "active":
            r = s.post(f"{API}/games/mines/cashout/{sid}")
            assert r.status_code == 200, r.text
        self._check(chain, "mines", 20, 0.03)

    def test_plinko(self, chain):
        r = chain["d"][0].post(f"{API}/games/plinko/play", json={"stake": 20, "rows": 12, "risk": "medium"})
        assert r.status_code == 200, r.text
        ents = self._check(chain, "plinko", 20, ents_edge := self._entries(chain, "plinko")[1]["edge"]) if False else None
        ents = self._entries(chain, "plinko")
        assert 0.0 < ents[1]["edge"] < 0.05, ents[1]["edge"]
        self._check(chain, "plinko", 20, ents[1]["edge"])

    @pytest.mark.parametrize("game,pick,edge", [
        ("color", "green", 0.20), ("color", "violet", 0.10), ("color", "big", 0.02),
        ("color", "small", 0.02), ("color", "5", 0.10), ("number", "3", 0.10)])
    def test_lottery_edges(self, chain, game, pick, edge):
        did = chain["d"][1]
        r = _lottery(chain["d"][0], game, pick, 10)
        assert r.status_code == 200, r.text
        e = mdb.commission_ledger.find_one({"from_user_id": did, "source": f"lottery:{game}", "level": 1},
                                           sort=[("created_at", -1)])
        assert abs(e["edge"] - edge) < 1e-6, f"{game}/{pick} edge {e['edge']}"
        assert abs(e["amount_float"] - 10 * edge * 0.30) < 1e-6


# --- Valid referral + milestone (deposit first, then bets)
class TestValidReferral:
    def test_deposit_then_edge(self, chain, admin):
        c_s, cid = chain["c"]
        d_s, did = chain["d"]
        c0 = _u(cid)
        pid = _deposit_inr(d_s, admin, 300)
        r = admin.post(f"{API}/admin/payments/manual/{pid}/approve", json={})
        assert r.status_code == 200, r.text
        du = _u(did)
        assert du["deposit_total"] >= 300
        assert not du.get("valid_referral")
        # Edge: need 250 total; top up coins via mongo for test speed
        need = 250 - float(du.get("edge_generated", 0))
        stake = int(need / 0.20) + 5
        mdb.users.update_one({"_id": ObjectId(did)}, {"$inc": {"coins": stake}})
        r = _lottery(d_s, "color", "red", stake)
        assert r.status_code == 200, r.text
        du = _u(did)
        assert du.get("valid_referral") is True
        c1 = _u(cid)
        assert c1.get("valid_referrals_count", 0) == c0.get("valid_referrals_count", 0) + 1
        assert 1 in (c1.get("referral_milestones_paid") or [])
        assert c1["coins"] - c0["coins"] == 30
        assert c1.get("withdraw_unlock_required", 0) - c0.get("withdraw_unlock_required", 0) == 30
        assert mdb.notifications.count_documents({"recipient_id": cid, "type": "referral_milestone"}) == 1
        # no double pay
        r = _lottery(d_s, "color", "red", 10)
        assert r.status_code == 200
        c2 = _u(cid)
        assert c2.get("valid_referrals_count") == c1.get("valid_referrals_count")
        assert mdb.notifications.count_documents({"recipient_id": cid, "type": "referral_milestone"}) == 1

    def test_program_endpoint(self, chain):
        r = chain["c"][0].get(f"{API}/promotions/program")
        assert r.status_code == 200
        d = r.json()
        assert d["valid_referrals"] == 1 and d["pending_referrals"] == 0
        assert d["rev_share_pct"]["1"] == 30
        m1 = d["milestones"][0]
        assert m1["friends"] == 1 and m1["reached"] and m1["paid"]
        assert not d["milestones"][1]["reached"]
        assert d["milestone_earned"] == 30

    def test_edge_then_deposit(self, chain, admin):
        a_s, aid = chain["a"]
        a0 = _u(aid)
        e_s, eid, _ = _register(a0["referral_code"])
        mdb.users.update_one({"_id": ObjectId(eid)}, {"$inc": {"coins": 300}})
        r = _lottery(e_s, "color", "red", 1260)
        assert r.status_code == 200, r.text
        eu = _u(eid)
        assert eu["edge_generated"] >= 250 and not eu.get("valid_referral")
        assert _u(aid).get("valid_referrals_count", 0) == a0.get("valid_referrals_count", 0)
        prog = a_s.get(f"{API}/promotions/program").json()
        assert prog["pending_referrals"] >= 2  # B and E
        pid = _deposit_inr(e_s, admin, 300)
        r = admin.post(f"{API}/admin/payments/manual/{pid}/approve", json={})
        assert r.status_code == 200, r.text
        assert _u(eid).get("valid_referral") is True
        a1 = _u(aid)
        assert a1.get("valid_referrals_count", 0) == a0.get("valid_referrals_count", 0) + 1
        assert a1["coins"] - a0["coins"] == 30


# --- Withdraw deposit lock
class TestWithdrawLock:
    def test_limits_and_submit_lock(self, admin):
        s, uid, _ = _register()
        mdb.users.update_one({"_id": ObjectId(uid)}, {"$set": {"wager_progress": 999999}})
        lim = s.get(f"{API}/withdrawals/limits").json()
        assert lim["deposit"] == {"required": 300, "total": 0, "met": False}
        assert lim["wager"]["unlocked"] is False
        r = s.post(f"{API}/withdrawals/submit", json={"amount": 200, "method": "upi", "upi_id": "raj@okhdfcbank",
                                                    "account_name": "Raj Kumar"})
        assert r.status_code == 400
        assert "Make at least ₹300 in total recharges" in r.json()["detail"]
        u0 = _u(uid)
        pid = _deposit_inr(s, admin, 300)
        assert admin.post(f"{API}/admin/payments/manual/{pid}/approve", json={}).status_code == 200
        u1 = _u(uid)
        assert u1["deposit_total"] == 300
        assert u1["withdraw_unlock_required"] - u0["withdraw_unlock_required"] >= 300
        lim = s.get(f"{API}/withdrawals/limits").json()
        assert lim["deposit"]["met"] is True
        assert lim["wager"]["unlocked"] is True


# --- USDT manual approve conversion
class TestUsdtApprove:
    def test_admin_approve_converts(self, admin):
        s, uid, _ = _register()
        ch = mdb.payment_channels.find_one({"name": "USDT TRC-20"})
        addr_before = ch.get("address") or ch.get("usdt_address")
        u0 = _u(uid)
        r = s.post(f"{API}/payments/manual/submit", json={"channel_id": str(ch["_id"]), "amount": 10,
                                                        "utr": secrets.token_hex(32)})
        assert r.status_code == 200, r.text
        pid = r.json()["id"]
        PAYMENTS.append(pid)
        r = admin.post(f"{API}/admin/payments/manual/{pid}/approve", json={})
        assert r.status_code == 200, r.text
        u1 = _u(uid)
        assert u1["coins"] - u0["coins"] == 830 + 17  # 10*83 + 2% (16.6 -> 17)
        assert u1["deposit_total"] == 830
        p = mdb.manual_payments.find_one({"_id": ObjectId(pid)})
        assert p["status"] == "approved" and p["credited_coins"] == 847
        ch2 = mdb.payment_channels.find_one({"_id": ch["_id"]})
        assert (ch2.get("address") or ch2.get("usdt_address")) == addr_before


# --- Promotions static endpoints + admin config validation
class TestPromotionsAndAdmin:
    def test_rebate_ratios_and_rules(self, chain):
        s = chain["a"][0]
        d = s.get(f"{API}/promotions/rebate-ratios").json()
        assert [lv["rate"] for lv in d["levels"]][:3] == ["30%", "10%", "5%"]
        assert len(d["examples"]) >= 3 and d["examples"][0]["you_earn"] == 600
        rules = " ".join(s.get(f"{API}/promotions/invitation-rules").json()["rules"])
        assert "30%" in rules and "10%" in rules and "5%" in rules and "₹4,800" in rules and "₹300" in rules

    def test_admin_get(self, admin):
        r = admin.get(f"{API}/admin/referral-program")
        assert r.status_code == 200
        assert r.json()["valid_min_edge"] == 250

    def test_non_admin_forbidden(self, chain):
        assert chain["a"][0].get(f"{API}/admin/referral-program").status_code in (401, 403)

    @pytest.mark.parametrize("mut", [
        lambda c: c["milestones"].__setitem__(0, {"friends": 1, "reward": 500}),
        lambda c: c.__setitem__("rev_share_pct", {"1": 40, "2": 10, "3": 5}),
        lambda c: c["milestones"].__setitem__(1, {"friends": 1, "reward": 10}),
        lambda c: c["milestones"].__setitem__(0, {"friends": 1, "reward": -5}),
    ])
    def test_unsafe_rejected(self, admin, mut):
        import copy
        cfg = copy.deepcopy(DEFAULT_CFG)
        mut(cfg)
        r = admin.put(f"{API}/admin/referral-program", json=cfg)
        assert r.status_code == 400, r.text

    def test_missing_milestone_key(self, admin):
        import copy
        cfg = copy.deepcopy(DEFAULT_CFG)
        cfg["milestones"] = [{"friends": 1}]
        r = admin.put(f"{API}/admin/referral-program", json=cfg)
        assert r.status_code in (400, 422), f"{r.status_code} {r.text[:200]}"

    def test_safe_save_and_restore(self, admin):
        import copy
        cfg = copy.deepcopy(DEFAULT_CFG)
        cfg["rev_share_pct"]["1"] = 25
        r = admin.put(f"{API}/admin/referral-program", json=cfg)
        assert r.status_code == 200, r.text
        assert admin.get(f"{API}/admin/referral-program").json()["rev_share_pct"]["1"] == 25
        r = admin.put(f"{API}/admin/referral-program", json=DEFAULT_CFG)
        assert r.status_code == 200
        assert admin.get(f"{API}/admin/referral-program").json()["rev_share_pct"]["1"] == 30
