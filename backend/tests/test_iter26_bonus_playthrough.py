# Iteration 26: edge-weighted bonus play-through (signup, first-deposit, daily, spin, crypto, commission no-lock), limits/submit gating, admin factor
import os
import copy
import time
import uuid
import secrets
from datetime import datetime, timezone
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
CREATED, PAYMENTS = [], []
ORIG_CFG = {}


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
    return s, d["user"]["id"]


def _u(uid):
    return mdb.users.find_one({"_id": ObjectId(uid)})


def _lottery(s, game, pick, stake):
    r = None
    for _ in range(12):
        r = s.post(f"{API}/lottery/bet", json={"game": game, "pick": pick, "stake": stake})
        if r.status_code == 200 or "locked" not in r.text.lower():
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


@pytest.fixture(scope="module")
def admin():
    return _login("admin@coinclash.io", "admin123")


@pytest.fixture(scope="module", autouse=True)
def cleanup(admin):
    cfg = admin.get(f"{API}/admin/referral-program").json()
    ORIG_CFG.update(copy.deepcopy(cfg))
    restore = copy.deepcopy(cfg)
    restore["bonus_edge_factor"] = 1.0
    admin.put(f"{API}/admin/referral-program", json=restore)
    yield
    admin.put(f"{API}/admin/referral-program", json=restore)
    for pid in PAYMENTS:
        mdb.manual_payments.delete_one({"_id": ObjectId(pid)})
    for uid in CREATED:
        mdb.commission_ledger.delete_many({"$or": [{"user_id": uid}, {"from_user_id": uid}]})
        mdb.notifications.delete_many({"recipient_id": uid})
        mdb.withdrawals.delete_many({"user_id": uid})
        mdb.daily_bonus.delete_many({"user_id": uid})
        mdb.spin_log.delete_many({"user_id": uid})
        mdb.lottery_bets.delete_many({"user_id": uid})
        mdb.users.delete_one({"_id": ObjectId(uid)})


# --- Fresh user state + limits
class TestFreshUser:
    def test_register_state_and_limits(self):
        s, uid = _register()
        u = _u(uid)
        assert u["bonus_edge_required"] == 1000
        assert u["edge_generated"] == 0
        r = s.get(f"{API}/withdrawals/limits")
        assert r.status_code == 200
        d = r.json()
        bp = d["bonus_playthrough"]
        assert bp == {"required": 1000, "progress": 0, "pct": 0, "met": False}
        assert d["wager"]["unlocked"] is False
        assert d["deposit"]["met"] is False

    def test_edge_weighting_color_vs_coin(self):
        s, uid = _register()
        r = _lottery(s, "color", "red", 100)
        assert r.status_code == 200, r.text
        assert abs(_u(uid)["edge_generated"] - 20.0) < 1e-6
        r = s.post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 100, "choice": "heads"})
        assert r.status_code == 200, r.text
        assert abs(_u(uid)["edge_generated"] - 22.0) < 1e-6
        r = _lottery(s, "color", "violet", 100)
        assert r.status_code == 200, r.text
        assert abs(_u(uid)["edge_generated"] - 32.0) < 1e-6
        r = _lottery(s, "color", "big", 100)
        assert r.status_code == 200, r.text
        assert abs(_u(uid)["edge_generated"] - 34.0) < 1e-6
        r = _lottery(s, "color", "5", 100)
        assert r.status_code == 200, r.text
        assert abs(_u(uid)["edge_generated"] - 44.0) < 1e-6
        bp = s.get(f"{API}/withdrawals/limits").json()["bonus_playthrough"]
        assert bp["progress"] == 44.0 and bp["pct"] == 4 and bp["met"] is False

    def test_mines_plinko_edges(self):
        s, uid = _register()
        r = s.post(f"{API}/games/mines/start", json={"stake": 100, "mines": 24})
        assert r.status_code == 200, r.text
        sid = r.json().get("session_id") or r.json().get("id")
        r = s.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": 0})
        assert r.status_code == 200, r.text
        if r.json()["status"] == "active":
            s.post(f"{API}/games/mines/cashout/{sid}")
        assert abs(_u(uid)["edge_generated"] - 3.0) < 1e-6
        r = s.post(f"{API}/games/plinko/play", json={"stake": 100, "rows": 12, "risk": "medium"})
        assert r.status_code == 200, r.text
        e = _u(uid)["edge_generated"] - 3.0
        assert 0.0 < e < 3.0, e


# --- Bonus credits add play-through
class TestBonusCredits:
    def test_daily_bonus_adds(self):
        s, uid = _register()
        r = s.post(f"{API}/daily-bonus/claim")
        assert r.status_code == 200, r.text
        amt = r.json()["amount"]
        assert _u(uid)["bonus_edge_required"] == 1000 + amt

    def test_spin_adds(self):
        s, uid = _register()
        st = s.get(f"{API}/spin/status").json()
        r = s.post(f"{API}/spin/spin")
        if r.status_code != 200:
            pytest.skip(f"no spin available: {r.text} {st}")
        amt = mdb.spin_log.find_one({"user_id": uid}, sort=[("_id", -1)])["amount"]
        assert _u(uid)["bonus_edge_required"] == 1000 + amt

    def test_max_rule_after_progress(self):
        # required = max(req, edge) + amount; with edge < req, simply adds
        s, uid = _register()
        mdb.users.update_one({"_id": ObjectId(uid)}, {"$set": {"edge_generated": 1500.0}})
        r = s.post(f"{API}/daily-bonus/claim")
        assert r.status_code == 200
        amt = r.json()["amount"]
        assert _u(uid)["bonus_edge_required"] == 1500 + amt

    def test_first_deposit_bonus_adds(self, admin):
        s, uid = _register()
        pid = _deposit_inr(s, 500)
        r = admin.post(f"{API}/admin/payments/manual/{pid}/approve", json={})
        assert r.status_code == 200, r.text
        b = r.json()["bonus_credited"]
        assert b == 250, r.json()
        u = _u(uid)
        assert u["bonus_edge_required"] == 1250
        d = s.get(f"{API}/withdrawals/limits").json()
        assert d["deposit"]["met"] is True and d["bonus_playthrough"]["met"] is False
        assert d["wager"]["unlocked"] is False

    def test_crypto_bonus_adds(self, admin):
        s, uid = _register()
        u = _u(uid)
        res = mdb.manual_payments.insert_one({
            "user_id": uid, "username": u["username"], "amount": 10, "currency": "usdt",
            "status": "pending", "utr": "TEST_" + secrets.token_hex(8), "channel_name": "TEST_usdt",
            "created_at": datetime.now(timezone.utc),
        })
        PAYMENTS.append(str(res.inserted_id))
        r = admin.post(f"{API}/admin/payments/manual/{res.inserted_id}/approve", json={})
        assert r.status_code == 200, r.text
        p = mdb.manual_payments.find_one({"_id": res.inserted_id})
        bonus = p["crypto_bonus_credited"]
        assert bonus == 17, p
        assert _u(uid)["bonus_edge_required"] == 1000 + bonus


# --- Withdraw submit gating
class TestWithdrawGate:
    def test_submit_blocked_by_playthrough(self, admin):
        s, uid = _register()
        pid = _deposit_inr(s, 300)
        assert admin.post(f"{API}/admin/payments/manual/{pid}/approve", json={}).status_code == 200
        r = s.post(f"{API}/withdrawals/submit", json={"amount": 300, "method": "upi", "upi_id": "test@okhdfcbank",
                                                       "account_name": "Test User"})
        assert r.status_code == 400
        assert "Bonus play-through" in r.json()["detail"]

    def test_submit_deposit_check_first(self):
        s, uid = _register()
        r = s.post(f"{API}/withdrawals/submit", json={"amount": 300, "method": "upi", "upi_id": "test@okhdfcbank",
                                                       "account_name": "Test User"})
        assert r.status_code == 400
        assert "recharges" in r.json()["detail"]

    def test_demo_bypass(self, admin):
        s, uid = _register()
        r = admin.put(f"{API}/admin/users/{uid}", json={"is_demo": True})
        assert r.status_code == 200, r.text
        bp = s.get(f"{API}/withdrawals/limits").json()["bonus_playthrough"]
        assert bp["met"] is True

    def test_legacy_user_met(self):
        s, uid = _register()
        mdb.users.update_one({"_id": ObjectId(uid)}, {"$unset": {"bonus_edge_required": ""}})
        bp = s.get(f"{API}/withdrawals/limits").json()["bonus_playthrough"]
        assert bp["met"] is True and bp["pct"] == 100

    def test_met_passes_playthrough_gate(self, admin):
        s, uid = _register()
        pid = _deposit_inr(s, 300)
        assert admin.post(f"{API}/admin/payments/manual/{pid}/approve", json={}).status_code == 200
        mdb.users.update_one({"_id": ObjectId(uid)}, {"$set": {"edge_generated": 99999.0}})
        r = s.post(f"{API}/withdrawals/submit", json={"amount": 300, "method": "upi", "upi_id": "test@okhdfcbank",
                                                       "account_name": "Test User"})
        assert "Bonus play-through" not in r.text


# --- Admin factor + commission no-lock
class TestAdminFactor:
    def test_get_put_factor(self, admin):
        cfg = admin.get(f"{API}/admin/referral-program").json()
        assert cfg["bonus_edge_factor"] == 1.0
        new = copy.deepcopy(cfg)
        new["bonus_edge_factor"] = 0.5
        r = admin.put(f"{API}/admin/referral-program", json=new)
        assert r.status_code == 200 and r.json()["bonus_edge_factor"] == 0.5
        try:
            s, uid = _register()
            reg_req = _u(uid)["bonus_edge_required"]
            r = s.post(f"{API}/daily-bonus/claim")
            assert r.status_code == 200
            amt = r.json()["amount"]
            assert _u(uid)["bonus_edge_required"] == reg_req + amt * 0.5
            print(f"register required with factor 0.5 = {reg_req}")
        finally:
            new["bonus_edge_factor"] = 1.0
            admin.put(f"{API}/admin/referral-program", json=new)
        assert admin.get(f"{API}/admin/referral-program").json()["bonus_edge_factor"] == 1.0

    def test_factor_validation(self, admin):
        cfg = admin.get(f"{API}/admin/referral-program").json()
        bad = copy.deepcopy(cfg)
        bad["bonus_edge_factor"] = 6
        assert admin.put(f"{API}/admin/referral-program", json=bad).status_code == 422
        bad["bonus_edge_factor"] = -1
        assert admin.put(f"{API}/admin/referral-program", json=bad).status_code == 422

    def test_register_uses_factor(self, admin):
        """Signup play-through should honour the configured factor (fails if register hardcodes default)."""
        cfg = admin.get(f"{API}/admin/referral-program").json()
        new = copy.deepcopy(cfg)
        new["bonus_edge_factor"] = 0.5
        admin.put(f"{API}/admin/referral-program", json=new)
        try:
            s, uid = _register()
            assert _u(uid)["bonus_edge_required"] == 500
        finally:
            new["bonus_edge_factor"] = 1.0
            admin.put(f"{API}/admin/referral-program", json=new)
