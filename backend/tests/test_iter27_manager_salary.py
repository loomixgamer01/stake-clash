# Iteration 27: manager invite links, team stats (month net cash), monthly salary pay, 2% commission removal, auth regressions
import os
import uuid
import secrets
from datetime import datetime, timezone, timedelta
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
IST = timezone(timedelta(hours=5, minutes=30))
MONTH = datetime.now(timezone.utc).astimezone(IST).strftime("%Y-%m")
CREATED, PAYMENTS, WDS, INVITES = [], [], [], []
S = {}


def _login(email, pw):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    s.headers["Authorization"] = f"Bearer {r.json()['token']}"
    return s


def _register(ref_code=None, invite=None, expect=200):
    tag = uuid.uuid4().hex[:8]
    s = requests.Session()
    body = {"email": f"test_{tag}@example.com", "username": f"TEST_{tag}", "password": "Passw0rd!x"}
    if ref_code:
        body["referral_code"] = ref_code
    if invite:
        body["manager_invite"] = invite
    r = s.post(f"{API}/auth/register", json=body)
    assert r.status_code == expect, r.text
    if expect != 200:
        u = mdb.users.find_one({"username": body["username"]})
        if u:
            CREATED.append(str(u["_id"]))
        return r
    d = r.json()
    s.headers["Authorization"] = f"Bearer {d['token']}"
    CREATED.append(d["user"]["id"])
    return s, d["user"]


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
def setup_teardown(admin):
    ch = mdb.payment_channels.find_one({"name": "Manual Recharge", "type": "manual_upi"})
    assert ch, "Manual Recharge channel missing"
    orig_enabled = ch.get("enabled")
    # toggle only the 'enabled' flag (PUT requires full body and would rewrite all fields)
    mdb.payment_channels.update_one({"_id": ch["_id"]}, {"$set": {"enabled": True}})
    S["ch_id"] = str(ch["_id"])
    yield
    mdb.payment_channels.update_one({"_id": ch["_id"]}, {"$set": {"enabled": False}})
    for pid in PAYMENTS:
        mdb.manual_payments.delete_one({"_id": ObjectId(pid)})
    for wid in WDS:
        mdb.withdrawals.delete_one({"_id": wid})
    for code in INVITES:
        mdb.manager_invites.delete_one({"code": code})
    for uid in CREATED:
        mdb.manager_salaries.delete_many({"manager_id": uid})
        mdb.manager_earnings.delete_many({"$or": [{"manager_id": uid}, {"team_user_id": uid}]})
        mdb.commission_ledger.delete_many({"$or": [{"user_id": uid}, {"from_user_id": uid}]})
        mdb.notifications.delete_many({"recipient_id": uid})
        mdb.withdrawals.delete_many({"user_id": uid})
        mdb.manual_payments.delete_many({"user_id": uid})
        mdb.users.delete_one({"_id": ObjectId(uid)})


# --- Invites
class TestInvites:
    def test_create_list_delete(self, admin):
        r = admin.post(f"{API}/admin/manager-invites", json={"salary_pct": 12, "note": "TEST_inv"})
        assert r.status_code == 200, r.text
        code = r.json()["code"]
        INVITES.append(code)
        assert r.json()["salary_pct"] == 12
        items = admin.get(f"{API}/admin/manager-invites").json()["items"]
        row = next(i for i in items if i["code"] == code)
        assert row["used"] is False and row["note"] == "TEST_inv"
        d = admin.delete(f"{API}/admin/manager-invites/{code}")
        assert d.status_code == 200
        assert admin.delete(f"{API}/admin/manager-invites/{code}").status_code == 404

    def test_invalid_pct(self, admin):
        assert admin.post(f"{API}/admin/manager-invites", json={"salary_pct": 99}).status_code == 422

    def test_non_admin_forbidden(self):
        p = _login("player@coinclash.io", "player123")
        assert p.post(f"{API}/admin/manager-invites", json={"salary_pct": 5}).status_code == 403

    def test_register_with_invite(self, admin):
        code = admin.post(f"{API}/admin/manager-invites", json={"salary_pct": 12, "note": "TEST_mgr"}).json()["code"]
        INVITES.append(code)
        s, u = _register(invite=code)
        assert u["role"] == "manager"
        db_u = mdb.users.find_one({"_id": ObjectId(u["id"])})
        assert db_u["salary_pct"] == 12.0
        inv = mdb.manager_invites.find_one({"code": code})
        assert inv["used"] is True and inv["used_by_username"] == u["username"]
        S.update(mgr=s, mgr_user=u, mgr_ref=db_u["referral_code"])
        # used invite cannot be deleted
        assert admin.delete(f"{API}/admin/manager-invites/{code}").status_code == 404
        # reuse
        r = _register(invite=code, expect=400)
        assert "invalid or already used" in r.json()["detail"]

    def test_invalid_invite(self):
        r = _register(invite="NOPE1234NOPE", expect=400)
        assert "invalid or already used" in r.json()["detail"]

    def test_normal_register_regression(self):
        s, u = _register()
        assert u["role"] == "user"
        db_u = mdb.users.find_one({"_id": ObjectId(u["id"])})
        assert db_u["coins"] == 1000
        assert db_u.get("bonus_edge_required", 0) > 0
        assert "salary_pct" not in db_u


# --- Team stats + salary
class TestTeamSalary:
    def test_build_team_and_stats(self, admin):
        assert "mgr" in S, "manager not created"
        p1s, p1 = _register(ref_code=S["mgr_ref"])
        p2s, p2 = _register(ref_code=S["mgr_ref"])
        p2_ref = mdb.users.find_one({"_id": ObjectId(p2["id"])})["referral_code"]
        p3s, p3 = _register(ref_code=p2_ref)
        S.update(p1=p1, p2=p2, p3=p3)
        mgr = S["mgr"]
        coins_before = mdb.users.find_one({"_id": ObjectId(S["mgr_user"]["id"])})["coins"]
        earn_before = mdb.manager_earnings.count_documents({"manager_id": S["mgr_user"]["id"]})
        # deposits: P1 1000 (manager approves), P3 500 (admin approves)
        pid1 = _deposit_inr(p1s, 1000)
        r = mgr.post(f"{API}/manager/recharges/{pid1}/approve", json={})
        assert r.status_code == 200, r.text
        assert r.json().get("commission_credited", 0) == 0
        pid3 = _deposit_inr(p3s, 500)
        assert admin.post(f"{API}/admin/payments/manual/{pid3}/approve", json={}).status_code == 200
        # no 2% commission
        assert mdb.users.find_one({"_id": ObjectId(S["mgr_user"]["id"])})["coins"] == coins_before
        assert mdb.manager_earnings.count_documents({"manager_id": S["mgr_user"]["id"]}) == earn_before
        # withdrawal by P1 300, approved by manager
        wid = mdb.withdrawals.insert_one({
            "user_id": p1["id"], "username": p1["username"], "amount": 300, "method": "upi",
            "upi_id": "test@okhdfcbank", "currency": "inr", "status": "pending",
            "created_at": datetime.now(timezone.utc)}).inserted_id
        WDS.append(wid)
        r = mgr.post(f"{API}/manager/withdrawals/{wid}/approve", json={"paid_utr": "123456789012"})
        assert r.status_code == 200, r.text
        st = mgr.get(f"{API}/manager/team-stats", params={"month": MONTH}).json()
        assert st["team_size"] == 3
        assert st["deposits"] == 1500 and st["withdrawals"] == 300 and st["net_cash"] == 1200
        assert st["salary_pct"] == 12.0 and st["salary"] == 144 and st["paid"] is False
        assert st["invite_link_code"] == S["mgr_ref"]
        m = {x["username"]: x for x in st["members"]}
        assert m[p1["username"]]["net"] == 700 and m[p1["username"]]["withdrawals"] == 300
        assert m[p3["username"]]["invited_by"] == p2["username"]
        for k in ("username", "invited_by", "deposits", "withdrawals", "net", "balance", "total_wagered"):
            assert k in m[p2["username"]]
        # other month is zero
        other = mgr.get(f"{API}/manager/team-stats", params={"month": "2020-01"}).json()
        assert other["net_cash"] == 0 and other["salary"] == 0

    def test_bad_month(self):
        r = S["mgr"].get(f"{API}/manager/team-stats", params={"month": "abc"})
        assert r.status_code == 400

    def test_admin_view_with_manager_id(self, admin):
        st = admin.get(f"{API}/manager/team-stats", params={"month": MONTH, "manager_id": S["mgr_user"]["id"]}).json()
        assert st["manager_username"] == S["mgr_user"]["username"] and st["net_cash"] == 1200

    def test_player_forbidden(self):
        p = _login("player@coinclash.io", "player123")
        assert p.get(f"{API}/manager/team-stats").status_code == 403

    def test_salaries_list_and_pct(self, admin):
        d = admin.get(f"{API}/admin/manager-salaries", params={"month": MONTH}).json()
        rows = {r["manager_username"]: r for r in d["items"]}
        assert S["mgr_user"]["username"] in rows
        root = mdb.users.find_one({"referral_code": "000000009"})
        if root:
            assert root["username"] not in rows
        r = admin.put(f"{API}/admin/managers/{S['mgr_user']['id']}/salary", json={"salary_pct": 15})
        assert r.status_code == 200
        st = admin.get(f"{API}/admin/manager-salaries", params={"month": MONTH}).json()
        row = next(x for x in st["items"] if x["manager_username"] == S["mgr_user"]["username"])
        assert row["salary_pct"] == 15 and row["salary"] == 180
        assert admin.put(f"{API}/admin/managers/{S['mgr_user']['id']}/salary", json={"salary_pct": 80}).status_code == 422
        assert admin.put(f"{API}/admin/managers/{S['p1']['id']}/salary", json={"salary_pct": 5}).status_code == 404

    def test_pay_salary(self, admin):
        mid = S["mgr_user"]["id"]
        before = mdb.users.find_one({"_id": ObjectId(mid)})["coins"]
        r = admin.post(f"{API}/admin/manager-salaries/pay", json={"manager_id": mid, "month": MONTH})
        assert r.status_code == 200, r.text
        assert r.json()["amount"] == 180
        assert mdb.users.find_one({"_id": ObjectId(mid)})["coins"] == before + 180
        assert mdb.notifications.find_one({"recipient_id": mid, "type": "manager_salary"}) is not None
        st = S["mgr"].get(f"{API}/manager/team-stats", params={"month": MONTH}).json()
        assert st["paid"] is True and st["paid_amount"] == 180
        r2 = admin.post(f"{API}/admin/manager-salaries/pay", json={"manager_id": mid, "month": MONTH})
        assert r2.status_code == 400

    def test_pay_zero_net(self, admin):
        r = admin.post(f"{API}/admin/manager-salaries/pay", json={"manager_id": S["mgr_user"]["id"], "month": "2020-01"})
        assert r.status_code == 400

    def test_pay_bad_manager_id(self, admin):
        r = admin.post(f"{API}/admin/manager-salaries/pay", json={"manager_id": "notanid", "month": MONTH})
        assert r.status_code in (400, 404, 422), f"got {r.status_code}"


# --- Auth regressions
class TestAuthRegression:
    def test_stale_cookie_valid_bearer(self):
        r = requests.post(f"{API}/auth/login", json={"email": "player@coinclash.io", "password": "player123"})
        tok = r.json()["token"]
        r2 = requests.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {tok}"},
                          cookies={"access_token": "stale.invalid.token"})
        assert r2.status_code == 200, r2.text

    def test_events_token_query(self):
        tok = requests.post(f"{API}/auth/login", json={"email": "player@coinclash.io", "password": "player123"}).json()["token"]
        r = requests.get(f"{API}/events", params={"token": tok}, stream=True, timeout=10)
        assert r.status_code == 200
        assert "text/event-stream" in r.headers.get("content-type", "")
        r.close()
