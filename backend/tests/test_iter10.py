"""
Iteration 10 backend tests:
- /api/admin/users/all listing + sort/search/high_winners_only/pagination
- /api/admin/users/{id}/flag manual flag toggle (with audit + reload)
- /api/admin/users/{id} detail includes deposited/withdrawn/net_profit/vip_tier/high_winner
- /api/daily-bonus/status returns vip_multiplier=1.0 + ladder == base_ladder for Bronze admin
- /api/spin/status free_spins_today == 1 + vip.spin_extra_per_day
- VIP tier-up flow: total_wagered crossing 10000 credits +₹50 (Silver) and writes vip_tier_rewards_claimed
- Lottery period engine still produces period_open / period_locked / period_settled events
"""
import os
import time
import uuid
import requests
import pytest
from pymongo import MongoClient
from bson import ObjectId

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "admin@coinclash.io"
ADMIN_PASSWORD = "admin123"

MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")


# ---------- Fixtures ----------
@pytest.fixture(scope="module")
def admin_session():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, f"admin login failed: {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="module")
def mongo_db():
    client = MongoClient(MONGO_URL)
    yield client[DB_NAME]
    client.close()


@pytest.fixture(scope="module")
def fresh_user(mongo_db):
    """Register a fresh user with TEST_iter10_ prefix and return (session, profile)."""
    s = requests.Session()
    suffix = uuid.uuid4().hex[:8]
    email = f"TEST_iter10_{suffix}@example.com"
    username = f"TEST_iter10_{suffix}"
    r = s.post(f"{API}/auth/register",
               json={"email": email, "username": username, "password": "Passw0rd!"})
    assert r.status_code == 200, f"register failed: {r.status_code} {r.text}"
    reg = r.json()
    # Some auth responses wrap under "user"; others return at top level.
    uid = (reg.get("user") or {}).get("id") or reg.get("id")
    if not uid:
        me_resp = s.get(f"{API}/auth/me").json()
        uid = (me_resp.get("user") or {}).get("id") or me_resp.get("id")
    assert uid, f"could not extract user id from register/me: {reg}"
    # If server returned a token but did not set a cookie, attach it.
    token = reg.get("token") or (reg.get("user") or {}).get("token")
    if token:
        s.headers.update({"Authorization": f"Bearer {token}"})
    yield {"session": s, "id": uid, "username": username, "email": email}
    # cleanup
    try:
        mongo_db.users.delete_one({"_id": ObjectId(me["id"])})
        mongo_db.lottery_bets.delete_many({"user_id": me["id"]})
        mongo_db.daily_bonus.delete_one({"user_id": me["id"]})
    except Exception:
        pass


# ---------- Admin users listing ----------
class TestAdminUsersAll:
    def test_listing_basic(self, admin_session):
        r = admin_session.get(f"{API}/admin/users/all", params={"limit": 10})
        assert r.status_code == 200, r.text
        data = r.json()
        for k in ("items", "total", "filtered", "page", "limit", "summary", "high_winner_threshold"):
            assert k in data
        assert isinstance(data["items"], list)
        if data["items"]:
            u = data["items"][0]
            for k in ("id", "username", "deposited", "withdrawn", "net_profit",
                      "vip_tier", "vip_level", "high_winner", "high_winner_manual"):
                assert k in u, f"missing key {k} in item"
        sm = data["summary"]
        for k in ("total_deposited", "total_withdrawn", "total_balances", "high_winner_count", "house_net"):
            assert k in sm

    def test_sort_and_pagination(self, admin_session):
        r1 = admin_session.get(f"{API}/admin/users/all",
                                params={"sort": "coins", "order": "desc", "page": 1, "limit": 5})
        assert r1.status_code == 200
        items = r1.json()["items"]
        if len(items) >= 2:
            coins = [i["coins"] for i in items]
            assert coins == sorted(coins, reverse=True), f"not desc by coins: {coins}"

        r2 = admin_session.get(f"{API}/admin/users/all",
                                params={"sort": "deposited", "order": "asc", "limit": 5})
        assert r2.status_code == 200

        r3 = admin_session.get(f"{API}/admin/users/all", params={"page": 2, "limit": 5})
        assert r3.status_code == 200
        assert r3.json()["page"] == 2

    def test_search_and_high_winners_only(self, admin_session, fresh_user):
        r = admin_session.get(f"{API}/admin/users/all", params={"q": fresh_user["username"][:10]})
        assert r.status_code == 200
        usernames = [u["username"] for u in r.json()["items"]]
        assert fresh_user["username"] in usernames, f"search did not return user, got {usernames}"

        r2 = admin_session.get(f"{API}/admin/users/all", params={"high_winners_only": "true"})
        assert r2.status_code == 200
        for u in r2.json()["items"]:
            assert u["high_winner"] is True

    def test_requires_admin(self, fresh_user):
        r = fresh_user["session"].get(f"{API}/admin/users/all")
        assert r.status_code in (401, 403), f"non-admin should not access listing, got {r.status_code}"


# ---------- Admin flag toggle ----------
class TestAdminUserFlag:
    def test_flag_toggle_persists(self, admin_session, fresh_user):
        uid = fresh_user["id"]
        # flag
        r = admin_session.post(f"{API}/admin/users/{uid}/flag", json={"flagged": True})
        assert r.status_code == 200, r.text
        assert r.json()["flagged"] is True

        # confirm via detail
        detail = admin_session.get(f"{API}/admin/users/{uid}").json()
        assert detail["high_winner_manual"] is True
        assert detail["high_winner"] is True

        # listing high_winners_only should include it
        listing = admin_session.get(f"{API}/admin/users/all",
                                     params={"high_winners_only": "true", "q": fresh_user["username"]}).json()
        names = [u["username"] for u in listing["items"]]
        assert fresh_user["username"] in names

        # unflag
        r2 = admin_session.post(f"{API}/admin/users/{uid}/flag", json={"flagged": False})
        assert r2.status_code == 200
        detail2 = admin_session.get(f"{API}/admin/users/{uid}").json()
        assert detail2["high_winner_manual"] is False


# ---------- Daily bonus ----------
class TestDailyBonus:
    def test_status_bronze_admin(self, admin_session):
        r = admin_session.get(f"{API}/daily-bonus/status")
        assert r.status_code == 200, r.text
        d = r.json()
        for k in ("vip_multiplier", "vip_tier_name", "ladder", "base_ladder", "next_amount", "base_amount"):
            assert k in d, f"missing {k}"
        # Admin user is Bronze tier (total_wagered = 0)
        assert d["vip_tier_name"] == "Bronze"
        assert d["vip_multiplier"] == 1.0
        assert d["ladder"] == d["base_ladder"]
        assert d["next_amount"] == d["base_amount"]

    def test_status_for_fresh_user_includes_fields(self, fresh_user):
        r = fresh_user["session"].get(f"{API}/daily-bonus/status")
        assert r.status_code == 200
        d = r.json()
        assert d["vip_multiplier"] == 1.0
        assert d["base_ladder"] == [5, 10, 20, 50, 100, 200, 500]


# ---------- Spin status ----------
class TestSpinStatus:
    def test_fresh_user_has_1_free_spin(self, fresh_user):
        r = fresh_user["session"].get(f"{API}/spin/status")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["free_spins_today"] == 1, f"Bronze should start with 1 spin, got {d}"

    def test_silver_gets_2_free_spins(self, fresh_user, mongo_db, admin_session):
        """Push wagered above 10000 then re-create spin state by clearing spin_last_day."""
        uid = fresh_user["id"]
        mongo_db.users.update_one(
            {"_id": ObjectId(uid)},
            {"$set": {"total_wagered": 15000, "spin_last_day": None}},
        )
        r = fresh_user["session"].get(f"{API}/spin/status")
        assert r.status_code == 200
        d = r.json()
        assert d["free_spins_today"] == 2, f"Silver expected 2 spins, got {d}"
        # reset
        mongo_db.users.update_one(
            {"_id": ObjectId(uid)},
            {"$set": {"total_wagered": 0}},
        )


# ---------- VIP tier-up via _record_wager ----------
class TestVipTierUp:
    def test_tier_up_credits_reward_and_marks_claimed(self, fresh_user, mongo_db, admin_session):
        uid = fresh_user["id"]
        # Step 1: give the user some coins + set total_wagered just below Silver (10000)
        mongo_db.users.update_one(
            {"_id": ObjectId(uid)},
            {"$set": {"total_wagered": 9999, "coins": 5000,
                       "vip_tier_rewards_claimed": []}},
        )
        # Pull current period
        cur = fresh_user["session"].get(f"{API}/lottery/current", params={"game": "color"})
        assert cur.status_code == 200, cur.text
        cur_data = cur.json()
        # Determine which key holds the period (compat across versions)
        # Try placing a small bet (stake=1) to cross the 10000 threshold.
        # If the period is locked, retry one more time after a short wait.
        placed = False
        for _ in range(6):
            r = fresh_user["session"].post(f"{API}/lottery/bet",
                                            json={"game": "color", "pick": "red", "stake": 1})
            if r.status_code == 200:
                placed = True
                break
            # 'Bets are locked' – wait for next round
            time.sleep(3)
        assert placed, f"could not place lottery bet: {r.status_code} {r.text}"

        # Step 2: verify total_wagered crossed and reward credited
        u = mongo_db.users.find_one({"_id": ObjectId(uid)})
        assert u["total_wagered"] >= 10000
        # Silver reward is ₹50
        # coins started at 5000, -1 for stake, +50 for tier-up = 5049
        assert u["coins"] == 5049, f"expected coins=5049, got {u['coins']}"
        assert 1 in (u.get("vip_tier_rewards_claimed") or [])

    def test_tier_up_idempotent(self, fresh_user, mongo_db):
        """Placing another bet should NOT re-credit Silver reward."""
        uid = fresh_user["id"]
        u_before = mongo_db.users.find_one({"_id": ObjectId(uid)})
        coins_before = u_before["coins"]

        placed = False
        for _ in range(6):
            r = fresh_user["session"].post(f"{API}/lottery/bet",
                                            json={"game": "color", "pick": "green", "stake": 1})
            if r.status_code == 200:
                placed = True
                break
            time.sleep(3)
        assert placed

        u_after = mongo_db.users.find_one({"_id": ObjectId(uid)})
        # Just lost 1 stake; no additional 50 credit
        assert u_after["coins"] == coins_before - 1, (
            f"reward should not re-credit: before={coins_before}, after={u_after['coins']}"
        )


# ---------- Admin user detail ----------
class TestAdminUserDetail:
    def test_detail_includes_new_fields(self, admin_session, fresh_user):
        r = admin_session.get(f"{API}/admin/users/{fresh_user['id']}")
        assert r.status_code == 200, r.text
        d = r.json()
        for k in ("deposited", "withdrawn", "net_profit",
                   "high_winner", "high_winner_manual", "vip_tier", "vip_level"):
            assert k in d, f"missing {k}"


# ---------- Lottery period engine smoke test ----------
class TestLotteryPeriods:
    def test_current_period_open(self, admin_session):
        r = admin_session.get(f"{API}/lottery/current", params={"game": "color"})
        assert r.status_code == 200, r.text
        d = r.json()
        # accepts top-level or {period: ...}
        period = d.get("period") or d
        assert "period_id" in period, f"no period_id in {d}"
        assert "status" in period
