import React, {useCallback, useEffect, useMemo, useState} from "react";
import {Button} from "@astryxdesign/core/Button";
import {MatchReplay} from "./match-replay.jsx";
import {Sprite} from "./scene.jsx";
import {decisionNoteLabel, phaseNames} from "./replay.js";
import {gameTitle, href, language, tr} from "./locale.js";
import "./play.css";

const categoryLabels = {
  all: tr("전체 (23)", "All (23)"),
  main: tr("메인 매치", "Main"),
  prison: tr("감옥 매치", "Prison"),
  final: tr("결승전", "Final"),
  exile: tr("유배지 매치", "Exile"),
};

function roomLabel(room) {
  return room ? tr(`${room}번룸`, `Room ${room}`) : tr("복도", "Hallway");
}

function playHref(sessionId = "") {
  const params = new URLSearchParams({page: "play"});
  if (sessionId) params.set("session", sessionId);
  return href(`/?${params}`);
}

function statusMeta(status) {
  if (status === "waiting_human") return {label: tr("내 차례", "Your turn"), cls: "waiting"};
  if (status === "complete") return {label: tr("매치 종료", "Complete"), cls: "complete"};
  if (status === "stopped") return {label: tr("중단됨", "Stopped"), cls: "stopped"};
  if (status === "error") return {label: tr("오류 발생", "Error"), cls: "stopped"};
  return {label: tr("AI 행동 중...", "AI thinking..."), cls: "running"};
}

function DiscussionControls({pending, submitting, onSubmit}) {
  const info = pending.discussion;
  const [mode, setMode] = useState("public");
  const [room, setRoom] = useState(info.location);
  const [text, setText] = useState("");
  const [targets, setTargets] = useState([]);
  const [inviteTarget, setInviteTarget] = useState(info.players[0] ?? "");
  const [inviteRoom, setInviteRoom] = useState(info.location || 1);
  const [submitChoice, setSubmitChoice] = useState(info.submit_options[0] ?? "");
  const [note, setNote] = useState("");

  useEffect(() => {
    setRoom(info.location);
    setTargets([]);
    setInviteRoom(info.location || 1);
    setSubmitChoice(info.submit_options[0] ?? "");
  }, [pending.id]);

  const sameRoomPlayers = useMemo(() => {
    const members = info.rooms[String(room)] ?? [];
    return members.filter((name) => name !== pending.player);
  }, [info.rooms, room, pending.player]);

  function toggleTarget(name) {
    setTargets((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name]);
  }

  function sendPayload(payload) {
    const finalPayload = info.notes_required ? {...payload, note: note.trim() || "직접 결정"} : payload;
    onSubmit(JSON.stringify(finalPayload));
    setText("");
  }

  function handleSend(event) {
    event.preventDefault();
    if (mode === "pass") {
      sendPayload({type: "pass"});
      return;
    }
    if (mode === "move") {
      sendPayload({type: "move", room});
      return;
    }
    if (mode === "submit") {
      if (!submitChoice.trim()) return;
      sendPayload({type: "submit", choice: submitChoice.trim()});
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;
    if (mode === "public") {
      const payload = {type: "speak", channel: "public", text: trimmed};
      if (room !== info.location) payload.room = room;
      sendPayload(payload);
      return;
    }
    if (mode === "room") {
      const targetRoom = room || 1;
      const payload = {type: "speak", channel: "room", text: trimmed};
      if (targetRoom !== info.location) payload.room = targetRoom;
      sendPayload(payload);
      return;
    }
    if (mode === "whisper") {
      if (!targets.length) return;
      const payload = {
        type: "speak",
        channel: "whisper",
        to: targets.length === 1 ? targets[0] : targets,
        text: trimmed,
      };
      if (room !== info.location) payload.room = room;
      sendPayload(payload);
      return;
    }
    if (mode === "invite") {
      if (!inviteTarget) return;
      sendPayload({type: "speak", channel: "room_invite", to: inviteTarget, room: inviteRoom, text: trimmed});
    }
  }

  const modes = [
    ["public", tr("전체 발언", "Public")],
    ["room", tr("논의실 발언", "Room chat")],
    ["whisper", tr("귓속말", "Whisper")],
    ["move", tr("방 이동", "Move")],
    ["invite", tr("논의실 초대", "Invite")],
    ...(info.allow_submit ? [["submit", tr("조기 제출", "Early submit")]] : []),
    ["pass", tr("패스", "Pass")],
  ];

  return <div className="play-discussion-box">
    <div className="play-rooms-strip">
      {[0, 1, 2, 3, 4].map((id) => {
        const members = info.rooms[String(id)] ?? [];
        return <span key={id} className={id === info.location ? "play-room-chip here" : "play-room-chip"}>
          <strong>{roomLabel(id)}</strong>: {members.length ? members.join(", ") : tr("비어 있음", "Empty")}
        </span>;
      })}
    </div>

    {info.invites.map((invite) => <div key={invite.id} className="play-invite-banner">
      <span>
        <strong>{invite.sender}</strong> · {roomLabel(invite.room)} {tr("초대", "invite")} (#{invite.id}): “{invite.text}”
      </span>
      <div className="play-filter-row">
        <button type="button" className="play-option-btn" disabled={submitting}
          onClick={() => sendPayload({type: "respond_invite", invite_id: invite.id, decision: "accept"})}>
          {tr("수락 후 이동", "Accept")}
        </button>
        <button type="button" className="play-pill" disabled={submitting}
          onClick={() => sendPayload({type: "respond_invite", invite_id: invite.id, decision: "decline"})}>
          {tr("거절", "Decline")}
        </button>
      </div>
    </div>)}

    <div className="play-filter-row" role="group" aria-label={tr("협상 행동 종류", "Discussion action type")}>
      {modes.map(([key, label]) => <button key={key} type="button" className="play-pill"
        aria-pressed={mode === key} onClick={() => setMode(key)}>{label}</button>)}
    </div>

    <form onSubmit={handleSend} className="play-discussion-box">
      {(mode === "move" || mode === "room" || mode === "whisper" || mode === "public") && <div className="play-filter-row">
        {(mode === "room" ? [1, 2, 3, 4] : [0, 1, 2, 3, 4]).map((id) => (
          <button key={id} type="button" className="play-pill" aria-pressed={room === id}
            onClick={() => { setRoom(id); setTargets([]); }}>
            {roomLabel(id)}{id === info.location ? tr(" (현재)", " (here)") : ""}
          </button>
        ))}
      </div>}

      {mode === "whisper" && <div className="play-recipient-list">
        {sameRoomPlayers.length ? sameRoomPlayers.map((name) => (
          <button key={name} type="button" className="play-pill" aria-pressed={targets.includes(name)}
            onClick={() => toggleTarget(name)}>{name}</button>
        )) : <small>{tr("선택한 방에 다른 참가자가 없습니다. 다른 방을 골라 이동하며 귓속말할 수 있습니다.",
          "No other players in this room. Pick a room with players to move and whisper.")}</small>}
      </div>}

      {mode === "invite" && <div className="play-fields">
        <label className="play-field">
          {tr("초대할 상대", "Recipient")}
          <select value={inviteTarget} onChange={(e) => setInviteTarget(e.target.value)}>
            {info.players.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="play-field">
          {tr("논의실", "Room")}
          <select value={inviteRoom} onChange={(e) => setInviteRoom(Number(e.target.value))}>
            {[1, 2, 3, 4].map((id) => <option key={id} value={id}>{roomLabel(id)}</option>)}
          </select>
        </label>
      </div>}

      {mode === "submit" && (info.submit_options.length ? (
        <div className="play-options">
          {info.submit_options.map((option) => (
            <button key={option} type="button" className="play-option-btn" disabled={submitting}
              onClick={() => sendPayload({type: "submit", choice: option})}>{option}</button>
          ))}
        </div>
      ) : (
        <div className="play-input-row">
          <input value={submitChoice} onChange={(e) => setSubmitChoice(e.target.value)}
            placeholder={tr("제출할 선택 입력", "Enter choice to submit")} />
          <Button label={tr("조기 제출", "Submit")} variant="primary" size="sm" type="submit" isDisabled={submitting} />
        </div>
      ))}

      {(mode === "public" || mode === "room" || mode === "whisper" || mode === "invite") && (
        <div className="play-input-row">
          <input value={text} maxLength={300} onChange={(e) => setText(e.target.value)}
            placeholder={mode === "invite" ? tr("초대 안건을 입력하세요", "Invitation topic...") : tr("발언 내용을 입력하세요 (300자 이내)", "Say something (max 300 chars)...")} />
          <Button label={tr("전송", "Send")} variant="primary" size="sm" type="submit"
            isDisabled={submitting || !text.trim() || (mode === "whisper" && !targets.length)} />
        </div>
      )}

      {(mode === "move" || mode === "pass") && (
        <div>
          <Button label={mode === "pass" ? tr("이번 턴 패스", "Pass turn") : `${roomLabel(room)} ${tr("이동", "Move")}`}
            variant="primary" size="sm" type="submit" isDisabled={submitting} />
        </div>
      )}

      {info.notes_required && (
        <div className="play-input-row">
          <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)}
            placeholder={tr("(선택) 비공개 전략 메모 — 비워두면 자동 기록", "(Optional) Private strategy note")} />
        </div>
      )}
    </form>
  </div>;
}

function ActionDock({pending, status, submitting, submitError, onSubmit}) {
  const [freeText, setFreeText] = useState("");

  useEffect(() => {
    setFreeText("");
  }, [pending?.id]);

  if (!pending) {
    const message = status === "complete"
      ? tr("매치가 종료되었습니다. 이제 아래에서 운영자 시점으로 전환해 모든 AI의 속마음과 귓속말을 확인할 수 있습니다.",
        "Match complete. Switch to Operator view below to inspect every AI's secret thoughts and whispers.")
      : status === "stopped"
      ? tr("매치가 중단되었습니다.", "Match stopped.")
      : status === "error"
      ? tr("매치 실행 중 오류가 발생했습니다.", "An error occurred while running the match.")
      : tr("다른 AI 참가자들이 판단하고 있습니다. 내 차례가 오면 입력창이 열립니다...",
        "AI players are making their moves. Your action controls will appear when it's your turn...");
    return <section className="play-dock-idle" role="status">{message}</section>;
  }

  const phaseLabel = pending.phase ? (phaseNames[pending.phase] ?? decisionNoteLabel(pending.phase)) : tr("행동 선택", "Action");

  function handleFreeSubmit(event) {
    event.preventDefault();
    if (!freeText.trim()) return;
    onSubmit(freeText.trim());
  }

  return <section className="play-dock" aria-label={tr("내 행동 입력", "Your action")}>
    <div className="play-dock-head">
      <strong>{tr("내 차례", "Your turn")} · {phaseLabel}</strong>
      <small>{pending.player}</small>
    </div>

    {(pending.error || submitError) && (
      <div className="play-error" role="alert">{pending.error || submitError}</div>
    )}

    <pre className="play-prompt-text">{pending.prompt}</pre>

    {pending.images?.length > 0 && (
      <div className="play-images">
        {pending.images.map((src, index) => <img key={index} src={src} alt={tr(`문제 이미지 ${index + 1}`, `Puzzle image ${index + 1}`)} />)}
      </div>
    )}

    {pending.discussion ? (
      <DiscussionControls pending={pending} submitting={submitting} onSubmit={onSubmit} />
    ) : pending.options?.length > 0 ? (
      <div className="play-options">
        {pending.options.map((option) => (
          <button key={option} type="button" className="play-option-btn" disabled={submitting}
            onClick={() => onSubmit(option)}>{option}</button>
        ))}
      </div>
    ) : (
      <form onSubmit={handleFreeSubmit} className="play-input-row">
        <textarea rows={2} value={freeText} onChange={(e) => setFreeText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleFreeSubmit(e);
          }}
          placeholder={tr("안내된 형식에 맞춰 답을 입력하세요 (Ctrl/Cmd+Enter로 제출)", "Enter your action (Ctrl/Cmd+Enter to submit)")} />
        <Button label={tr("제출", "Submit")} variant="primary" size="sm" type="submit"
          isDisabled={submitting || !freeText.trim()} />
      </form>
    )}
  </section>;
}

function LivePlaySession({sessionId, onBack}) {
  const [payload, setPayload] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [frame, setFrame] = useState(0);
  const [mode, setMode] = useState("follow");
  const [view, setView] = useState("");
  const [selected, setSelected] = useState("");
  const [scene, setScene] = useState("rooms");

  const fetchSession = useCallback(async () => {
    try {
      const response = await fetch(`/api/play/sessions/${encodeURIComponent(sessionId)}?lang=${language}`);
      const data = await response.json();
      if (!response.ok) {
        setLoadError(data.error || tr("세션을 불러올 수 없습니다.", "Could not load session."));
        return;
      }
      setLoadError("");
      setPayload(data);
    } catch {
      setLoadError(tr("서버에 연결할 수 없습니다.", "Cannot connect to server."));
    }
  }, [sessionId]);

  useEffect(() => {
    let active = true;
    let timer = null;
    async function poll() {
      if (!active) return;
      await fetchSession();
      if (active) timer = window.setTimeout(poll, 700);
    }
    poll();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [fetchSession]);

  const session = payload?.session;
  const match = payload?.match;
  const pending = payload?.pending;
  const maxFrame = match?.steps.length ?? 0;

  useEffect(() => {
    if (session?.human_player && !view) {
      setView(session.human_player);
    }
  }, [session?.human_player, view]);

  useEffect(() => {
    if (mode === "follow" && maxFrame > 0) {
      setFrame(maxFrame);
    }
  }, [mode, maxFrame]);

  async function handleSubmit(action) {
    if (!pending) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const response = await fetch(`/api/play/sessions/${encodeURIComponent(sessionId)}/action`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({prompt_id: pending.id, action}),
      });
      const data = await response.json();
      if (!response.ok) {
        setSubmitError(data.error || tr("제출에 실패했습니다.", "Submission failed."));
      } else {
        setMode("follow");
        await fetchSession();
      }
    } catch {
      setSubmitError(tr("서버 요청 중 오류가 발생했습니다.", "Network error."));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStop() {
    await fetch(`/api/play/sessions/${encodeURIComponent(sessionId)}/stop`, {method: "POST"});
    await fetchSession();
  }

  const effectiveView = session?.status === "complete" ? (view || session.human_player) : (session?.human_player || "public");
  const liveReplay = useMemo(() => {
    if (!match || !session) return null;
    const clampedFrame = Math.min(frame, match.steps.length);
    return {
      id: session.id,
      match,
      frame: clampedFrame,
      row: clampedFrame > 0 ? match.steps[clampedFrame - 1] : null,
      view: effectiveView,
      selected,
      mode,
      scene,
      connection: "ready",
      caseRecord: null,
      seek: (next) => {
        setMode("pause");
        setFrame(Math.max(0, Math.min(match.steps.length, next)));
      },
      follow: () => {
        setMode("follow");
        setFrame(match.steps.length);
      },
      chooseView: (nextView) => {
        if (session.status === "complete") setView(nextView);
      },
      choosePlayer: setSelected,
      chooseScene: setScene,
    };
  }, [match, session, frame, effectiveView, selected, mode, scene]);

  if (loadError) {
    return <main className="shell play-page">
      <div className="play-error">{loadError}</div>
      <div><Button label={tr("로비로 돌아가기", "Back to lobby")} variant="secondary" size="sm" onClick={onBack} /></div>
    </main>;
  }

  if (!session) {
    return <main className="shell play-page"><p>{tr("세션을 준비하는 중...", "Loading session...")}</p></main>;
  }

  const meta = statusMeta(session.status);

  return <main className="shell play-page">
    <section className="play-live-bar">
      <div className="play-live-identity">
        <Sprite player={session.human_player} />
        <div>
          <strong>{gameTitle(session.game)}</strong>
          <div>
            <small>{session.human_player} ({tr("나", "You")}) · {session.provider === "scripted"
              ? tr("스크립트 봇", "Scripted bots")
              : `${session.provider} / ${session.model} (${session.effort})`}</small>
          </div>
        </div>
        <span className={`play-status-pill ${meta.cls}`}>{meta.label}</span>
      </div>
      <div className="play-filter-row">
        {(session.status === "running" || session.status === "waiting_human" || session.status === "starting") && (
          <Button label={tr("매치 중단", "Stop match")} variant="secondary" size="sm" onClick={handleStop} />
        )}
        <Button label={tr("로비로", "Lobby")} variant="ghost" size="sm" onClick={onBack} />
      </div>
    </section>

    {session.error && <div className="play-error" role="alert">{session.error}</div>}

    <ActionDock pending={pending} status={session.status} submitting={submitting}
      submitError={submitError} onSubmit={handleSubmit} />

    {liveReplay && <MatchReplay key={session.id} replay={liveReplay}
      transport={
        <div className="play-live-bar">
          <small>{tr(`기록 ${liveReplay.frame} / ${match.steps.length}`, `Events ${liveReplay.frame} / ${match.steps.length}`)}</small>
          <div className="play-filter-row">
            <Button label={tr("이전", "Prev")} variant="ghost" size="sm" isDisabled={liveReplay.frame <= 0}
              onClick={() => liveReplay.seek(liveReplay.frame - 1)} />
            <Button label={tr("다음", "Next")} variant="ghost" size="sm" isDisabled={liveReplay.frame >= match.steps.length}
              onClick={() => liveReplay.seek(liveReplay.frame + 1)} />
            <Button label={tr("최신으로", "Latest")} variant="secondary" size="sm" onClick={liveReplay.follow} />
          </div>
        </div>
      } />}
  </main>;
}

export function PlayPage({initialSession}) {
  const [sessionId, setSessionId] = useState(initialSession || "");
  const [config, setConfig] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [category, setCategory] = useState("all");
  const [gameKey, setGameKey] = useState("day1-main");
  const [humanPlayer, setHumanPlayer] = useState("P01");
  const [provider, setProvider] = useState("codex");
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("low");
  const [seed, setSeed] = useState(1);
  const [usePersona, setUsePersona] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (sessionId) return;
    let active = true;
    Promise.all([
      fetch("/api/play/config").then((r) => r.json()),
      fetch("/api/play/sessions").then((r) => r.json()),
    ]).then(([cfg, list]) => {
      if (!active) return;
      setConfig(cfg);
      setSessions(Array.isArray(list) ? list : []);
      const ready = cfg.providers.find((item) => item.available && item.id !== "scripted")
        ?? cfg.providers.find((item) => item.available);
      if (ready) {
        setProvider(ready.id);
        setModel(ready.default_model);
      }
    }).catch(() => {
      if (active) setError(tr("플레이 설정을 불러오지 못했습니다. 로컬 웹 서버로 실행 중인지 확인하세요.",
        "Could not load play config. Make sure you are running the local web server."));
    });
    return () => { active = false; };
  }, [sessionId]);

  function openSession(id) {
    setSessionId(id);
    window.history.replaceState(null, "", playHref(id));
  }

  function backToLobby() {
    setSessionId("");
    window.history.replaceState(null, "", playHref());
  }

  if (sessionId) {
    return <LivePlaySession sessionId={sessionId} onBack={backToLobby} />;
  }

  const visibleGames = config
    ? config.games.filter((item) => category === "all" || item.category === category)
    : [];
  const selectedGame = config?.games.find((item) => item.key === gameKey);

  async function handleStart() {
    setStarting(true);
    setError("");
    try {
      const response = await fetch("/api/play/sessions", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          game_key: gameKey,
          human_player: humanPlayer,
          provider,
          model: provider === "scripted" ? null : model,
          effort,
          seed: Number(seed) || 1,
          use_persona: usePersona,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || tr("매치를 시작할 수 없습니다.", "Could not start match."));
      } else {
        openSession(data.id);
      }
    } catch {
      setError(tr("서버에 연결할 수 없습니다.", "Cannot connect to server."));
    } finally {
      setStarting(false);
    }
  }

  return <main className="shell play-page">
    <header className="play-header">
      <div>
        <h1>{tr("직접 플레이 · AI와 함께 참가하기", "Play Live · Join the AI Cast")}</h1>
        <p>{tr("16명 중 한 자리에 직접 들어가 Codex·Claude Code 등 AI 참가자들과 모든 매치를 실시간으로 겨뤄보세요.",
          "Take one of the 16 seats and play any match live against Codex, Claude Code, or API-powered AI agents.")}</p>
      </div>
    </header>

    {error && <div className="play-error" role="alert">{error}</div>}

    {!config ? (
      <section className="play-section"><p>{tr("설정을 불러오는 중...", "Loading configuration...")}</p></section>
    ) : <>
      <section className="play-section">
        <div className="play-section-head">
          <h2>1. {tr("매치 선택", "Choose a match")}</h2>
          <div className="play-filter-row">
            {Object.entries(categoryLabels).map(([key, label]) => (
              <button key={key} type="button" className="play-pill" aria-pressed={category === key}
                onClick={() => setCategory(key)}>{label}</button>
            ))}
          </div>
        </div>
        <div className="play-game-grid">
          {visibleGames.map((item) => {
            const [stage, title] = item.title.split(" · ");
            return <button key={item.key} type="button"
              className={item.key === gameKey ? "play-game-card selected" : "play-game-card"}
              onClick={() => setGameKey(item.key)}>
              <small>{stage} · {tr(`${item.seats}명`, `${item.seats} players`)}</small>
              <strong>{title || item.title}</strong>
            </button>;
          })}
        </div>
      </section>

      <section className="play-section">
        <div className="play-section-head">
          <h2>2. {tr("내 참가자 자리 선택 (16명 중 1명)", "Choose your seat (1 of 16)")}</h2>
          <small>{tr(`선택됨: ${humanPlayer}`, `Selected: ${humanPlayer}`)}</small>
        </div>
        <div className="play-seat-grid">
          {config.players.map((seat) => (
            <button key={seat.id} type="button"
              className={seat.id === humanPlayer ? "play-seat-card selected" : "play-seat-card"}
              onClick={() => setHumanPlayer(seat.id)}>
              <Sprite player={seat.id} />
              <div className="play-seat-meta">
                <strong>{seat.id}</strong>
                <span title={seat.summary}>{seat.summary}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="play-section">
        <div className="play-section-head">
          <h2>3. {tr("상대 AI 모델 연결", "Connect AI opponents")}</h2>
        </div>
        <div className="play-provider-grid">
          {config.providers.map((item) => (
            <button key={item.id} type="button"
              className={item.id === provider ? "play-provider-card selected" : "play-provider-card"}
              onClick={() => { setProvider(item.id); setModel(item.default_model); }}>
              <div className="play-provider-top">
                <strong>{item.label}</strong>
                <span className={item.available ? "play-badge ready" : "play-badge missing"}>
                  {item.available ? tr("연결됨", "Ready") : tr("미설정", "Not set")}
                </span>
              </div>
              <small>{item.hint}</small>
            </button>
          ))}
        </div>

        <div className="play-fields">
          {provider !== "scripted" && <>
            <label className="play-field">
              {tr("모델 ID", "Model ID")}
              <input value={model} onChange={(e) => setModel(e.target.value)} />
            </label>
            <label className="play-field">
              {tr("추론 수준 (effort)", "Reasoning effort")}
              <select value={effort} onChange={(e) => setEffort(e.target.value)}>
                {config.efforts.map((level) => <option key={level} value={level}>{level}</option>)}
              </select>
            </label>
          </>}
          <label className="play-field">
            {tr("시드 (seed)", "Seed")}
            <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
          </label>
          <label className="play-checkbox">
            <input type="checkbox" checked={usePersona} onChange={(e) => setUsePersona(e.target.checked)} />
            {tr("AI 참가자 페르소나 적용", "Enable AI personas")}
          </label>
        </div>

        <div className="play-launch-bar">
          <div>
            <strong>{selectedGame ? gameTitle(selectedGame.title) : ""}</strong>
            <div>
              <small>{humanPlayer}({tr("나", "You")}) vs {provider === "scripted"
                ? tr("스크립트 봇", "Scripted bots") : `${provider} · ${model}`}</small>
            </div>
          </div>
          <Button label={starting ? tr("시작 중...", "Starting...") : tr("매치 시작하기", "Start Match")}
            variant="primary" size="md" isDisabled={starting} onClick={handleStart} />
        </div>
      </section>

      {sessions.length > 0 && (
        <section className="play-section">
          <div className="play-section-head">
            <h2>{tr("진행 중 · 최근 플레이 세션", "Active & recent sessions")}</h2>
          </div>
          <div className="play-sessions-list">
            {sessions.map((item) => {
              const meta = statusMeta(item.status);
              return <a key={item.id} className="play-session-row" href={playHref(item.id)}
                onClick={(e) => { e.preventDefault(); openSession(item.id); }}>
                <div>
                  <strong>{gameTitle(item.game)}</strong>
                  <div><small>{item.human_player} · {item.provider} · {item.created_at}</small></div>
                </div>
                <span className={`play-status-pill ${meta.cls}`}>{meta.label}</span>
              </a>;
            })}
          </div>
        </section>
      )}
    </>}
  </main>;
}
