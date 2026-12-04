# Iteration 32: multi-replica hardening — leader lock, lottery settle-once, SSE relay,
# admin N+1 rewrites (shape), GAME_RTP DB sync, regression smoke.
import json
import os
import threading
import time
import uuid
from datetime import datetime, timezone, timedelta

import pytest
import requests
from bson import ObjectId
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"
FRONTEND_URL = os.environ["FRONTEND_URL"].rstrip("/")
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
CREATED_USERS, CREATED_EVENTS, CREATED_PAY = [], [], []
STATE = {}


def _login(email, pw):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    s.headers["Authorization"] = f"Bearer {r.json()['token']}"
    s.token = r.json()["token"]
    s.user = r.json()["user"]
    return s


@pytest.fixture(scope="module")
def admin():
    return _login("admin@coinclash.io", "admin123")


@pytest.fixture(scope="module")
def player():
    return _login("player@coinclash.io", "player123")


@pytest.fixture(scope="module")
def tuser():
    tag = uuid.uuid4().hex[:8]
    email = f"test_{tag}@example.com"
    r = requests.post(f"{API}/auth/register", json={"email": email, "username": f"TEST_{tag}",
                                                    "password": "Testpass123!"})
    assert r.status_code in (200, 201), r.text
    uid = r.json()["user"]["id"]
    CREATED_USERS.append(uid)
    mdb.users.update_one({"_id": ObjectId(uid)}, {"$set": {"coins": 5000}})
    return _login(email, "Testpass123!")


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    rtp_before = (mdb.settings.find_one({"_id": "game_rtp"}) or {}).get("values", {})
    STATE["rtp_before"] = rtp_before
    yield
    s = _login("admin@coinclash.io", "admin123")
    if rtp_before:
        s.put(f"{API}/admin/game-rtp", json={"values": rtp_before})
    for e in CREATED_EVENTS:
        mdb.events.delete_one({"_id": e})
    for p in CREATED_PAY:
        mdb.manual_payments.delete_one({"_id": ObjectId(p)})
    for u in CREATED_USERS:
        mdb.lottery_bets.delete_many({"user_id": u})
        mdb.notifications.delete_many({"recipient_id": u})
        mdb.notifications.delete_many({"user_id": u})
        mdb.commission_ledger.delete_many({"from_user_id": u})
        mdb.users.delete_one({"_id": ObjectId(u)})


class SSECollector(threading.Thread):
    def __init__(self, token, seconds):
        super().__init__(daemon=True)
        self.token, self.seconds, self.events, self.error = token, seconds, [], None

    def run(self):
        try:
            with requests.get(f"{API}/events", params={"token": self.token}, stream=True,
                              timeout=(10, 10), headers={"Accept": "text/event-stream"}) as r:
                self.status = r.status_code
                end = time.time() + self.seconds
                for line in r.iter_lines(decode_unicode=True):
                    if line and line.startswith("data: "):
                        self.events.append(json.loads(line[6:]))
                    if time.time() > end:
                        break
        except Exception as e:  # noqa
            self.error = repr(e)


# ---------- Leader lock ----------
class TestLeaderLock:
    def test_lock_held_and_renewed(self):
        a = mdb.locks.find_one({"_id": "scheduler"})
        assert a and a.get("owner")
        exp1 = a["expires_at"].replace(tzinfo=timezone.utc)
        assert exp1 > datetime.now(timezone.utc)
        time.sleep(11)
        b = mdb.locks.find_one({"_id": "scheduler"})
        assert b["owner"] == a["owner"]
        assert b["expires_at"].replace(tzinfo=timezone.utc) > exp1


# ---------- Lottery engine ----------
class TestLotteryEngine:
    @pytest.mark.parametrize("game,dur", [("color", 30), ("number", 15)])
    def test_current_period(self, player, game, dur):
        r = player.get(f"{API}/lottery/current", params={"game": game})
        assert r.status_code == 200, r.text
        p = r.json()["period"]
        st = datetime.fromisoformat(p["started_at"])
        en = datetime.fromisoformat(p["ends_at"])
        assert (en - st).total_seconds() == dur
        assert p["game"] == game and p["status"] in ("open", "locked")

    @pytest.mark.parametrize("game", ["color", "number"])
    def test_history_settles_on_schedule(self, player, game):
        r = player.get(f"{API}/lottery/history", params={"game": game, "limit": 5})
        assert r.status_code == 200, r.text
        items = r.json()["periods"]
        assert items, r.json().keys()
        last_end = datetime.fromisoformat(items[0]["ended_at"]).replace(tzinfo=timezone.utc)
        lag = (datetime.now(timezone.utc) - last_end).total_seconds()
        dur = 30 if game == "color" else 15
        assert lag < dur + 5, f"last settled period ended {lag}s ago"
        assert all(i["secret"] is not None for i in items)


def _wait_open(sess, game):
    for _ in range(40):
        p = sess.get(f"{API}/lottery/current", params={"game": game}).json()["period"]
        if p["status"] == "open" and p["seconds_to_lock"] >= 3:
            return p
        time.sleep(1)
    raise AssertionError("no open period")


def _wait_settled(pid, timeout=45):
    for _ in range(timeout):
        p = mdb.periods.find_one({"period_id": pid})
        if p and p["status"] == "settled" and p.get("secret") is not None:
            if mdb.lottery_bets.count_documents({"period_id": pid, "settled": False}) == 0:
                return p
        time.sleep(1)
    raise AssertionError(f"period {pid} not settled")


class TestLotterySettleOnce:
    def test_number_all_digits_settle_once_with_sse(self, tuser):
        uid = tuser.user["id"]
        sse = SSECollector(tuser.token, 40)
        sse.start()
        time.sleep(2)
        p = _wait_open(tuser, "number")
        before = mdb.users.find_one({"_id": ObjectId(uid)})["coins"]
        for d in range(10):
            r = tuser.post(f"{API}/lottery/bet", json={"game": "number", "pick": str(d), "stake": 10})
            assert r.status_code == 200, r.text
            assert r.json()["period"]["period_id"] == p["period_id"]
        pid = p["period_id"]
        per = _wait_settled(pid)
        time.sleep(3)
        bets = list(mdb.lottery_bets.find({"period_id": pid, "user_id": uid}))
        assert len(bets) == 10 and all(b["settled"] for b in bets)
        winners = [b for b in bets if b["won"]]
        assert len(winners) == 1 and winners[0]["pick"] == str(per["secret"])
        assert all(b["secret"] == per["secret"] for b in bets)
        total_payout = sum(b["payout"] for b in bets)
        assert winners[0]["base_payout"] == int(10 * winners[0]["pay_table"]["digit"])
        after = mdb.users.find_one({"_id": ObjectId(uid)})["coins"]
        assert after - before == total_payout - 100, (before, after, total_payout)
        # exactly one win notification for this period
        n = mdb.notifications.count_documents({"$or": [{"recipient_id": uid}, {"user_id": uid}],
                                               "payload.period_id": pid})
        assert n == 1, n
        # wait the collector & inspect SSE
        sse.join(45)
        assert sse.error is None, sse.error
        types = [e["type"] for e in sse.events]
        print("SSE types", {t: types.count(t) for t in set(types)})
        settled = [e for e in sse.events if e["type"] == "period_settled"]
        ids = [e["payload"]["period_id"] for e in settled]
        assert pid in ids, ids
        assert len(ids) == len(set(ids)), f"duplicate period_settled: {ids}"
        assert any(e["type"] == "period_open" for e in sse.events)
        STATE["tuser_pid"] = pid

    def test_player_single_bet_history(self, player):
        uid = player.user["id"]
        p = _wait_open(player, "number")
        before = mdb.users.find_one({"_id": ObjectId(uid)})["coins"]
        r = player.post(f"{API}/lottery/bet", json={"game": "number", "pick": "7", "stake": 10})
        assert r.status_code == 200, r.text
        pid = p["period_id"]
        per = _wait_settled(pid)
        time.sleep(2)
        b = mdb.lottery_bets.find_one({"period_id": pid, "user_id": uid})
        assert b["settled"] is True
        after = mdb.users.find_one({"_id": ObjectId(uid)})["coins"]
        assert after - before == b["payout"] - 10, (before, after, b["payout"])
        h = player.get(f"{API}/lottery/history", params={"game": "number", "limit": 10}).json()
        assert any(i["period_id"] == pid and i["secret"] == per["secret"] for i in h["periods"])

    def test_mongo_integrity_recent_periods(self):
        since = datetime.now(timezone.utc) - timedelta(minutes=30)
        periods = list(mdb.periods.find({"status": "settled", "ends_at": {"$gte": since}}))
        assert len(periods) > 10
        bad = [p["period_id"] for p in periods if p.get("secret") is None]
        assert not bad, bad
        pids = [p["period_id"] for p in periods]
        unsettled = mdb.lottery_bets.count_documents({"period_id": {"$in": pids}, "settled": False})
        assert unsettled == 0
        # each bet's stored secret equals its period secret
        sec = {p["period_id"]: p["secret"] for p in periods}
        mism = [b["_id"] for b in mdb.lottery_bets.find({"period_id": {"$in": pids}})
                if b.get("secret") != sec[b["period_id"]]]
        assert not mism, mism[:5]
        # unique period_id
        dup = list(mdb.periods.aggregate([{"$match": {"period_id": {"$in": pids}}},
                                          {"$group": {"_id": "$period_id", "n": {"$sum": 1}}},
                                          {"$match": {"n": {"$gt": 1}}}]))
        assert not dup


# ---------- SSE relay from a "second replica" ----------
class TestSSERelay:
    def test_foreign_origin_event_relayed_once(self, player):
        sse = SSECollector(player.token, 12)
        sse.start()
        time.sleep(3)
        marker = uuid.uuid4().hex
        res = mdb.events.insert_one({"origin": "TEST_other_replica", "at": datetime.now(timezone.utc),
                                     "msg": {"type": "TEST_relay", "payload": {"marker": marker},
                                             "ts": datetime.now(timezone.utc).isoformat()}})
        CREATED_EVENTS.append(res.inserted_id)
        sse.join(20)
        got = [e for e in sse.events if e["type"] == "TEST_relay" and e["payload"].get("marker") == marker]
        assert len(got) == 1, f"relay delivered {len(got)} times; err={sse.error}"

    def test_events_ttl_index(self):
        idx = [i for i in mdb.events.list_indexes() if i.get("expireAfterSeconds") is not None]
        assert idx and idx[0]["expireAfterSeconds"] == 600


# ---------- Admin endpoints shape ----------
class TestAdminEndpoints:
    def test_users_all(self, admin):
        t = time.time()
        r = admin.get(f"{API}/admin/users/all", params={"page": 1, "limit": 25, "sort": "net_profit"})
        el = time.time() - t
        assert r.status_code == 200, r.text
        d = r.json()
        print("users/all keys", list(d.keys()), "elapsed", round(el, 2))
        rows = d.get("users") or d.get("rows") or d.get("items")
        assert rows and len(rows) <= 25
        tot = d.get("total") if "total" in d else d.get("total_users")
        assert isinstance(tot, int) and tot >= len(rows)
        for k in ("deposited", "withdrawn", "net_profit", "coins", "high_winner"):
            assert k in rows[0]
        nps = [x["net_profit"] for x in rows]
        assert nps == sorted(nps, reverse=True)
        # parity with per-user aggregation
        for row in rows[:5]:
            dep = sum(p["amount"] for p in mdb.manual_payments.find({"user_id": row["id"], "status": "approved"}))
            wd = sum(w["amount"] for w in mdb.withdrawals.find({"user_id": row["id"], "status": "approved"}))
            assert row["deposited"] == int(dep) and row["withdrawn"] == int(wd)
            assert row["net_profit"] == row["coins"] + row["withdrawn"] - row["deposited"]
        assert el < 5

    def test_users_all_q_and_high_winners(self, admin):
        r = admin.get(f"{API}/admin/users/all", params={"q": "player", "limit": 25})
        assert r.status_code == 200
        rows = r.json().get("users") or r.json().get("rows") or r.json().get("items")
        assert any(x["email"] == "player@coinclash.io" for x in rows)
        r = admin.get(f"{API}/admin/users/all", params={"high_winners_only": "true", "limit": 50})
        assert r.status_code == 200
        rows = r.json().get("users") or r.json().get("rows") or r.json().get("items") or []
        assert all(x["high_winner"] for x in rows)

    def test_users_all_regex_special_chars(self, admin):
        r = admin.get(f"{API}/admin/users/all", params={"q": "(", "limit": 5})
        assert r.status_code in (200, 400), r.status_code

    def test_top_referrers(self, admin):
        r = admin.get(f"{API}/admin/top-referrers")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["base_url"] == FRONTEND_URL and "coinclash.cc" not in json.dumps(d)
        assert d["rows"]
        row = d["rows"][0]
        assert row["invite_link"].startswith(f"{FRONTEND_URL}/register?ref=")
        cnts = [x["invited_count"] for x in d["rows"]]
        assert cnts == sorted(cnts, reverse=True)

    def test_referral_tree(self, admin, player):
        t = time.time()
        r = admin.get(f"{API}/admin/referral-tree")
        el = time.time() - t
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["base_url"] == FRONTEND_URL and isinstance(d["tree"], list)

        def count(n):
            return 1 + sum(count(c) for c in n["children"])
        total = sum(count(n) for n in d["tree"])
        print("tree roots", len(d["tree"]), "nodes", total, "elapsed", round(el, 2))
        assert total <= 400 + 50
        r = admin.get(f"{API}/admin/referral-tree", params={"root_user_id": player.user["id"], "depth": 3})
        assert r.status_code == 200
        root = r.json()["tree"][0]
        assert root["id"] == player.user["id"] and "children" in root and "invite_link" in root
        assert admin.get(f"{API}/admin/referral-tree", params={"root_user_id": "bad"}).status_code == 404

    def test_subordinates(self, player):
        r = player.get(f"{API}/promotions/subordinates", params={"scope": "all", "limit": 50})
        assert r.status_code == 200, r.text
        d = r.json()
        assert {"items", "total", "skip", "limit"} <= set(d)
        if d["items"]:
            it = d["items"][0]
            for k in ("level", "total_recharge", "total_withdrawn", "commission_from", "username"):
                assert k in it
            assert all(i["level"] in (1, 2, 3) for i in d["items"])
        for sc in ("direct", "team"):
            assert player.get(f"{API}/promotions/subordinates", params={"scope": sc}).status_code == 200


# ---------- GAME_RTP ----------
class TestRtpSync:
    def test_put_then_payouts(self, admin):
        r = admin.put(f"{API}/admin/game-rtp", json={"values": {"quick": 0.95}})
        assert r.status_code == 200, r.text
        assert requests.get(f"{API}/games/payouts").json()["quick"] == 1.9
        r = admin.put(f"{API}/admin/game-rtp", json={"values": {"quick": 0.98}})
        assert r.status_code == 200
        assert requests.get(f"{API}/games/payouts").json()["quick"] == 1.96

    def test_db_written_by_other_replica_picked_up(self):
        mdb.settings.update_one({"_id": "game_rtp"}, {"$set": {"values.quick": 0.95}})
        try:
            ok = False
            for _ in range(26):
                if requests.get(f"{API}/games/payouts").json()["quick"] == 1.9:
                    ok = True
                    break
                time.sleep(1)
            assert ok, "RTP not reloaded from DB within ~25s"
        finally:
            mdb.settings.update_one({"_id": "game_rtp"}, {"$set": {"values.quick": 0.98}})
        for _ in range(26):
            if requests.get(f"{API}/games/payouts").json()["quick"] == 1.96:
                return
            time.sleep(1)
        raise AssertionError("RTP restore not picked up")


# ---------- Regression smoke ----------
class TestSmoke:
    def test_quickplay(self, player):
        r = player.post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 10, "choice": "heads"})
        assert r.status_code == 200, r.text

    def test_mines(self, player):
        r = player.post(f"{API}/games/mines/start", json={"stake": 10, "mines": 1})
        assert r.status_code == 200, r.text
        sid = r.json().get("session_id") or r.json().get("id")
        for idx in range(25):
            rv = player.post(f"{API}/games/mines/reveal", json={"session_id": sid, "index": idx})
            assert rv.status_code == 200, rv.text
            if rv.json().get("status") != "busted" and not rv.json().get("hit_mine") and not rv.json().get("bomb"):
                break
            r = player.post(f"{API}/games/mines/start", json={"stake": 10, "mines": 1})
            sid = r.json().get("session_id") or r.json().get("id")
        c = player.post(f"{API}/games/mines/cashout/{sid}")
        assert c.status_code == 200, c.text

    def test_plinko(self, player):
        r = player.post(f"{API}/games/plinko/play", json={"stake": 10, "rows": 8, "risk": "low"})
        assert r.status_code == 200, r.text

    def test_usdt_order(self, player):
        r = player.post(f"{API}/payments/usdt/order", json={"channel_id": "6a3e33d90c4ce5a7b9c02287", "amount": 10})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("address")
        CREATED_PAY.append(d["id"])

    def test_stuck(self, admin):
        r = admin.get(f"{API}/admin/payments/stuck")
        assert r.status_code == 200 and "count" in r.json()

    def test_ai_config_and_casino(self, player):
        r = requests.get(f"{API}/ai/support/config")
        assert r.status_code == 200 and "enabled" in r.json()
        c = player.get(f"{API}/casino/status")
        assert c.status_code == 200 and c.json()["enabled"] is False
