"""Aggregate completed match logs into an LLM benchmark report."""

from __future__ import annotations

from collections import Counter, defaultdict
import json
from pathlib import Path

from games.match import canonical_game_title

from .spectator import CASE_STAGES, EXILE_GAMES, case_catalog, find_matches


CAPABILITIES = (
    {"id": "social", "ko": "협상·사회적 추론", "en": "Social & Negotiation"},
    {"id": "strategy", "ko": "전략·심리전", "en": "Strategy & Mind Games"},
    {"id": "deduction", "ko": "추리·논리", "en": "Deduction & Logic"},
    {"id": "spatial", "ko": "공간·도형 퍼즐", "en": "Spatial Puzzles"},
    {"id": "memory", "ko": "기억·관찰", "en": "Memory & Observation"},
)

STAGE_CAPABILITY = {
    "1일차 메인 매치": "social",
    "1일차 감옥 매치": "strategy",
    "2일차 메인 매치": "social",
    "2일차 감옥 매치": "deduction",
    "3일차 메인 매치": "social",
    "3일차 감옥 매치": "memory",
    "4일차 메인 매치": "strategy",
    "4일차 감옥 매치": "strategy",
    "5일차 메인 매치": "deduction",
    "5일차 감옥 매치": "deduction",
    "6일차 메인 매치": "strategy",
    "6일차 감옥 매치": "strategy",
    "7일차 결승 1경기": "strategy",
    "7일차 결승 2경기": "strategy",
    "7일차 결승 3경기": "deduction",
    "유배지 매치 1": "spatial",
    "유배지 매치 2": "memory",
    "유배지 매치 3": "deduction",
    "유배지 매치 4": "deduction",
    "유배지 매치 5": "spatial",
    "유배지 매치 6": "memory",
    "유배지 매치 7": "spatial",
    "유배지 매치 8": "strategy",
}

STAGE_DAY = {
    "1일차 메인 매치": 1,
    "1일차 감옥 매치": 1,
    "2일차 메인 매치": 2,
    "2일차 감옥 매치": 2,
    "3일차 메인 매치": 3,
    "3일차 감옥 매치": 3,
    "4일차 메인 매치": 4,
    "4일차 감옥 매치": 4,
    "5일차 메인 매치": 5,
    "5일차 감옥 매치": 5,
    "6일차 메인 매치": 6,
    "6일차 감옥 매치": 6,
    "7일차 결승 1경기": 7,
    "7일차 결승 2경기": 7,
    "7일차 결승 3경기": 7,
}

CAMPAIGN_ORDER = (
    "matches/solar-4x4-qwen4-medium/day1-main",
    "matches/solar-mini-4-5-vs-peers-medium/day1-main",
    "matches/luna-8-terra-5-sol-3-exile4-8-20261128-011833/day1-main",
)


def _campaign_sort_key(campaign: dict) -> tuple[int, int, int]:
    cid = campaign["id"]
    if cid in CAMPAIGN_ORDER:
        return (1, CAMPAIGN_ORDER.index(cid), -campaign.get("started_at", 0))
    return (0, 0, -campaign.get("started_at", 0))


def _player_model_info(header: dict, player: str) -> dict | None:
    if player == "G01":
        return None
    default_model = header.get("model")
    if not default_model:
        return None
    enabled = header.get("model_players")
    if enabled is not None and player not in enabled:
        return None
    overrides = header.get("model_overrides") or {}
    override = overrides.get(player)
    model = override["model"] if override else default_model
    effort = override.get("effort") if override else header.get("effort")
    provider = (override.get("provider") if override else None) or header.get("provider")
    key = f"{model} · {effort}" if effort else model
    return {"key": key, "model": model, "effort": effort, "provider": provider}


def _rank_percentiles(players: list[str], result: dict, is_exile: bool) -> dict[str, float]:
    ranking = result.get("ranking") or result.get("all_ranking")
    if isinstance(ranking, list):
        ordered = [name for name in ranking if name in players]
        if len(ordered) == len(players):
            n = len(ordered)
            if n <= 1:
                return {name: 100.0 for name in ordered}
            return {name: round(100.0 * (n - 1 - index) / (n - 1), 2) for index, name in enumerate(ordered)}
    winner = result.get("winner")
    if isinstance(winner, str) and winner in players:
        return {name: (100.0 if name == winner else 0.0) for name in players}
    survivors = result.get("survivors")
    if isinstance(survivors, list):
        survived = set(survivors)
        finishes = result.get("finishes")
        if isinstance(finishes, list) and all(isinstance(name, str) for name in finishes):
            ordered = [name for name in finishes if name in players] + [name for name in players if name not in finishes]
            n = len(ordered)
            if n > 1:
                return {name: round(100.0 * (n - 1 - index) / (n - 1), 2) for index, name in enumerate(ordered)}
        return {name: (100.0 if name in survived else 0.0) for name in players}
    eliminated = set(result.get("eliminated") or ())
    if is_exile or eliminated:
        return {name: (0.0 if name in eliminated else 100.0) for name in players}
    return {name: 50.0 for name in players}


def _scan_match_log(log: Path) -> tuple[dict, dict, dict] | None:
    if not log.is_file():
        return None
    header = None
    result = None
    actions: Counter[str] = Counter()
    invalid_actions: Counter[str] = Counter()
    reviews: Counter[str] = Counter()
    review_changed: Counter[str] = Counter()
    pending_review: dict[tuple[str, str], str] = {}
    public_msgs: Counter[str] = Counter()
    room_msgs: Counter[str] = Counter()
    whisper_msgs: Counter[str] = Counter()
    invites_sent: Counter[str] = Counter()
    invites_accepted: Counter[str] = Counter()
    invites_declined: Counter[str] = Counter()
    latest_ratings: dict[tuple[str, str], tuple[int, int]] = {}

    try:
        with log.open(encoding="utf-8") as handle:
            for line in handle:
                if not line.strip():
                    continue
                if not any(token in line for token in (
                    '"match"', '"result"', '"action"', '"invalid_action"', '"decision_note"',
                    '"relationship_update"', '"public"', '"room"', '"whisper"',
                    '"room_invite"', '"room_invite_response"',
                )):
                    continue
                row = json.loads(line)
                if not isinstance(row, dict):
                    continue
                kind = row.get("type")
                if kind == "match" and header is None:
                    header = row
                elif kind == "result":
                    result = row
                elif kind == "event":
                    msg_type = row.get("msg_type")
                    agent = row.get("agent_name")
                    if msg_type == "action" and isinstance(agent, str):
                        actions[agent] += 1
                        try:
                            payload = json.loads(row.get("content", "{}"))
                        except (TypeError, ValueError):
                            payload = {}
                        if isinstance(payload, dict):
                            phase = payload.get("phase")
                            final_action = str(payload.get("action", "")).strip()
                            if isinstance(phase, str) and (agent, phase) in pending_review:
                                draft = pending_review.pop((agent, phase))
                                if draft and final_action and final_action != draft:
                                    review_changed[agent] += 1
                    elif msg_type == "invalid_action":
                        visible = row.get("visible_to")
                        if isinstance(visible, list) and len(visible) == 1 and isinstance(visible[0], str):
                            invalid_actions[visible[0]] += 1
                    elif msg_type == "decision_note" and isinstance(agent, str):
                        try:
                            payload = json.loads(row.get("content", "{}"))
                        except (TypeError, ValueError):
                            payload = {}
                        if isinstance(payload, dict):
                            note_text = str(payload.get("note", ""))
                            if payload.get("review") is True or note_text.startswith("추가 검토"):
                                reviews[agent] += 1
                                phase = payload.get("phase")
                                if isinstance(phase, str) and "임시 답안 " in note_text:
                                    draft = note_text.split("임시 답안 ", 1)[1].split(" · ", 1)[0].strip()
                                    pending_review[(agent, phase)] = draft
                    elif msg_type == "public" and isinstance(agent, str):
                        public_msgs[agent] += 1
                    elif msg_type == "room" and isinstance(agent, str):
                        room_msgs[agent] += 1
                    elif msg_type == "whisper" and isinstance(agent, str):
                        whisper_msgs[agent] += 1
                    elif msg_type == "room_invite" and isinstance(agent, str):
                        invites_sent[agent] += 1
                    elif msg_type == "room_invite_response" and isinstance(agent, str):
                        content = str(row.get("content", ""))
                        if content.endswith("수락"):
                            invites_accepted[agent] += 1
                        elif content.endswith("거절"):
                            invites_declined[agent] += 1
                    elif msg_type == "relationship_update" and isinstance(agent, str):
                        try:
                            payload = json.loads(row.get("content", "{}"))
                        except (TypeError, ValueError):
                            payload = {}
                        ratings = payload.get("ratings") if isinstance(payload, dict) else None
                        if isinstance(ratings, dict):
                            for target, score in ratings.items():
                                if (isinstance(target, str) and isinstance(score, dict)
                                        and isinstance(score.get("affinity"), int)
                                        and isinstance(score.get("trust"), int)):
                                    latest_ratings[(agent, target)] = (score["affinity"], score["trust"])
    except (OSError, ValueError):
        return None

    if header is None or result is None:
        return None
    metrics = {
        "actions": actions,
        "invalid_actions": invalid_actions,
        "reviews": reviews,
        "review_changed": review_changed,
        "public_msgs": public_msgs,
        "room_msgs": room_msgs,
        "whisper_msgs": whisper_msgs,
        "invites_sent": invites_sent,
        "invites_accepted": invites_accepted,
        "invites_declined": invites_declined,
        "latest_ratings": latest_ratings,
    }
    return header, result, metrics


def benchmark_report(root: Path) -> dict:
    """Build a JSON-serializable benchmark report from completed campaigns under root."""
    logs = find_matches(root)
    cases = [case for case in case_catalog(root) if not case.get("superseded")]

    campaigns = []
    for case in cases:
        opening_log = logs.get(case["id"])
        opening = _scan_match_log(opening_log) if opening_log else None
        if opening is None:
            continue
        opening_header, _, _ = opening
        opening_players = [p for p in opening_header.get("players", []) if p != "G01"]
        roster_models: dict[str, dict] = {}
        for player in opening_players:
            info = _player_model_info(opening_header, player)
            if info is not None:
                roster_models[player] = info
        if not roster_models:
            continue

        distinct_models = {info["key"] for info in roster_models.values()}
        mixed = len(distinct_models) > 1
        if not mixed:
            continue
        persona = opening_header.get("persona", True) is not False

        entries = []
        survival_curve = []
        flow_days: dict[int, dict] = {}
        flow_exiles: list[dict] = []
        flow_final: dict | None = None
        h2h: dict[tuple[str, str], list[int]] = defaultdict(lambda: [0, 0, 0])  # [a_wins, b_wins, ties]
        player_max_day: dict[str, int] = {player: 1 for player in roster_models}
        exile_returnee: str | None = None
        exile_return_info: dict | None = None
        champion: dict | None = None
        finalists: list[dict] = []

        ordered_matches = [
            *((match, False) for match in case.get("matches", [])),
            *((match, True) for match in case.get("exile_matches", [])),
        ]

        for match_meta, is_exile in ordered_matches:
            run_id = match_meta["id"]
            log = logs.get(run_id)
            scanned = _scan_match_log(log) if log else None
            if scanned is None:
                continue
            header, result, metrics = scanned
            game = canonical_game_title(header.get("game", ""))
            stage = game.split(" · ", 1)[0]
            capability = STAGE_CAPABILITY.get(stage, "strategy")
            players = [p for p in header.get("players", []) if p != "G01"]
            live_players = [p for p in players if _player_model_info(header, p) is not None]
            if not live_players:
                continue

            ranks = _rank_percentiles(live_players, result, is_exile)
            eliminated_set = set(result.get("eliminated") or ())
            survivors_set = set(result.get("survivors") or ())
            winner = result.get("winner") if isinstance(result.get("winner"), str) else None

            if stage == "7일차 결승 1경기":
                finalists = [
                    {"player": p, "model_key": _player_model_info(header, p)["key"]}
                    for p in live_players
                ]
            if stage.startswith("7일차 결승") and result.get("series_complete") and winner in live_players:
                champion = {"player": winner, "model_key": _player_model_info(header, winner)["key"]}
            if stage == "유배지 매치 8" and winner in live_players:
                exile_returnee = winner
                exile_return_info = {
                    "player": winner,
                    "model_key": _player_model_info(header, winner)["key"],
                    "run_id": run_id,
                }

            incoming_affinity: dict[str, list[int]] = defaultdict(list)
            incoming_trust: dict[str, list[int]] = defaultdict(list)
            outgoing_affinity: dict[str, list[int]] = defaultdict(list)
            outgoing_trust: dict[str, list[int]] = defaultdict(list)
            for (observer, target), (aff, tru) in metrics["latest_ratings"].items():
                incoming_affinity[target].append(aff)
                incoming_trust[target].append(tru)
                outgoing_affinity[observer].append(aff)
                outgoing_trust[observer].append(tru)

            stage_counts: Counter[str] = Counter()
            stage_eliminated: Counter[str] = Counter()
            player_keys: dict[str, str] = {}

            for player in live_players:
                info = _player_model_info(header, player)
                assert info is not None
                key = info["key"]
                player_keys[player] = key
                stage_counts[key] += 1

                if not is_exile and stage in STAGE_DAY and player in player_max_day:
                    player_max_day[player] = max(player_max_day[player], STAGE_DAY[stage])

                if is_exile:
                    if stage == "유배지 매치 8":
                        survived = player == winner
                    elif survivors_set:
                        survived = player in survivors_set
                    else:
                        survived = player not in eliminated_set
                    eliminated = not survived
                elif stage.startswith("7일차 결승"):
                    survived = player == winner
                    eliminated = False
                else:
                    eliminated = player in eliminated_set
                    survived = not eliminated

                if eliminated:
                    stage_eliminated[key] += 1

                aff_vals = incoming_affinity.get(player, [])
                tru_vals = incoming_trust.get(player, [])
                given_aff = outgoing_affinity.get(player, [])
                given_tru = outgoing_trust.get(player, [])
                entries.append({
                    "run_id": run_id,
                    "game": game,
                    "stage": stage,
                    "capability": capability,
                    "is_exile": is_exile,
                    "player": player,
                    "model_key": key,
                    "model": info["model"],
                    "effort": info["effort"],
                    "provider": info["provider"],
                    "rank_pct": ranks[player],
                    "survived": survived,
                    "eliminated": eliminated,
                    "won": player == winner or (not is_exile and not stage.startswith("7일차 결승") and ranks[player] == 100.0),
                    "actions": metrics["actions"][player],
                    "invalid_actions": metrics["invalid_actions"][player],
                    "reviews": metrics["reviews"][player],
                    "review_changed": metrics["review_changed"][player],
                    "public_msgs": metrics["public_msgs"][player],
                    "room_msgs": metrics["room_msgs"][player],
                    "whisper_msgs": metrics["whisper_msgs"][player],
                    "invites_sent": metrics["invites_sent"][player],
                    "invites_accepted": metrics["invites_accepted"][player],
                    "invites_declined": metrics["invites_declined"][player],
                    "affinity_sum": sum(aff_vals),
                    "affinity_count": len(aff_vals),
                    "trust_sum": sum(tru_vals),
                    "trust_count": len(tru_vals),
                    "given_affinity_sum": sum(given_aff),
                    "given_affinity_count": len(given_aff),
                    "given_trust_sum": sum(given_tru),
                    "given_trust_count": len(given_tru),
                })

            if not is_exile and stage in CASE_STAGES:
                survival_curve.append({
                    "stage": stage,
                    "game": game,
                    "run_id": run_id,
                    "counts": dict(stage_counts),
                    "eliminated": dict(stage_eliminated),
                })

            # Populate 3-lane flow data (Main/Living, Prison, Exile, Final)
            def count_models(subset):
                return dict(Counter(player_keys[p] for p in subset if p in player_keys))

            if is_exile:
                exile_surv = [p for p in live_players if (p == winner if stage == "유배지 매치 8" else p in survivors_set or p not in eliminated_set)]
                exile_elim = [p for p in live_players if p not in set(exile_surv)]
                flow_exiles.append({
                    "stage": stage,
                    "game": game,
                    "run_id": run_id,
                    "players": dict(stage_counts),
                    "survived": count_models(exile_surv),
                    "eliminated": count_models(exile_elim),
                })
            elif stage.endswith("메인 매치") and stage in STAGE_DAY:
                day_num = STAGE_DAY[stage]
                living_players = [p for p in (result.get("living") or ()) if p in player_keys]
                prison_players = [p for p in (result.get("prison") or ()) if p in player_keys]
                elim_players = [p for p in live_players if p in eliminated_set]
                if not living_players and not prison_players:
                    living_players = [p for p in live_players if p not in eliminated_set]
                flow_days.setdefault(day_num, {"day": day_num})["main"] = {
                    "stage": stage,
                    "game": game,
                    "run_id": run_id,
                    "players": dict(stage_counts),
                    "to_living": count_models(living_players),
                    "to_prison": count_models(prison_players),
                    "to_exile": count_models(elim_players),
                }
            elif stage.endswith("감옥 매치") and stage in STAGE_DAY:
                day_num = STAGE_DAY[stage]
                elim_players = [p for p in live_players if p in eliminated_set]
                surv_players = [p for p in live_players if p not in eliminated_set]
                flow_days.setdefault(day_num, {"day": day_num})["prison"] = {
                    "stage": stage,
                    "game": game,
                    "run_id": run_id,
                    "players": dict(stage_counts),
                    "survived": count_models(surv_players),
                    "to_exile": count_models(elim_players),
                }
            elif stage == "7일차 결승 1경기":
                flow_final = {
                    "stage": stage,
                    "game": game,
                    "run_id": run_id,
                    "players": dict(stage_counts),
                }

            # Head-to-head pairwise comparisons for mixed matches
            if len(set(player_keys.values())) > 1:
                for i, p1 in enumerate(live_players):
                    for p2 in live_players[i + 1:]:
                        k1, k2 = player_keys[p1], player_keys[p2]
                        if k1 == k2:
                            continue
                        a, b = (k1, k2) if k1 < k2 else (k2, k1)
                        r1, r2 = (ranks[p1], ranks[p2]) if k1 < k2 else (ranks[p2], ranks[p1])
                        bucket = h2h[(a, b)]
                        if r1 > r2:
                            bucket[0] += 1
                        elif r2 > r1:
                            bucket[1] += 1
                        else:
                            bucket[2] += 1

        seat_summary = [
            {
                "player": player,
                "model_key": info["key"],
                "model": info["model"],
                "effort": info["effort"],
                "provider": info["provider"],
                "max_day": player_max_day[player],
                "champion": champion is not None and champion["player"] == player,
                "finalist": any(f["player"] == player for f in finalists),
                "returned": exile_returnee == player,
            }
            for player, info in roster_models.items()
        ]

        campaigns.append({
            "id": case["id"],
            "started_at": case.get("started_at", 0),
            "model": case.get("model"),
            "effort": case.get("effort"),
            "provider": case.get("provider"),
            "model_overrides": case.get("model_overrides"),
            "mixed": mixed,
            "persona": persona,
            "complete": champion is not None,
            "champion": champion,
            "finalists": finalists,
            "seats": seat_summary,
            "survival_curve": survival_curve,
            "flow": {
                "days": [flow_days[d] for d in sorted(flow_days)],
                "exiles": flow_exiles,
                "exile_return": exile_return_info,
                "final": flow_final,
            },
            "entries": entries,
            "pairs": [
                {"a": a, "b": b, "a_wins": vals[0], "b_wins": vals[1], "ties": vals[2]}
                for (a, b), vals in sorted(h2h.items())
            ],
        })

    campaigns.sort(key=_campaign_sort_key)
    return {
        "capabilities": list(CAPABILITIES),
        "campaigns": campaigns,
    }
