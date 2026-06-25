"""
Iteration 4 backend tests:
- Quick play vs house bot (coinflip + numberguess) with RTP applied
- Number guess accept+pick flow (replaces pick-at-creation)
- Admin settings (RTP), admin stats, seed-demos
- INR coin packs
- Bot-seeded open bets visible in lobby
"""
import os
import time
import uuid
import requests
import pytest

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "admin@coinclash.io"
ADMIN_PASSWORD = "admin123"


def _register():
    suffix = uuid.uuid4().hex[:8]
    email = f"TEST_iter4_{suffix}@coinclash.io"
    username = f"TEST{suffix}"
    s = requests.Session()
    r = s.post(f"{API}/auth/register", json={
        "email": email, "username": username, "password": "Passw0rd!"
    })
    assert r.status_code == 200, r.text
    return s, r.json()["user"], r.json()["token"]


def _login_admin():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    return s, r.json()["user"], r.json()["token"]


@pytest.fixture(scope="module")
def admin_session():
    s, u, t = _login_admin()
    # Ensure RTP is set to a known value at start
    s.put(f"{API}/admin/settings", json={"rtp": 0.98})
    yield s, u, t


@pytest.fixture
def user_a():
    return _register()


@pytest.fixture
def user_b():
    return _register()


# --- Coin packs (INR) ---
class TestCoinPacks:
    def test_packs_inr(self):
        r = requests.get(f"{API}/coin-packs")
        assert r.status_code == 200
        packs = {p["id"]: p for p in r.json()["packs"]}
        assert set(packs.keys()) == {"starter", "rookie", "pro", "whale"}
        # Verify INR amounts
        assert packs["starter"]["coins"] == 100
        assert packs["rookie"]["coins"] == 525
        assert packs["pro"]["coins"] == 1100
        assert packs["whale"]["coins"] == 5750
        assert packs["starter"]["amount"] == 100.0


# --- Quickplay vs house bot ---
class TestQuickplay:
    def test_quickplay_coinflip_settles_with_rtp(self, admin_session, user_a):
        # ensure rtp known
        adm_s, _, _ = admin_session
        adm_s.put(f"{API}/admin/settings", json={"rtp": 0.98})
        s, u, _ = user_a
        start_coins = u["coins"]
        r = s.post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 100, "choice": "heads"})
        assert r.status_code == 200, r.text
        bet = r.json()["bet"]
        assert bet["status"] == "completed"
        assert bet["is_quickplay"] is True
        assert bet["rtp"] == 0.98
        # If win: payout = floor(200*0.98) = 196, house_rake = 4
        # If loss: payout = 196, house_rake = 4 (rake same; winner just gets it)
        # If draw: payout 0, house_rake 0
        if not bet.get("is_draw"):
            assert bet["payout"] == 196
            assert bet["house_rake"] == 4
        # Verify coin balance delta
        me = s.get(f"{API}/auth/me").json()["user"]
        if bet.get("is_draw"):
            assert me["coins"] == start_coins
        elif bet["winner_username"] == u["username"]:
            # +payout - stake (stake was deducted)
            assert me["coins"] == start_coins - 100 + 196
        else:
            assert me["coins"] == start_coins - 100

    def test_quickplay_numberguess(self, user_a):
        s, u, _ = user_a
        r = s.post(f"{API}/bets/quickplay", json={"game": "numberguess", "stake": 50, "choice": "42"})
        assert r.status_code == 200, r.text
        bet = r.json()["bet"]
        assert bet["status"] == "completed"
        assert bet["creator_choice"] == "42"
        # bot picks different number 1..100
        assert bet["opponent_choice"] != "42"
        assert 1 <= int(bet["opponent_choice"]) <= 100

    def test_quickplay_invalid_choice(self, user_a):
        s, *_ = user_a
        r = s.post(f"{API}/bets/quickplay", json={"game": "coinflip", "stake": 10, "choice": "blue"})
        assert r.status_code == 400


# --- Numberguess invite + accept + pick flow ---
class TestNumberguessFlow:
    def test_create_without_invite_fails(self, user_a):
        s, *_ = user_a
        r = s.post(f"{API}/bets", json={"game": "numberguess", "stake": 100})
        assert r.status_code == 400
        assert "invit" in r.json()["detail"].lower()

    def test_create_with_invite_no_creator_choice(self, user_a, user_b):
        s_a, u_a, _ = user_a
        _, u_b, _ = user_b
        r = s_a.post(f"{API}/bets", json={
            "game": "numberguess", "stake": 100, "invited_username": u_b["username"],
        })
        assert r.status_code == 200, r.text
        bet = r.json()["bet"]
        assert bet["status"] == "open"
        assert bet["creator_choice"] is None
        assert bet["invited_username"] == u_b["username"]

    def test_join_on_numberguess_rejected(self, user_a, user_b):
        s_a, _, _ = user_a
        s_b, u_b, _ = user_b
        bet = s_a.post(f"{API}/bets", json={
            "game": "numberguess", "stake": 50, "invited_username": u_b["username"]
        }).json()["bet"]
        r = s_b.post(f"{API}/bets/{bet['id']}/join")
        assert r.status_code == 400
        assert "accept" in r.json()["detail"].lower()

    def test_accept_forbidden_for_non_invitee(self, user_a, user_b):
        s_a, _, _ = user_a
        s_b, u_b, _ = user_b
        s_c, u_c, _ = _register()
        bet = s_a.post(f"{API}/bets", json={
            "game": "numberguess", "stake": 50, "invited_username": u_b["username"]
        }).json()["bet"]
        r = s_c.post(f"{API}/bets/{bet['id']}/accept")
        assert r.status_code == 403

    def test_full_accept_pick_settle_flow(self, user_a, user_b):
        s_a, u_a, _ = user_a
        s_b, u_b, _ = user_b
        a_start = u_a["coins"]
        b_start = u_b["coins"]
        bet = s_a.post(f"{API}/bets", json={
            "game": "numberguess", "stake": 100, "invited_username": u_b["username"]
        }).json()["bet"]
        bid = bet["id"]
        # creator's stake already deducted
        me_a = s_a.get(f"{API}/auth/me").json()["user"]
        assert me_a["coins"] == a_start - 100

        # Accept by invitee
        r = s_b.post(f"{API}/bets/{bid}/accept")
        assert r.status_code == 200, r.text
        accepted = r.json()["bet"]
        assert accepted["status"] == "picking"
        me_b = s_b.get(f"{API}/auth/me").json()["user"]
        assert me_b["coins"] == b_start - 100

        # As non-participant: choices hidden
        s_c, _, _ = _register()
        view_c = s_c.get(f"{API}/bets/{bid}").json()["bet"]
        assert view_c["creator_choice"] is None
        assert view_c["opponent_choice"] is None

        # Creator picks 30
        r = s_a.post(f"{API}/bets/{bid}/pick", json={"number": 30})
        assert r.status_code == 200
        # Creator sees own choice; opponent's still null
        view_a = s_a.get(f"{API}/bets/{bid}").json()["bet"]
        assert view_a["creator_choice"] == "30"
        assert view_a["opponent_choice"] is None
        assert view_a["creator_pick_locked"] is True
        assert view_a["opponent_pick_locked"] is False
        # Opponent sees own as null and creator's still hidden
        view_b = s_b.get(f"{API}/bets/{bid}").json()["bet"]
        assert view_b["creator_choice"] is None
        assert view_b["creator_pick_locked"] is True

        # Creator picks again -> 400 (already picked)
        r = s_a.post(f"{API}/bets/{bid}/pick", json={"number": 50})
        assert r.status_code == 400

        # Non-participant pick -> 403
        r = s_c.post(f"{API}/bets/{bid}/pick", json={"number": 1})
        assert r.status_code == 403

        # Opponent picks 70 -> auto settle
        r = s_b.post(f"{API}/bets/{bid}/pick", json={"number": 70})
        assert r.status_code == 200
        settled = r.json()["bet"]
        assert settled["status"] == "completed"
        assert settled["secret"] is not None
        assert settled["creator_choice"] == "30"
        assert settled["opponent_choice"] == "70"

    def test_pick_when_not_in_picking_phase(self, user_a, user_b):
        s_a, _, _ = user_a
        _, u_b, _ = user_b
        bet = s_a.post(f"{API}/bets", json={
            "game": "numberguess", "stake": 50, "invited_username": u_b["username"]
        }).json()["bet"]
        # Status still open (no accept yet)
        r = s_a.post(f"{API}/bets/{bet['id']}/pick", json={"number": 5})
        assert r.status_code == 400


# --- Admin ---
class TestAdmin:
    def test_get_settings(self, admin_session):
        s, *_ = admin_session
        r = s.get(f"{API}/admin/settings")
        assert r.status_code == 200
        data = r.json()
        assert "rtp" in data
        assert data["default_rtp"] == 0.98
        assert data["currency"] == "inr"

    def test_non_admin_blocked(self, user_a):
        s, *_ = user_a
        assert s.get(f"{API}/admin/settings").status_code == 403
        assert s.put(f"{API}/admin/settings", json={"rtp": 0.9}).status_code == 403
        assert s.get(f"{API}/admin/stats").status_code == 403
        assert s.post(f"{API}/admin/seed-demos").status_code == 403

    def test_update_rtp_and_new_bet_uses_it(self, admin_session, user_a):
        s_adm, *_ = admin_session
        r = s_adm.put(f"{API}/admin/settings", json={"rtp": 0.95})
        assert r.status_code == 200
        assert r.json()["rtp"] == 0.95
        # Persist check
        r = s_adm.get(f"{API}/admin/settings")
        assert r.json()["rtp"] == 0.95

        s, *_ = user_a
        bet = s.post(f"{API}/bets/quickplay", json={
            "game": "coinflip", "stake": 100, "choice": "heads"
        }).json()["bet"]
        assert bet["rtp"] == 0.95
        if not bet.get("is_draw"):
            # payout = floor(200*0.95) = 190
            assert bet["payout"] == 190
            assert bet["house_rake"] == 10

        # restore
        s_adm.put(f"{API}/admin/settings", json={"rtp": 0.98})

    def test_stats(self, admin_session):
        s, *_ = admin_session
        r = s.get(f"{API}/admin/stats")
        assert r.status_code == 200, r.text
        data = r.json()
        assert "stats" in data and "recent_bets" in data
        stats = data["stats"]
        for k in ("users", "bets_total", "house_rake_total", "coins_in_circulation", "rtp"):
            assert k in stats
        assert isinstance(data["recent_bets"], list)

    def test_seed_demos_idempotent(self, admin_session):
        s, *_ = admin_session
        r1 = s.post(f"{API}/admin/seed-demos")
        assert r1.status_code == 200
        r2 = s.post(f"{API}/admin/seed-demos")
        assert r2.status_code == 200


# --- House bot bets visible in lobby ---
class TestHouseBotInLobby:
    def test_lobby_includes_house_bets(self, user_a, admin_session):
        s_adm, *_ = admin_session
        s_adm.post(f"{API}/admin/seed-demos")  # ensure seeded
        s, *_ = user_a
        r = s.get(f"{API}/bets?scope=open&limit=100")
        assert r.status_code == 200
        bets = r.json()["bets"]
        house_bets = [b for b in bets if b.get("creator_username") == "house"]
        assert len(house_bets) >= 1, "Expected house bot bets in open lobby"
        # Should be coinflip type
        for b in house_bets:
            assert b["game"] == "coinflip"
            assert b["status"] == "open"
