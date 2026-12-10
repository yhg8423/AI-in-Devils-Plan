import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from games.match import DAY_ONE_MAIN, DAY_ONE_PRISON

from .benchmark import benchmark_report


def write_log(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in rows) + "\n", encoding="utf-8")


class BenchmarkTest(unittest.TestCase):
    def test_benchmark_report_aggregates_mixed_campaign_metrics_and_h2h(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            day1_main = root / "matches/solar-mix/day1-main/events.jsonl"
            day1_prison = root / "matches/solar-mix/day1-prison/events.jsonl"

            write_log(day1_main, [
                {
                    "type": "match",
                    "game": DAY_ONE_MAIN,
                    "players": ["P01", "P02", "P03"],
                    "seed": 42,
                    "pieces": {"P01": 1, "P02": 1, "P03": 1},
                    "model": "upstage/solar-mini-4-5",
                    "effort": "medium",
                    "provider": "openrouter",
                    "persona": False,
                    "model_players": ["P01", "P02", "P03"],
                    "model_overrides": {
                        "P02": {"provider": "openrouter", "model": "qwen/qwen3.8-27b", "effort": "medium"},
                        "P03": {"provider": "openrouter", "model": "qwen/qwen3.8-27b", "effort": "medium"},
                    },
                    "model_turn_limit": 2000,
                    "allow_review": True,
                },
                {"type": "event", "msg_type": "public", "agent_name": "P01", "visible_to": "all", "content": "공개 발언"},
                {"type": "event", "msg_type": "room", "agent_name": "P01", "visible_to": ["P01", "P02"], "content": "룸 발언"},
                {"type": "event", "msg_type": "whisper", "agent_name": "P02", "visible_to": ["P02", "P03"], "content": "귓속말"},
                {"type": "event", "msg_type": "room_invite", "agent_name": "P01", "visible_to": ["P01", "P02"], "content": "초대 #1 · 1번룸 · 논의"},
                {"type": "event", "msg_type": "room_invite_response", "agent_name": "P02", "visible_to": ["P02", "P01"], "content": "초대 #1 · 1번룸 · 수락"},
                {
                    "type": "event",
                    "msg_type": "decision_note",
                    "agent_name": "P01",
                    "visible_to": ["P01"],
                    "content": json.dumps({"phase": "choice_1", "note": "추가 검토 · 임시 답안 보험금 · 다시 확인"}),
                },
                {"type": "event", "msg_type": "action", "agent_name": "P01", "visible_to": ["P01"], "content": json.dumps({"phase": "choice_1", "action": "성과금"})},
                {"type": "event", "msg_type": "action", "agent_name": "P02", "visible_to": ["P02"], "content": json.dumps({"phase": "choice_1", "action": "보험금"})},
                {"type": "event", "msg_type": "invalid_action", "agent_name": "System", "visible_to": ["P02"], "content": "{}"},
                {
                    "type": "event",
                    "msg_type": "relationship_update",
                    "agent_name": "P02",
                    "visible_to": ["P02"],
                    "content": json.dumps({"checkpoint": "끝", "ratings": {"P01": {"affinity": 70, "trust": 80, "reason": "협력"}}}),
                },
                {
                    "type": "result",
                    "ranking": ["P01", "P02", "P03"],
                    "living": ["P01"],
                    "prison": ["P02", "P03"],
                    "eliminated": [],
                    "pieces": {"P01": 2, "P02": 1, "P03": 1},
                },
            ])
            write_log(day1_prison, [
                {
                    "type": "match",
                    "game": DAY_ONE_PRISON,
                    "players": ["P02", "P03"],
                    "seed": 42,
                    "pieces": {"P02": 1, "P03": 1},
                    "model": "upstage/solar-mini-4-5",
                    "effort": "medium",
                    "provider": "openrouter",
                    "persona": False,
                    "from_main": str(day1_main),
                    "model_players": ["P02", "P03"],
                    "model_overrides": {
                        "P02": {"provider": "openrouter", "model": "qwen/qwen3.8-27b", "effort": "medium"},
                        "P03": {"provider": "openrouter", "model": "qwen/qwen3.8-27b", "effort": "medium"},
                    },
                    "model_turn_limit": 2000,
                    "allow_review": True,
                },
                {"type": "event", "msg_type": "action", "agent_name": "P02", "visible_to": ["P02"], "content": "{}"},
                {
                    "type": "result",
                    "ranking": ["P02", "P03"],
                    "eliminated": ["P03"],
                    "pieces": {"P02": 1, "P03": 0},
                },
            ])
            # Single-model campaign should be excluded from benchmark comparisons.
            single_main = root / "matches/all-single/day1-main/events.jsonl"
            single_prison = root / "matches/all-single/day1-prison/events.jsonl"
            write_log(single_main, [
                {
                    "type": "match",
                    "game": DAY_ONE_MAIN,
                    "players": ["P01", "P02"],
                    "seed": 1,
                    "pieces": {"P01": 1, "P02": 1},
                    "model": "gpt-6-luna",
                    "effort": "medium",
                    "provider": "codex",
                    "model_players": ["P01", "P02"],
                    "model_turn_limit": 2000,
                    "allow_review": True,
                },
                {"type": "result", "ranking": ["P01", "P02"], "living": ["P01"], "prison": ["P02"], "eliminated": [], "pieces": {"P01": 2, "P02": 1}},
            ])
            write_log(single_prison, [
                {
                    "type": "match",
                    "game": DAY_ONE_PRISON,
                    "players": ["P02"],
                    "seed": 1,
                    "pieces": {"P02": 1},
                    "model": "gpt-6-luna",
                    "effort": "medium",
                    "provider": "codex",
                    "from_main": str(single_main),
                    "model_players": ["P02"],
                    "model_turn_limit": 2000,
                    "allow_review": True,
                },
                {"type": "result", "ranking": ["P02"], "eliminated": ["P02"], "pieces": {"P02": 0}},
            ])

            report = benchmark_report(root)
            self.assertEqual(len(report["capabilities"]), 5)
            self.assertEqual(len(report["campaigns"]), 1)
            campaign = report["campaigns"][0]
            self.assertTrue(campaign["mixed"])
            self.assertFalse(campaign["persona"])
            self.assertEqual(len(campaign["survival_curve"]), 2)
            self.assertEqual(len(campaign["flow"]["days"]), 1)
            day1_flow = campaign["flow"]["days"][0]
            self.assertEqual(day1_flow["main"]["to_living"], {"upstage/solar-mini-4-5 · medium": 1})
            self.assertEqual(day1_flow["main"]["to_prison"], {"qwen/qwen3.8-27b · medium": 2})
            self.assertEqual(day1_flow["prison"]["survived"], {"qwen/qwen3.8-27b · medium": 1})
            self.assertEqual(day1_flow["prison"]["to_exile"], {"qwen/qwen3.8-27b · medium": 1})
            self.assertEqual(campaign["pairs"], [{
                "a": "qwen/qwen3.8-27b · medium",
                "b": "upstage/solar-mini-4-5 · medium",
                "a_wins": 0,
                "b_wins": 2,
                "ties": 0,
            }])
            p01_entry = next(e for e in campaign["entries"] if e["player"] == "P01")
            self.assertEqual(p01_entry["rank_pct"], 100.0)
            self.assertEqual(p01_entry["capability"], "social")
            self.assertEqual(p01_entry["affinity_sum"], 70)
            self.assertEqual(p01_entry["trust_sum"], 80)
            self.assertEqual(p01_entry["public_msgs"], 1)
            self.assertEqual(p01_entry["room_msgs"], 1)
            self.assertEqual(p01_entry["invites_sent"], 1)
            self.assertEqual(p01_entry["reviews"], 1)
            self.assertEqual(p01_entry["review_changed"], 1)
            p02_main = next(e for e in campaign["entries"] if e["player"] == "P02" and e["stage"] == "1일차 메인 매치")
            self.assertEqual(p02_main["actions"], 1)
            self.assertEqual(p02_main["invalid_actions"], 1)
            self.assertEqual(p02_main["whisper_msgs"], 1)
            self.assertEqual(p02_main["invites_accepted"], 1)
            self.assertEqual(p02_main["given_affinity_sum"], 70)
            self.assertEqual(p02_main["given_trust_sum"], 80)


if __name__ == "__main__":
    unittest.main()
