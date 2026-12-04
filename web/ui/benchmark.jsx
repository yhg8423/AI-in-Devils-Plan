import React, {useEffect, useMemo, useState} from "react";
import {Selector} from "@astryxdesign/core/Selector";
import {Tab, TabList} from "@astryxdesign/core/TabList";
import {caseTitle} from "./cases.js";
import {runHref} from "./home.jsx";
import {LoadingStatus} from "./loading-status.jsx";
import {en, gameTitle, tr} from "./locale.js";
import {fetchBenchmark} from "./replay.js";
import "./benchmark.css";

const MODEL_COLORS = [
  "#ebbb76", "#7ec4cf", "#c792ea", "#98c379", "#e06c75", "#61afef", "#d19a66", "#56b6c2",
];

const CAPABILITY_NOTES = {
  social: {
    ko: "양자택일 · 미스터리 거래소 · 보석 암시장 (다자 협상, 정보 거래, 연맹·배신 판단)",
    en: "Either/Or · Mystery Stock Exchange · Gem Black Market (negotiation, alliances, information trading).",
  },
  game_theory: {
    ko: "무거운 13 · 경매 빙고 · HIT, STAY · 그라데이션 · 포인트 오목 (비공개 입찰, 리스크 관리, 상대 수 읽기)",
    en: "Heavy 13 · Auction Bingo · HIT, STAY · Gradation · Point Gomoku (sealed bidding, risk management, reading opponents).",
  },
  deduction: {
    ko: "러시안 룰렛 · 히든 워드 · 수식의 탑 · 비밀 코드 · 울타리 치기 · 수식 신호등 (단서 종합, 조건 탐색, 수식·단어 추리)",
    en: "Russian Roulette · Hidden Word · Equation Tower · Secret Code · Loop Fence · Equation Signal (clue synthesis, logic, equation & word deduction).",
  },
  spatial_memory: {
    ko: "돼지 저금통 · 벽바둑 2 · 카드 장기 · 컬러 링크 · 피스 퍼즐 · 달라진 그림 찾기 · 대칭 퍼즐 · 만국기 · 네모 세기 (보드 수읽기, 공간 배치, 시각·상태 기억)",
    en: "Piggy Bank · Wall Go 2 · Card Janggi · Color Link · Piece Puzzle · Spot the Difference · Symmetrical Puzzle · Flags · Rectangle Counting (spatial planning, board play, visual & state memory).",
  },
};

function formatPct(value) {
  return value == null ? "—" : `${value.toFixed(1)}%`;
}

function formatNum(value, digits = 1) {
  return value == null ? "—" : value.toFixed(digits);
}

function aggregateBenchmark(campaigns, capabilities) {
  const byModel = new Map();
  const ensure = (key, meta = {}) => {
    if (!byModel.has(key)) {
      byModel.set(key, {
        key,
        model: meta.model ?? key,
        effort: meta.effort ?? "",
        provider: meta.provider ?? "",
        seats: 0,
        champions: 0,
        finalists: 0,
        returned: 0,
        maxDaySum: 0,
        matches: 0,
        rankSum: 0,
        exileMatches: 0,
        exileSurvived: 0,
        actions: 0,
        invalidActions: 0,
        reviews: 0,
        reviewChanged: 0,
        publicMsgs: 0,
        roomMsgs: 0,
        whisperMsgs: 0,
        invitesSent: 0,
        invitesAccepted: 0,
        invitesDeclined: 0,
        affinitySum: 0,
        affinityCount: 0,
        trustSum: 0,
        trustCount: 0,
        givenAffinitySum: 0,
        givenAffinityCount: 0,
        givenTrustSum: 0,
        givenTrustCount: 0,
        capabilities: Object.fromEntries(capabilities.map(({id}) => [id, {sum: 0, count: 0, best: null}])),
      });
    }
    return byModel.get(key);
  };

  const pairTotals = new Map();
  let totalMatches = 0;

  for (const campaign of campaigns) {
    const matchIds = new Set();
    for (const seat of campaign.seats ?? []) {
      const row = ensure(seat.model_key, seat);
      row.seats += 1;
      row.maxDaySum += seat.max_day ?? 1;
      if (seat.champion) row.champions += 1;
      if (seat.finalist) row.finalists += 1;
      if (seat.returned) row.returned += 1;
    }
    for (const entry of campaign.entries ?? []) {
      matchIds.add(entry.run_id);
      const row = ensure(entry.model_key, entry);
      row.matches += 1;
      row.rankSum += entry.rank_pct;
      if (entry.is_exile) {
        row.exileMatches += 1;
        if (entry.survived) row.exileSurvived += 1;
      }
      row.actions += entry.actions ?? 0;
      row.invalidActions += entry.invalid_actions ?? 0;
      row.reviews += entry.reviews ?? 0;
      row.reviewChanged += entry.review_changed ?? 0;
      row.publicMsgs += entry.public_msgs ?? 0;
      row.roomMsgs += entry.room_msgs ?? 0;
      row.whisperMsgs += entry.whisper_msgs ?? 0;
      row.invitesSent += entry.invites_sent ?? 0;
      row.invitesAccepted += entry.invites_accepted ?? 0;
      row.invitesDeclined += entry.invites_declined ?? 0;
      row.affinitySum += entry.affinity_sum ?? 0;
      row.affinityCount += entry.affinity_count ?? 0;
      row.trustSum += entry.trust_sum ?? 0;
      row.trustCount += entry.trust_count ?? 0;
      row.givenAffinitySum += entry.given_affinity_sum ?? 0;
      row.givenAffinityCount += entry.given_affinity_count ?? 0;
      row.givenTrustSum += entry.given_trust_sum ?? 0;
      row.givenTrustCount += entry.given_trust_count ?? 0;
      const cap = row.capabilities[entry.capability];
      if (cap) {
        cap.sum += entry.rank_pct;
        cap.count += 1;
        if (!cap.best || entry.rank_pct > cap.best.rank_pct) {
          cap.best = {run_id: entry.run_id, case_id: campaign.id, game: entry.game, player: entry.player, rank_pct: entry.rank_pct};
        }
      }
    }
    totalMatches += matchIds.size;
    for (const pair of campaign.pairs ?? []) {
      const pairKey = `${pair.a}\0${pair.b}`;
      const existing = pairTotals.get(pairKey) ?? {a: pair.a, b: pair.b, a_wins: 0, b_wins: 0, ties: 0};
      existing.a_wins += pair.a_wins;
      existing.b_wins += pair.b_wins;
      existing.ties += pair.ties;
      pairTotals.set(pairKey, existing);
    }
  }

  const models = [...byModel.values()].map((row) => {
    const totalAttempts = row.actions + row.invalidActions;
    const avgRank = row.matches ? row.rankSum / row.matches : null;
    const avgDay = row.seats ? row.maxDaySum / row.seats : null;
    const exileRate = row.exileMatches ? (100 * row.exileSurvived) / row.exileMatches : null;
    const compliance = totalAttempts ? (100 * row.actions) / totalAttempts : null;
    const avgAffinity = row.affinityCount ? row.affinitySum / row.affinityCount : null;
    const avgTrust = row.trustCount ? row.trustSum / row.trustCount : null;
    const avgGivenAffinity = row.givenAffinityCount ? row.givenAffinitySum / row.givenAffinityCount : null;
    const avgGivenTrust = row.givenTrustCount ? row.givenTrustSum / row.givenTrustCount : null;
    const totalSpeeches = row.publicMsgs + row.roomMsgs + row.whisperMsgs;
    const reviewRate = row.actions ? (100 * row.reviews) / row.actions : null;
    const reviewChangeRate = row.reviews ? (100 * row.reviewChanged) / row.reviews : null;
    const inviteResponses = row.invitesAccepted + row.invitesDeclined;
    const inviteAcceptRate = inviteResponses ? (100 * row.invitesAccepted) / inviteResponses : null;
    const capabilityScores = Object.fromEntries(
      capabilities.map(({id}) => {
        const {sum, count, best} = row.capabilities[id];
        return [id, {score: count ? sum / count : null, count, best}];
      }),
    );
    return {
      ...row,
      avgRank,
      avgDay,
      exileRate,
      compliance,
      avgAffinity,
      avgTrust,
      avgGivenAffinity,
      avgGivenTrust,
      totalSpeeches,
      reviewRate,
      reviewChangeRate,
      inviteResponses,
      inviteAcceptRate,
      capabilityScores,
    };
  });

  return {
    models,
    pairs: [...pairTotals.values()],
    totalMatches,
    totalEntries: models.reduce((sum, row) => sum + row.matches, 0),
  };
}

function modelColorMap(models) {
  const keys = [...models].map((m) => m.key).sort();
  return Object.fromEntries(keys.map((key, index) => [key, MODEL_COLORS[index % MODEL_COLORS.length]]));
}

function campaignLabel(campaign) {
  const base = caseTitle(campaign);
  return campaign.persona === false ? `${base} (${tr("노페르소나", "No persona")})` : base;
}

function SurvivalSankey({campaign, colors}) {
  const [hovered, setHovered] = useState(null);
  const stageList = campaign.survival_curve ?? [];

  // Build day-by-day mainline columns (Day 1..6 Main, Final 1, Champion)
  const columns = useMemo(() => {
    const cols = [];
    for (const stage of stageList) {
      if (stage.stage.endsWith("메인 매치")) {
        const dayNum = stage.stage.match(/^(\d+)일차/)?.[1];
        cols.push({
          key: stage.run_id,
          label: dayNum ? tr(`${dayNum}일차`, `Day ${dayNum}`) : stage.stage,
          game: stage.game,
          runId: stage.run_id,
          counts: stage.counts,
        });
      } else if (stage.stage === "7일차 결승 1경기") {
        cols.push({
          key: stage.run_id,
          label: tr("결승", "Final"),
          game: stage.game,
          runId: stage.run_id,
          counts: stage.counts,
        });
      }
    }
    if (campaign.champion) {
      const lastFinal = [...stageList].reverse().find((s) => s.stage.startsWith("7일차 결승"));
      cols.push({
        key: "champion",
        label: tr("우승", "Winner"),
        game: `${campaign.champion.player} (${campaign.champion.model_key})`,
        runId: lastFinal?.run_id ?? campaign.id,
        counts: {[campaign.champion.model_key]: 1},
        isChampion: true,
      });
    }
    return cols;
  }, [stageList, campaign.champion, campaign.id]);

  const campaignModels = useMemo(() => {
    const first = columns[0]?.counts ?? {};
    const allKeys = [...new Set(columns.flatMap((c) => Object.keys(c.counts)))];
    return allKeys.sort((a, b) => (first[b] ?? 0) - (first[a] ?? 0) || a.localeCompare(b));
  }, [columns]);

  if (columns.length === 0) return null;

  const width = 940;
  const height = 310;
  const padX = 36;
  const topY = 44;
  const flowHeight = 196;
  const nodeW = 16;
  const nodeGap = 5;
  const maxPlayers = Math.max(1, ...columns.map((c) => Object.values(c.counts).reduce((a, b) => a + b, 0)));
  const unitH = (flowHeight - Math.max(0, campaignModels.length - 1) * nodeGap) / maxPlayers;
  const colStep = columns.length > 1 ? (width - padX * 2 - nodeW) / (columns.length - 1) : 0;

  // Layout nodes per column
  const positioned = columns.map((col, colIdx) => {
    const x = padX + colIdx * colStep;
    const total = Object.values(col.counts).reduce((a, b) => a + b, 0);
    const activeModels = campaignModels.filter((k) => (col.counts[k] ?? 0) > 0);
    const totalH = total * unitH + Math.max(0, activeModels.length - 1) * nodeGap;
    let y = topY + (flowHeight - totalH) * 0.25;
    const nodes = {};
    for (const key of activeModels) {
      const count = col.counts[key];
      const h = Math.max(8, count * unitH);
      nodes[key] = {x, y, h, count};
      y += h + nodeGap;
    }
    return {...col, x, total, nodes};
  });

  // Build flow ribbons + elimination drop-offs + exile return inflows
  const ribbons = [];
  const dropOffs = [];
  const inflows = [];

  for (let i = 0; i < positioned.length - 1; i++) {
    const left = positioned[i];
    const right = positioned[i + 1];
    const x0 = left.x + nodeW;
    const x1 = right.x;
    const cx = (x0 + x1) / 2;

    for (const key of campaignModels) {
      const src = left.nodes[key];
      const dst = right.nodes[key];
      const srcCount = src?.count ?? 0;
      const dstCount = dst?.count ?? 0;
      const carried = Math.min(srcCount, dstCount);

      if (carried > 0 && src && dst) {
        const srcH = (src.h * carried) / srcCount;
        const dstH = (dst.h * carried) / dstCount;
        const y0Top = src.y;
        const y0Bot = src.y + srcH;
        const y1Top = dst.y;
        const y1Bot = dst.y + dstH;
        ribbons.push({
          id: `${i}-${key}`,
          key,
          count: carried,
          from: left.label,
          to: right.label,
          d: `M ${x0} ${y0Top} C ${cx} ${y0Top}, ${cx} ${y1Top}, ${x1} ${y1Top} L ${x1} ${y1Bot} C ${cx} ${y1Bot}, ${cx} ${y0Bot}, ${x0} ${y0Bot} Z`,
        });
      }

      // Elimination branch curving downward
      const dropped = srcCount - carried;
      if (dropped > 0 && src) {
        const y0Top = src.y + (src.h * carried) / srcCount;
        const y0Bot = src.y + src.h;
        const dropH = Math.max(5, y0Bot - y0Top);
        const endX = x0 + Math.min(46, (x1 - x0) * 0.42);
        const endY = topY + flowHeight + 28;
        const ctrlX = x0 + (endX - x0) * 0.55;
        dropOffs.push({
          id: `drop-${i}-${key}`,
          key,
          dropped,
          endX,
          endY,
          d: `M ${x0} ${y0Top} C ${ctrlX} ${y0Top}, ${endX - 4} ${endY - dropH - 12}, ${endX} ${endY - dropH} L ${endX} ${endY} C ${endX - 8} ${endY - 12}, ${ctrlX - 6} ${y0Bot}, ${x0} ${y0Bot} Z`,
        });
      }

      // Exile returnee inflow (e.g. Day 6)
      const gained = dstCount - carried;
      if (gained > 0 && dst) {
        const y1Top = dst.y + (dst.h * carried) / dstCount;
        const y1Bot = dst.y + dst.h;
        const gainH = Math.max(6, y1Bot - y1Top);
        const startX = x1 - Math.min(48, (x1 - x0) * 0.44);
        const startY = topY + flowHeight + 34;
        const ctrlX = startX + (x1 - startX) * 0.45;
        inflows.push({
          id: `ret-${i}-${key}`,
          key,
          gained,
          startX,
          startY,
          d: `M ${startX} ${startY - gainH} C ${ctrlX} ${startY - gainH}, ${ctrlX} ${y1Top}, ${x1} ${y1Top} L ${x1} ${y1Bot} C ${ctrlX} ${y1Bot}, ${ctrlX} ${startY}, ${startX} ${startY} Z`,
        });
      }
    }
  }

  return (
    <div className="sankey-wrap">
      <div className="legend-row">
        {campaignModels.map((key) => {
          const active = hovered === key;
          const dimmed = hovered && !active;
          return (
            <button
              key={key}
              type="button"
              className={`legend-item legend-btn${active ? " is-active" : ""}${dimmed ? " is-dimmed" : ""}`}
              onMouseEnter={() => setHovered(key)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(key)}
              onBlur={() => setHovered(null)}
            >
              <span className="model-dot" style={{background: colors[key] ?? MODEL_COLORS[0]}} aria-hidden="true" />
              {key}
            </button>
          );
        })}
      </div>

      <div className="sankey-scroll">
        <svg
          className="sankey-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={tr("일차별 모델 생존 흐름도", "Model survival flow chart by day")}
        >
          {/* Elimination drop-off branches */}
          {dropOffs.map((drop) => {
            const dim = hovered && hovered !== drop.key;
            return (
              <g key={drop.id} className={dim ? "sankey-dim" : undefined}>
                <path d={drop.d} fill={colors[drop.key] ?? MODEL_COLORS[0]} fillOpacity={0.22}>
                  <title>{`${drop.key}: -${drop.dropped}${tr("명 탈락", " eliminated")}`}</title>
                </path>
                <text x={drop.endX} y={drop.endY + 13} textAnchor="middle" className="sankey-drop-label">
                  -{drop.dropped}
                </text>
              </g>
            );
          })}

          {/* Exile returnee inflow branches */}
          {inflows.map((flow) => {
            const dim = hovered && hovered !== flow.key;
            return (
              <g key={flow.id} className={dim ? "sankey-dim" : undefined}>
                <path
                  d={flow.d}
                  fill={colors[flow.key] ?? MODEL_COLORS[0]}
                  fillOpacity={0.55}
                  stroke={colors[flow.key] ?? MODEL_COLORS[0]}
                  strokeDasharray="3 2"
                >
                  <title>{`${flow.key}: +${flow.gained} ${tr("유배지 복귀", "exile return")}`}</title>
                </path>
                <text x={flow.startX} y={flow.startY + 13} textAnchor="middle" className="sankey-return-label">
                  +{flow.gained} {tr("복귀", "ret")}
                </text>
              </g>
            );
          })}

          {/* Main survival flow ribbons */}
          {ribbons.map((ribbon) => {
            const active = hovered === ribbon.key;
            const dim = hovered && !active;
            return (
              <path
                key={ribbon.id}
                d={ribbon.d}
                fill={colors[ribbon.key] ?? MODEL_COLORS[0]}
                fillOpacity={active ? 0.62 : dim ? 0.08 : 0.36}
                className="sankey-ribbon"
                onMouseEnter={() => setHovered(ribbon.key)}
                onMouseLeave={() => setHovered(null)}
              >
                <title>{`${ribbon.key}: ${ribbon.from} → ${ribbon.to} (${ribbon.count}${tr("명", "")})`}</title>
              </path>
            );
          })}

          {/* Stage columns & model nodes */}
          {positioned.map((col) => (
            <g key={col.key}>
              <a href={runHref(col.runId, campaign.id)} className="sankey-col-link">
                <text x={col.x + nodeW / 2} y={18} textAnchor="middle" className="sankey-col-title">
                  {col.label}
                </text>
                <text x={col.x + nodeW / 2} y={33} textAnchor="middle" className="sankey-col-sub">
                  {col.isChampion ? campaign.champion?.player : `${col.total}${tr("명", "")}`}
                </text>
              </a>
              {Object.entries(col.nodes).map(([key, node]) => {
                const dim = hovered && hovered !== key;
                return (
                  <g
                    key={key}
                    className={dim ? "sankey-dim" : undefined}
                    onMouseEnter={() => setHovered(key)}
                    onMouseLeave={() => setHovered(null)}
                  >
                    <rect
                      x={node.x}
                      y={node.y}
                      width={nodeW}
                      height={node.h}
                      fill={colors[key] ?? MODEL_COLORS[0]}
                      stroke="#10161e"
                      strokeWidth="1"
                    >
                      <title>{`${col.label} · ${key}: ${node.count}${tr("명", "")}`}</title>
                    </rect>
                    {node.h >= 12 && (
                      <text
                        x={node.x + nodeW / 2}
                        y={node.y + node.h / 2 + 4}
                        textAnchor="middle"
                        className="sankey-node-count"
                      >
                        {node.count}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
      </div>

      {/* Quick replay links for all stages (including Prison matches) */}
      <div className="stage-chip-row">
        {stageList.map((stage) => (
          <a key={stage.run_id} className="stage-chip" href={runHref(stage.run_id, campaign.id)}>
            {gameTitle(stage.game)}
          </a>
        ))}
      </div>
    </div>
  );
}

export function BenchmarkPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [scope, setScope] = useState("all");
  const [tab, setTab] = useState("leaderboard");
  const [sortBy, setSortBy] = useState("avgRank");

  useEffect(() => {
    const controller = new AbortController();
    fetchBenchmark(controller.signal)
      .then((report) => {
        if (!controller.signal.aborted) setData(report);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError(tr("벤치마크 데이터를 불러오지 못했습니다.", "Could not load benchmark data."));
        }
      });
    return () => controller.abort();
  }, []);

  const campaigns = data?.campaigns ?? [];
  const capabilities = data?.capabilities ?? [];

  const filteredCampaigns = useMemo(() => {
    if (scope === "all") return campaigns;
    if (scope === "no_persona") return campaigns.filter((c) => c.persona === false);
    return campaigns.filter((c) => c.id === scope);
  }, [campaigns, scope]);

  const summary = useMemo(
    () => aggregateBenchmark(filteredCampaigns, capabilities),
    [filteredCampaigns, capabilities],
  );

  const sortedModels = useMemo(() => {
    const metric = (row) => {
      if (sortBy === "avgDay") return row.avgDay ?? -1;
      if (sortBy === "champions") return row.champions * 100 + row.finalists * 10 + (row.avgRank ?? 0);
      return row.avgRank ?? -1;
    };
    return [...summary.models].sort((a, b) => metric(b) - metric(a) || b.matches - a.matches);
  }, [summary.models, sortBy]);

  const colors = useMemo(() => modelColorMap(summary.models), [summary.models]);

  const scopeOptions = useMemo(() => {
    const base = [
      {value: "all", label: tr("전체 혼합 플레이 기록", "All mixed replays")},
    ];
    if (campaigns.some((c) => c.persona === false)) {
      base.push({value: "no_persona", label: tr("노페르소나 실험만", "No-persona runs only")});
    }
    for (const c of campaigns) {
      base.push({value: c.id, label: campaignLabel(c)});
    }
    return base;
  }, [campaigns]);

  const h2hMatrix = useMemo(() => {
    const modelKeys = sortedModels.map((m) => m.key);
    const lookup = new Map();
    for (const pair of summary.pairs) {
      lookup.set(`${pair.a}\0${pair.b}`, {wins: pair.a_wins, losses: pair.b_wins, ties: pair.ties});
      lookup.set(`${pair.b}\0${pair.a}`, {wins: pair.b_wins, losses: pair.a_wins, ties: pair.ties});
    }
    return {modelKeys, lookup};
  }, [sortedModels, summary.pairs]);

  const capabilityLeaders = useMemo(() => {
    const leaders = {};
    for (const cap of capabilities) {
      let best = -1;
      for (const row of sortedModels) {
        const score = row.capabilityScores[cap.id]?.score;
        if (score != null && score > best) best = score;
      }
      leaders[cap.id] = best;
    }
    return leaders;
  }, [capabilities, sortedModels]);

  if (!data && !error) {
    return <main className="shell benchmark-page"><LoadingStatus /></main>;
  }
  if (error) {
    return <main className="shell benchmark-page"><p className="benchmark-empty" role="status">{error}</p></main>;
  }

  return <main className="shell benchmark-page">
    <header className="benchmark-header">
      <div>
        <h1>{tr("LLM 모델 벤치마크", "LLM Model Benchmark")}</h1>
        <p>
          {tr(
            "서로 다른 모델이 같은 판에서 직접 맞붙은 혼합 플레이 기록만 집계합니다.",
            "Aggregated exclusively from mixed-model replays where multiple models compete head-to-head in the same match.",
          )}
        </p>
      </div>
      <div className="benchmark-controls">
        <Selector
          label={tr("집계 범위", "Scope")}
          size="sm"
          variant="secondary"
          value={scope}
          options={scopeOptions}
          onChange={setScope}
        />
      </div>
    </header>

    <section className="benchmark-kpis" aria-label={tr("집계 요약", "Summary")}>
      <div className="kpi-card">
        <span>{tr("플레이 기록", "Replays")}</span>
        <strong>{filteredCampaigns.length}</strong>
      </div>
      <div className="kpi-card">
        <span>{tr("비교 모델", "Models")}</span>
        <strong>{sortedModels.length}</strong>
      </div>
      <div className="kpi-card">
        <span>{tr("완료 매치", "Matches")}</span>
        <strong>{summary.totalMatches}</strong>
      </div>
      <div className="kpi-card">
        <span>{tr("누적 출전", "Total Appearances")}</span>
        <strong>{summary.totalEntries}</strong>
      </div>
    </section>

    <div className="benchmark-tabs">
      <TabList
        role="tablist"
        aria-label={tr("벤치마크 섹션", "Benchmark sections")}
        size="sm"
        value={tab}
        onChange={setTab}
      >
        <Tab id="tab-leaderboard" value="leaderboard" label={tr("모델 리더보드", "Leaderboard")} panelId="benchmark-panel" />
        <Tab id="tab-capabilities" value="capabilities" label={tr("영역별 역량", "Capabilities")} panelId="benchmark-panel" />
        <Tab id="tab-behavior" value="behavior" label={tr("사회적 평판 & 성향", "Social & Behavior")} panelId="benchmark-panel" />
        <Tab id="tab-campaigns" value="campaigns" label={tr("생존 추이 & 직접 대결", "Survival & Head-to-Head")} panelId="benchmark-panel" />
      </TabList>
      {tab === "leaderboard" && (
        <Selector
          label={tr("정렬 기준", "Sort by")}
          size="sm"
          variant="ghost"
          value={sortBy}
          options={[
            {value: "avgRank", label: tr("평균 순위 점수", "Avg rank score")},
            {value: "avgDay", label: tr("평균 생존 일차", "Avg survival day")},
            {value: "champions", label: tr("우승 · 결승 진출", "Champions & finalists")},
          ]}
          onChange={setSortBy}
        />
      )}
    </div>

    <section id="benchmark-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="benchmark-panel">
      {sortedModels.length === 0 ? (
        <p className="benchmark-empty">{tr("선택한 조건에 해당하는 완료된 플레이 기록이 아직 없습니다.", "No completed replays match this filter yet.")}</p>
      ) : tab === "leaderboard" ? (
        <div className="benchmark-table-wrap">
          <table className="benchmark-table">
            <thead>
              <tr>
                <th>{tr("순위", "#")}</th>
                <th>{tr("모델", "Model")}</th>
                <th>{tr("참가자", "Players")}</th>
                <th>{tr("출전 경기", "Appearances")}</th>
                <th>{tr("우승", "Wins")}</th>
                <th>{tr("결승 진출", "Finals")}</th>
                <th>{tr("평균 생존", "Avg Survival")}</th>
                <th>{tr("평균 순위 점수", "Avg Rank Score")}</th>
                <th>{tr("유배지 생존", "Exile Survival")}</th>
                <th>{tr("받은 평판", "Reputation")}</th>
              </tr>
            </thead>
            <tbody>
              {sortedModels.map((row, index) => (
                <tr key={row.key}>
                  <td className="num rank-num">{index + 1}</td>
                  <td>
                    <div className="model-cell">
                      <span className="model-dot" style={{background: colors[row.key]}} aria-hidden="true" />
                      <div>
                        <strong>{row.model}</strong>
                        <small>{[row.provider, row.effort].filter(Boolean).join(" · ") || "—"}</small>
                      </div>
                    </div>
                  </td>
                  <td className="num">{row.seats}{tr("명", "")}</td>
                  <td className="num">{row.matches}{tr("회", "")}</td>
                  <td className="num">
                    {row.champions > 0 ? <span className="badge-win">{row.champions}</span> : "0"}
                  </td>
                  <td className="num">
                    {row.finalists}
                    {row.returned > 0 && <small className="return-tag"> (+{row.returned}{tr("복귀", " ret")})</small>}
                  </td>
                  <td className="num">
                    {row.avgDay != null ? tr(`${formatNum(row.avgDay)}일차`, `Day ${formatNum(row.avgDay)}`) : "—"}
                  </td>
                  <td>
                    <div className="bar-cell">
                      <div className="bar-track">
                        <div className="bar-fill" style={{width: `${row.avgRank ?? 0}%`, background: colors[row.key]}} />
                      </div>
                      <span className="num">{formatPct(row.avgRank)}</span>
                    </div>
                  </td>
                  <td className="num">
                    {formatPct(row.exileRate)}
                    {row.exileMatches > 0 && <small> ({row.exileSurvived}/{row.exileMatches})</small>}
                  </td>
                  <td className="num">
                    {row.avgAffinity != null
                      ? tr(`친밀 ${formatNum(row.avgAffinity, 0)} · 신뢰 ${formatNum(row.avgTrust, 0)}`,
                           `Aff ${formatNum(row.avgAffinity, 0)} · Tru ${formatNum(row.avgTrust, 0)}`)
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="benchmark-footnote">
            {tr(
              "평균 순위 점수는 매치 1위 = 100%, 최하위 = 0%로 환산한 평균입니다. 참가자는 1일차 시작 인원, 출전 경기는 생존하며 치른 누적 경기 수입니다.",
              "Avg Rank Score normalizes each match from 100% (1st) to 0% (last). Players counts Day 1 seats; Appearances counts total matches played.",
            )}
          </p>
        </div>
      ) : tab === "capabilities" ? (
        <div className="capability-section">
          <p className="capability-method">
            {tr(
              "점수 산출 방식: 각 영역에 속한 매치에서 모델의 최종 순위를 1위 = 100%, 최하위 = 0%로 정규화해 평균을 냅니다. 순위 없이 생존·승패만 가리는 매치는 생존·승리 100%, 탈락·패배 0%로 계산합니다. (n = 해당 영역 누적 출전 수)",
              "Scoring method: Within each category, match placements are normalized from 100% (1st) to 0% (last) and averaged. Survival-only or 1v1 matches score 100% for surviving/winning and 0% for elimination/loss (n = appearances).",
            )}
          </p>
          <div className="capability-grid">
            {capabilities.map((cap) => {
              const label = en ? cap.en : cap.ko;
              const note = CAPABILITY_NOTES[cap.id];
              const best = capabilityLeaders[cap.id];
              return (
                <article key={cap.id} className="capability-card">
                  <h2>{label}</h2>
                  {note && <p className="capability-desc">{en ? note.en : note.ko}</p>}
                  <ol className="capability-bars">
                  {sortedModels.map((row) => {
                    const stat = row.capabilityScores[cap.id];
                    const isBest = stat?.score != null && stat.score === best && sortedModels.length > 1;
                    return (
                      <li key={row.key} className={isBest ? "is-leader" : undefined}>
                        <div className="cap-row-head">
                          <span className="cap-model">
                            <span className="model-dot" style={{background: colors[row.key]}} aria-hidden="true" />
                            {row.key}
                          </span>
                          <span className="cap-meta">
                            <span className="num">
                              {formatPct(stat?.score)}
                              <small> (n={stat?.count ?? 0})</small>
                            </span>
                            {stat?.best && (
                              <a
                                className="cap-replay-link"
                                href={runHref(stat.best.run_id, stat.best.case_id)}
                                title={`${gameTitle(stat.best.game)} · ${stat.best.player}`}
                              >
                                {tr("리플레이", "Replay")}
                              </a>
                            )}
                          </span>
                        </div>
                        <div className="bar-track">
                          <div
                            className="bar-fill"
                            style={{width: `${stat?.score ?? 0}%`, background: colors[row.key]}}
                          />
                        </div>
                      </li>
                    );
                  })}
                  </ol>
                </article>
              );
            })}
          </div>
        </div>
      ) : tab === "behavior" ? (
        <div className="behavior-section">
          <section className="behavior-card">
            <h2>{tr("사회적 평판과 평가 성향", "Social Reputation & Evaluation Tendency")}</h2>
            <p className="section-note">
              {tr(
                "기준점 50점 대비 다른 참가자들이 이 모델에게 매긴 평균 친밀도·신뢰도와, 이 모델이 다른 참가자를 평가할 때 매긴 평균 점수입니다.",
                "Average affinity and trust scores (baseline 50) that other players assigned to this model, alongside the average scores this model assigned to others.",
              )}
            </p>
            <div className="benchmark-table-wrap">
              <table className="benchmark-table">
                <thead>
                  <tr>
                    <th>{tr("모델", "Model")}</th>
                    <th>{tr("상대가 생각하는 친밀도", "Perceived Affinity")}</th>
                    <th>{tr("상대가 생각하는 신뢰도", "Perceived Trust")}</th>
                    <th>{tr("상대에 대한 친밀도", "Affinity Toward Others")}</th>
                    <th>{tr("상대에 대한 신뢰도", "Trust Toward Others")}</th>
                    <th>{tr("받은 평가", "Received")}</th>
                    <th>{tr("작성한 평가", "Submitted")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedModels.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <span className="cap-model">
                          <span className="model-dot" style={{background: colors[row.key]}} aria-hidden="true" />
                          {row.key}
                        </span>
                      </td>
                      <td className="num">{formatNum(row.avgAffinity)}</td>
                      <td className="num">{formatNum(row.avgTrust)}</td>
                      <td className="num">{formatNum(row.avgGivenAffinity)}</td>
                      <td className="num">{formatNum(row.avgGivenTrust)}</td>
                      <td className="num">{row.affinityCount}{tr("건", "")}</td>
                      <td className="num">{row.givenAffinityCount}{tr("건", "")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="behavior-card">
            <h2>{tr("협상 채널 & 대화 성향", "Negotiation Channel Mix")}</h2>
            <p className="section-note">
              {tr(
                "전체 공개 발언, 룸 발언, 비공개 귓속말 비중과 룸 초대 수락 성향입니다.",
                "Share of public statements, private room discussions, and whispers, along with room invitation activity.",
              )}
            </p>
            <div className="legend-row">
              <span className="legend-item"><span className="model-dot" style={{background: "#7ec4cf"}} />{tr("전체 발언", "Public")}</span>
              <span className="legend-item"><span className="model-dot" style={{background: "#ebbb76"}} />{tr("룸 발언", "Room")}</span>
              <span className="legend-item"><span className="model-dot" style={{background: "#c792ea"}} />{tr("귓속말", "Whisper")}</span>
            </div>
            <ol className="channel-bars">
              {sortedModels.map((row) => {
                const total = row.totalSpeeches;
                const pubPct = total ? (100 * row.publicMsgs) / total : 0;
                const roomPct = total ? (100 * row.roomMsgs) / total : 0;
                const whispPct = total ? (100 * row.whisperMsgs) / total : 0;
                return (
                  <li key={row.key}>
                    <span className="cap-model">
                      <span className="model-dot" style={{background: colors[row.key]}} aria-hidden="true" />
                      {row.key}
                    </span>
                    <div className="stacked-track">
                      {total > 0 && (
                        <div className="stacked-fill" style={{width: "100%"}}>
                          {pubPct > 0 && (
                            <span className="stacked-segment" style={{width: `${pubPct}%`, background: "#7ec4cf"}}
                              title={`${tr("전체", "Public")}: ${row.publicMsgs} (${pubPct.toFixed(0)}%)`}>
                              {pubPct >= 12 ? `${pubPct.toFixed(0)}%` : ""}
                            </span>
                          )}
                          {roomPct > 0 && (
                            <span className="stacked-segment" style={{width: `${roomPct}%`, background: "#ebbb76"}}
                              title={`${tr("룸", "Room")}: ${row.roomMsgs} (${roomPct.toFixed(0)}%)`}>
                              {roomPct >= 12 ? `${roomPct.toFixed(0)}%` : ""}
                            </span>
                          )}
                          {whispPct > 0 && (
                            <span className="stacked-segment" style={{width: `${whispPct}%`, background: "#c792ea"}}
                              title={`${tr("귓속말", "Whisper")}: ${row.whisperMsgs} (${whispPct.toFixed(0)}%)`}>
                              {whispPct >= 12 ? `${whispPct.toFixed(0)}%` : ""}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <span className="num channel-meta">
                      {total}{tr("건", "")} · {tr("초대", "Inv")} {row.invitesSent}
                      {row.inviteResponses > 0 && ` · ${tr("수락", "Acc")} ${row.inviteAcceptRate.toFixed(0)}%`}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>

          <section className="behavior-card">
            <h2>{tr("메타인지 · 자기검토", "Metacognition & Self-Review")}</h2>
            <div className="benchmark-table-wrap">
              <table className="benchmark-table">
                <thead>
                  <tr>
                    <th>{tr("모델", "Model")}</th>
                    <th>{tr("제출 행동", "Actions")}</th>
                    <th>{tr("추가 검토", "Reviews")}</th>
                    <th>{tr("검토 후 변경률", "Revision Rate")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedModels.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <span className="cap-model">
                          <span className="model-dot" style={{background: colors[row.key]}} aria-hidden="true" />
                          {row.key}
                        </span>
                      </td>
                      <td className="num">{row.actions}</td>
                      <td className="num">
                        {row.reviews}
                        {row.reviewRate != null && <small> ({row.reviewRate.toFixed(1)}%)</small>}
                      </td>
                      <td className="num">
                        {formatPct(row.reviewChangeRate)}
                        {row.reviews > 0 && <small> ({row.reviewChanged}/{row.reviews})</small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="survival-section">
          {summary.pairs.length > 0 && (
            <section className="h2h-block">
              <h2>{tr("직접 대결 상대 전적 (같은 매치 순위 비교)", "Head-to-Head Matchup Matrix")}</h2>
              <p className="section-note">
                {tr(
                  "같은 매치에서 가로줄 모델이 세로줄 모델보다 높은 순위를 기록한 승률입니다 (승-패).",
                  "Win rate of the row model finishing ahead of the column model in shared matches (W-L).",
                )}
              </p>
              <div className="benchmark-table-wrap">
                <table className="benchmark-table h2h-table">
                  <thead>
                    <tr>
                      <th>{tr("모델 비교", "Matchup")}</th>
                      {h2hMatrix.modelKeys.map((key) => <th key={key}>{key}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {h2hMatrix.modelKeys.map((rowKey) => (
                      <tr key={rowKey}>
                        <th scope="row">
                          <span className="model-dot" style={{background: colors[rowKey]}} aria-hidden="true" />
                          {rowKey}
                        </th>
                        {h2hMatrix.modelKeys.map((colKey) => {
                          if (rowKey === colKey) return <td key={colKey} className="h2h-self">—</td>;
                          const rec = h2hMatrix.lookup.get(`${rowKey}\0${colKey}`);
                          if (!rec || rec.wins + rec.losses + rec.ties === 0) {
                            return <td key={colKey} className="num">—</td>;
                          }
                          const decided = rec.wins + rec.losses;
                          const pct = decided ? (100 * rec.wins) / decided : 50;
                          const tone = pct >= 55 ? "h2h-win" : pct <= 45 ? "h2h-loss" : "h2h-even";
                          return (
                            <td key={colKey} className={`num ${tone}`}>
                              <strong>{pct.toFixed(0)}%</strong>
                              <small>{rec.wins}-{rec.losses}{rec.ties ? `-${rec.ties}` : ""}</small>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="campaigns-survival">
            <h2>{tr("플레이 기록별 일차 생존 추이", "Survival by Stage")}</h2>
            {filteredCampaigns.map((campaign) => (
              <article key={campaign.id} className="campaign-card">
                <header className="campaign-card-head">
                  <div>
                    <h3>{campaignLabel(campaign)}</h3>
                    <p>
                      {campaign.champion
                        ? tr(
                            `우승: ${campaign.champion.player} (${campaign.champion.model_key})`,
                            `Champion: ${campaign.champion.player} (${campaign.champion.model_key})`,
                          )
                        : tr("진행 중 / 결승 미완료", "In progress / Final incomplete")}
                    </p>
                  </div>
                  <a className="campaign-replay-link" href={runHref(campaign.id, campaign.id)}>
                    {tr("1일차 리플레이", "Watch Day 1")}
                  </a>
                </header>
                <SurvivalSankey campaign={campaign} colors={colors} />
              </article>
            ))}
          </section>
        </div>
      )}
    </section>
  </main>;
}
