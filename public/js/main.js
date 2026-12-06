// 온라인 멀티플레이(5v5 동시 최대 3경기) + 싱글 연습 모드 겸용 메인 게임 엔진
(() => {
  const container = document.getElementById("game-container");
  const crosshairEl = document.getElementById("crosshair");
  const aimCircleEl = document.getElementById("aim-circle");
  const aimModeBadgeEl = document.getElementById("aim-mode-badge");
  const isTouchDevice = "ontouchstart" in window || navigator.maxTouchPoints > 0;

  document.querySelectorAll("button").forEach((b) => {
    b.addEventListener("click", () => b.blur());
  });

  // 1. Three.js 씬 & 렌더러 초기화
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x93c5fd);
  scene.fog = new THREE.FogExp2(0xbfdbfe, 0.0085);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 260);
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.appendChild(renderer.domElement);

  const hemiLight = new THREE.HemisphereLight(0xf0f9ff, 0x64748b, 0.92);
  scene.add(hemiLight);
  const dirLight = new THREE.DirectionalLight(0xfffbeb, 0.88);
  dirLight.position.set(45, 70, 35);
  scene.add(dirLight);

  // 2. 맵 및 물리 엔진 로드
  const mapData = window.GAME_ASSETS.maps.snow_forest;
  window.VoxelEngine.buildMapMeshes(mapData, scene);
  const physics = new window.VoxelPhysics.PhysicsWorld(mapData);
  const particles = window.VoxelEngine.createParticleSystem(scene);
  const ambientSnow = window.VoxelEngine.createAmbientSnow(scene);

  const flags = {};
  ["purple", "yellow"].forEach((t) => {
    const cfg = window.GameConfig.TEAMS[t];
    const gy = physics.getGroundY(cfg.flagPos.x, cfg.flagPos.z);
    const flagObj = window.VoxelEngine.buildFlagObject(cfg, gy);
    scene.add(flagObj.group);
    flags[t] = flagObj;
  });

  const matchGroup = new THREE.Group();
  scene.add(matchGroup);

  const world = {
    state: "lobby",
    isOnlineMatch: false,
    arenaId: null,
    arenaTitle: "",
    physics,
    particles,
    ui: null,
    elapsed: 0,
    timeRemaining: window.GameConfig.MATCH_DURATION,
    isFeverTime: false,
    goldenSpawned: false,
    teamHits: { yellow: 0, purple: 0 },
    fighters: [],
    fightersById: new Map(),
    bots: [],
    human: null,
    snowballs: [],
    blastRings: [],
    chests: [],
    bananas: [],
    shields: [],
    blizzards: [],
    captureState: {
      yellow: { progress: 0 },
      purple: { progress: 0 },
    },
    captureSoundCooldown: 0,

    getCaptureRequiredTime() {
      return this.isFeverTime ? 3.0 : window.GameConfig.FLAG_CAPTURE_TIME;
    },

    predictGiantLanding(startPos, startVel) {
      const g = window.GameConfig.SNOWBALL_GRAVITY;
      let px = startPos.x;
      let py = startPos.y;
      let pz = startPos.z;
      let vx = startVel.x;
      let vy = startVel.y;
      let vz = startVel.z;
      const step = 0.05;
      for (let i = 0; i < 65; i++) {
        vy -= g * step;
        px += vx * step;
        py += vy * step;
        pz += vz * step;
        const gTop = physics.getGroundY(px, pz) + 0.5;
        if (py <= gTop || physics.isSolidAt(px, py, pz)) {
          return new THREE.Vector3(px, gTop + 0.08, pz);
        }
      }
      return new THREE.Vector3(px, physics.getGroundY(px, pz) + 0.58, pz);
    },

    spawnGiantBlastFlash(pos, teamColorInt) {
      const cfg = window.GameConfig;
      const gy = physics.getGroundY(pos.x, pos.z) + 0.58;
      const ringGeo = new THREE.RingGeometry(cfg.GIANT_SNOWBALL_RADIUS - 0.35, cfg.GIANT_SNOWBALL_RADIUS, 36);
      const ringMat = new THREE.MeshBasicMaterial({
        color: teamColorInt,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(pos.x, gy, pos.z);
      matchGroup.add(ring);
      this.blastRings.push({ mesh: ring, life: 0.38, maxLife: 0.38 });
    },

    spawnSnowball({ owner, ownerId, team, pos, vel, isGiant, isLocalAuth = true }) {
      const cfg = window.GameConfig;
      const teamColorInt = cfg.TEAMS[team].colorInt;
      const radius = isGiant ? 0.68 * 1.15 : 0.24 * 1.15;

      const meshGroup = new THREE.Group();
      const coreMesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 12, 12),
        new THREE.MeshStandardMaterial({
          color: isGiant ? 0xe0f2fe : 0xffffff,
          emissive: isGiant ? 0x38bdf8 : 0xf8fafc,
          emissiveIntensity: isGiant ? 0.32 : 0.14,
          roughness: 0.35,
        })
      );
      meshGroup.add(coreMesh);

      const outlineMesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 1.19, 12, 12),
        new THREE.MeshBasicMaterial({
          color: teamColorInt,
          side: THREE.BackSide,
          transparent: true,
          opacity: 0.54,
          depthWrite: false,
        })
      );
      meshGroup.add(outlineMesh);

      meshGroup.position.copy(pos);
      matchGroup.add(meshGroup);

      const trailCount = 6;
      const trailColor = new THREE.Color(0xffffff).lerp(new THREE.Color(teamColorInt), 0.55);
      const trailGeo = new THREE.SphereGeometry(radius * 0.78, 8, 8);
      const trailMeshes = [];
      for (let i = 0; i < trailCount; i++) {
        const ratio = 1 - (i + 1) / (trailCount + 1);
        const tMat = new THREE.MeshBasicMaterial({
          color: trailColor,
          transparent: true,
          opacity: 0.44 * ratio,
          depthWrite: false,
        });
        const tm = new THREE.Mesh(trailGeo, tMat);
        tm.scale.setScalar(0.25 + 0.65 * ratio);
        tm.position.copy(pos);
        tm.visible = false;
        matchGroup.add(tm);
        trailMeshes.push(tm);
      }

      const trailLinePositions = new Float32Array((trailCount + 1) * 3);
      for (let i = 0; i <= trailCount; i++) {
        trailLinePositions[i * 3] = pos.x;
        trailLinePositions[i * 3 + 1] = pos.y;
        trailLinePositions[i * 3 + 2] = pos.z;
      }
      const trailLineGeo = new THREE.BufferGeometry();
      trailLineGeo.setAttribute("position", new THREE.BufferAttribute(trailLinePositions, 3));
      const trailLine = new THREE.Line(
        trailLineGeo,
        new THREE.LineBasicMaterial({
          color: trailColor,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        })
      );
      matchGroup.add(trailLine);

      let giantRing = null;
      if (isGiant) {
        const landPos = this.predictGiantLanding(pos, vel);
        const ringGroup = new THREE.Group();
        ringGroup.position.copy(landPos);

        const outerRing = new THREE.Mesh(
          new THREE.RingGeometry(cfg.GIANT_SNOWBALL_RADIUS - 0.22, cfg.GIANT_SNOWBALL_RADIUS, 40),
          new THREE.MeshBasicMaterial({
            color: teamColorInt,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.78,
            depthWrite: false,
          })
        );
        outerRing.rotation.x = -Math.PI / 2;
        ringGroup.add(outerRing);

        const fillDisc = new THREE.Mesh(
          new THREE.CircleGeometry(cfg.GIANT_SNOWBALL_RADIUS - 0.22, 40),
          new THREE.MeshBasicMaterial({
            color: teamColorInt,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.16,
            depthWrite: false,
          })
        );
        fillDisc.rotation.x = -Math.PI / 2;
        ringGroup.add(fillDisc);

        const pulseRing = new THREE.Mesh(
          new THREE.RingGeometry(cfg.GIANT_SNOWBALL_RADIUS * 0.45, cfg.GIANT_SNOWBALL_RADIUS * 0.56, 32),
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.48,
            depthWrite: false,
          })
        );
        pulseRing.rotation.x = -Math.PI / 2;
        pulseRing.position.y = 0.02;
        ringGroup.add(pulseRing);

        matchGroup.add(ringGroup);
        giantRing = { group: ringGroup, pulseRing, fillDisc };
      }

      this.snowballs.push({
        owner: owner || this.fightersById.get(ownerId) || null,
        team,
        teamColorInt,
        pos: pos.clone(),
        vel: vel.clone(),
        isGiant,
        isLocalAuth,
        mesh: meshGroup,
        trailMeshes,
        trailLine,
        trailHistory: [pos.clone()],
        trailSampleAccum: 0,
        giantRing,
        life: 4.5,
      });
    },

    spawnBanana(owner, x, z, teamOverride = null) {
      const gy = physics.getGroundY(x, z);
      const mesh = window.VoxelEngine.buildBananaMesh();
      mesh.position.set(x, gy + 0.5, z);
      matchGroup.add(mesh);
      this.bananas.push({ owner, team: teamOverride || (owner && owner.team) || "yellow", x, y: gy + 0.5, z, mesh, life: 30.0 });
    },

    spawnSnowShield(owner, x, z, yaw, teamOverride = null) {
      const team = teamOverride || (owner && owner.team) || "yellow";
      const gy = physics.getGroundY(x, z);
      const mesh = window.VoxelEngine.buildSnowShieldMesh(window.GameConfig.TEAMS[team].colorInt);
      mesh.position.set(x, gy + 0.5, z);
      mesh.rotation.y = yaw;
      matchGroup.add(mesh);
      this.shields.push({ owner, team, x, y: gy + 0.5, z, yaw, mesh, life: 5.0 });
    },

    spawnBlizzard(owner, x, z) {
      const gy = physics.getGroundY(x, z);
      const mesh = window.VoxelEngine.buildBlizzardMesh();
      mesh.position.set(x, gy + 0.5, z);
      matchGroup.add(mesh);
      this.blizzards.push({ owner, x, y: gy + 0.5, z, mesh, life: 4.0 });
    },
  };

  // 카메라 및 원형 조준점 이동 모드 상태
  let camYaw = -Math.PI / 2;
  let camPitch = 0.22;
  let aimMode = false;
  let aimOffsetPxX = 0;
  let aimOffsetPxY = 0;
  const raycaster = new THREE.Raycaster();

  function getAimCircleMetrics() {
    const cx = window.innerWidth * 0.5;
    const cy = window.innerHeight * 0.5;
    const radius = Math.min(window.innerWidth, window.innerHeight) * 0.325;
    return { cx, cy, radius };
  }

  function clampAimInsideCircle() {
    const { radius } = getAimCircleMetrics();
    const dist = Math.hypot(aimOffsetPxX, aimOffsetPxY);
    if (dist > radius) {
      const ratio = radius / dist;
      aimOffsetPxX *= ratio;
      aimOffsetPxY *= ratio;
    }
  }

  function updateCrosshairUI() {
    const { cx, cy, radius } = getAimCircleMetrics();
    clampAimInsideCircle();

    aimCircleEl.style.width = `${radius * 2}px`;
    aimCircleEl.style.height = `${radius * 2}px`;
    aimCircleEl.style.left = `${cx}px`;
    aimCircleEl.style.top = `${cy}px`;
    aimCircleEl.style.display = aimMode && world.state === "playing" ? "block" : "none";

    crosshairEl.style.left = `${cx + aimOffsetPxX}px`;
    crosshairEl.style.top = `${cy + aimOffsetPxY}px`;
    crosshairEl.classList.toggle("aim-mode", aimMode);
    aimModeBadgeEl.style.display = aimMode && world.state === "playing" ? "block" : "none";
  }

  function setAimMode(enabled, resetToCenter = false) {
    aimMode = enabled;
    if (resetToCenter || !enabled) {
      aimOffsetPxX = 0;
      aimOffsetPxY = 0;
    }
    if (enabled && document.pointerLockElement) {
      document.exitPointerLock();
    }
    updateCrosshairUI();
  }

  const keys = {};
  const touchMove = { x: 0, y: 0 };

  function clearMatchObjects() {
    while (matchGroup.children.length > 0) {
      matchGroup.remove(matchGroup.children[0]);
    }
    world.fighters = [];
    world.fightersById.clear();
    world.bots = [];
    world.human = null;
    world.snowballs = [];
    world.blastRings = [];
    world.chests = [];
    world.bananas = [];
    world.shields = [];
    world.blizzards = [];
  }

  function setupChests() {
    const cfg = window.GameConfig;
    cfg.CHEST_POSITIONS.forEach((cp) => {
      const gy = physics.getGroundY(cp.x, cp.z);
      const obj = window.VoxelEngine.buildChestObject(cp.x, gy, cp.z, false);
      matchGroup.add(obj.group);
      world.chests.push({ ...cp, y: gy + 0.5, opened: false, active: true, golden: false, obj });
    });
    cfg.GOLDEN_CHEST_POSITIONS.forEach((cp) => {
      const gy = physics.getGroundY(cp.x, cp.z);
      const obj = window.VoxelEngine.buildChestObject(cp.x, gy, cp.z, true);
      obj.group.visible = false;
      matchGroup.add(obj.group);
      world.chests.push({ ...cp, y: gy + 0.5, opened: false, active: false, golden: true, obj });
    });
  }

  // 오프라인 싱글 연습 경기 시작
  function startSoloMatch({ nickname, team, charId, teamSize }) {
    clearMatchObjects();
    const cfg = window.GameConfig;
    const allChars = window.CharacterRegistry.getAll();
    const chosenChar = window.CharacterRegistry.getById(charId);

    world.state = "playing";
    world.isOnlineMatch = false;
    world.arenaId = null;
    world.arenaTitle = "싱글 연습";
    world.elapsed = 0;
    world.timeRemaining = cfg.MATCH_DURATION;
    world.isFeverTime = false;
    world.goldenSpawned = false;
    world.teamHits = { yellow: 0, purple: 0 };
    world.captureState = { yellow: { progress: 0 }, purple: { progress: 0 } };
    setAimMode(false, true);

    setupChests();

    const mySpawns = cfg.TEAMS[team].spawns;
    const human = new window.GameEntities.Fighter({
      id: "human_player",
      nickname,
      team,
      charData: chosenChar,
      isHuman: true,
      isRemote: false,
      isBot: false,
      spawnPos: mySpawns[0],
      physics,
      scene: matchGroup,
    });
    world.human = human;
    world.fighters.push(human);
    world.fightersById.set(human.id, human);
    camYaw = team === "yellow" ? -Math.PI / 2 : Math.PI / 2;
    camPitch = 0.2;

    const shuffledNames = [...cfg.BOT_NAMES].sort(() => Math.random() - 0.5);
    const botCharPool = [...allChars].sort(() => Math.random() - 0.5);
    let nameIdx = 0;
    ["yellow", "purple"].forEach((t) => {
      const startIdx = t === team ? 1 : 0;
      const spawns = cfg.TEAMS[t].spawns;
      for (let i = startIdx; i < teamSize; i++) {
        const botChar = botCharPool[nameIdx % botCharPool.length];
        const botName = shuffledNames[nameIdx % shuffledNames.length];
        nameIdx++;
        const sp = spawns[i % spawns.length];
        const bot = new window.GameEntities.Fighter({
          id: `bot_${t}_${i}`,
          nickname: botName,
          team: t,
          charData: botChar,
          isHuman: false,
          isRemote: false,
          isBot: true,
          spawnPos: sp,
          physics,
          scene: matchGroup,
        });
        const role = i % 3 === 0 ? "defender" : "attacker";
        world.fighters.push(bot);
        world.fightersById.set(bot.id, bot);
        world.bots.push(new window.AIController.BotBrain(bot, role));
      }
    });

    ui.showHud(isTouchDevice, { arenaTitle: "싱글 연습", teamName: cfg.TEAMS[team].name, isOnline: false });
    updateCrosshairUI();
    ui.showToast("⛄ 싱글 연습 시작! Shift로 조준원을 켜고 IJKL·Enter로 겨냥해 보세요!", 3500);
  }

  // 온라인 멀티플레이 경기장 입장 & 시작
  function startOnlineMatch(payload) {
    clearMatchObjects();
    const cfg = window.GameConfig;

    world.state = "playing";
    world.isOnlineMatch = true;
    world.arenaId = payload.arenaId;
    world.arenaTitle = payload.title;
    world.elapsed = 0;
    world.timeRemaining = payload.matchDuration || cfg.MATCH_DURATION;
    world.isFeverTime = false;
    world.goldenSpawned = false;
    world.teamHits = { yellow: 0, purple: 0 };
    world.captureState = { yellow: { progress: 0 }, purple: { progress: 0 } };
    setAimMode(false, true);

    setupChests();

    const myId = payload.myId;
    const isHost = window.NetworkAdapter.isArenaHost();

    payload.fighters.forEach((fInfo, idx) => {
      const charData = window.CharacterRegistry.getById(fInfo.charId);
      const isMe = fInfo.id === myId;
      const isLocalBot = fInfo.isBot && isHost;
      const fighter = new window.GameEntities.Fighter({
        id: fInfo.id,
        nickname: fInfo.nickname,
        team: fInfo.team,
        charData,
        isHuman: isMe,
        isRemote: !isMe && !isLocalBot,
        isBot: fInfo.isBot,
        spawnPos: fInfo.spawnPos,
        physics,
        scene: matchGroup,
      });
      world.fighters.push(fighter);
      world.fightersById.set(fighter.id, fighter);
      if (isMe) {
        world.human = fighter;
        camYaw = fInfo.team === "yellow" ? -Math.PI / 2 : Math.PI / 2;
        camPitch = 0.2;
      } else if (fInfo.isBot) {
        const role = idx % 2 === 0 ? "attacker" : "defender";
        world.bots.push(new window.AIController.BotBrain(fighter, role));
      }
    });

    const teamName = cfg.TEAMS[payload.myTeam].name;
    ui.showHud(isTouchDevice, { arenaTitle: payload.title, teamName, isOnline: true });
    updateCrosshairUI();
    ui.showToast(`🏟️ ${payload.title} 배정 완료! 당신은 [${teamName}]입니다. 깃발을 점령하세요!`, 4200);
  }

  function endMatch(winnerTeam, reasonText, { isOnline = false, awardsOverride = null } = {}) {
    if (world.state === "ended") return;
    world.state = "ended";
    setAimMode(false, true);
    window.SoundFX.victory();

    const flagTarget = winnerTeam === "draw" ? { x: 0, z: 0 } : window.GameConfig.TEAMS[winnerTeam].flagPos;
    const gy = physics.getGroundY(flagTarget.x, flagTarget.z);
    for (let i = 0; i < 4; i++) {
      setTimeout(() => {
        particles.burst(
          new THREE.Vector3(flagTarget.x + (Math.random() - 0.5) * 10, gy + 7 + Math.random() * 4, flagTarget.z + (Math.random() - 0.5) * 10),
          24,
          [0xfde047, 0xc084fc, 0x38bdf8, 0xfb7185][i % 4],
          1.4,
          1.5
        );
      }, i * 320);
    }

    ui.showResult(winnerTeam, reasonText, world.fighters, { isOnline, awardsOverride });
  }

  const ui = new window.UIManager.UI({
    onStartSoloMatch: startSoloMatch,
    onReturnLobby: () => {
      world.state = "lobby";
      world.isOnlineMatch = false;
      setAimMode(false, true);
      clearMatchObjects();
      ui.showLobby();
    },
  });
  world.ui = ui;

  // Socket.IO 온라인 이벤트 연결
  const net = window.NetworkAdapter;
  net.on("connectionChange", ({ online }) => ui.setConnectionStatus(online));
  net.on("lobby:update", (snap) => ui.updateLobbySnapshot(snap));
  net.on("admin:dashboard", (dash) => ui.updateAdminDashboard(dash));
  net.on("match:start", (payload) => {
    if (!net.isAdminMode()) startOnlineMatch(payload);
  });
  net.on("match:returnLobby", () => {
    if (!net.isAdminMode()) {
      world.state = "lobby";
      world.isOnlineMatch = false;
      setAimMode(false, true);
      clearMatchObjects();
      ui.showLobby();
    }
  });
  net.on("player:state", (st) => {
    if (!world.isOnlineMatch) return;
    const f = world.fightersById.get(st.id);
    if (f && f.isRemote) f.applyRemoteState(st);
  });
  net.on("bot:states", (list) => {
    if (!world.isOnlineMatch || net.isArenaHost() || !Array.isArray(list)) return;
    list.forEach((bs) => {
      const f = world.fightersById.get(bs.id);
      if (f && f.isRemote) f.applyRemoteState(bs);
    });
  });
  net.on("arena:hostChanged", () => {
    if (!world.isOnlineMatch) return;
    const amHost = net.isArenaHost();
    world.fighters.forEach((f) => {
      if (f.isBot) f.isRemote = !amHost;
    });
  });
  net.on("game:throw", (p) => {
    if (!world.isOnlineMatch || world.state !== "playing") return;
    world.spawnSnowball({
      ownerId: p.ownerId,
      team: p.team,
      pos: new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z),
      vel: new THREE.Vector3(p.vel.x, p.vel.y, p.vel.z),
      isGiant: Boolean(p.isGiant),
      isLocalAuth: false,
    });
  });
  net.on("game:hitConfirmed", (data) => {
    if (!world.isOnlineMatch || world.state !== "playing") return;
    const attacker = world.fightersById.get(data.attackerId);
    const target = world.fightersById.get(data.targetId);
    if (target) {
      target.applyConfirmedHit(attacker, world, {
        respawnPos: data.respawnPos,
        ghostDuration: data.ghostDuration,
        teamHitsOverride: data.teamHits,
      });
    }
  });
  net.on("game:chestOpened", ({ chestId, openerId, itemId }) => {
    if (!world.isOnlineMatch) return;
    const c = world.chests.find((ch) => ch.id === chestId);
    if (c && !c.opened) {
      c.opened = true;
      c.obj.setOpened();
      particles.burst(new THREE.Vector3(c.x, c.y + 0.8, c.z), 16, c.golden ? 0xfacc15 : 0x38bdf8, 1.1, 1.1);
    }
    const opener = world.fightersById.get(openerId);
    if (opener && (opener.isHuman || (opener.isBot && net.isArenaHost()))) {
      opener.giveItem(itemId, world);
    }
  });
  net.on("game:useItem", (p) => {
    if (!world.isOnlineMatch || world.state !== "playing") return;
    const owner = world.fightersById.get(p.ownerId) || null;
    if (p.itemId === "banana") world.spawnBanana(owner, p.x, p.z, p.team);
    else if (p.itemId === "shield") world.spawnSnowShield(owner, p.x, p.z, p.yaw || 0, p.team);
    else if (p.itemId === "blizzard") world.spawnBlizzard(owner, p.x, p.z);
  });
  net.on("arena:sync", (sync) => {
    if (!world.isOnlineMatch || world.state !== "playing") return;
    world.timeRemaining = sync.timeRemaining;
    world.teamHits = { ...sync.teamHits };
    world.captureState.yellow.progress = sync.captureState.yellow.progress;
    world.captureState.purple.progress = sync.captureState.purple.progress;
    if (sync.feverTriggered && !world.isFeverTime) {
      world.isFeverTime = true;
      ui.showToast("🔥 피버 타임! 중앙 얼음 호수에 황금 보물상자 등장 & 점령/부활 가속!", 4000);
      world.chests.forEach((c) => {
        if (c.golden) {
          c.active = true;
          c.obj.group.visible = true;
          particles.burst(new THREE.Vector3(c.x, c.y + 1, c.z), 20, 0xfacc15, 1.3, 1.3);
        }
      });
    }
  });
  net.on("arena:ended", (res) => {
    if (!world.isOnlineMatch) return;
    endMatch(res.winnerTeam, res.reasonText, { isOnline: true, awardsOverride: res.awards });
  });
  net.on("player:left", ({ id }) => {
    const f = world.fightersById.get(id);
    if (f) {
      f.isGhost = true;
      f.rig.root.visible = false;
    }
  });

  net.init();

  // 3. 입력 이벤트 바인딩
  window.addEventListener("keydown", (e) => {
    keys[e.code] = true;
    if (world.state !== "playing" || !world.human) return;

    if ((e.code === "ShiftLeft" || e.code === "ShiftRight" || e.key === "Shift") && !e.repeat) {
      e.preventDefault();
      setAimMode(!aimMode, aimMode);
      return;
    }

    if (e.code === "Space") {
      e.preventDefault();
      world.human.jump();
    } else if (e.code === "KeyR") {
      world.human.startReload(world);
    } else if (e.code === "KeyE") {
      world.human.useItem(world);
    } else if (e.code === "KeyF" || e.code === "Enter" || e.code === "NumpadEnter") {
      e.preventDefault();
      throwHumanSnowball();
    }
  });

  window.addEventListener("keyup", (e) => {
    keys[e.code] = false;
  });

  function getNormalThrowDirection() {
    const pitchY = camPitch < 0 ? Math.min(0.48, -camPitch * 0.72 + 0.05) : 0.05;
    const horiz = Math.cos(Math.asin(Math.max(-0.9, Math.min(0.9, pitchY))));
    return new THREE.Vector3(
      Math.sin(camYaw) * horiz,
      pitchY,
      Math.cos(camYaw) * horiz
    ).normalize();
  }

  function updateNormalCrosshairProjection() {
    if (aimMode || world.state !== "playing" || !world.human) return;
    const h = world.human;
    const dir = getNormalThrowDirection();
    const aimPoint = new THREE.Vector3(
      h.x + dir.x * 16,
      h.y + 1.55 + dir.y * 16,
      h.z + dir.z * 16
    );
    aimPoint.project(camera);
    if (aimPoint.z > 1) return;
    const sx = (aimPoint.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-aimPoint.y * 0.5 + 0.5) * window.innerHeight;
    const clampedX = Math.max(window.innerWidth * 0.15, Math.min(window.innerWidth * 0.85, sx));
    const clampedY = Math.max(window.innerHeight * 0.15, Math.min(window.innerHeight * 0.56, sy));
    crosshairEl.style.left = `${clampedX}px`;
    crosshairEl.style.top = `${clampedY}px`;
  }

  function throwHumanSnowball() {
    if (!world.human || world.state !== "playing") return;

    let dir;
    if (!aimMode) {
      dir = getNormalThrowDirection();
    } else {
      const { cx, radius } = getAimCircleMetrics();
      const screenX = cx + aimOffsetPxX;
      const ndcX = (screenX / window.innerWidth) * 2 - 1;
      const normY = Math.max(-1, Math.min(1, -aimOffsetPxY / Math.max(1, radius)));

      raycaster.setFromCamera(new THREE.Vector2(ndcX, 0), camera);
      const targetPoint = new THREE.Vector3();
      raycaster.ray.at(34, targetPoint);

      const horizDir = new THREE.Vector3(
        targetPoint.x - world.human.x,
        0,
        targetPoint.z - world.human.z
      );
      if (horizDir.lengthSq() < 0.0001) {
        horizDir.set(Math.sin(camYaw), 0, Math.cos(camYaw));
      } else {
        horizDir.normalize();
      }

      const basePitchY = camPitch < 0 ? Math.min(0.42, -camPitch * 0.65 + 0.05) : 0.05;
      const pitchDelta = normY >= 0 ? normY * 0.56 : normY * 0.31;
      const pitchY = Math.max(-0.28, Math.min(0.62, basePitchY + pitchDelta));
      const horizScale = Math.sqrt(Math.max(0.05, 1 - pitchY * pitchY));

      dir = new THREE.Vector3(
        horizDir.x * horizScale,
        pitchY,
        horizDir.z * horizScale
      ).normalize();
    }

    world.human.yaw = Math.atan2(dir.x, dir.z);
    world.human.tryThrow(dir, world);
  }

  renderer.domElement.addEventListener("mousedown", (e) => {
    if (world.state !== "playing") return;

    if (e.button === 0 && (e.shiftKey || aimMode)) {
      e.preventDefault();
      if (!aimMode) setAimMode(true, false);
      const { cx, cy } = getAimCircleMetrics();
      aimOffsetPxX = e.clientX - cx;
      aimOffsetPxY = e.clientY - cy;
      updateCrosshairUI();
      if (!e.shiftKey) {
        throwHumanSnowball();
      }
      return;
    }

    if (!isTouchDevice && document.pointerLockElement !== renderer.domElement) {
      renderer.domElement.requestPointerLock();
      return;
    }
    if (e.button === 0) throwHumanSnowball();
    if (e.button === 2 && world.human) world.human.useItem(world);
  });
  renderer.domElement.addEventListener("contextmenu", (e) => e.preventDefault());

  window.addEventListener("mousemove", (e) => {
    if (world.state !== "playing") return;
    if (!aimMode && document.pointerLockElement === renderer.domElement) {
      camYaw -= e.movementX * 0.0028;
      camPitch = Math.max(-0.45, Math.min(0.72, camPitch + e.movementY * 0.0024));
    }
  });

  // 모바일 / 태블릿 터치 조이스틱 및 시점 드래그
  const padLeft = document.getElementById("touch-pad-left");
  const stick = document.getElementById("touch-stick");
  let padTouchId = null;
  let lookTouchId = null;
  let lastLookX = 0;
  let lastLookY = 0;

  padLeft.addEventListener("touchstart", (e) => {
    const t = e.changedTouches[0];
    padTouchId = t.identifier;
    updateTouchStick(t);
  }, { passive: false });
  padLeft.addEventListener("touchmove", (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === padTouchId) {
        e.preventDefault();
        updateTouchStick(t);
      }
    }
  }, { passive: false });
  padLeft.addEventListener("touchend", (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === padTouchId) {
        padTouchId = null;
        touchMove.x = 0;
        touchMove.y = 0;
        stick.style.transform = "translate(0px, 0px)";
      }
    }
  });

  function updateTouchStick(t) {
    const rect = padLeft.getBoundingClientRect();
    const dx = t.clientX - (rect.left + rect.width / 2);
    const dy = t.clientY - (rect.top + rect.height / 2);
    const maxR = 44;
    const dist = Math.min(maxR, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);
    touchMove.x = (Math.cos(ang) * dist) / maxR;
    touchMove.y = (Math.sin(ang) * dist) / maxR;
    stick.style.transform = `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist}px)`;
  }

  renderer.domElement.addEventListener("touchstart", (e) => {
    if (world.state !== "playing") return;
    for (const t of e.changedTouches) {
      if (t.clientX > window.innerWidth * 0.35 && lookTouchId === null) {
        lookTouchId = t.identifier;
        lastLookX = t.clientX;
        lastLookY = t.clientY;
      }
    }
  });
  renderer.domElement.addEventListener("touchmove", (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === lookTouchId) {
        const dx = t.clientX - lastLookX;
        const dy = t.clientY - lastLookY;
        lastLookX = t.clientX;
        lastLookY = t.clientY;
        camYaw -= dx * 0.006;
        camPitch = Math.max(-0.45, Math.min(0.72, camPitch + dy * 0.005));
      }
    }
  });
  renderer.domElement.addEventListener("touchend", (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === lookTouchId) lookTouchId = null;
    }
  });

  document.getElementById("touch-throw").addEventListener("touchstart", (e) => {
    e.preventDefault();
    throwHumanSnowball();
  });
  document.getElementById("touch-jump").addEventListener("touchstart", (e) => {
    e.preventDefault();
    if (world.human) world.human.jump();
  });
  document.getElementById("touch-item").addEventListener("touchstart", (e) => {
    e.preventDefault();
    if (world.human) world.human.useItem(world);
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    updateCrosshairUI();
  });

  function computeSafeCameraPos(headPos, desiredCam) {
    const dx = desiredCam.x - headPos.x;
    const dy = desiredCam.y - headPos.y;
    const dz = desiredCam.z - headPos.z;
    const totalDist = Math.hypot(dx, dy, dz);
    const steps = 28;
    for (let s = 2; s <= steps; s++) {
      const t = s / steps;
      const px = headPos.x + dx * t;
      const py = headPos.y + dy * t;
      const pz = headPos.z + dz * t;
      if (physics.isCameraBlockedAt(px, py, pz)) {
        const safeT = Math.max(0.22, (s - 1.6) / steps);
        const safeDist = totalDist * safeT;
        return {
          pos: new THREE.Vector3(
            headPos.x + dx * safeT,
            headPos.y + dy * safeT,
            headPos.z + dz * safeT
          ),
          blocked: true,
          occluded: safeDist < 3.4,
        };
      }
    }
    return { pos: desiredCam, blocked: false, occluded: false };
  }

  function updateKeyboardCameraAndAim(dt) {
    const lookSpeed = 2.05;
    const aimPxSpeed = 340;

    const up = keys["KeyI"] ? 1 : 0;
    const down = keys["KeyK"] ? 1 : 0;
    const left = keys["KeyJ"] ? 1 : 0;
    const right = keys["KeyL"] ? 1 : 0;

    if (up || down || left || right) {
      if (aimMode) {
        aimOffsetPxX += (right - left) * aimPxSpeed * dt;
        aimOffsetPxY += (down - up) * aimPxSpeed * dt;
        updateCrosshairUI();
      } else {
        camYaw += (left - right) * lookSpeed * dt;
        camPitch = Math.max(-0.45, Math.min(0.72, camPitch + (down - up) * (lookSpeed * 0.72) * dt));
      }
    }
  }

  function updateHumanInput(dt) {
    const h = world.human;
    if (!h) return;
    if (h.bananaStunTimer > 0) {
      physics.stepCharacter(h, 0, 0, dt);
      return;
    }

    let forward = 0;
    let right = 0;
    if (keys["KeyW"] || keys["ArrowUp"]) forward += 1;
    if (keys["KeyS"] || keys["ArrowDown"]) forward -= 1;
    if (keys["KeyD"] || keys["ArrowRight"]) right += 1;
    if (keys["KeyA"] || keys["ArrowLeft"]) right -= 1;

    forward -= touchMove.y;
    right += touchMove.x;

    const fwdX = Math.sin(camYaw);
    const fwdZ = Math.cos(camYaw);
    const rightX = -Math.cos(camYaw);
    const rightZ = Math.sin(camYaw);

    let moveX = fwdX * forward + rightX * right;
    let moveZ = fwdZ * forward + rightZ * right;
    const len = Math.hypot(moveX, moveZ);
    const spd = h.getMoveSpeed();

    if (len > 0.05) {
      moveX = (moveX / len) * spd;
      moveZ = (moveZ / len) * spd;
      h.yaw = Math.atan2(moveX, moveZ);
    } else {
      moveX = 0;
      moveZ = 0;
    }

    physics.stepCharacter(h, moveX, moveZ, dt);
  }

  function updateSnowballs(dt) {
    const cfg = window.GameConfig;
    for (let i = world.blastRings.length - 1; i >= 0; i--) {
      const br = world.blastRings[i];
      br.life -= dt;
      if (br.life <= 0) {
        matchGroup.remove(br.mesh);
        world.blastRings.splice(i, 1);
      } else {
        const p = 1 - br.life / br.maxLife;
        br.mesh.scale.setScalar(1 + p * 0.16);
        br.mesh.material.opacity = 0.88 * (1 - p);
      }
    }

    for (let i = world.snowballs.length - 1; i >= 0; i--) {
      const sb = world.snowballs[i];
      sb.life -= dt;
      sb.vel.y -= cfg.SNOWBALL_GRAVITY * dt;
      sb.pos.addScaledVector(sb.vel, dt);
      sb.mesh.position.copy(sb.pos);

      sb.trailSampleAccum += dt;
      if (sb.trailSampleAccum >= 0.018) {
        sb.trailSampleAccum = 0;
        sb.trailHistory.unshift(sb.pos.clone());
        if (sb.trailHistory.length > sb.trailMeshes.length + 1) {
          sb.trailHistory.pop();
        }
      }
      const lineArr = sb.trailLine.geometry.attributes.position.array;
      lineArr[0] = sb.pos.x;
      lineArr[1] = sb.pos.y;
      lineArr[2] = sb.pos.z;
      for (let tIdx = 0; tIdx < sb.trailMeshes.length; tIdx++) {
        const histPos = sb.trailHistory[Math.min(tIdx + 1, sb.trailHistory.length - 1)];
        const tm = sb.trailMeshes[tIdx];
        if (histPos && sb.trailHistory.length > tIdx + 1) {
          tm.position.copy(histPos);
          tm.visible = true;
        }
        const lp = histPos || sb.pos;
        lineArr[(tIdx + 1) * 3] = lp.x;
        lineArr[(tIdx + 1) * 3 + 1] = lp.y;
        lineArr[(tIdx + 1) * 3 + 2] = lp.z;
      }
      sb.trailLine.geometry.attributes.position.needsUpdate = true;

      if (sb.giantRing) {
        const pulse = (world.elapsed * 2.6) % 1;
        sb.giantRing.pulseRing.scale.setScalar(0.55 + pulse * 1.25);
        sb.giantRing.pulseRing.material.opacity = 0.55 * (1 - pulse);
        sb.giantRing.fillDisc.material.opacity = 0.14 + Math.sin(world.elapsed * 9) * 0.06;
      }

      let exploded = sb.life <= 0;

      if (!exploded) {
        for (const sh of world.shields) {
          if (sh.team === sb.team) continue;
          if (Math.hypot(sb.pos.x - sh.x, sb.pos.z - sh.z) < 1.9 && sb.pos.y >= sh.y && sb.pos.y <= sh.y + 2.4) {
            exploded = true;
            break;
          }
        }
      }

      if (!exploded) {
        const gTop = physics.getGroundY(sb.pos.x, sb.pos.z) + 0.5;
        if (sb.pos.y <= gTop || physics.isSolidAt(sb.pos.x, sb.pos.y, sb.pos.z)) {
          exploded = true;
        }
      }

      if (!exploded) {
        const hitR = sb.isGiant ? 1.8 : cfg.SNOWBALL_HIT_RADIUS;
        for (const f of world.fighters) {
          if (f.team === sb.team || f.isGhost || f.invulnTimer > 0) continue;
          const distXZ = Math.hypot(sb.pos.x - f.x, sb.pos.z - f.z);
          if (distXZ < hitR && sb.pos.y >= f.y - 0.3 && sb.pos.y <= f.y + 2.5) {
            exploded = true;
            if (!sb.isGiant && sb.isLocalAuth) {
              f.takeHit(sb.owner, world);
            }
            break;
          }
        }
      }

      if (exploded) {
        if (sb.isGiant) {
          if (sb.isLocalAuth) {
            for (const f of world.fighters) {
              if (f.team === sb.team || f.isGhost || f.invulnTimer > 0) continue;
              if (Math.hypot(sb.pos.x - f.x, sb.pos.z - f.z) <= cfg.GIANT_SNOWBALL_RADIUS) {
                f.takeHit(sb.owner, world);
              }
            }
          }
          world.spawnGiantBlastFlash(sb.pos, sb.teamColorInt);
          particles.burst(sb.pos, 26, 0xe0f2fe, 1.5, 1.8);
          window.SoundFX.snowSplat();
        } else {
          particles.burst(sb.pos, 10, 0xffffff, 0.85, 0.9);
          if (world.human && sb.pos.distanceTo(new THREE.Vector3(world.human.x, world.human.y, world.human.z)) < 18) {
            window.SoundFX.snowSplat();
          }
        }
        matchGroup.remove(sb.mesh);
        sb.trailMeshes.forEach((tm) => matchGroup.remove(tm));
        matchGroup.remove(sb.trailLine);
        if (sb.giantRing) matchGroup.remove(sb.giantRing.group);
        world.snowballs.splice(i, 1);
      }
    }
  }

  function updateChestsAndTraps(dt) {
    const itemKeys = Object.keys(window.GameConfig.ITEMS);

    for (const c of world.chests) {
      if (!c.active) continue;
      c.obj.update(world.elapsed, c.opened);
      if (c.opened) continue;

      if (world.isOnlineMatch) {
        // 온라인 모드: 내 캐릭터(및 호스트의 AI 봇)가 닿으면 서버에 개봉 요청
        const candidates = [world.human];
        if (net.isArenaHost()) {
          world.bots.forEach((b) => candidates.push(b.f));
        }
        for (const f of candidates) {
          if (!f || f.isGhost) continue;
          if (Math.hypot(f.x - c.x, f.z - c.z) < 1.85) {
            net.sendChestOpen(c.id, f.id, c.golden);
            break;
          }
        }
      } else {
        for (const f of world.fighters) {
          if (f.isGhost) continue;
          if (Math.hypot(f.x - c.x, f.z - c.z) < 1.85) {
            c.opened = true;
            c.obj.setOpened();
            const randItem = c.golden
              ? (Math.random() < 0.5 ? "giant" : "rapid6")
              : itemKeys[Math.floor(Math.random() * itemKeys.length)];
            f.giveItem(randItem, world);
            particles.burst(new THREE.Vector3(c.x, c.y + 0.8, c.z), 16, c.golden ? 0xfacc15 : 0x38bdf8, 1.1, 1.1);
            break;
          }
        }
      }
    }

    for (let i = world.bananas.length - 1; i >= 0; i--) {
      const b = world.bananas[i];
      b.life -= dt;
      if (b.life <= 0) {
        matchGroup.remove(b.mesh);
        world.bananas.splice(i, 1);
        continue;
      }
      for (const f of world.fighters) {
        if (f.team === b.team || f.isGhost || f.bananaStunTimer > 0) continue;
        if (Math.hypot(f.x - b.x, f.z - b.z) < 1.35) {
          f.bananaStunTimer = 2.5;
          if (b.owner) b.owner.stats.bananaHits += 1;
          if (f.isHuman || (b.owner && b.owner.isHuman)) window.SoundFX.bananaSlip();
          ui.addFeed(`🍌 ${f.nickname}님이 바나나를 밟고 빙글빙글!`);
          particles.burst(new THREE.Vector3(b.x, b.y + 0.5, b.z), 12, 0xfacc15, 0.9, 1.0);
          matchGroup.remove(b.mesh);
          world.bananas.splice(i, 1);
          break;
        }
      }
    }

    for (let i = world.shields.length - 1; i >= 0; i--) {
      const s = world.shields[i];
      s.life -= dt;
      if (s.life <= 0) {
        particles.burst(new THREE.Vector3(s.x, s.y + 1.0, s.z), 14, 0xe0f2fe, 0.8, 1.2);
        matchGroup.remove(s.mesh);
        world.shields.splice(i, 1);
      }
    }

    for (let i = world.blizzards.length - 1; i >= 0; i--) {
      const bl = world.blizzards[i];
      bl.life -= dt;
      bl.mesh.rotation.y += dt * 1.6;
      if (bl.life <= 0) {
        matchGroup.remove(bl.mesh);
        world.blizzards.splice(i, 1);
      }
    }
  }

  function updateFlagCaptureSolo(dt) {
    const cfg = window.GameConfig;
    const reqTime = world.getCaptureRequiredTime();
    if (world.captureSoundCooldown > 0) world.captureSoundCooldown -= dt;

    ["purple", "yellow"].forEach((flagTeam) => {
      const enemyTeam = flagTeam === "yellow" ? "purple" : "yellow";
      const fp = cfg.TEAMS[flagTeam].flagPos;

      const enemyInZone = world.fighters.some(
        (f) => f.team === enemyTeam && !f.isGhost && Math.hypot(f.x - fp.x, f.z - fp.z) <= cfg.FLAG_CAPTURE_RADIUS
      );

      if (enemyInZone) {
        world.captureState[flagTeam].progress += dt;
        if (world.captureSoundCooldown <= 0) {
          window.SoundFX.captureTick();
          world.captureSoundCooldown = 0.65;
        }
        if (world.captureState[flagTeam].progress >= reqTime) {
          endMatch(
            enemyTeam,
            `🚩 ${cfg.TEAMS[enemyTeam].name}이 ${cfg.TEAMS[flagTeam].name} 깃발을 끝까지 점령했습니다!`
          );
        }
      } else {
        world.captureState[flagTeam].progress = Math.max(0, world.captureState[flagTeam].progress - dt * 2.5);
      }
    });
  }

  const clock = new THREE.Clock();
  let netSyncAccum = 0;
  let botSyncAccum = 0;

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    world.elapsed += dt;

    ambientSnow.update(dt);
    particles.update(dt);
    flags.purple.update(world.elapsed);
    flags.yellow.update(world.elapsed);

    if (world.state === "lobby") {
      const a = world.elapsed * 0.16;
      camera.position.set(Math.cos(a) * 58, 34, Math.sin(a) * 58);
      camera.lookAt(0, 5, 0);
    } else if (world.state === "playing") {
      if (!world.isOnlineMatch) {
        world.timeRemaining -= dt;
        if (!world.isFeverTime && world.timeRemaining <= window.GameConfig.FEVER_TIME_REMAINING) {
          world.isFeverTime = true;
          ui.showToast("🔥 피버 타임! 중앙 얼음 호수에 황금 보물상자 등장 & 점령/부활 가속!", 4000);
          if (!world.goldenSpawned) {
            world.goldenSpawned = true;
            world.chests.forEach((c) => {
              if (c.golden) {
                c.active = true;
                c.obj.group.visible = true;
                particles.burst(new THREE.Vector3(c.x, c.y + 1, c.z), 20, 0xfacc15, 1.3, 1.3);
              }
            });
          }
        }
        if (world.timeRemaining <= 0) {
          const yScore = world.teamHits.yellow;
          const pScore = world.teamHits.purple;
          if (yScore > pScore) endMatch("yellow", `시간 종료! 누적 명중 수 ${yScore} : ${pScore}로 노랑 팀 승리!`);
          else if (pScore > yScore) endMatch("purple", `시간 종료! 누적 명중 수 ${pScore} : ${yScore}로 보라 팀 승리!`);
          else endMatch("draw", `시간 종료! 양 팀 모두 ${yScore}회 명중으로 치열한 무승부!`);
        }
      }

      if (world.state === "playing") {
        updateKeyboardCameraAndAim(dt);
        updateHumanInput(dt);

        if (!world.isOnlineMatch || net.isArenaHost()) {
          for (const b of world.bots) b.update(dt, world);
        }

        const viewerTeam = world.human ? world.human.team : "yellow";
        for (const f of world.fighters) f.update(dt, world, viewerTeam);

        updateSnowballs(dt);
        updateChestsAndTraps(dt);
        if (!world.isOnlineMatch) updateFlagCaptureSolo(dt);
        ui.updateHud(world);

        // 온라인 모드: 내 위치 15Hz 전송 + 호스트는 AI 봇 위치 12Hz 전송
        if (world.isOnlineMatch && world.human) {
          netSyncAccum += dt;
          if (netSyncAccum >= 0.066) {
            netSyncAccum = 0;
            const h = world.human;
            net.sendPlayerState({
              x: h.x,
              y: h.y,
              z: h.z,
              yaw: h.yaw,
              vx: h.vx,
              vz: h.vz,
              isReloading: h.isReloading,
              isGhost: h.isGhost,
              isInBush: h.isInBush,
              bananaStun: h.bananaStunTimer > 0,
              speedBoost: h.speedBoostTimer > 0,
            });
          }
          if (net.isArenaHost() && world.bots.length > 0) {
            botSyncAccum += dt;
            if (botSyncAccum >= 0.085) {
              botSyncAccum = 0;
              net.sendBotStates(
                world.bots.map((b) => ({
                  id: b.f.id,
                  x: b.f.x,
                  y: b.f.y,
                  z: b.f.z,
                  yaw: b.f.yaw,
                  vx: b.f.vx,
                  vz: b.f.vz,
                  isReloading: b.f.isReloading,
                  isGhost: b.f.isGhost,
                  isInBush: b.f.isInBush,
                  bananaStun: b.f.bananaStunTimer > 0,
                  speedBoost: b.f.speedBoostTimer > 0,
                }))
              );
            }
          }
        }
      }

      if (world.human) {
        const h = world.human;
        const camDist = 7.4;
        const headPos = new THREE.Vector3(h.x, h.y + 1.85, h.z);
        const desiredCam = new THREE.Vector3(
          h.x - Math.sin(camYaw) * Math.cos(camPitch) * camDist,
          h.y + 2.7 + Math.sin(camPitch) * camDist,
          h.z - Math.cos(camYaw) * Math.cos(camPitch) * camDist
        );
        const safeResult = computeSafeCameraPos(headPos, desiredCam);
        // 장애물에 막히면 즉시 앞으로 당기고, 트이면 부드럽게 복귀
        camera.position.lerp(safeResult.pos, safeResult.blocked ? 0.65 : 0.2);
        h.rig.setOccluded(safeResult.occluded);
        camera.lookAt(
          h.x + Math.sin(camYaw) * 8,
          h.y + 1.7 - Math.sin(camPitch) * 4,
          h.z + Math.cos(camYaw) * 8
        );
        updateNormalCrosshairProjection();
      }
    }

    renderer.render(scene, camera);
  }

  animate();
})();
