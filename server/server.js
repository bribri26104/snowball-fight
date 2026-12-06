// 눈 덮인 숲 깃발 쟁탈전 - Node.js + Express + Socket.IO 온라인 멀티플레이 서버
const path = require("path");
const os = require("os");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");
const { RoomManager } = require("./roomManager");

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "1234";
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" },
  pingInterval: 10000,
  pingTimeout: 20000,
});

const publicDir = path.join(__dirname, "..", "public");
app.use(express.static(publicDir));

app.get("/health", (_req, res) => {
  res.json({ ok: true, players: rooms.lobbyPlayers.size, arenas: rooms.arenas.size });
});

const rooms = new RoomManager();

function broadcastLobby() {
  io.emit("lobby:update", rooms.getLobbySnapshot());
}

function broadcastAdminDashboard() {
  const snap = rooms.getAdminDashboardSnapshot();
  for (const adminId of rooms.admins) {
    io.to(adminId).emit("admin:dashboard", snap);
  }
}

io.on("connection", (socket) => {
  // 초기 대기실 상태 전송
  socket.emit("lobby:update", rooms.getLobbySnapshot());

  // 관리자(선생님) 모드 진입 (비밀번호 검증 필수)
  socket.on("admin:register", (payload = {}, ack) => {
    const pw = String((payload && payload.password) || "").trim();
    if (pw !== ADMIN_PASSWORD) {
      const errRes = { ok: false, error: "비밀번호가 올바르지 않습니다." };
      socket.emit("admin:registered", errRes);
      if (typeof ack === "function") ack(errRes);
      return;
    }
    rooms.addAdmin(socket.id);
    // 관리자가 이전에 학생 대기실에 있었다면 학생 목록에서 제외
    if (rooms.lobbyPlayers.has(socket.id)) {
      rooms.lobbyPlayers.delete(socket.id);
      broadcastLobby();
    }
    const okRes = { ok: true };
    socket.emit("admin:registered", okRes);
    socket.emit("lobby:update", rooms.getLobbySnapshot());
    socket.emit("admin:dashboard", rooms.getAdminDashboardSnapshot());
    if (typeof ack === "function") ack(okRes);
  });

  // 학생 대기실 참가 / 프로필 업데이트
  socket.on("lobby:join", (payload = {}, ack) => {
    rooms.removeAdmin(socket.id);
    const res = rooms.joinLobby(socket.id, payload);
    if (!res.ok) {
      if (typeof ack === "function") ack(res);
      return;
    }
    broadcastLobby();
    if (typeof ack === "function") ack({ ok: true, player: res.player, snapshot: rooms.getLobbySnapshot() });
  });

  socket.on("lobby:updateProfile", (payload = {}) => {
    if (!rooms.lobbyPlayers.has(socket.id)) {
      rooms.joinLobby(socket.id, payload);
    } else {
      rooms.updateLobbyPlayer(socket.id, payload);
    }
    broadcastLobby();
  });

  socket.on("lobby:toggleReady", ({ ready } = {}) => {
    const p = rooms.lobbyPlayers.get(socket.id);
    if (!p) return;
    rooms.updateLobbyPlayer(socket.id, { ready: typeof ready === "boolean" ? ready : !p.ready });
    broadcastLobby();
  });

  // 관리자: 경기 시작 (랜덤 5v5 동시 최대 3경기 분할 + 홀수 팀 AI 보충)
  socket.on("admin:startMatches", ({ forceStart = false } = {}, ack) => {
    if (!rooms.isAdmin(socket.id)) {
      if (typeof ack === "function") ack({ ok: false, error: "관리자 권한이 필요합니다." });
      return;
    }

    const res = rooms.startAllMatches({ forceStart });
    if (!res.ok) {
      if (typeof ack === "function") ack(res);
      return;
    }

    // 각 학생 소켓을 해당 경기장 Socket.IO 룸에 입장시키고 경기 시작 이벤트 전송
    res.arenas.forEach((arena) => {
      const startPayload = rooms.getArenaStartPayload(arena);
      for (const f of arena.fighters.values()) {
        if (f.isBot) continue;
        const playerSocket = io.sockets.sockets.get(f.id);
        if (playerSocket) {
          // 기존 arena 룸에서 퇴장 후 새 경기장 룸 입장
          for (const r of playerSocket.rooms) {
            if (r.startsWith("arena_")) playerSocket.leave(r);
          }
          playerSocket.join(arena.arenaId);
          playerSocket.emit("match:start", {
            ...startPayload,
            myId: f.id,
            myTeam: f.team,
          });
        }
      }
    });

    broadcastLobby();
    broadcastAdminDashboard();
    if (typeof ack === "function") ack({ ok: true, arenaCount: res.arenas.length });
  });

  // 관리자: 전체 학생을 다음 라운드 대기실로 복귀
  socket.on("admin:returnAllToLobby", () => {
    if (!rooms.isAdmin(socket.id)) return;
    rooms.resetToLobby();
    io.emit("match:returnLobby");
    broadcastLobby();
    broadcastAdminDashboard();
  });

  // 인게임: 플레이어 위치/상태 동기화 (15Hz)
  socket.on("player:state", (state) => {
    const res = rooms.recordPlayerState(socket.id, state);
    if (!res) return;
    socket.to(res.arenaId).emit("player:state", {
      id: socket.id,
      x: state.x,
      y: state.y,
      z: state.z,
      yaw: state.yaw,
      vx: state.vx,
      vz: state.vz,
      isReloading: Boolean(state.isReloading),
      isGhost: Boolean(state.isGhost),
      isInBush: Boolean(state.isInBush),
      bananaStun: Boolean(state.bananaStun),
      speedBoost: Boolean(state.speedBoost),
    });
  });

  // 인게임: 경기장 호스트가 AI 팀원 위치/상태 브로드캐스트
  socket.on("bot:states", (botStates) => {
    const res = rooms.recordBotStates(socket.id, botStates);
    if (!res) return;
    socket.to(res.arenaId).emit("bot:states", botStates);
  });

  // 인게임: 눈덩이 투척 동기화
  socket.on("game:throw", (payload) => {
    const arenaId = rooms.playerToArena.get(socket.id);
    if (!arenaId) return;
    socket.to(arenaId).emit("game:throw", payload);
  });

  // 인게임: 명중 보고 -> 서버 검증 후 경기장 전체 브로드캐스트
  socket.on("game:hit", ({ attackerId, targetId } = {}) => {
    const arenaId = rooms.playerToArena.get(socket.id);
    if (!arenaId) return;
    const confirmed = rooms.handleHit(arenaId, attackerId, targetId);
    if (!confirmed) return;
    io.to(arenaId).emit("game:hitConfirmed", confirmed);
    broadcastAdminDashboard();
  });

  // 인게임: 보물상자 개봉 요청 -> 서버 선착순 검증 후 브로드캐스트
  socket.on("game:chestOpen", ({ chestId, openerId, isGolden } = {}) => {
    const arenaId = rooms.playerToArena.get(socket.id);
    if (!arenaId) return;
    const res = rooms.handleChestOpen(arenaId, openerId || socket.id, chestId, Boolean(isGolden));
    if (!res) return;
    io.to(arenaId).emit("game:chestOpened", res);
  });

  // 인게임: 아이템(바나나, 방패, 눈보라, 스피드) 사용 동기화
  socket.on("game:useItem", (payload) => {
    const arenaId = rooms.playerToArena.get(socket.id);
    if (!arenaId) return;
    socket.to(arenaId).emit("game:useItem", payload);
  });

  socket.on("disconnect", () => {
    const { wasInLobby, arenaId, hostChangedArena } = rooms.removeSocket(socket.id);
    if (arenaId) {
      io.to(arenaId).emit("player:left", { id: socket.id });
    }
    if (hostChangedArena && hostChangedArena.hostSocketId) {
      io.to(hostChangedArena.arenaId).emit("arena:hostChanged", {
        hostSocketId: hostChangedArena.hostSocketId,
      });
    }
    if (wasInLobby) broadcastLobby();
    broadcastAdminDashboard();
  });
});

// 0.5초 간격 서버 권위 경기장 타이머 & 깃발 점령 루프
setInterval(() => {
  const events = rooms.tickArenas(0.5);
  if (events.length === 0) return;

  events.forEach((ev) => {
    if (ev.type === "sync") {
      io.to(ev.arenaId).emit("arena:sync", ev.payload);
    } else if (ev.type === "ended") {
      io.to(ev.arenaId).emit("arena:ended", ev.payload);
    } else if (ev.type === "allEnded") {
      io.emit("class:allEnded", ev.payload);
    }
  });
  broadcastAdminDashboard();
}, 500);

function getLocalIPs() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === "IPv4" && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

server.listen(PORT, () => {
  const ips = getLocalIPs();
  console.log("====================================================");
  console.log("❄️  눈 덮인 숲 깃발 쟁탈전 온라인 멀티플레이 서버 시작!");
  console.log(`   로컬 접속: http://localhost:${PORT}`);
  ips.forEach((ip) => {
    console.log(`   교실 Wi-Fi 접속 주소: http://${ip}:${PORT}`);
  });
  console.log(`   관리자(선생님) 전용 링크: http://localhost:${PORT}/?admin=1`);
  console.log("====================================================");
});
