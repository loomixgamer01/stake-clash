# Iteration 23: fairness (rigging removal), public /fairness, removed endpoints, presence/ticker,
# USDT TRC-20/BEP-20 channel validation + manual submit validation.
import os
import uuid
import time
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

BEP_ADDR = "0x777d3268daa0912d085b1f8c9cedeaf50e59e56c"
TRC_ADDR = "TMvAPeezfzDVXmxrErPdpQoY53nhfY9WD8"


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


@pytest.fixture(scope="module")
def fresh():
    u = "TEST_f" + uuid.uuid4().hex[:8]
    s = requests.Session()
    r = s.post(f"{API}/auth/register", json={"email": f"{u.lower()}@example.com", "username": u, "password": "Passw0rd123"})
    assert r.status_code in (200, 201), r.text
    s.headers["Authorization"] = f"Bearer {r.json()['token']}"
    mdb.users.update_one({"username": u}, {"$set": {"coins": 100000}})
    yield s
    uid = mdb.users.find_one({"username": u})["_id"]
    mdb.bets.delete_many({"creator_id": str(uid)})
    mdb.game_plays.delete_many({"user_id": str(uid)})
    mdb.mines_sessions.delete_many({"user_id": str(uid)})
    mdb.users.delete_one({"_id": uid})


def _fresh_user():
    u = "TEST_m" + uuid.uuid4().hex[:8]
    s = requests.Session()
    r = s.post(f"{API}/auth/register", json={"email": f"{u.lower()}@example.com", "username": u, "password": "Passw0rd123"})
    assert r.status_code in (200, 201), r.text
    s.headers["Authorization"] = f"Bearer {r.json()['token']}"
    mdb.users.update_one({"username": u}, {"$set": {"coins": 1000}})
    return u, s


# --- Fairness statistics ---
class TestFairStats:
    def test_coinflip_fresh_user_fair(self, fresh):
        wins = []
        for i in range(150):
            r = fresh.post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 1, "choice": "heads"})
            assert r.status_code == 200, r.text
            b = r.json()["bet"]
            wins.append(b.get("winner_username") == b.get("creator_username"))
        rate = sum(wins) / len(wins)
        print(f"coinflip first3={wins[:3]} rate={rate:.3f}")
        assert 0.35 <= rate <= 0.65

    def test_first3_not_forced_across_users(self):
        # 6 fresh users x 3 plays: P(all 18 win | fair) ~ 4e-6
        total, won = 0, 0
        for _ in range(6):
            u, s = _fresh_user()
            for _ in range(3):
                b = s.post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 1, "choice": "tails"}).json()["bet"]
                total += 1
                won += b.get("winner_username") == u
            uid = mdb.users.find_one({"username": u})["_id"]
            mdb.bets.delete_many({"creator_id": str(uid)})
            mdb.users.delete_one({"_id": uid})
        print(f"first-3 wins {won}/{total}")
        assert won < total

    def test_aviator_2x(self, fresh):
        w = 0
        n = 200
        for _ in range(n):
            r = fresh.post(f"{API}/games/aviator/play", json={"stake": 1, "auto_cashout": 2.0})
            assert r.status_code == 200, r.text
            w += r.json()["won"]
        print(f"aviator 2x win rate {w/n:.3f}")
        assert 0.36 <= w / n <= 0.61

    def test_mines_first_reveal(self):
        # 10 mines => P(hit on first reveal) = 0.4; use fresh users each round
        hits, n = 0, 0
        for _ in range(4):
            u, s = _fresh_user()
            for _ in range(15):
                st = s.post(f"{API}/games/mines/start", json={"stake": 1, "mines": 10}).json()
                rv = s.post(f"{API}/games/mines/reveal", json={"session_id": st["session_id"], "index": 12}).json()
                n += 1
                hits += (not rv["safe"])
                if rv["safe"]:
                    s.post(f"{API}/games/mines/cashout/{st['session_id']}")
            uid = mdb.users.find_one({"username": u})["_id"]
            mdb.mines_sessions.delete_many({"user_id": str(uid)})
            mdb.users.delete_one({"_id": uid})
        print(f"mines first reveal hit {hits}/{n}")
        assert 0.2 <= hits / n <= 0.6

    def test_plinko_binomial(self, fresh):
        slots = []
        for _ in range(150):
            r = fresh.post(f"{API}/games/plinko/play", json={"stake": 1, "rows": 8, "risk": "low"})
            assert r.status_code == 200
            d = r.json()
            assert sum(d["path"]) == d["slot"]
            slots.append(d["slot"])
        mean = sum(slots) / len(slots)
        edge = sum(1 for s in slots if s in (0, 8))
        print(f"plinko mean={mean:.2f} edges={edge} hist={[slots.count(i) for i in range(9)]}")
        assert 3.5 <= mean <= 4.5
        assert edge <= 6  # expected 1.17


# --- Public fairness & spin odds ---
class TestFairnessEndpoint:
    def test_fairness_public(self):
        r = requests.get(f"{API}/fairness")
        assert r.status_code == 200
        d = r.json()
        assert "rng" in d and len(d["games"]) >= 10
        for g in d["games"]:
            assert g["rtp_pct"] < 100, g
        sw = d["spin_wheel"]
        assert sw["jackpot_500_pct"] == 1 and sw["near_490_498_pct"] == 2 and sw["small_1_15_pct"] == 97
        bs = [g for g in d["games"] if "Big / Small" in g["game"]][0]
        assert bs["payout"] == "1.96x"

    def test_spin_odds(self, player):
        r = player.get(f"{API}/spin/status")
        assert r.status_code == 200
        assert "jackpot_pct" in r.json()["odds"] and r.json()["odds"]["near_pct"] == 2


# --- Removed endpoints / fake social proof ---
class TestRemoved:
    @pytest.mark.parametrize("m,p", [("get", "/admin/game-config"), ("put", "/admin/game-config"),
                                     ("get", "/admin/lottery/live"), ("get", "/admin/lottery/upcoming"),
                                     ("post", "/admin/lottery/override"), ("get", "/admin/bot-inflation"),
                                     ("put", "/admin/bot-inflation")])
    def test_removed(self, admin, m, p):
        r = getattr(admin, m)(f"{API}{p}", json={})
        assert r.status_code in (404, 405), f"{p} -> {r.status_code}"

    def test_presence(self, player):
        d = player.get(f"{API}/presence").json()
        assert d["total_count"] == d["real_count"] and "fake_count" not in d

    def test_live_ticker(self):
        d = requests.get(f"{API}/live-ticker").json()
        assert all(i.get("real") is True for i in d["items"])

    def test_no_new_bot_lottery_bets(self):
        recent = mdb.periods.find({"status": "settled"}).sort([("_id", -1)]).limit(10)
        pids = [p["period_id"] for p in recent]
        assert mdb.lottery_bets.count_documents({"period_id": {"$in": pids}, "is_bot": True}) == 0

    def test_house_name(self, fresh):
        b = fresh.post(f"{API}/bets/quickplay", json={"game": "dice", "stake": 1, "choice": "high"}).json()["bet"]
        assert b["opponent_username"] == "Loomix House", b
        d = fresh.get(f"{API}/bets/{b['id']}").json()
        s = str(d)
        assert "Loomix House" in s and "'house'" not in s.lower()


# --- USDT channels ---
class TestUsdtChannels:
    created = []

    def _mk(self, admin, **kw):
        body = {"name": "TEST_usdt", "type": "manual_usdt", "enabled": False, "min_amount": 1, "max_amount": 1000}
        body.update(kw)
        r = admin.post(f"{API}/admin/payment-channels", json=body)
        if r.status_code == 200:
            cid = r.json().get("id") or r.json().get("channel", {}).get("id")
            TestUsdtChannels.created.append(cid)
        return r

    @pytest.mark.parametrize("kw", [
        {"usdt_network": "ERC-20", "usdt_address": BEP_ADDR},
        {"usdt_network": "BEP-20"},
        {"usdt_network": "BEP-20", "usdt_address": TRC_ADDR},
        {"usdt_network": "TRC-20", "usdt_address": BEP_ADDR},
        {"usdt_network": "TRC-20", "usdt_address": "Tabc"},
        {"usdt_network": "BEP-20", "usdt_address": "0x1234"},
    ])
    def test_invalid_channels(self, admin, kw):
        r = self._mk(admin, **kw)
        assert r.status_code == 422, r.text

    def test_valid_and_submit(self, admin, player):
        r = self._mk(admin, usdt_network="BEP-20", usdt_address=BEP_ADDR)
        assert r.status_code == 200, r.text
        bep_id = TestUsdtChannels.created[-1]
        assert bep_id
        r = self._mk(admin, usdt_network="TRC-20", usdt_address=TRC_ADDR, name="TEST_trc")
        assert r.status_code == 200, r.text
        trc_id = TestUsdtChannels.created[-1]
        # PUT with mismatch -> 422
        r = admin.put(f"{API}/admin/payment-channels/{bep_id}", json={"name": "TEST_usdt", "type": "manual_usdt",
                      "usdt_network": "BEP-20", "usdt_address": TRC_ADDR, "enabled": False})
        assert r.status_code == 422
        # enable both
        for cid, net, addr in ((bep_id, "BEP-20", BEP_ADDR), (trc_id, "TRC-20", TRC_ADDR)):
            r = admin.put(f"{API}/admin/payment-channels/{cid}", json={"name": "TEST_x", "type": "manual_usdt",
                          "usdt_network": net, "usdt_address": addr, "enabled": True, "min_amount": 1, "max_amount": 1000})
            assert r.status_code == 200, r.text
        fake = "AB" * 32
        # BEP-20: bad formats
        for bad in (fake, "0x" + "ab" * 31, "0x" + "zz" * 32):
            r = player.post(f"{API}/payments/manual/submit", json={"channel_id": bep_id, "amount": 5, "utr": bad})
            assert r.status_code == 400, (bad, r.text)
        # BEP-20 uppercase normalised
        r = player.post(f"{API}/payments/manual/submit", json={"channel_id": bep_id, "amount": 5, "utr": "0x" + fake})
        assert r.status_code == 200, r.text
        p = mdb.manual_payments.find_one({"_id": ObjectId(r.json()["id"])})
        assert p["utr"] == "0x" + fake.lower() and p["network"] == "BEP-20"
        # duplicate (different case) rejected
        r = player.post(f"{API}/payments/manual/submit", json={"channel_id": bep_id, "amount": 5, "utr": "0x" + fake.lower()})
        assert r.status_code == 400
        # TRC-20: must be 64 hex
        r = player.post(f"{API}/payments/manual/submit", json={"channel_id": trc_id, "amount": 5, "utr": "0x" + "cd" * 32})
        assert r.status_code == 400
        r = player.post(f"{API}/payments/manual/submit", json={"channel_id": trc_id, "amount": 5, "utr": "CD" * 32})
        assert r.status_code == 200, r.text
        p2 = mdb.manual_payments.find_one({"_id": ObjectId(r.json()["id"])})
        assert p2["network"] == "TRC-20"
        # duplicate cross-channel (case-insensitive) rejected
        r = player.post(f"{API}/payments/manual/submit", json={"channel_id": trc_id, "amount": 5, "utr": "cd" * 32})
        assert r.status_code == 400

    @classmethod
    def teardown_class(cls):
        ids = [c for c in cls.created if c]
        mdb.manual_payments.delete_many({"channel_id": {"$in": ids}})
        mdb.payment_channels.delete_many({"_id": {"$in": [ObjectId(c) for c in ids]}})
        mdb.payment_channels.delete_many({"name": {"$regex": "^TEST_"}})
