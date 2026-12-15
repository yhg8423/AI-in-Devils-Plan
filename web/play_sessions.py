"""Live human-vs-AI match registry, session runner, and spoiler-filtered state."""

from collections.abc import Callable
from contextlib import ExitStack
from dataclasses import asdict, dataclass
from datetime import datetime
from functools import partial
import importlib
import json
from pathlib import Path
from shutil import which
from threading import Lock, Thread
import uuid

from chatarena.message import Message

from games.human import HumanDecisionBridge, HumanLanguageModel, HumanSessionCancelled
from games.match import (
    DAY_FIVE_MAIN, DAY_FIVE_PRISON, DAY_FOUR_MAIN, DAY_FOUR_PRISON,
    DAY_ONE_MAIN, DAY_ONE_PRISON, DAY_SIX_MAIN, DAY_SIX_PRISON,
    DAY_THREE_MAIN, DAY_THREE_PRISON, DAY_TWO_MAIN, DAY_TWO_PRISON,
    DEFAULT_EFFORT, DEFAULT_MODELS, EFFORTS,
    EIGHTH_EXILE, FIFTH_EXILE, FINAL_ONE, FINAL_THREE, FINAL_TWO,
    FIRST_EXILE, FOURTH_EXILE, SECOND_EXILE, SEVENTH_EXILE, SIXTH_EXILE, THIRD_EXILE,
    Match,
)
from games.models import _api_key, open_model
from games.personas import PERSONAS
from games.resume import MatchLog


REPO_ROOT = Path(__file__).resolve().parents[1]
HUMAN_RUNS_ROOT = REPO_ROOT / "runs" / "human-play"
ALL_SEATS = tuple(f"P{index:02}" for index in range(1, 17))


@dataclass(frozen=True)
class GameSpec:
    key: str
    title: str
    category: str
    seats: int
    module: str
    callable_name: str = "play"
    guest: str | None = None
    final_stage: int | None = None
    requires_vectors: bool = False


GAME_SPECS: tuple[GameSpec, ...] = (
    GameSpec("day1-main", DAY_ONE_MAIN, "main", 16, "games.either_or.game"),
    GameSpec("day1-prison", DAY_ONE_PRISON, "prison", 7, "games.heavy_13.game"),
    GameSpec("day2-main", DAY_TWO_MAIN, "main", 12, "games.mystery_stock_market.game"),
    GameSpec("day2-prison", DAY_TWO_PRISON, "prison", 6, "games.russian_roulette.game"),
    GameSpec("day3-main", DAY_THREE_MAIN, "main", 9, "games.gem_exchange.game"),
    GameSpec("day3-prison", DAY_THREE_PRISON, "prison", 4, "games.piggy_bank.game"),
    GameSpec("day4-main", DAY_FOUR_MAIN, "main", 7, "games.auction_bingo.game", guest="G01"),
    GameSpec("day4-prison", DAY_FOUR_PRISON, "prison", 3, "games.wall_go.game"),
    GameSpec("day5-main", DAY_FIVE_MAIN, "main", 6, "games.hidden_word.game", requires_vectors=True),
    GameSpec("day5-prison", DAY_FIVE_PRISON, "prison", 3, "games.equation_tower.game"),
    GameSpec("day6-main", DAY_SIX_MAIN, "main", 5, "games.hit_stay.game"),
    GameSpec("day6-prison", DAY_SIX_PRISON, "prison", 3, "games.gradation.game"),
    GameSpec("final-1", FINAL_ONE, "final", 2, "games.final_match.game", callable_name="play_stage", final_stage=1),
    GameSpec("final-2", FINAL_TWO, "final", 2, "games.final_match.game", callable_name="play_stage", final_stage=2),
    GameSpec("final-3", FINAL_THREE, "final", 2, "games.final_match.game", callable_name="play_stage", final_stage=3),
    GameSpec("exile-1", FIRST_EXILE, "exile", 4, "games.exile_match.game"),
    GameSpec("exile-2", SECOND_EXILE, "exile", 4, "games.exile_match.spot_difference.game"),
    GameSpec("exile-3", THIRD_EXILE, "exile", 4, "games.exile_match.secret_code.game"),
    GameSpec("exile-4", FOURTH_EXILE, "exile", 4, "games.exile_match.loop_fence.game"),
    GameSpec("exile-5", FIFTH_EXILE, "exile", 4, "games.exile_match.symmetry.game"),
    GameSpec("exile-6", SIXTH_EXILE, "exile", 4, "games.exile_match.flags.game"),
    GameSpec("exile-7", SEVENTH_EXILE, "exile", 4, "games.exile_match.rectangle_race.game"),
    GameSpec("exile-8", EIGHTH_EXILE, "exile", 2, "games.exile_match.point_gomoku.game"),
)
GAME_BY_KEY = {spec.key: spec for spec in GAME_SPECS}


def _load_runner(spec: GameSpec) -> Callable[[Match], dict]:
    module = importlib.import_module(spec.module)
    runner = getattr(module, spec.callable_name)
    if spec.final_stage is not None:
        return partial(runner, number=spec.final_stage)
    if spec.requires_vectors:
        from games.hidden_word.cohere import load_vectors
        from games.hidden_word.game import validate_vectors
        vectors = validate_vectors(load_vectors())
        return partial(runner, vectors=vectors)
    return runner


def _has_env_key(variable: str) -> bool:
    try:
        _api_key(REPO_ROOT / ".env", variable)
        return True
    except ValueError:
        return False


def available_providers() -> list[dict]:
    """Return all supported AI opponent providers and whether they are ready locally."""
    return [
        {
            "id": "codex",
            "label": "Codex CLI",
            "default_model": DEFAULT_MODELS["codex"],
            "available": which("codex") is not None,
            "hint": "로컬 Codex CLI 로그인 계정 사용",
        },
        {
            "id": "claude-code",
            "label": "Claude Code CLI",
            "default_model": DEFAULT_MODELS["claude-code"],
            "available": which("claude") is not None,
            "hint": "로컬 Claude Code CLI 로그인 계정 사용",
        },
        {
            "id": "agy",
            "label": "Antigravity CLI (agy)",
            "default_model": DEFAULT_MODELS["agy"],
            "available": which("agy") is not None,
            "hint": "로컬 agy CLI 로그인 계정 사용",
        },
        {
            "id": "openai",
            "label": "OpenAI API",
            "default_model": DEFAULT_MODELS["openai"],
            "available": _has_env_key("OPENAI_API_KEY"),
            "hint": "OPENAI_API_KEY 필요",
        },
        {
            "id": "anthropic",
            "label": "Anthropic API",
            "default_model": DEFAULT_MODELS["anthropic"],
            "available": _has_env_key("ANTHROPIC_API_KEY"),
            "hint": "ANTHROPIC_API_KEY 필요",
        },
        {
            "id": "upstage",
            "label": "Upstage API",
            "default_model": DEFAULT_MODELS["upstage"],
            "available": _has_env_key("UPSTAGE_API_KEY"),
            "hint": "UPSTAGE_API_KEY 필요",
        },
        {
            "id": "openrouter",
            "label": "OpenRouter API",
            "default_model": DEFAULT_MODELS["openrouter"],
            "available": _has_env_key("OPENROUTER_API_KEY"),
            "hint": "OPENROUTER_API_KEY 필요",
        },
        {
            "id": "scripted",
            "label": "스크립트 봇 (빠른 테스트)",
            "default_model": "scripted",
            "available": True,
            "hint": "API·CLI 없이 즉시 플레이",
        },
    ]


def _persona_summary(player_id: str) -> str:
    text = PERSONAS.get(player_id, "")
    lines = [line.strip() for line in text.splitlines() if line.strip() and line.strip() != "판단"]
    first = lines[0] if lines else ""
    return first[:90] + ("…" if len(first) > 90 else "")


def play_config() -> dict:
    return {
        "games": [
            {
                "key": spec.key,
                "title": spec.title,
                "category": spec.category,
                "seats": spec.seats,
                "guest": spec.guest,
            }
            for spec in GAME_SPECS
        ],
        "players": [
            {"id": seat, "summary": _persona_summary(seat)}
            for seat in ALL_SEATS
        ],
        "providers": available_providers(),
        "efforts": list(EFFORTS),
    }


def build_roster(spec: GameSpec, human_player: str) -> tuple[list[str], list[int]]:
    if human_player not in ALL_SEATS:
        raise ValueError(f"참가자 ID는 P01~P16 중 하나여야 합니다. (입력: {human_player})")
    roster = list(ALL_SEATS[:spec.seats])
    if human_player not in roster:
        roster[-1] = human_player
        roster.sort(key=lambda seat: ALL_SEATS.index(seat))
    pieces = [0] * len(roster) if spec.category == "exile" else [1] * len(roster)
    if spec.guest is not None:
        roster.append(spec.guest)
        pieces.append(1)
    return roster, pieces


def filter_match_for_player(match_payload: dict, human_player: str) -> dict:
    """Hide private events belonging to other players while a match is in progress."""
    filtered_steps = []
    for step in match_payload.get("steps", []):
        visible_events = []
        for event in step.get("events", []):
            visible_to = event.get("visible_to", "all")
            if visible_to == "all" or (isinstance(visible_to, list) and human_player in visible_to):
                visible_events.append(event)
        if visible_events:
            filtered_steps.append({**step, "events": visible_events})
    return {**match_payload, "steps": filtered_steps}


class PlaySession:
    """One live human-vs-AI match running in a background thread."""

    def __init__(
        self,
        session_id: str,
        spec: GameSpec,
        human_player: str,
        players: list[str],
        pieces: list[int],
        *,
        provider: str,
        model_name: str,
        effort: str,
        seed: int,
        use_persona: bool,
        log_path: Path,
    ):
        self.id = session_id
        self.spec = spec
        self.human_player = human_player
        self.players = players
        self.pieces = pieces
        self.provider = provider
        self.model_name = model_name
        self.effort = effort
        self.seed = seed
        self.use_persona = use_persona
        self.log_path = log_path
        self.created_at = datetime.now().isoformat(timespec="seconds")
        self.bridge = HumanDecisionBridge(human_player, players)
        self._lock = Lock()
        self._status = "starting"
        self._error: str | None = None
        self._result: dict | None = None
        self._thread = Thread(target=self._run, name=f"human-play-{session_id}", daemon=True)

    def start(self) -> None:
        self._thread.start()

    @property
    def status(self) -> str:
        with self._lock:
            if self._status == "running" and self.bridge.pending() is not None:
                return "waiting_human"
            return self._status

    def summary(self) -> dict:
        with self._lock:
            return {
                "id": self.id,
                "game_key": self.spec.key,
                "game": self.spec.title,
                "human_player": self.human_player,
                "players": self.players,
                "provider": self.provider,
                "model": self.model_name,
                "effort": self.effort,
                "seed": self.seed,
                "status": "waiting_human" if (self._status == "running" and self.bridge.pending() is not None) else self._status,
                "error": self._error,
                "created_at": self.created_at,
            }

    def submit(self, prompt_id: int, action: str) -> None:
        self.bridge.submit(prompt_id, action)

    def stop(self) -> None:
        with self._lock:
            if self._status in ("starting", "running"):
                self._status = "stopped"
        self.bridge.cancel()

    def _run(self) -> None:
        log = None
        try:
            runner = _load_runner(self.spec)
            with ExitStack() as stack:
                log = stack.enter_context(MatchLog(self.log_path, resume=False))
                human_model = HumanLanguageModel(self.bridge)
                ai_model = None
                if self.provider != "scripted":
                    ai_model = stack.enter_context(open_model(self.provider, self.model_name, effort=self.effort))

                models = {self.human_player: human_model}
                if ai_model is not None:
                    for seat in self.players:
                        if seat != self.human_player:
                            models[seat] = ai_model

                def count_calls() -> int:
                    return ai_model.calls if ai_model is not None else 0

                def record_event(event: Message) -> None:
                    log.write({"type": "event", **asdict(event), "model_calls": count_calls()})

                match = Match(
                    self.players,
                    self.seed,
                    pieces=self.pieces,
                    models=models,
                    live_turns=2000,
                    on_event=record_event,
                    allow_review=True,
                    use_persona=self.use_persona,
                    count_calls=count_calls,
                )
                header = {
                    "type": "match",
                    "game": self.spec.title,
                    "players": self.players,
                    "human_players": [self.human_player],
                    "seed": self.seed,
                    "pieces": match.pieces.copy(),
                    "model": None if self.provider == "scripted" else self.model_name,
                    "effort": None if self.provider == "scripted" else self.effort,
                    "provider": None if self.provider == "scripted" else self.provider,
                    "model_players": list(models),
                    "model_turn_limit": match.live_turns,
                    "allow_review": True,
                }
                if self.spec.final_stage is not None:
                    header["final_scores"] = dict.fromkeys(self.players, 0)
                log.write(header)

                with self._lock:
                    if self._status == "stopped":
                        return
                    self._status = "running"

                try:
                    outcome = runner(match)
                    if ai_model is not None:
                        match.review_relationships("매치 종료")
                    result = {"type": "result", **outcome, "model_calls": count_calls()}
                    log.write(result)
                    with self._lock:
                        self._result = result
                        self._status = "complete"
                except HumanSessionCancelled:
                    log.write({"type": "interrupted", "model_calls": count_calls()})
                    with self._lock:
                        self._status = "stopped"
                except Exception as error:
                    log.write({"type": "interrupted", "model_calls": count_calls()})
                    with self._lock:
                        self._error = str(error)
                        self._status = "error"
        except Exception as error:
            with self._lock:
                self._error = str(error)
                self._status = "error"


class PlaySessionManager:
    """In-memory registry of active and recent live human play sessions."""

    def __init__(self, runs_root: Path = HUMAN_RUNS_ROOT):
        self.runs_root = runs_root
        self._lock = Lock()
        self._sessions: dict[str, PlaySession] = {}

    def list_sessions(self) -> list[dict]:
        with self._lock:
            sessions = list(self._sessions.values())
        return [session.summary() for session in reversed(sessions)]

    def get(self, session_id: str) -> PlaySession | None:
        with self._lock:
            return self._sessions.get(session_id)

    def create(
        self,
        *,
        game_key: str,
        human_player: str,
        provider: str = "codex",
        model: str | None = None,
        effort: str = DEFAULT_EFFORT,
        seed: int = 1,
        use_persona: bool = True,
    ) -> PlaySession:
        spec = GAME_BY_KEY.get(game_key)
        if spec is None:
            raise ValueError(f"알 수 없는 매치입니다: {game_key}")
        valid_providers = {*DEFAULT_MODELS, "scripted"}
        if provider not in valid_providers:
            raise ValueError(f"지원하지 않는 AI 제공자입니다: {provider}")
        if effort not in EFFORTS:
            raise ValueError(f"effort는 {', '.join(EFFORTS)} 중 하나여야 합니다.")
        if type(seed) is not int:
            raise ValueError("seed는 정수여야 합니다.")

        players, pieces = build_roster(spec, human_player)
        resolved_model = "scripted" if provider == "scripted" else (model or "").strip() or DEFAULT_MODELS[provider]
        session_id = f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{spec.key}-{uuid.uuid4().hex[:6]}"
        log_path = self.runs_root / session_id / "events.jsonl"
        session = PlaySession(
            session_id,
            spec,
            human_player,
            players,
            pieces,
            provider=provider,
            model_name=resolved_model,
            effort=effort,
            seed=seed,
            use_persona=bool(use_persona),
            log_path=log_path,
        )
        with self._lock:
            self._sessions[session_id] = session
        session.start()
        return session

    def stop_all(self) -> None:
        with self._lock:
            sessions = list(self._sessions.values())
        for session in sessions:
            session.stop()
