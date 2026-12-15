"""Tests for human-in-the-loop play backend, spoiler filtering, and live sessions."""

import json
from pathlib import Path
from threading import Thread
import time

import pytest

from games.human import HumanDecisionBridge, HumanLanguageModel, HumanSessionCancelled, parse_discussion_context
from games.match import Decision, Match
from web.play_sessions import (
    GAME_SPECS,
    PlaySessionManager,
    build_roster,
    filter_match_for_player,
    play_config,
)
from web.spectator import session_state_payload


def test_parse_discussion_context_extracts_rooms_invites_and_submit():
    raw = (
        "선택 4 협상\n"
        '지금 확정하려면 {"type":"submit","choice":"개인","note":"선택 근거"} 형식으로 비공개 제출하세요.\n'
        "다음 중 하나를 그대로 출력하세요.\n"
        "공공\n"
        "개인\n"
        "협상 1/2라운드\n"
        "현재 위치 2번 논의실\n"
        "복도 P03 · P04\n"
        "1번 논의실 비어 있음\n"
        "2번 논의실 P01 · P02\n"
        "3번 논의실 비어 있음\n"
        "4번 논의실 비어 있음\n"
        "받은 논의실 초대 (응답 대기)\n"
        '초대 #12 · P03 · 1번 논의실 · 안건 "같이 얘기해요"\n'
        "협상 행동에는 같은 JSON 객체에 note 문자열을 추가하세요."
    )
    info = parse_discussion_context(raw, "P01", ("P01", "P02", "P03", "P04"))
    assert info is not None
    assert info["location"] == 2
    assert info["rooms"]["2"] == ["P01", "P02"]
    assert info["rooms"]["1"] == []
    assert info["invites"] == [{"id": 12, "sender": "P03", "room": 1, "text": "같이 얘기해요"}]
    assert info["allow_submit"] is True
    assert info["submit_options"] == ["공공", "개인"]
    assert info["notes_required"] is True
    assert info["players"] == ["P02", "P03", "P04"]


def test_human_match_reprompts_on_invalid_input_and_skips_relationships():
    players = ["P01", "P02", "P03"]
    bridge = HumanDecisionBridge("P02", players)
    human_model = HumanLanguageModel(bridge)
    match = Match(players, seed=1, models={"P02": human_model}, live_turns=20)
    assert match.human_players == {"P02"}

    result = {}

    def run_decision():
        result["answers"] = match.decide_together(
            "choice_1",
            {
                name: Decision("성과금 또는 보험금을 고르세요.", "성과금", options=("성과금", "보험금"))
                for name in players
            },
        )
        # Should be a no-op for human players (no prompt raised)
        match.review_relationships("테스트 체크포인트")

    worker = Thread(target=run_decision, daemon=True)
    worker.start()

    deadline = time.monotonic() + 5
    while bridge.pending() is None and time.monotonic() < deadline:
        time.sleep(0.01)
    first = bridge.pending()
    assert first is not None
    assert first["options"] == ["성과금", "보험금"]
    assert first["error"] is None

    # Submit an invalid option -> should re-prompt with an error instead of falling back
    bridge.submit(first["id"], "잘못된선택")

    while (bridge.pending() is None or bridge.pending()["id"] == first["id"]) and time.monotonic() < deadline:
        time.sleep(0.01)
    second = bridge.pending()
    assert second is not None
    assert second["id"] != first["id"]
    assert second["error"] is not None

    bridge.submit(second["id"], "보험금")
    worker.join(timeout=5)
    assert not worker.is_alive()
    assert result["answers"]["P02"] == "보험금"


def test_filter_match_for_player_blocks_other_private_events():
    payload = {
        "format": "match",
        "steps": [
            {"events": [{"msg_type": "public", "visible_to": "all", "content": "공개"}]},
            {"events": [{"msg_type": "whisper", "visible_to": ["P02", "P03"], "content": "비밀"}]},
            {"events": [{"msg_type": "whisper", "visible_to": ["P01", "P03"], "content": "내 귓속말"}]},
            {"events": [{"msg_type": "decision_note", "visible_to": ["P02"], "content": "남의 속마음"}]},
        ],
    }
    filtered = filter_match_for_player(payload, "P01")
    contents = [step["events"][0]["content"] for step in filtered["steps"]]
    assert contents == ["공개", "내 귓속말"]


def test_play_config_lists_all_23_games_and_16_seats():
    cfg = play_config()
    assert len(cfg["games"]) == 23
    assert len(GAME_SPECS) == 23
    assert len(cfg["players"]) == 16
    provider_ids = {item["id"] for item in cfg["providers"]}
    assert {"codex", "claude-code", "agy", "openai", "anthropic", "upstage", "openrouter", "scripted"} <= provider_ids


def test_agy_language_model_parses_structured_output(monkeypatch, tmp_path: Path):
    from subprocess import CompletedProcess
    from games.models import AgyLanguageModel

    recorded = {}

    def fake_run(command, **kwargs):
        recorded["command"] = command
        recorded["input"] = kwargs["input"]
        envelope = {
            "event": "result",
            "status": "SUCCESS",
            "structured_output": {"action": "보험금"},
            "usage": {"input_tokens": 120, "cache_read_tokens": 40, "output_tokens": 12},
        }
        return CompletedProcess(command, 0, stdout=json.dumps(envelope, ensure_ascii=False) + "\n", stderr="")

    monkeypatch.setattr("games.models.subprocess.run", fake_run)
    model = AgyLanguageModel("gemini-4-hydrogen", tmp_path, effort="low")
    answer = model.sample_text("Exercise: 선택하세요")
    assert answer == "보험금"
    assert "--model" in recorded["command"]
    assert "gemini-4-hydrogen" in recorded["command"]
    assert "--json-schema" in recorded["command"]
    assert model.usage["input_tokens"] == 120
    assert model.usage["cached_input_tokens"] == 40
    assert model.usage["output_tokens"] == 12


def test_build_roster_places_human_seat_correctly():
    # Final match has 2 seats; choosing P12 should include P12 in the 2-player roster.
    final_spec = next(spec for spec in GAME_SPECS if spec.key == "final-1")
    roster, pieces = build_roster(final_spec, "P12")
    assert len(roster) == 2
    assert "P12" in roster
    assert pieces == [1, 1]

    # Auction bingo appends guest G01 automatically
    bingo_spec = next(spec for spec in GAME_SPECS if spec.key == "day4-main")
    roster, pieces = build_roster(bingo_spec, "P15")
    assert len(roster) == 8
    assert "P15" in roster
    assert roster[-1] == "G01"


def test_live_session_runs_and_stops_cleanly(tmp_path: Path):
    manager = PlaySessionManager(runs_root=tmp_path)
    session = manager.create(
        game_key="day1-main",
        human_player="P05",
        provider="scripted",
        seed=1,
    )
    deadline = time.monotonic() + 10
    while session.bridge.pending() is None and time.monotonic() < deadline:
        assert session.status != "error", session.summary()["error"]
        time.sleep(0.02)

    pending = session.bridge.pending()
    assert pending is not None
    assert pending["player"] == "P05"
    assert pending["phase"] == "choice_1"
    assert pending["options"] == ["성과금", "보험금"]

    # State payload should be spoiler-filtered and report waiting_human
    state = session_state_payload(session)
    assert state["session"]["status"] == "waiting_human"
    assert state["pending"]["id"] == pending["id"]
    assert state["match"] is not None
    assert state["match"]["human_player"] == "P05"

    # Submit choice 1, verify it advances to next prompt (cube counting)
    session.submit(pending["id"], "보험금")
    while (session.bridge.pending() is None or session.bridge.pending()["id"] == pending["id"]) and time.monotonic() < deadline:
        assert session.status != "error", session.summary()["error"]
        time.sleep(0.02)
    next_pending = session.bridge.pending()
    assert next_pending is not None
    assert next_pending["id"] != pending["id"]

    # Stop cleanly
    session.stop()
    session._thread.join(timeout=5)
    assert session.status == "stopped"
