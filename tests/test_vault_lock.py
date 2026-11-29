"""Tests for the Vault's Touch ID lock: once per app session, enforced by the server.

The real Touch ID prompt is replaced by a fake that answers what it's told.
"""

import threading
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from aicity import config, main
from aicity.main import create_app
from aicity.mode import OwnerCheck, SwitchBusy, SwitchRefused, SwitchUnavailable
from aicity.vault_lock import VaultLock

APP_URL = "http://127.0.0.1:8765"


def confirmed() -> OwnerCheck:
    return OwnerCheck.CONFIRMED


def test_confirmed_touch_id_gives_a_working_key():
    lock = VaultLock(confirmed)
    key = lock.unlock()
    assert len(key) >= 40
    assert lock.allows(key)


def test_shut_lock_allows_nothing():
    lock = VaultLock(confirmed)
    assert not lock.allows(None)
    assert not lock.allows("")
    assert not lock.allows("guess")


def test_declined_touch_id_keeps_it_shut():
    lock = VaultLock(lambda: OwnerCheck.DECLINED)
    with pytest.raises(SwitchRefused):
        lock.unlock()
    assert not lock.allows(None)


def test_unavailable_touch_id_is_reported():
    with pytest.raises(SwitchUnavailable):
        VaultLock(lambda: OwnerCheck.UNAVAILABLE).unlock()


def test_only_the_newest_key_works():
    lock = VaultLock(confirmed)
    old, new = lock.unlock(), lock.unlock()
    assert lock.allows(new) and not lock.allows(old)


def test_forget_shuts_it():
    lock = VaultLock(confirmed)
    key = lock.unlock()
    lock.forget()
    assert not lock.allows(key)


def test_a_restart_refuses_the_old_key():
    key = VaultLock(confirmed).unlock()
    assert not VaultLock(confirmed).allows(key)


def test_second_unlock_while_waiting_is_busy():
    started, release = threading.Event(), threading.Event()

    def slow() -> OwnerCheck:
        started.set()
        release.wait(5)
        return OwnerCheck.CONFIRMED

    lock = VaultLock(slow)
    worker = threading.Thread(target=lock.unlock)
    worker.start()
    started.wait(5)
    try:
        with pytest.raises(SwitchBusy):
            lock.unlock()
    finally:
        release.set()
        worker.join(5)


def test_switching_mode_shuts_the_lock(tmp_path, monkeypatch):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    app = create_app(dev=False, ask=confirmed)
    client = TestClient(app, base_url=APP_URL, headers={"origin": APP_URL})
    key = app.state.vault_lock.unlock()
    assert client.put("/api/mode", json={"mode": "personal"}).status_code == 200
    assert not app.state.vault_lock.allows(key)


# --- Opportunity Office's lock (same mechanism, its own keys) --------------


def test_refusal_names_the_place():
    lock = VaultLock(lambda: OwnerCheck.DECLINED, place="Opportunity Office")
    with pytest.raises(SwitchRefused, match="Opportunity Office stays locked"):
        lock.unlock()


def test_vault_refusal_message_is_unchanged():
    with pytest.raises(SwitchRefused, match="The Vault stays locked"):
        VaultLock(lambda: OwnerCheck.DECLINED).unlock()


def test_vault_and_jobs_keys_dont_open_each_other(tmp_path, monkeypatch):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    app = create_app(dev=False, ask=confirmed)
    vault_key = app.state.vault_lock.unlock()
    jobs_key = app.state.jobs_lock.unlock()
    assert not app.state.jobs_lock.allows(vault_key)
    assert not app.state.vault_lock.allows(jobs_key)


def test_switching_mode_shuts_the_jobs_lock(tmp_path, monkeypatch):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    app = create_app(dev=False, ask=confirmed)
    client = TestClient(app, base_url=APP_URL, headers={"origin": APP_URL})
    key = app.state.jobs_lock.unlock()
    assert client.put("/api/mode", json={"mode": "personal"}).status_code == 200
    assert not app.state.jobs_lock.allows(key)


# --- Flight School's lock, "career" (same mechanism, its own keys) ----------


def test_career_refusal_names_flight_school():
    with pytest.raises(SwitchRefused, match="Flight School stays locked"):
        VaultLock(lambda: OwnerCheck.DECLINED, place="Flight School").unlock()


def test_career_key_is_its_own(tmp_path, monkeypatch):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    app = create_app(dev=False, ask=confirmed)
    career = app.state.career_lock.unlock()
    vault = app.state.vault_lock.unlock()
    jobs = app.state.jobs_lock.unlock()
    assert app.state.career_lock.allows(career)
    assert not app.state.career_lock.allows(vault)
    assert not app.state.career_lock.allows(jobs)
    assert not app.state.vault_lock.allows(career)
    assert not app.state.jobs_lock.allows(career)


def test_switching_mode_shuts_the_career_lock(tmp_path, monkeypatch):
    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    app = create_app(dev=False, ask=confirmed)
    client = TestClient(app, base_url=APP_URL, headers={"origin": APP_URL})
    key = app.state.career_lock.unlock()
    assert client.put("/api/mode", json={"mode": "personal"}).status_code == 200
    assert not app.state.career_lock.allows(key)


def test_the_real_career_prompt_asks_for_flight_school(tmp_path, monkeypatch):
    """With the real check wired in (stood in for here), the helper is told "career"."""
    asked = []

    def stand_in(operation: str = "mode") -> OwnerCheck:
        asked.append(operation)
        return OwnerCheck.DECLINED

    monkeypatch.setenv(config.DATA_DIR_ENV, str(tmp_path))
    monkeypatch.setattr(main, "ask_owner", stand_in)
    app = create_app(dev=False, ask=stand_in)
    with pytest.raises(SwitchRefused, match="Flight School stays locked"):
        app.state.career_lock.unlock()
    assert asked == ["career"]


def test_the_helper_has_words_for_the_career_prompt():
    swift = (Path(__file__).parent.parent / "helpers" / "confirm_owner.swift").read_text()
    assert '"career": "open Flight School in the Asteroid Belt",' in swift
