// Socket.IO 기반 온라인 멀티플레이 네트워크 어댑터 (오프라인 단독 실행 시 자동 싱글 모드 폴백)
window.NetworkAdapter = (() => {
  let socket = null;
  let connected = false;
  let myId = null;
  let isAdmin = false;
  let currentArenaId = null;
  let isArenaHost = false;
  const listeners = new Map();

  function emitLocal(event, data) {
    const cbs = listeners.get(event);
    if (!cbs) return;
    cbs.forEach((fn) => fn(data));
  }

  return {
    init() {
      if (typeof window.io !== "function") {
        connected = false;
        emitLocal("connectionChange", { online: false, reason: "offline_file" });
        return false;
      }
      socket = window.io({ reconnection: true, reconnectionAttempts: 10 });

      socket.on("connect", () => {
        connected = true;
        myId = socket.id;
        emitLocal("connectionChange", { online: true, myId });
      });

      socket.on("disconnect", () => {
        connected = false;
        emitLocal("connectionChange", { online: false, reason: "disconnected" });
      });

      [
        "lobby:update",
        "admin:registered",
        "admin:dashboard",
        "match:start",
        "match:returnLobby",
        "player:state",
        "bot:states",
        "game:throw",
        "game:hitConfirmed",
        "game:chestOpened",
        "game:useItem",
        "arena:sync",
        "arena:ended",
        "arena:hostChanged",
        "class:allEnded",
        "player:left",
      ].forEach((ev) => {
        socket.on(ev, (data) => {
          if (ev === "match:start" && data) {
            currentArenaId = data.arenaId;
            isArenaHost = data.hostSocketId === myId;
          } else if (ev === "arena:hostChanged" && data) {
            isArenaHost = data.hostSocketId === myId;
          } else if (ev === "match:returnLobby") {
            currentArenaId = null;
            isArenaHost = false;
          }
          emitLocal(ev, data);
        });
      });

      return true;
    },

    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
    },

    isOnline() {
      return connected && Boolean(socket);
    },

    getMyId() {
      return myId;
    },

    isAdminMode() {
      return isAdmin;
    },

    isArenaHost() {
      return isArenaHost;
    },

    getArenaId() {
      return currentArenaId;
    },

    registerAdmin(password, ack) {
      if (socket && connected) {
        socket.emit("admin:register", { password }, (res) => {
          if (res && res.ok) {
            isAdmin = true;
          } else {
            isAdmin = false;
          }
          if (typeof ack === "function") ack(res || { ok: false, error: "인증 실패" });
        });
      } else {
        const ok = String(password || "").trim() === "1234";
        isAdmin = ok;
        if (typeof ack === "function") {
          ack(ok ? { ok: true } : { ok: false, error: "비밀번호가 올바르지 않습니다." });
        }
      }
    },

    joinLobby(payload, ack) {
      isAdmin = false;
      if (socket && connected) {
        socket.emit("lobby:join", payload, ack);
      } else if (typeof ack === "function") {
        ack({ ok: false, error: "서버에 연결되지 않았습니다." });
      }
    },

    updateProfile(payload) {
      if (socket && connected && !isAdmin) socket.emit("lobby:updateProfile", payload);
    },

    toggleReady(ready) {
      if (socket && connected && !isAdmin) socket.emit("lobby:toggleReady", { ready });
    },

    startAllMatches(forceStart = false, ack) {
      if (socket && connected && isAdmin) {
        socket.emit("admin:startMatches", { forceStart }, ack);
      }
    },

    returnAllToLobby() {
      if (socket && connected && isAdmin) {
        socket.emit("admin:returnAllToLobby");
      }
    },

    sendPlayerState(state) {
      if (socket && connected && currentArenaId) socket.emit("player:state", state);
    },

    sendBotStates(botStates) {
      if (socket && connected && currentArenaId && isArenaHost) socket.emit("bot:states", botStates);
    },

    sendThrow(payload) {
      if (socket && connected && currentArenaId) socket.emit("game:throw", payload);
    },

    sendHit(attackerId, targetId) {
      if (socket && connected && currentArenaId) socket.emit("game:hit", { attackerId, targetId });
    },

    sendChestOpen(chestId, openerId, isGolden) {
      if (socket && connected && currentArenaId) socket.emit("game:chestOpen", { chestId, openerId, isGolden });
    },

    sendUseItem(payload) {
      if (socket && connected && currentArenaId) socket.emit("game:useItem", payload);
    },

    // 기존 싱글 프로토타입 호환용
    connect() {},
  };
})();
