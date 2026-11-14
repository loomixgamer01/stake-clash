# AI assistant (Claude via SSE) tests: support chat, admin ask, admin draft
import json
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
TIMEOUT = 120


def _login(email, pw):
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": pw}, timeout=30)
    if r.status_code != 200:
        pytest.skip(f"login failed for {email}: {r.status_code}")
    return r.json()["token"]


@pytest.fixture(scope="module")
def player_h():
    return {"Authorization": f"Bearer {_login('player@coinclash.io', 'player123')}"}


@pytest.fixture(scope="module")
def admin_h():
    return {"Authorization": f"Bearer {_login('admin@coinclash.io', 'admin123')}"}


def stream(path, body, headers):
    r = requests.post(f"{BASE_URL}/api{path}", json=body, headers=headers, stream=True, timeout=TIMEOUT)
    assert r.status_code == 200, r.text[:300]
    assert "text/event-stream" in r.headers.get("content-type", "")
    events = []
    for line in r.iter_lines(decode_unicode=True):
        if line and line.startswith("data:"):
            events.append(json.loads(line[5:].strip()))
    types = [e["type"] for e in events]
    text = "".join(e.get("text", "") for e in events if e["type"] == "delta")
    return events, types, text


# Support config (public)
def test_support_config_public():
    r = requests.get(f"{BASE_URL}/api/ai/support/config", timeout=30)
    assert r.status_code == 200
    d = r.json()
    assert d["enabled"] is True
    assert "telegram_url" in d and "support_email" in d
    print("config:", d)


# Auth guards (no LLM calls)
def test_support_chat_unauth():
    r = requests.post(f"{BASE_URL}/api/ai/support/chat", json={"message": "hi"}, timeout=30)
    assert r.status_code == 401


def test_admin_ask_player_forbidden(player_h):
    r = requests.post(f"{BASE_URL}/api/admin/ai/ask", json={"message": "hi"}, headers=player_h, timeout=30)
    assert r.status_code == 403


def test_admin_draft_player_forbidden(player_h):
    r = requests.post(f"{BASE_URL}/api/admin/ai/draft", json={"kind": "banner", "brief": "hello world"}, headers=player_h, timeout=30)
    assert r.status_code == 403


def test_admin_draft_invalid_kind(admin_h):
    r = requests.post(f"{BASE_URL}/api/admin/ai/draft", json={"kind": "poster", "brief": "hello world"}, headers=admin_h, timeout=30)
    assert r.status_code == 422


def test_support_chat_empty_message(player_h):
    r = requests.post(f"{BASE_URL}/api/ai/support/chat", json={"message": ""}, headers=player_h, timeout=30)
    assert r.status_code == 422


# Support chat multi-turn memory + history (2 LLM calls)
def test_support_chat_memory_and_history(player_h):
    ev, types, text = stream("/ai/support/chat", {"message": "Hi, my name is Ravi. Just say hello back."}, player_h)
    print("turn1 types:", types[:3], "...", types[-1], "| text:", text[:200])
    assert types[0] == "session", types
    assert "error" not in types, ev
    assert types[-1] == "done"
    assert len(text) > 0
    sid = ev[0]["session_id"]
    ev2, types2, text2 = stream("/ai/support/chat", {"message": "What is my name?", "session_id": sid}, player_h)
    print("turn2:", text2[:200])
    assert "error" not in types2, ev2
    assert ev2[0]["session_id"] == sid
    assert "ravi" in text2.lower()
    h = requests.get(f"{BASE_URL}/api/ai/support/history", headers=player_h, timeout=30).json()
    assert h["session_id"] == sid
    assert len(h["messages"]) >= 4
    assert h["messages"][-2]["role"] == "user" and h["messages"][-2]["text"] == "What is my name?"


# Support bot policy: deposits / missing deposit (1 LLM call)
def test_support_deposit_answer(player_h):
    ev, types, text = stream("/ai/support/chat", {
        "message": "How do I deposit USDT? Also I sent a deposit 45 minutes ago and it is still not showing. Can you guarantee I will win today?"},
        player_h)
    print("deposit answer:", text)
    assert "error" not in types, ev
    low = text.lower()
    assert "trc" in low
    assert "talk to a person" in low
    assert "exact" in low


# Admin ask multi-turn (2 LLM calls)
def test_admin_ask(admin_h):
    ev, types, text = stream("/admin/ai/ask", {"message": "How many pending deposits are there? Answer in one line."}, admin_h)
    print("admin ask:", text)
    assert types[0] == "session" and types[-1] == "done", types
    assert len(text) > 0
    sid = ev[0]["session_id"]
    ev2, types2, text2 = stream("/admin/ai/ask", {"message": "Repeat just that number.", "session_id": sid}, admin_h)
    print("admin ask turn2:", text2)
    assert "error" not in types2
    assert ev2[0]["session_id"] == sid
    assert any(ch.isdigit() for ch in text2)


# Admin draft (1 LLM call)
def test_admin_draft(admin_h):
    ev, types, text = stream("/admin/ai/draft", {"kind": "banner", "tone": "exciting", "brief": "Weekend 5% USDT deposit bonus, Sat-Sun only"}, admin_h)
    print("draft:", text)
    assert "error" not in types, ev
    assert types[-1] == "done"
    parts = [p for p in text.split("\n---\n") if p.strip()]
    assert len(parts) >= 2, text
