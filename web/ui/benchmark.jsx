import React, {useEffect, useMemo, useState} from "react";
import {Selector} from "@astryxdesign/core/Selector";
import {Tab, TabList} from "@astryxdesign/core/TabList";
import {caseTitle, shortModelName} from "./cases.js";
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
  strategy: {
    ko: "무거운 13 · 경매 빙고 · 벽바둑 2 · HIT, STAY · 그라데이션 · 카드 장기 · 컬러 링크 · 포인트 오목 (상대 수읽기, 비공개 입찰, 보드 대결)",
    en: "Heavy 13 · Auction Bingo · Wall Go 2 · HIT, STAY · Gradation · Card Janggi · Color Link · Point Gomoku (board play, sealed bidding, mind games).",
  },
  deduction: {
    ko: "러시안 룰렛 · 히든 워드 · 수식의 탑 · 비밀 코드 · 울타리 치기 · 수식 신호등 (단서 종합, 조건 탐색, 수식·단어 추리)",
    en: "Russian Roulette · Hidden Word · Equation Tower · Secret Code · Loop Fence · Equation Signal (clue synthesis, logic, equation & word deduction).",
  },
  spatial: {
    ko: "피스 퍼즐 · 대칭 퍼즐 · 네모 세기 (도형 조합, 대칭 구성, 공간 지각)",
    en: "Piece Puzzle · Symmetrical Puzzle · Rectangle Counting (shape assembly, symmetry, spatial perception).",
  },
  memory: {
    ko: "돼지 저금통 · 달라진 그림 찾기 · 만국기 (단기 기억, 상태 추적, 시각 관찰)",
    en: "Piggy Bank · Spot the Difference · Flags (short-term memory, state tracking, visual observation).",
  },
};

function formatModelKey(key) {
  if (typeof key !== "string") return key;
  const [model, ...rest] = key.split(" · ");
  return [shortModelName(model), ...rest].join(" · ");
}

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

function sankeyPath(x0, y0Top, y0Bot, x1, y1Top, y1Bot) {
  const cx = (x0 + x1) / 2;
  return `M ${x0} ${y0Top} C ${cx} ${y0Top}, ${cx} ${y1Top}, ${x1} ${y1Top} L ${x1} ${y1Bot} C ${cx} ${y1Bot}, ${cx} ${y0Bot}, ${x0} ${y0Bot} Z`;
}

function dropPath(x0, y0Top, y0Bot, dx, dropDy) {
  const h = Math.max(4, y0Bot - y0Top);
  const endX = x0 + dx;
  const endY = y0Bot + dropDy;
  const cx = x0 + dx * 0.55;
  return {
    endX,
    endY,
    d: `M ${x0} ${y0Top} C ${cx} ${y0Top}, ${endX - 4} ${endY - h - 8}, ${endX} ${endY - h} L ${endX} ${endY} C ${endX - 6} ${endY - 8}, ${cx - 4} ${y0Bot}, ${x0} ${y0Bot} Z`,
  };
}

function SurvivalSankey({campaign, colors}) {
  const [hovered, setHovered] = useState(null);
  const flow = campaign.flow;
  const days = flow?.days ?? [];
  const exiles = flow?.exiles ?? [];
  const stageList = campaign.survival_curve ?? [];

  const campaignModels = useMemo(() => {
    const first = days[0]?.main?.players ?? {};
    const allKeys = new Set();
    for (const d of days) {
      Object.keys(d.main?.players ?? {}).forEach((k) => allKeys.add(k));
      Object.keys(d.prison?.players ?? {}).forEach((k) => allKeys.add(k));
    }
    for (const ex of exiles) {
      Object.keys(ex.players ?? {}).forEach((k) => allKeys.add(k));
    }
    return [...allKeys].sort((a, b) => (first[b] ?? 0) - (first[a] ?? 0) || a.localeCompare(b));
  }, [days, exiles]);

  if (days.length === 0) return null;

  const hasFinal = Boolean(flow?.final);
  const hasChampion = Boolean(campaign.champion);
  const hasExiles = exiles.length > 0;

  const width = 1120;
  const laneLabelW = 92;
  const padRight = 38;
  const nodeW = 14;
  const nodeGap = 4;

  // 3 vertical lanes: Main/Living (top), Prison (middle), Exile/Elimination (bottom)
  const mainTop = 40;
  const mainH = 165;
  const prisonTop = 242;
  const prisonH = 104;
  const exileTop = 384;
  const exileH = 74;
  const height = hasExiles ? 506 : 396;

  // Mainline column count: days + optional Final + optional Champion
  const mainCols = days.length + (hasFinal ? 1 : 0) + (hasChampion ? 1 : 0);
  const usableW = width - laneLabelW - padRight - nodeW;
  const colStep = mainCols > 1 ? usableW / (mainCols - 1) : 0;
  const mainX = (idx) => laneLabelW + idx * colStep;
  const prisonX = (idx) => mainX(idx) + colStep * 0.5;

  const maxMainPlayers = Math.max(1, ...days.map((d) => Object.values(d.main?.players ?? {}).reduce((a, b) => a + b, 0)));
  const unitH = Math.min(11, (mainH - Math.max(0, campaignModels.length - 1) * nodeGap) / maxMainPlayers);

  // Helper to lay out stacked model rects for a stage
  const layoutColumn = (x, baseY, laneH, counts, align = "top") => {
    const active = campaignModels.filter((k) => (counts?.[k] ?? 0) > 0);
    const total = active.reduce((sum, k) => sum + counts[k], 0);
    const totalH = active.reduce((sum, k) => sum + Math.max(6, counts[k] * unitH), 0) + Math.max(0, active.length - 1) * nodeGap;
    let y = align === "center" ? baseY + Math.max(0, (laneH - totalH) / 2) : baseY;
    const nodes = {};
    for (const key of active) {
      const count = counts[key];
      const h = Math.max(6, count * unitH);
      nodes[key] = {x, y, h, count, outUsed: 0, inUsed: 0};
      y += h + nodeGap;
    }
    return {x, total, nodes};
  };

  // Build positioned nodes for Main, Prison, Final, Champion, Exile
  const mainNodes = [];
  const prisonNodes = [];
  const allHeaders = [];

  days.forEach((d, idx) => {
    const mx = mainX(idx);
    const mLayout = layoutColumn(mx, mainTop, mainH, d.main?.players ?? {}, "top");
    mainNodes.push({day: d.day, meta: d.main, ...mLayout});
    if (d.main) {
      allHeaders.push({
        key: `m-${d.day}`,
        x: mx + nodeW / 2,
        y: mainTop - 22,
        title: tr(`${d.day}일차 메인`, `Day ${d.day} Main`),
        sub: `${mLayout.total}${tr("명", "")}`,
        runId: d.main.run_id,
      });
    }
    if (d.prison) {
      const px = prisonX(idx);
      const pLayout = layoutColumn(px, prisonTop, prisonH, d.prison.players ?? {}, "top");
      prisonNodes.push({day: d.day, idx, meta: d.prison, ...pLayout});
      allHeaders.push({
        key: `p-${d.day}`,
        x: px + nodeW / 2,
        y: prisonTop - 20,
        title: tr(`${d.day}일차 감옥`, `Day ${d.day} Prison`),
        sub: `${pLayout.total}${tr("명", "")}`,
        runId: d.prison.run_id,
      });
    } else {
      prisonNodes.push(null);
    }
  });

  let finalNode = null;
  if (hasFinal) {
    const fx = mainX(days.length);
    const fLayout = layoutColumn(fx, mainTop, mainH, flow.final.players ?? {}, "top");
    finalNode = {meta: flow.final, ...fLayout};
    allHeaders.push({
      key: "final",
      x: fx + nodeW / 2,
      y: mainTop - 22,
      title: tr("결승", "Final"),
      sub: `${fLayout.total}${tr("명", "")}`,
      runId: flow.final.run_id,
    });
  }

  let champNode = null;
  if (hasChampion) {
    const cx = mainX(days.length + (hasFinal ? 1 : 0));
    const lastFinal = [...stageList].reverse().find((s) => s.stage.startsWith("7일차 결승"));
    const cLayout = layoutColumn(cx, mainTop, mainH, {[campaign.champion.model_key]: 1}, "top");
    champNode = {meta: {run_id: lastFinal?.run_id ?? campaign.id}, ...cLayout};
    allHeaders.push({
      key: "champion",
      x: cx + nodeW / 2,
      y: mainTop - 22,
      title: tr("우승", "Winner"),
      sub: campaign.champion.player,
      runId: lastFinal?.run_id ?? campaign.id,
    });
  }

  // Exile lane positioned cleanly across Day 1..5 span
  const exileNodes = [];
  if (hasExiles) {
    const exStart = mainX(0) + colStep * 0.45;
    const exEnd = days.length >= 6 ? mainX(5) - colStep * 0.35 : mainX(days.length - 1);
    const exStep = exiles.length > 1 ? (exEnd - exStart) / (exiles.length - 1) : 0;
    exiles.forEach((ex, i) => {
      const exX = exStart + i * exStep;
      const eLayout = layoutColumn(exX, exileTop, exileH, ex.players ?? {}, "top");
      exileNodes.push({idx: i, meta: ex, ...eLayout});
      const num = ex.stage.match(/(\d+)$/)?.[1] ?? String(i + 1);
      allHeaders.push({
        key: `ex-${i}`,
        x: exX + nodeW / 2,
        y: exileTop - 18,
        title: tr(`유배${num}`, `Ex${num}`),
        sub: `${eLayout.total}${tr("명", "")}`,
        runId: ex.run_id,
      });
    });
  }

  // Slice allocator helpers so ribbons never overlap inside a node
  const takeOut = (node, count) => {
    const slice = (node.h * Math.min(count, node.count - node.outUsed)) / node.count;
    const top = node.y + (node.h * node.outUsed) / node.count;
    node.outUsed += count;
    return [top, top + slice];
  };
  const takeIn = (node, count) => {
    const slice = (node.h * Math.min(count, node.count - node.inUsed)) / node.count;
    const top = node.y + (node.h * node.inUsed) / node.count;
    node.inUsed += count;
    return [top, top + slice];
  };

  const ribbons = [];
  const drops = [];

  // 1) Main -> Next Main (Living Wing), Main -> Prison, Main -> Elimination/Exile
  // 2) Prison -> Next Main (Prison survival), Prison -> Elimination/Exile
  for (let i = 0; i < mainNodes.length; i++) {
    const curMain = mainNodes[i];
    const curPrison = prisonNodes[i];
    const nextMain = mainNodes[i + 1] ?? finalNode;
    const nextLabel = mainNodes[i + 1] ? tr(`${mainNodes[i + 1].day}일차 메인`, `Day ${mainNodes[i + 1].day} Main`) : tr("결승", "Final");

    for (const key of campaignModels) {
      const mNode = curMain.nodes[key];
      if (!mNode) continue;

      // Living wing straight across
      const living = curMain.meta?.to_living?.[key] ?? 0;
      if (living > 0 && nextMain?.nodes[key]) {
        const [y0t, y0b] = takeOut(mNode, living);
        const [y1t, y1b] = takeIn(nextMain.nodes[key], living);
        ribbons.push({
          id: `liv-${i}-${key}`,
          key,
          kind: "living",
          d: sankeyPath(mNode.x + nodeW, y0t, y0b, nextMain.nodes[key].x, y1t, y1b),
          tip: `${formatModelKey(key)}: ${tr(`${curMain.day}일차 메인 → 생활동 → ${nextLabel}`, `Day ${curMain.day} Main → Living → ${nextLabel}`)} (${living}${tr("명", "")})`,
        });
      }

      // Down to Prison
      const toPrison = curMain.meta?.to_prison?.[key] ?? 0;
      if (toPrison > 0 && curPrison?.nodes[key]) {
        const [y0t, y0b] = takeOut(mNode, toPrison);
        const [y1t, y1b] = takeIn(curPrison.nodes[key], toPrison);
        ribbons.push({
          id: `pri-${i}-${key}`,
          key,
          kind: "prison",
          d: sankeyPath(mNode.x + nodeW, y0t, y0b, curPrison.nodes[key].x, y1t, y1b),
          tip: `${formatModelKey(key)}: ${tr(`${curMain.day}일차 메인 → 감옥동`, `Day ${curMain.day} Main → Prison`)} (${toPrison}${tr("명", "")})`,
        });
      }

      // Main elimination drop
      const toExile = curMain.meta?.to_exile?.[key] ?? 0;
      if (toExile > 0) {
        const [y0t, y0b] = takeOut(mNode, toExile);
        const drop = dropPath(mNode.x + nodeW, y0t, y0b, 26, 26);
        drops.push({
          id: `melim-${i}-${key}`,
          key,
          count: toExile,
          label: curMain.day <= 5 && hasExiles ? tr(`-${toExile} 유배`, `-${toExile} ex`) : `-${toExile}`,
          ...drop,
          tip: `${formatModelKey(key)}: ${tr(`${curMain.day}일차 메인 탈락`, `Day ${curMain.day} Main eliminated`)} (${toExile}${tr("명", "")})`,
        });
      }
    }

    // Prison outgoing: survived -> next Main, eliminated -> drop to Exile
    if (curPrison) {
      for (const key of campaignModels) {
        const pNode = curPrison.nodes[key];
        if (!pNode) continue;

        const surv = curPrison.meta?.survived?.[key] ?? 0;
        if (surv > 0 && nextMain?.nodes[key]) {
          const [y0t, y0b] = takeOut(pNode, surv);
          const [y1t, y1b] = takeIn(nextMain.nodes[key], surv);
          ribbons.push({
            id: `psurv-${i}-${key}`,
            key,
            kind: "prison_survive",
            d: sankeyPath(pNode.x + nodeW, y0t, y0b, nextMain.nodes[key].x, y1t, y1b),
            tip: `${formatModelKey(key)}: ${tr(`${curPrison.day}일차 감옥 생존 → ${nextLabel}`, `Day ${curPrison.day} Prison survived → ${nextLabel}`)} (${surv}${tr("명", "")})`,
          });
        }

        const elim = curPrison.meta?.to_exile?.[key] ?? 0;
        if (elim > 0) {
          const [y0t, y0b] = takeOut(pNode, elim);
          const drop = dropPath(pNode.x + nodeW, y0t, y0b, 24, 24);
          drops.push({
            id: `pelim-${i}-${key}`,
            key,
            count: elim,
            label: curPrison.day <= 5 && hasExiles ? tr(`-${elim} 유배`, `-${elim} ex`) : `-${elim}`,
            ...drop,
            tip: `${formatModelKey(key)}: ${tr(`${curPrison.day}일차 감옥 탈락`, `Day ${curPrison.day} Prison eliminated`)} (${elim}${tr("명", "")})`,
          });
        }
      }
    }
  }

  // Final -> Champion
  if (finalNode && champNode && campaign.champion) {
    const winKey = campaign.champion.model_key;
    for (const key of campaignModels) {
      const fNode = finalNode.nodes[key];
      if (!fNode) continue;
      if (key === winKey && champNode.nodes[winKey]) {
        const [y0t, y0b] = takeOut(fNode, 1);
        const [y1t, y1b] = takeIn(champNode.nodes[winKey], 1);
        ribbons.push({
          id: `win-${key}`,
          key,
          kind: "living",
          d: sankeyPath(fNode.x + nodeW, y0t, y0b, champNode.nodes[winKey].x, y1t, y1b),
          tip: `${formatModelKey(key)}: ${tr("결승 우승", "Final Champion")} (${campaign.champion.player})`,
        });
      }
      const remaining = fNode.count - fNode.outUsed;
      if (remaining > 0) {
        const [y0t, y0b] = takeOut(fNode, remaining);
        const drop = dropPath(fNode.x + nodeW, y0t, y0b, 24, 24);
        drops.push({
          id: `fdrop-${key}`,
          key,
          count: remaining,
          label: tr("준우승", "2nd"),
          ...drop,
          tip: `${formatModelKey(key)}: ${tr("결승 준우승", "Final Runner-up")}`,
        });
      }
    }
  }

  // Exile 1 -> 2 -> ... -> 8, and Exile 8 winner returning to Day 6 Main!
  for (let i = 0; i < exileNodes.length; i++) {
    const curEx = exileNodes[i];
    const nextEx = exileNodes[i + 1];
    for (const key of campaignModels) {
      const eNode = curEx.nodes[key];
      if (!eNode) continue;

      const surv = curEx.meta?.survived?.[key] ?? 0;
      if (surv > 0) {
        if (nextEx?.nodes[key]) {
          const [y0t, y0b] = takeOut(eNode, surv);
          const [y1t, y1b] = takeIn(nextEx.nodes[key], surv);
          ribbons.push({
            id: `ex-${i}-${key}`,
            key,
            kind: "exile",
            d: sankeyPath(eNode.x + nodeW, y0t, y0b, nextEx.nodes[key].x, y1t, y1b),
            tip: `${formatModelKey(key)}: ${curEx.meta.stage} → ${nextEx.meta.stage} (${surv}${tr("명", "")})`,
          });
        } else if (i === exileNodes.length - 1 && flow?.exile_return?.model_key === key) {
          const day6 = mainNodes.find((m) => m.day === 6);
          if (day6?.nodes[key]) {
            const [y0t, y0b] = takeOut(eNode, 1);
            const [y1t, y1b] = takeIn(day6.nodes[key], 1);
            ribbons.push({
              id: `ex-return-${key}`,
              key,
              kind: "return",
              d: sankeyPath(eNode.x + nodeW, y0t, y0b, day6.nodes[key].x, y1t, y1b),
              tip: `${formatModelKey(key)}: ${tr(`유배지 최종 복귀 (${flow.exile_return.player}) → 6일차 메인`, `Exile Return (${flow.exile_return.player}) → Day 6 Main`)}`,
            });
          }
        }
      }

      const elim = curEx.meta?.eliminated?.[key] ?? 0;
      if (elim > 0) {
        const [y0t, y0b] = takeOut(eNode, elim);
        const drop = dropPath(eNode.x + nodeW, y0t, y0b, 20, 22);
        drops.push({
          id: `exelim-${i}-${key}`,
          key,
          count: elim,
          label: `-${elim}`,
          ...drop,
          tip: `${formatModelKey(key)}: ${curEx.meta.stage} ${tr("최종 탈락", "eliminated")} (${elim}${tr("명", "")})`,
        });
      }
    }
  }

  const allNodeGroups = [
    ...mainNodes,
    ...prisonNodes.filter(Boolean),
    ...(finalNode ? [finalNode] : []),
    ...(champNode ? [champNode] : []),
    ...exileNodes,
  ];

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
              {formatModelKey(key)}
            </button>
          );
        })}
      </div>

      <div className="sankey-scroll">
        <svg
          className="sankey-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={tr("생활동·감옥동·유배지 모델 생존 흐름도", "Living Wing, Prison Wing, and Exile model survival flow")}
        >
          {/* Lane guides & labels */}
          <line x1={8} y1={prisonTop - 32} x2={width - 8} y2={prisonTop - 32} className="sankey-lane-divider" />
          {hasExiles && (
            <line x1={8} y1={exileTop - 30} x2={width - 8} y2={exileTop - 30} className="sankey-lane-divider" />
          )}
          <text x={12} y={mainTop + 14} className="sankey-lane-label">{tr("생활동 · 메인", "Living / Main")}</text>
          <text x={12} y={prisonTop + 14} className="sankey-lane-label">{tr("감옥동", "Prison Wing")}</text>
          {hasExiles && (
            <text x={12} y={exileTop + 14} className="sankey-lane-label">{tr("유배지 · 탈락", "Exile / Out")}</text>
          )}

          {/* Elimination drop-off branches */}
          {drops.map((drop) => {
            const dim = hovered && hovered !== drop.key;
            return (
              <g key={drop.id} className={dim ? "sankey-dim" : undefined}>
                <path d={drop.d} fill={colors[drop.key] ?? MODEL_COLORS[0]} fillOpacity={0.22}>
                  <title>{drop.tip}</title>
                </path>
                <text x={drop.endX + 2} y={drop.endY + 11} textAnchor="middle" className="sankey-drop-label">
                  {drop.label}
                </text>
              </g>
            );
          })}

          {/* Flow ribbons */}
          {ribbons.map((ribbon) => {
            const active = hovered === ribbon.key;
            const dim = hovered && !active;
            const baseOpacity = ribbon.kind === "return" ? 0.62 : ribbon.kind === "living" ? 0.42 : 0.3;
            return (
              <path
                key={ribbon.id}
                d={ribbon.d}
                fill={colors[ribbon.key] ?? MODEL_COLORS[0]}
                fillOpacity={active ? 0.7 : dim ? 0.06 : baseOpacity}
                stroke={ribbon.kind === "return" ? colors[ribbon.key] ?? MODEL_COLORS[0] : "none"}
                strokeDasharray={ribbon.kind === "return" ? "4 2" : undefined}
                className="sankey-ribbon"
                onMouseEnter={() => setHovered(ribbon.key)}
                onMouseLeave={() => setHovered(null)}
              >
                <title>{ribbon.tip}</title>
              </path>
            );
          })}

          {/* Stage headers */}
          {allHeaders.map((hdr) => (
            <a key={hdr.key} href={runHref(hdr.runId, campaign.id)} className="sankey-col-link">
              <text x={hdr.x} y={hdr.y} textAnchor="middle" className="sankey-col-title">{hdr.title}</text>
              <text x={hdr.x} y={hdr.y + 13} textAnchor="middle" className="sankey-col-sub">{hdr.sub}</text>
            </a>
          ))}

          {/* Model nodes */}
          {allNodeGroups.map((group, gIdx) =>
            Object.entries(group.nodes).map(([key, node]) => {
              const dim = hovered && hovered !== key;
              return (
                <g
                  key={`${gIdx}-${key}`}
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
                    <title>{`${formatModelKey(key)}: ${node.count}${tr("명", "")}`}</title>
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
            }),
          )}
        </svg>
      </div>

      <p className="sankey-hint">
        {tr(
          "위쪽 레인은 메인 매치·생활동, 가운데 레인은 감옥동, 아래쪽 레인은 유배지·탈락 흐름입니다. 점선 흐름은 유배지 최종 복귀자의 6일차 합류를 뜻합니다. 각 스테이지 제목을 클릭하면 해당 리플레이로 이동합니다.",
          "Top lane: Main Match & Living Wing · Middle lane: Prison Wing · Bottom lane: Exile & Eliminations. The dashed ribbon shows the Exile winner returning on Day 6. Click any stage label to open its replay.",
        )}
      </p>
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
                        <strong>{shortModelName(row.model)}</strong>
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
                            {formatModelKey(row.key)}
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
                          {formatModelKey(row.key)}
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
                      {formatModelKey(row.key)}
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
                          {formatModelKey(row.key)}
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
                      {h2hMatrix.modelKeys.map((key) => <th key={key}>{formatModelKey(key)}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {h2hMatrix.modelKeys.map((rowKey) => (
                      <tr key={rowKey}>
                        <th scope="row">
                          <span className="model-dot" style={{background: colors[rowKey]}} aria-hidden="true" />
                          {formatModelKey(rowKey)}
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
                            `우승: ${campaign.champion.player} (${formatModelKey(campaign.champion.model_key)})`,
                            `Champion: ${campaign.champion.player} (${formatModelKey(campaign.champion.model_key)})`,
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
