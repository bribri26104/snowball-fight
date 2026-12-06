// 학급 대기실(최대 30명), 랜덤 5v5 동시 최대 3경기 분할, 홀수 팀 AI 보충, 경기장 상태·시상식 관리 모듈
const DEFAULT_CHARS = [
  "alligator_kid",
  "deer_kid",
  "squirrel_boy",
  "rabbit_kid",
  "pajama_kid",
  "hanbok_kid",
  "indian_kid",
  "princess_kid",
  "baseball_kid",
  "hamster_kid",
  "knight_kid",
  "fairy_kid",
];

const AI_NAMES = [
  "🤖 AI 눈사람",
  "🤖 AI 북극곰",
  "🤖 AI 펭귄",
  "🤖 AI 루돌프",
  "🤖 AI 산타요정",
  "🤖 AI 눈토끼",
];

const FLAG_POS = {
  yellow: { x: 45, z: 0 },
  purple: { x: -46, z: 0 },
};

const TEAM_SPAWNS = {
  yellow: [
    { x: 35, z: -4 },
    { x: 35, z: 4 },
    { x: 38, z: -7 },
    { x: 38, z: 7 },
    { x: 41, z: -5 },
    { x: 41, z: 5 },
  ],
  purple: [
    { x: -36, z: -4 },
    { x: -36, z: 4 },
    { x: -39, z: -7 },
    { x: -39, z: 7 },
    { x: -42, z: -5 },
    { x: -42, z: 5 },
  ],
};

const ITEM_KEYS = ["rapid6", "giant", "banana", "speed", "shield", "blizzard"];
const MAX_PLAYERS = 30;
const MAX_PER_ARENA = 10; // 5 vs 5
const MATCH_DURATION = 300;
const FEVER_TIME_REMAINING = 60;
const FLAG_CAPTURE_RADIUS = 4.2;
const FLAG_CAPTURE_TIME = 5.0;

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

class RoomManager {
  constructor() {
    this.lobbyPlayers = new Map(); // socketId -> { id, nickname, charId, ready, joinedAt }
    this.admins = new Set(); // socketId
    this.arenas = new Map(); // arenaId -> arenaState
    this.playerToArena = new Map(); // socketId -> arenaId
    this.roundNumber = 0;
    this.phase = "lobby"; // "lobby" | "playing" | "finished"
    this.lastClassAwards = null;
  }

  addAdmin(socketId) {
    this.admins.add(socketId);
  }

  removeAdmin(socketId) {
    this.admins.delete(socketId);
  }

  isAdmin(socketId) {
    return this.admins.has(socketId);
  }

  joinLobby(socketId, { nickname, charId }) {
    if (this.lobbyPlayers.size >= MAX_PLAYERS && !this.lobbyPlayers.has(socketId)) {
      return { ok: false, error: `대기실 정원(${MAX_PLAYERS}명)이 가득 찼습니다.` };
    }
    const cleanNick = String(nickname || "눈싸움대장").trim().slice(0, 10) || "눈싸움대장";
    const cleanChar = DEFAULT_CHARS.includes(charId) ? charId : DEFAULT_CHARS[0];
    const existing = this.lobbyPlayers.get(socketId);
    const entry = {
      id: socketId,
      nickname: cleanNick,
      charId: cleanChar,
      ready: existing ? existing.ready : false,
      joinedAt: existing ? existing.joinedAt : Date.now(),
    };
    this.lobbyPlayers.set(socketId, entry);
    return { ok: true, player: entry };
  }

  updateLobbyPlayer(socketId, { nickname, charId, ready }) {
    const p = this.lobbyPlayers.get(socketId);
    if (!p) return null;
    if (typeof nickname === "string") {
      p.nickname = nickname.trim().slice(0, 10) || "눈싸움대장";
    }
    if (typeof charId === "string" && DEFAULT_CHARS.includes(charId)) {
      p.charId = charId;
    }
    if (typeof ready === "boolean") {
      p.ready = ready;
    }
    return p;
  }

  removeSocket(socketId) {
    this.admins.delete(socketId);
    const wasInLobby = this.lobbyPlayers.delete(socketId);
    const arenaId = this.playerToArena.get(socketId);
    let hostChangedArena = null;

    if (arenaId) {
      this.playerToArena.delete(socketId);
      const arena = this.arenas.get(arenaId);
      if (arena) {
        const fighter = arena.fighters.get(socketId);
        if (fighter) {
          fighter.disconnected = true;
          fighter.isGhost = true;
        }
        if (arena.hostSocketId === socketId) {
          const nextHuman = Array.from(arena.fighters.values()).find(
            (f) => !f.isBot && !f.disconnected
          );
          arena.hostSocketId = nextHuman ? nextHuman.id : null;
          hostChangedArena = arena;
        }
      }
    }
    return { wasInLobby, arenaId, hostChangedArena };
  }

  getLobbySnapshot() {
    const players = Array.from(this.lobbyPlayers.values()).sort((a, b) => a.joinedAt - b.joinedAt);
    const readyCount = players.filter((p) => p.ready).length;
    return {
      phase: this.phase,
      roundNumber: this.roundNumber,
      maxPlayers: MAX_PLAYERS,
      players,
      totalCount: players.length,
      readyCount,
      allReady: players.length > 0 && readyCount === players.length,
    };
  }

  // 랜덤하게 5v5 기준 최대 3경기로 균등 분할 + 홀수 팀은 AI 자동 보충
  startAllMatches({ forceStart = false } = {}) {
    const allPlayers = Array.from(this.lobbyPlayers.values());
    if (allPlayers.length === 0) {
      return { ok: false, error: "대기실에 참가한 학생이 없습니다." };
    }
    const targetPlayers = forceStart ? allPlayers : allPlayers.filter((p) => p.ready);
    if (!forceStart && targetPlayers.length !== allPlayers.length) {
      return {
        ok: false,
        error: `아직 준비완료하지 않은 학생이 ${allPlayers.length - targetPlayers.length}명 있습니다.`,
      };
    }

    this.arenas.clear();
    this.playerToArena.clear();
    this.roundNumber += 1;
    this.phase = "playing";
    this.lastClassAwards = null;

    const shuffled = shuffle(targetPlayers);
    const total = shuffled.length;
    const arenaCount = Math.min(3, Math.max(1, Math.ceil(total / MAX_PER_ARENA)));

    // 균등 분배 (예: 30명 -> 10/10/10, 27명 -> 9/9/9, 25명 -> 9/8/8, 13명 -> 7/6)
    const buckets = Array.from({ length: arenaCount }, () => []);
    shuffled.forEach((p, idx) => {
      buckets[idx % arenaCount].push(p);
    });

    const createdArenas = [];
    let aiNameIdx = 0;

    buckets.forEach((groupPlayers, idx) => {
      const arenaId = `arena_${idx + 1}`;
      const arenaTitle = `${idx + 1}경기장`;
      const fighters = new Map();

      // 그룹 내 랜덤 팀 편성 (노랑 / 보라 번갈아 배정)
      const yellowList = [];
      const purpleList = [];
      shuffle(groupPlayers).forEach((p, i) => {
        if (i % 2 === 0) yellowList.push(p);
        else purpleList.push(p);
      });

      // 홀수 인원이거나 1명 단독 참가일 경우 인원이 모자라는 팀에 AI 팀원 추가
      const aiAdditions = [];
      if (yellowList.length > purpleList.length) {
        aiAdditions.push("purple");
      } else if (purpleList.length > yellowList.length) {
        aiAdditions.push("yellow");
      } else if (yellowList.length === 0 && purpleList.length === 0) {
        aiAdditions.push("yellow", "purple");
      }

      const buildFighterEntry = (p, team, spawnIdx, isBot = false) => {
        const spawns = TEAM_SPAWNS[team];
        const sp = spawns[spawnIdx % spawns.length];
        return {
          id: p.id,
          nickname: p.nickname,
          charId: p.charId,
          team,
          isBot,
          disconnected: false,
          spawnPos: { x: sp.x, z: sp.z },
          x: sp.x,
          y: 2,
          z: sp.z,
          yaw: team === "yellow" ? -Math.PI / 2 : Math.PI / 2,
          isGhost: false,
          ghostUntil: 0,
          invulnUntil: 0,
          stats: {
            hits: 0,
            timesHit: 0,
            chestsOpened: 0,
            bananaHits: 0,
            flagDefenses: 0,
          },
        };
      };

      yellowList.forEach((p, i) => {
        fighters.set(p.id, buildFighterEntry(p, "yellow", i, false));
        this.playerToArena.set(p.id, arenaId);
      });
      purpleList.forEach((p, i) => {
        fighters.set(p.id, buildFighterEntry(p, "purple", i, false));
        this.playerToArena.set(p.id, arenaId);
      });

      aiAdditions.forEach((team, i) => {
        const teamCount = team === "yellow" ? yellowList.length : purpleList.length;
        const botId = `bot_${arenaId}_${team}_${i}`;
        const botObj = {
          id: botId,
          nickname: AI_NAMES[aiNameIdx % AI_NAMES.length],
          charId: DEFAULT_CHARS[(aiNameIdx * 3 + idx) % DEFAULT_CHARS.length],
        };
        aiNameIdx++;
        fighters.set(botId, buildFighterEntry(botObj, team, teamCount + i, true));
      });

      const firstHuman = groupPlayers[0] ? groupPlayers[0].id : null;
      const arena = {
        arenaId,
        title: arenaTitle,
        status: "playing", // "playing" | "ended"
        hostSocketId: firstHuman,
        fighters,
        teamHits: { yellow: 0, purple: 0 },
        timeRemaining: MATCH_DURATION,
        isFeverTime: false,
        goldenSpawned: false,
        openedChests: new Set(),
        captureState: {
          yellow: { progress: 0 },
          purple: { progress: 0 },
        },
        recentFeed: [],
        winnerTeam: null,
        winReason: "",
      };

      this.arenas.set(arenaId, arena);
      createdArenas.push(arena);
    });

    return { ok: true, arenas: createdArenas };
  }

  getArenaStartPayload(arena) {
    return {
      arenaId: arena.arenaId,
      title: arena.title,
      roundNumber: this.roundNumber,
      hostSocketId: arena.hostSocketId,
      matchDuration: MATCH_DURATION,
      fighters: Array.from(arena.fighters.values()).map((f) => ({
        id: f.id,
        nickname: f.nickname,
        charId: f.charId,
        team: f.team,
        isBot: f.isBot,
        spawnPos: f.spawnPos,
      })),
    };
  }

  getAdminDashboardSnapshot() {
    const arenas = Array.from(this.arenas.values()).map((a) => ({
      arenaId: a.arenaId,
      title: a.title,
      status: a.status,
      timeRemaining: Math.max(0, Math.ceil(a.timeRemaining)),
      isFeverTime: a.isFeverTime,
      teamHits: a.teamHits,
      captureState: {
        yellow: Number(a.captureState.yellow.progress.toFixed(1)),
        purple: Number(a.captureState.purple.progress.toFixed(1)),
        req: a.isFeverTime ? 3.0 : FLAG_CAPTURE_TIME,
      },
      yellowPlayers: Array.from(a.fighters.values())
        .filter((f) => f.team === "yellow")
        .map((f) => ({ nickname: f.nickname, isBot: f.isBot, hits: f.stats.hits })),
      purplePlayers: Array.from(a.fighters.values())
        .filter((f) => f.team === "purple")
        .map((f) => ({ nickname: f.nickname, isBot: f.isBot, hits: f.stats.hits })),
      recentFeed: a.recentFeed.slice(0, 4),
      winnerTeam: a.winnerTeam,
      winReason: a.winReason,
    }));

    return {
      phase: this.phase,
      roundNumber: this.roundNumber,
      arenas,
      classAwards: this.lastClassAwards,
    };
  }

  recordPlayerState(socketId, state) {
    const arenaId = this.playerToArena.get(socketId);
    if (!arenaId) return null;
    const arena = this.arenas.get(arenaId);
    if (!arena || arena.status !== "playing") return null;
    const f = arena.fighters.get(socketId);
    if (!f) return null;

    f.x = Number(state.x) || 0;
    f.y = Number(state.y) || 0;
    f.z = Number(state.z) || 0;
    f.yaw = Number(state.yaw) || 0;
    if (typeof state.isGhost === "boolean") f.isGhost = state.isGhost;
    return { arenaId, fighter: f };
  }

  recordBotStates(socketId, botStates) {
    const arenaId = this.playerToArena.get(socketId);
    if (!arenaId) return null;
    const arena = this.arenas.get(arenaId);
    if (!arena || arena.status !== "playing" || arena.hostSocketId !== socketId) return null;

    if (Array.isArray(botStates)) {
      botStates.forEach((bs) => {
        const f = arena.fighters.get(bs.id);
        if (f && f.isBot) {
          f.x = Number(bs.x) || 0;
          f.y = Number(bs.y) || 0;
          f.z = Number(bs.z) || 0;
          f.yaw = Number(bs.yaw) || 0;
          if (typeof bs.isGhost === "boolean") f.isGhost = bs.isGhost;
        }
      });
    }
    return { arenaId };
  }

  handleHit(arenaId, attackerId, targetId) {
    const arena = this.arenas.get(arenaId);
    if (!arena || arena.status !== "playing") return null;
    const attacker = arena.fighters.get(attackerId);
    const target = arena.fighters.get(targetId);
    if (!attacker || !target || attacker.team === target.team) return null;

    const now = Date.now();
    if (target.isGhost || now < target.ghostUntil || now < target.invulnUntil) return null;

    const ghostSec = arena.isFeverTime ? 5.0 : 10.0;
    target.isGhost = true;
    target.ghostUntil = now + ghostSec * 1000;
    target.invulnUntil = target.ghostUntil + 2000;

    target.stats.timesHit += 1;
    attacker.stats.hits += 1;
    arena.teamHits[attacker.team] += 1;

    const atkFlag = FLAG_POS[attacker.team];
    if (Math.hypot(target.x - atkFlag.x, target.z - atkFlag.z) < 12) {
      attacker.stats.flagDefenses += 1;
    }

    const spawns = TEAM_SPAWNS[target.team];
    const sp = spawns[Math.floor(Math.random() * spawns.length)];
    target.x = sp.x;
    target.z = sp.z;

    arena.recentFeed.unshift(`❄️ ${attacker.nickname} → ${target.nickname} (아야!)`);
    if (arena.recentFeed.length > 6) arena.recentFeed.pop();

    return {
      arenaId,
      attackerId,
      targetId,
      attackerTeam: attacker.team,
      teamHits: { ...arena.teamHits },
      respawnPos: sp,
      ghostDuration: ghostSec,
    };
  }

  handleChestOpen(arenaId, openerId, chestId, isGolden) {
    const arena = this.arenas.get(arenaId);
    if (!arena || arena.status !== "playing") return null;
    if (arena.openedChests.has(chestId)) return null;
    const opener = arena.fighters.get(openerId);
    if (!opener || opener.isGhost) return null;

    arena.openedChests.add(chestId);
    opener.stats.chestsOpened += 1;
    const itemId = isGolden
      ? Math.random() < 0.5
        ? "giant"
        : "rapid6"
      : ITEM_KEYS[Math.floor(Math.random() * ITEM_KEYS.length)];

    return { arenaId, chestId, openerId, itemId };
  }

  // 0.5초 간격 서버 권위 타이머 + 깃발 점령 + 유령 해제 체크
  tickArenas(dtSec) {
    const events = [];
    const now = Date.now();
    let activeCount = 0;

    for (const arena of this.arenas.values()) {
      if (arena.status !== "playing") continue;
      activeCount++;

      // 유령 상태 만료 정리
      for (const f of arena.fighters.values()) {
        if (f.isGhost && f.ghostUntil > 0 && now >= f.ghostUntil) {
          f.isGhost = false;
        }
      }

      arena.timeRemaining = Math.max(0, arena.timeRemaining - dtSec);

      let feverTriggered = false;
      if (!arena.isFeverTime && arena.timeRemaining <= FEVER_TIME_REMAINING) {
        arena.isFeverTime = true;
        arena.goldenSpawned = true;
        feverTriggered = true;
      }

      // 깃발 점령 판정
      const reqTime = arena.isFeverTime ? 3.0 : FLAG_CAPTURE_TIME;
      let endedPayload = null;

      ["purple", "yellow"].forEach((flagTeam) => {
        if (endedPayload) return;
        const enemyTeam = flagTeam === "yellow" ? "purple" : "yellow";
        const fp = FLAG_POS[flagTeam];

        let enemyInZone = false;
        for (const f of arena.fighters.values()) {
          if (f.disconnected || f.isGhost || f.team !== enemyTeam) continue;
          if (Math.hypot(f.x - fp.x, f.z - fp.z) <= FLAG_CAPTURE_RADIUS) {
            enemyInZone = true;
            break;
          }
        }

        if (enemyInZone) {
          arena.captureState[flagTeam].progress += dtSec;
          if (arena.captureState[flagTeam].progress >= reqTime) {
            const enemyName = enemyTeam === "yellow" ? "노랑 팀" : "보라 팀";
            const flagName = flagTeam === "yellow" ? "노랑 팀" : "보라 팀";
            endedPayload = this.finishArena(
              arena,
              enemyTeam,
              `🚩 ${enemyName}이 ${flagName} 깃발을 끝까지 점령했습니다!`
            );
          }
        } else {
          arena.captureState[flagTeam].progress = Math.max(
            0,
            arena.captureState[flagTeam].progress - dtSec * 2.5
          );
        }
      });

      if (!endedPayload && arena.timeRemaining <= 0) {
        const y = arena.teamHits.yellow;
        const p = arena.teamHits.purple;
        if (y > p) {
          endedPayload = this.finishArena(arena, "yellow", `시간 종료! 누적 명중 ${y} : ${p}로 노랑 팀 승리!`);
        } else if (p > y) {
          endedPayload = this.finishArena(arena, "purple", `시간 종료! 누적 명중 ${p} : ${y}로 보라 팀 승리!`);
        } else {
          endedPayload = this.finishArena(arena, "draw", `시간 종료! 양 팀 모두 ${y}회 명중으로 무승부!`);
        }
      }

      events.push({
        type: "sync",
        arenaId: arena.arenaId,
        payload: {
          timeRemaining: arena.timeRemaining,
          isFeverTime: arena.isFeverTime,
          feverTriggered,
          teamHits: { ...arena.teamHits },
          captureState: {
            yellow: { progress: arena.captureState.yellow.progress },
            purple: { progress: arena.captureState.purple.progress },
          },
        },
      });

      if (endedPayload) {
        events.push({ type: "ended", arenaId: arena.arenaId, payload: endedPayload });
      }
    }

    // 모든 경기장이 종료되었는지 확인 -> 학급 전체 통합 연말 시상식 계산
    if (this.phase === "playing" && this.arenas.size > 0) {
      const allEnded = Array.from(this.arenas.values()).every((a) => a.status === "ended");
      if (allEnded) {
        this.phase = "finished";
        this.lastClassAwards = this.computeClassAwards();
        events.push({ type: "allEnded", payload: { classAwards: this.lastClassAwards } });
      }
    }

    return events;
  }

  finishArena(arena, winnerTeam, reasonText) {
    arena.status = "ended";
    arena.winnerTeam = winnerTeam;
    arena.winReason = reasonText;
    const fighters = Array.from(arena.fighters.values());
    return {
      arenaId: arena.arenaId,
      title: arena.title,
      winnerTeam,
      reasonText,
      teamHits: { ...arena.teamHits },
      awards: this.computeAwardsFromList(fighters),
    };
  }

  computeAwardsFromList(fighters) {
    if (!fighters || fighters.length === 0) return [];
    const pickTop = (fn) => {
      let best = fighters[0];
      let bestVal = -1;
      fighters.forEach((f) => {
        const val = fn(f);
        if (val > bestVal) {
          bestVal = val;
          best = f;
        }
      });
      return { fighter: best, val: bestVal };
    };
    const sniper = pickTop((f) => f.stats.hits);
    const ghostKing = pickTop((f) => f.stats.timesHit);
    const hunter = pickTop((f) => f.stats.chestsOpened);
    const guardian = pickTop((f) => f.stats.flagDefenses);
    return [
      { badge: "🎯", title: "백발백중 스나이퍼", winner: sniper.fighter.nickname, stat: `눈덩이 ${sniper.val}회 명중` },
      { badge: "👻", title: "오늘의 유령왕", winner: ghostKing.fighter.nickname, stat: `'아야!' ${ghostKing.val}회` },
      { badge: "🎁", title: "보물 사냥꾼", winner: hunter.fighter.nickname, stat: `보물상자 ${hunter.val}개 개봉` },
      { badge: "🚩", title: "깃발 수호신", winner: guardian.fighter.nickname, stat: `깃발 수비 ${guardian.val}회` },
    ];
  }

  computeClassAwards() {
    const allHumans = [];
    for (const arena of this.arenas.values()) {
      for (const f of arena.fighters.values()) {
        if (!f.isBot) allHumans.push(f);
      }
    }
    const pool = allHumans.length > 0 ? allHumans : Array.from(this.arenas.values()).flatMap((a) => Array.from(a.fighters.values()));
    return this.computeAwardsFromList(pool);
  }

  resetToLobby() {
    this.arenas.clear();
    this.playerToArena.clear();
    this.phase = "lobby";
    this.lastClassAwards = null;
    for (const p of this.lobbyPlayers.values()) {
      p.ready = false;
    }
  }
}

module.exports = { RoomManager };
