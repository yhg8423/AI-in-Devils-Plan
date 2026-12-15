"""Human-in-the-loop language model and thread-safe decision bridge."""

from base64 import b64encode
from collections.abc import Mapping, Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
import json
import re
from threading import Event, Lock

from .models import ActionLanguageModel


class HumanSessionCancelled(RuntimeError):
    """Raised when a live human play session is stopped while awaiting input."""


@dataclass(frozen=True)
class HumanTurnContext:
    phase: str = ""
    request_type: str = "match_request"
    raw_prompt: str = ""
    options: tuple[str, ...] = ()
    error: str | None = None
    discussion: dict | None = None


@dataclass(frozen=True)
class HumanPrompt:
    id: int
    player: str
    phase: str
    request_type: str
    prompt: str
    options: tuple[str, ...] = ()
    images: tuple[str, ...] = ()
    error: str | None = None
    discussion: dict | None = None

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "player": self.player,
            "phase": self.phase,
            "request_type": self.request_type,
            "prompt": self.prompt,
            "options": list(self.options),
            "images": list(self.images),
            "error": self.error,
            "discussion": self.discussion,
        }


_ROOM_LINE_RE = re.compile(r"^(복도|([1-4])번 논의실)\s+(.+)$")
_LOCATION_RE = re.compile(r"^현재 위치\s+(복도|([1-4])번 논의실)$")
_INVITE_RE = re.compile(r"^초대 #(\d+)\s*·\s*(\S+)\s*·\s*([1-4])번 논의실\s*·\s*안건\s*(.+)$")


def parse_discussion_context(raw_prompt: str, player: str, players: Sequence[str]) -> dict | None:
    """Extract structured room, invite, and early-submit info from a discussion request."""
    lines = [line.strip() for line in raw_prompt.splitlines() if line.strip()]
    location = None
    rooms: dict[int, list[str]] = {}
    invites: list[dict] = []
    allow_submit = False
    submit_options: list[str] = []
    collecting_options = False

    for line in lines:
        if collecting_options:
            if line.startswith(("선택 ", "협상 ", "현재 위치", "복도 ", "1번 논의실", "2번 논의실", "3번 논의실", "4번 논의실", "받은 논의실 초대", "협상 행동에는")):
                collecting_options = False
            else:
                submit_options.append(line)
                continue
        if line == "다음 중 하나를 그대로 출력하세요.":
            collecting_options = True
            continue
        if '"type":"submit"' in line:
            allow_submit = True
        if match := _LOCATION_RE.match(line):
            location = int(match.group(2)) if match.group(2) else 0
            continue
        if match := _ROOM_LINE_RE.match(line):
            room_id = int(match.group(2)) if match.group(2) else 0
            members_text = match.group(3).strip()
            rooms[room_id] = [] if members_text == "비어 있음" else [
                part.strip() for part in members_text.split("·") if part.strip()
            ]
            continue
        if match := _INVITE_RE.match(line):
            invite_id = int(match.group(1))
            sender = match.group(2)
            room_id = int(match.group(3))
            topic_raw = match.group(4).strip()
            try:
                topic = json.loads(topic_raw)
            except ValueError:
                topic = topic_raw
            invites.append({"id": invite_id, "sender": sender, "room": room_id, "text": str(topic)})

    if location is None and not rooms:
        return None

    return {
        "location": location if location is not None else 0,
        "rooms": {str(room_id): rooms.get(room_id, []) for room_id in (0, 1, 2, 3, 4)},
        "invites": invites,
        "allow_submit": allow_submit,
        "submit_options": submit_options,
        "notes_required": "note 문자열을 추가하세요" in raw_prompt,
        "players": [name for name in players if name != player],
    }


def _extract_prompt_body(full_prompt: str) -> str:
    """Fallback extractor when Concordia builds a prompt without HumanTurnContext."""
    for marker in ("Exercise:", "Question:"):
        index = full_prompt.rfind(marker)
        if index != -1:
            return full_prompt[index + len(marker):].strip()
    return full_prompt.strip()


def _extract_inline_options(prompt: str) -> tuple[str, ...]:
    marker = "다음 중 하나를 그대로 출력하세요.\n"
    index = prompt.rfind(marker)
    if index == -1:
        return ()
    tail = prompt[index + len(marker):].strip()
    options = []
    for line in tail.splitlines():
        item = line.strip()
        if not item:
            break
        if item.startswith(("추가 검토", "임시 답안", "직전 제출", "협상 ", "현재 위치")):
            break
        options.append(item)
    return tuple(options)


def _encode_images(images: Sequence[bytes]) -> tuple[str, ...]:
    return tuple(f"data:image/png;base64,{b64encode(raw).decode('ascii')}" for raw in images if raw)


class HumanDecisionBridge:
    """Thread-safe handoff between a running Match thread and the web server."""

    def __init__(self, player: str, players: Sequence[str]):
        self.player = player
        self.players = tuple(players)
        self._lock = Lock()
        self._ready = Event()
        self._cancelled = False
        self._next_id = 0
        self._pending: HumanPrompt | None = None
        self._response: str | None = None

    def request(
        self,
        prompt: str,
        *,
        phase: str = "",
        request_type: str = "match_request",
        options: Sequence[str] = (),
        images: Sequence[bytes] = (),
        error: str | None = None,
        discussion: dict | None = None,
    ) -> str:
        with self._lock:
            if self._cancelled:
                raise HumanSessionCancelled("플레이 세션이 중단되었습니다.")
            self._next_id += 1
            prompt_id = self._next_id
            self._pending = HumanPrompt(
                id=prompt_id,
                player=self.player,
                phase=phase,
                request_type=request_type,
                prompt=prompt,
                options=tuple(options),
                images=_encode_images(images),
                error=error,
                discussion=discussion,
            )
            self._response = None
            self._ready.clear()

        self._ready.wait()

        with self._lock:
            self._pending = None
            if self._cancelled or self._response is None:
                raise HumanSessionCancelled("플레이 세션이 중단되었습니다.")
            return self._response

    def submit(self, prompt_id: int, action: str) -> None:
        if not isinstance(action, str):
            raise ValueError("행동은 문자열이어야 합니다.")
        with self._lock:
            if self._cancelled:
                raise ValueError("이미 중단된 세션입니다.")
            if self._pending is None:
                raise ValueError("현재 대기 중인 입력 요청이 없습니다.")
            if self._pending.id != prompt_id:
                raise ValueError("이미 처리된 요청입니다. 최신 화면을 확인해 주세요.")
            self._response = action
            self._ready.set()

    def pending(self) -> dict | None:
        with self._lock:
            return self._pending.to_dict() if self._pending is not None else None

    def cancel(self) -> None:
        with self._lock:
            self._cancelled = True
            self._pending = None
            self._ready.set()


class HumanLanguageModel(ActionLanguageModel):
    """LanguageModel adapter that delegates decisions to a live human player."""

    def __init__(self, bridge: HumanDecisionBridge):
        super().__init__(effort="low")
        self.bridge = bridge
        self.player = bridge.player
        self._turn_context: ContextVar[HumanTurnContext | None] = ContextVar("human_turn_context", default=None)

    @contextmanager
    def human_context(
        self,
        *,
        phase: str = "",
        request_type: str = "match_request",
        raw_prompt: str = "",
        options: Sequence[str] = (),
        error: str | None = None,
    ):
        discussion = (
            parse_discussion_context(raw_prompt, self.player, self.bridge.players)
            if request_type == "discussion_request" or "현재 위치 " in raw_prompt
            else None
        )
        effective_options = tuple(options) or (
            () if discussion is not None else _extract_inline_options(raw_prompt)
        )
        ctx = HumanTurnContext(
            phase=phase,
            request_type=request_type,
            raw_prompt=raw_prompt,
            options=effective_options,
            error=error,
            discussion=discussion,
        )
        token = self._turn_context.set(ctx)
        try:
            yield ctx
        finally:
            self._turn_context.reset(token)

    def _complete(self, model_input: str, schema: dict, images: Sequence[bytes]) -> str:
        raise NotImplementedError("HumanLanguageModel overrides sample_text and sample_choice directly.")

    def sample_text(self, prompt: str, **kwargs) -> str:
        ctx = self._turn_context.get()
        raw_prompt = ctx.raw_prompt if ctx and ctx.raw_prompt else _extract_prompt_body(prompt)
        phase = ctx.phase if ctx else ""
        request_type = ctx.request_type if ctx else "match_request"
        discussion = ctx.discussion if ctx else (
            parse_discussion_context(raw_prompt, self.player, self.bridge.players)
            if "현재 위치 " in raw_prompt else None
        )
        options = ctx.options if ctx else (() if discussion is not None else _extract_inline_options(raw_prompt))
        error = ctx.error if ctx else None
        action = self.bridge.request(
            raw_prompt,
            phase=phase,
            request_type=request_type,
            options=options,
            images=self._images.get(),
            error=error,
            discussion=discussion,
        )
        if discussion is not None and discussion.get("notes_required"):
            try:
                parsed = json.loads(action)
                if isinstance(parsed, dict) and not str(parsed.get("note", "")).strip():
                    parsed["note"] = "직접 결정"
                    action = json.dumps(parsed, ensure_ascii=False, separators=(",", ":"))
            except ValueError:
                pass
        return action.strip()

    def sample_choice(
        self,
        prompt: str,
        responses: Sequence[str],
        *,
        seed: int | None = None,
    ) -> tuple[int, str, Mapping[str, object]]:
        ctx = self._turn_context.get()
        raw_prompt = ctx.raw_prompt if ctx and ctx.raw_prompt else _extract_prompt_body(prompt)
        phase = ctx.phase if ctx else ""
        request_type = ctx.request_type if ctx else "choice_request"
        error = ctx.error if ctx else None
        while True:
            answer = self.bridge.request(
                raw_prompt,
                phase=phase,
                request_type=request_type,
                options=tuple(responses),
                images=self._images.get(),
                error=error,
            ).strip()
            if answer in responses:
                index = list(responses).index(answer)
                return index, responses[index], {}
            error = f"다음 선택지 중 하나를 골라 주세요: {', '.join(responses)}"
