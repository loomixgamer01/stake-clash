# Iteration 31: per-game RTP admin, payouts/fairness scaling, player lookup, PnL lists,
# performing agents w/ withdrawal approve, admin invite link.
import os
import uuid
from datetime import datetime, timezone
import pytest
import requests
from pymongo import MongoClient
from bson import ObjectId
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
DEFAULTS = {"quick": 0.98, "mines": 0.97, "plinko": 0.97, "color": 0.90, "number": 0.90, "aviator": 0.97}
CREATED_USERS, CREATED_PAY, CREATED_WD = [], [], []


def _login(email, pw):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    s.headers["Authorization"] = f"Bearer {r.json()['token']}"
    return s


@pytest.fixture(scope="module")
def admin():
    return _login("admin@coinclash.io", "admin123")


@pytest.fixture(scope="module")
def player():
    return _login("player@coinclash.io", "player123")


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    requests.Session()
    s = _login("admin@coinclash.io", "admin123")
    s.put(f"{API}/admin/game-rtp", json={"values": DEFAULTS})
    for w in CREATED_WD:
        mdb.withdrawals.delete_one({"_id": ObjectId(w)})
        mdb.notifications.delete_many({"data.withdrawal_test": w})
    for p in CREATED_PAY:
        mdb.manual_payments.delete_one({"_id": ObjectId(p)})
    for u in CREATED_USERS:
        mdb.users.delete_one({"_id": ObjectId(u)})
        mdb.notifications.delete_many({"user_id": u})


def _register(ref):
    tag = uuid.uuid4().hex[:8]
    r = requests.post(f"{API}/auth/register", json={
        "email": f"test_{tag}@example.com", "username": f"TEST_{tag}", "password": "Testpass123!",
        "referral_code": ref})
    assert r.status_code in (200, 201), r.text
    u = r.json()["user"]
    CREATED_USERS.append(u["id"])
    return u


# ---------- Game RTP admin ----------
class TestGameRtp:
    def test_get(self, admin):
        r = admin.get(f"{API}/admin/game-rtp")
        assert r.status_code == 200
        d = r.json()
        assert set(d["values"]) == set(DEFAULTS)
        assert d["defaults"] == DEFAULTS
        assert d["min"] == 0.7 and d["max"] == 0.99
        assert set(d["labels"]) == set(DEFAULTS)

    def test_player_forbidden(self, player):
        assert player.get(f"{API}/admin/game-rtp").status_code == 403
        assert player.put(f"{API}/admin/game-rtp", json={"values": {"color": 0.95}}).status_code == 403

    def test_validation(self, admin):
        for v in (0.65, 0.995, 1.2):
            assert admin.put(f"{API}/admin/game-rtp", json={"values": {"color": v}}).status_code == 400
        assert admin.put(f"{API}/admin/game-rtp", json={"values": {"poker": 0.9}}).status_code == 400

    def test_color_096_payouts_fairness_audit(self, admin):
        r = admin.put(f"{API}/admin/game-rtp", json={"values": {"color": 0.96}})
        assert r.status_code == 200 and r.json()["values"]["color"] == 0.96
        p = requests.get(f"{API}/games/payouts").json()
        c = p["color"]
        assert (c["red"], c["violet"], c["big"], c["digit"]) == (2.4, 4.8, 1.92, 9.6), c
        f = requests.get(f"{API}/fairness").json()
        color_rows = [g for g in f["games"] if g["game"].startswith("Color")]
        assert color_rows and all(abs(g["rtp_pct"] - 96) < 0.01 for g in color_rows), color_rows
        logs = admin.get(f"{API}/admin/audit-logs", params={"action": "game_rtp_update"}).json()
        items = logs.get("items", logs if isinstance(logs, list) else [])
        assert any(i.get("action") == "game_rtp_update" for i in items)
        assert mdb.settings.find_one({"_id": "game_rtp"})["values"]["color"] == 0.96

    def test_quick_095_coinflip(self, admin, player):
        assert admin.put(f"{API}/admin/game-rtp", json={"values": {"quick": 0.95}}).status_code == 200
        assert requests.get(f"{API}/games/payouts").json()["quick"] == 1.9
        won = None
        for _ in range(12):
            r = player.post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 100, "choice": "heads"})
            assert r.status_code == 200, r.text
            b = r.json()["bet"]
            if b.get("winner_username") == "player" or (b.get("winner_id") and b.get("winner_id") == b.get("creator_id")):
                won = b
                break
        assert won is not None, "no win in 12 flips"
        assert won["payout"] == 190, won

    def test_plinko_scales(self, admin):
        base = requests.get(f"{API}/games/plinko/table", params={"rows": 8, "risk": "low"}).json()["table"]
        assert admin.put(f"{API}/admin/game-rtp", json={"values": {"plinko": 0.80}}).status_code == 200
        low = requests.get(f"{API}/games/plinko/table", params={"rows": 8, "risk": "low"}).json()["table"]
        ratio = max(base) and (low[0] / base[0])
        assert abs(ratio - 0.80 / 0.97) < 0.02, (base, low)

    def test_mines_scales(self, admin, player):
        assert admin.put(f"{API}/admin/game-rtp", json={"values": {"mines": 0.80}}).status_code == 200
        r = player.post(f"{API}/games/mines/start", json={"stake": 10, "mines": 1})
        assert r.status_code == 200, r.text
        sid = r.json().get("session_id") or r.json().get("id") or r.json()["session"]["id"]
        rv = player.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": 0})
        assert rv.status_code == 200, rv.text
        d = rv.json()
        if not d.get("safe"):
            pytest.skip("hit mine on first tile")
        mult = d.get("multiplier") or d.get("current_multiplier")
        assert abs(mult - round(25 / 24 * 0.80, 4)) < 0.001, d
        player.post(f"{API}/games/mines/cashout/{sid}")

    def test_reset_defaults(self, admin):
        r = admin.put(f"{API}/admin/game-rtp", json={"values": DEFAULTS})
        assert r.status_code == 200 and r.json()["values"] == DEFAULTS
        p = requests.get(f"{API}/games/payouts").json()
        assert p["quick"] == 1.96 and p["color"]["red"] == 2.25 and p["number"]["digit"] == 9.0


# ---------- Player lookup ----------
class TestLookup:
    KEYS = ["balance", "deposits", "deposit_count", "withdrawals", "withdraw_pending", "cash_net",
            "wagered", "plays", "game_net", "referred_by", "direct_referrals"]

    def test_uid(self, admin):
        r = admin.get(f"{API}/admin/players/lookup", params={"q": "9DD97C89"})
        assert r.status_code == 200
        items = r.json()["items"]
        it = next(i for i in items if i["uid"] == "9DD97C89")
        assert it["email"] == "player@coinclash.io"
        for k in self.KEYS:
            assert k in it, k

    def test_username_email(self, admin):
        a = admin.get(f"{API}/admin/players/lookup", params={"q": "playe"}).json()["items"]
        assert any(i["email"] == "player@coinclash.io" for i in a)
        b = admin.get(f"{API}/admin/players/lookup", params={"q": "player@coinclash"}).json()["items"]
        assert any(i["uid"] == "9DD97C89" for i in b)

    def test_short_and_forbidden(self, admin, player):
        assert admin.get(f"{API}/admin/players/lookup", params={"q": "p"}).status_code == 400
        assert player.get(f"{API}/admin/players/lookup", params={"q": "player"}).status_code == 403


# ---------- PnL ----------
class TestPnl:
    @pytest.mark.parametrize("days", [7, 30, 0])
    def test_pnl(self, admin, days):
        r = admin.get(f"{API}/admin/players/pnl", params={"days": days})
        assert r.status_code == 200
        d = r.json()
        for k in ("winners", "losers", "platform_game_profit", "players_up", "players_down"):
            assert k in d
        assert all(w["net"] > 0 for w in d["winners"])
        assert all(l["net"] < 0 for l in d["losers"])
        nets = [w["net"] for w in d["winners"]]
        assert nets == sorted(nets, reverse=True)
        assert not any(x["username"] == "?" for x in d["winners"] + d["losers"])
        demo = {str(u["_id"]) for u in mdb.users.find({"is_demo": True}, {"_id": 1})}
        assert not any(x["id"] in demo for x in d["winners"] + d["losers"])

    def test_pnl_forbidden(self, player):
        assert player.get(f"{API}/admin/players/pnl").status_code == 403


# ---------- Performing agents ----------
class TestPerformingAgents:
    def test_flow(self, admin, player):
        me = player.get(f"{API}/auth/me").json()
        me = me.get("user", me)
        code, pid = me["referral_code"], me["id"]
        member = _register(code)
        res = mdb.manual_payments.insert_one({
            "user_id": member["id"], "username": member["username"], "channel_id": "test", "channel_name": "TEST",
            "amount": 100, "currency": "inr", "utr": f"TEST{uuid.uuid4().hex[:10]}", "status": "approved",
            "created_at": datetime.now(timezone.utc)})
        CREATED_PAY.append(str(res.inserted_id))
        w = mdb.withdrawals.insert_one({
            "user_id": pid, "username": me["username"], "amount": 111, "currency": "inr", "method": "upi",
            "upi_id": "test@okaxis", "account_name": "Test User", "status": "pending", "is_demo": False,
            "created_at": datetime.now(timezone.utc)})
        wid = str(w.inserted_id)
        CREATED_WD.append(wid)
        r = admin.get(f"{API}/admin/agents/performing")
        assert r.status_code == 200
        d = r.json()
        assert "date" in d
        ag = next((i for i in d["items"] if i["id"] == pid), None)
        assert ag, d
        assert ag["depositing_members"] >= 1 and ag["first_deposits"] >= 1
        assert any(p["id"] == wid for p in ag["pending_withdrawals"])
        a = admin.post(f"{API}/admin/withdrawals/{wid}/approve", json={"note": "TEST", "paid_utr": "TESTUTR123"})
        assert a.status_code == 200, a.text
        assert mdb.withdrawals.find_one({"_id": ObjectId(wid)})["status"] == "approved"
        r2 = admin.get(f"{API}/admin/agents/performing").json()
        ag2 = next((i for i in r2["items"] if i["id"] == pid), None)
        assert ag2 and not any(p["id"] == wid for p in ag2["pending_withdrawals"])

    def test_forbidden(self, player):
        assert player.get(f"{API}/admin/agents/performing").status_code == 403


# ---------- Invite link ----------
class TestInvite:
    def test_invite(self, admin):
        r = admin.get(f"{API}/admin/invite-link")
        assert r.status_code == 200
        d = r.json()
        assert d["code"] and d["url"].endswith(f"/register?ref={d['code']}")
        before = d["signups"]
        u = _register(d["code"])
        adm = mdb.users.find_one({"email": "admin@coinclash.io"})
        assert mdb.users.find_one({"_id": ObjectId(u["id"])})["referred_by_user_id"] == str(adm["_id"])
        assert admin.get(f"{API}/admin/invite-link").json()["signups"] == before + 1
