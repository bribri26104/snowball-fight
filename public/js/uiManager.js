// 학생 온라인 대기실(준비완료), 관리자(선생님) 대기실/3경기 실시간 중계, 싱글 연습, 인게임 HUD 관리 모듈
window.UIManager = (() => {
  const el = (id) => document.getElementById(id);

  function calcSplitPreview(count) {
    if (count <= 0) return "학생들이 접속하면 5 vs 5 기준 경기장 편성 계획이 자동으로 표시됩니다.";
    const arenas = Math.min(3, Math.max(1, Math.ceil(count / 10)));
    const sizes = Array.from({ length: arenas }, () => 0);
    for (let i = 0; i < count; i++) sizes[i % arenas]++;
    const parts = sizes.map((sz, idx) => {
      const hasAi = sz % 2 === 1;
      const perTeam = Math.ceil(sz / 2);
      return `${idx + 1}경기장(${perTeam}v${perTeam}${hasAi ? ", AI +1" : ""})`;
    });
    return `예상 편성 (${count}명 → 동시 ${arenas}경기): ` + parts.join(" · ");
  }

  class UI {
    constructor(callbacks) {
      this.callbacks = callbacks;
      this.selectedTeam = "yellow";
      this.selectedCharId = null;
      this.teamSize = 5;
      this.isReady = false;
      this.viewMode = "student"; // "student" | "admin" | "solo"
      this.adminVerified = false;
      this.adminPassword = "";
      this.online = false;
      this.toastTimer = null;
      this.hitBannerTimer = null;
      this.crosshairFlashTimer = null;
      this.minimapCtx = el("minimap-canvas").getContext("2d");

      this._bindEvents();
      this.renderCharacterList();

      // URL에 ?admin=1 이 있으면 자동으로 비밀번호 입력 창 표시
      if (new URLSearchParams(window.location.search).get("admin") === "1") {
        this.openAdminPinModal();
      }
    }

    _bindEvents() {
      // 모드 탭 전환 (학생 / 관리자 / 싱글 연습)
      el("btn-mode-student").addEventListener("click", () => this.switchViewMode("student"));
      el("btn-mode-admin").addEventListener("click", () => {
        if (this.adminVerified) {
          this.switchViewMode("admin");
        } else {
          this.openAdminPinModal();
        }
      });

      // 관리자 비밀번호 모달 이벤트
      const pinModal = el("admin-pin-modal");
      const pinInput = el("input-admin-pin");
      const submitAdminPin = () => {
        const pw = (pinInput.value || "").trim();
        window.NetworkAdapter.registerAdmin(pw, (res) => {
          if (res && res.ok) {
            this.adminVerified = true;
            this.adminPassword = pw;
            pinModal.classList.remove("open");
            el("admin-pin-error").textContent = "";
            pinInput.value = "";
            this.switchViewMode("admin");
          } else {
            el("admin-pin-error").textContent = (res && res.error) || "비밀번호가 올바르지 않습니다.";
            pinInput.select();
          }
        });
      };
      el("btn-admin-pin-confirm").addEventListener("click", submitAdminPin);
      el("btn-admin-pin-cancel").addEventListener("click", () => {
        pinModal.classList.remove("open");
        el("admin-pin-error").textContent = "";
        pinInput.value = "";
      });
      pinInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          submitAdminPin();
        } else if (e.key === "Escape") {
          pinModal.classList.remove("open");
        }
      });
      el("btn-mode-solo").addEventListener("click", () => this.switchViewMode("solo"));

      // 학생 닉네임 변경 -> 온라인 프로필 동기화
      el("input-nickname").addEventListener("input", () => {
        if (this.online && this.viewMode === "student") {
          const nickname = (el("input-nickname").value || "").trim() || "눈싸움대장";
          window.NetworkAdapter.updateProfile({ nickname, charId: this.selectedCharId });
        }
      });

      // 학생 준비완료 토글
      el("btn-ready-toggle").addEventListener("click", () => {
        if (!this.online) {
          this.showToast("🔌 서버에 연결되지 않아 온라인 준비완료를 할 수 없습니다. 싱글 연습 모드를 이용하세요.");
          return;
        }
        const nickname = (el("input-nickname").value || "").trim() || "눈싸움대장";
        this.isReady = !this.isReady;
        this._updateReadyButtonUI();
        window.NetworkAdapter.updateProfile({ nickname, charId: this.selectedCharId, ready: this.isReady });
      });

      // 관리자: 경기 시작 / 강제 시작 / 전체 대기실 복귀
      el("btn-admin-start").addEventListener("click", () => {
        window.NetworkAdapter.startAllMatches(false, (res) => {
          if (res && !res.ok) this.showToast("⚠️ " + res.error, 3200);
        });
      });
      el("btn-admin-force-start").addEventListener("click", () => {
        window.NetworkAdapter.startAllMatches(true, (res) => {
          if (res && !res.ok) this.showToast("⚠️ " + res.error, 3200);
        });
      });
      el("btn-admin-return-lobby").addEventListener("click", () => {
        window.NetworkAdapter.returnAllToLobby();
      });

      // 싱글 모드 팀/인원/시작
      document.querySelectorAll(".team-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.querySelectorAll(".team-btn").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          this.selectedTeam = btn.dataset.team;
        });
      });
      document.querySelectorAll(".size-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          document.querySelectorAll(".size-btn").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          this.teamSize = parseInt(btn.dataset.size, 10);
        });
      });
      el("btn-start-solo").addEventListener("click", () => {
        const nickname = (el("input-solo-nickname").value || "").trim() || "눈싸움대장";
        this.callbacks.onStartSoloMatch({
          nickname,
          team: this.selectedTeam,
          charId: this.selectedCharId,
          teamSize: this.teamSize,
        });
      });

      // 복셀 스튜디오 JSON 캐릭터 추가 업로드
      el("input-char-json").addEventListener("change", (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(reader.result);
            const added = window.CharacterRegistry.registerFromJson(file.name, parsed);
            this.selectedCharId = added.id;
            this.renderCharacterList();
            this.showToast(`🧸 '${added.name}' 캐릭터가 추가되었습니다!`);
          } catch (err) {
            this.showToast("⚠️ 캐릭터 JSON 파일을 읽지 못했습니다: " + err.message, 3500);
          }
        };
        reader.readAsText(file, "utf-8");
        e.target.value = "";
      });

      // 조작키 안내 팝업
      const modal = el("controls-modal");
      el("btn-controls").addEventListener("click", () => modal.classList.add("open"));
      el("btn-close-controls").addEventListener("click", () => modal.classList.remove("open"));
      modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.classList.remove("open");
      });
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") modal.classList.remove("open");
      });

      // 음소거 토글
      el("btn-mute").addEventListener("click", () => {
        const muted = window.SoundFX.toggleMute();
        el("btn-mute").textContent = muted ? "🔇 소리 꺼짐" : "🔊 소리 켜짐";
      });

      // 대기실 돌아가기 / 싱글 다시 하기
      el("btn-back-lobby").addEventListener("click", () => this.callbacks.onReturnLobby());
      el("btn-result-lobby").addEventListener("click", () => this.callbacks.onReturnLobby());
      el("btn-play-again").addEventListener("click", () => {
        const nickname = (el("input-solo-nickname").value || "").trim() || "눈싸움대장";
        this.callbacks.onStartSoloMatch({
          nickname,
          team: this.selectedTeam,
          charId: this.selectedCharId,
          teamSize: this.teamSize,
        });
      });
    }

    openAdminPinModal() {
      const pinModal = el("admin-pin-modal");
      const pinInput = el("input-admin-pin");
      el("admin-pin-error").textContent = "";
      pinInput.value = "";
      pinModal.classList.add("open");
      setTimeout(() => pinInput.focus(), 50);
    }

    setConnectionStatus(online) {
      this.online = online;
      const pill = el("connection-pill");
      if (online) {
        pill.className = "conn-pill online";
        pill.textContent = "🟢 온라인 서버 연결됨";
        if (this.viewMode === "admin" && this.adminVerified) {
          window.NetworkAdapter.registerAdmin(this.adminPassword);
        } else if (this.viewMode === "student") {
          const nickname = (el("input-nickname").value || "").trim() || "눈싸움대장";
          window.NetworkAdapter.joinLobby({ nickname, charId: this.selectedCharId });
        }
      } else {
        pill.className = "conn-pill offline";
        pill.textContent = "⚪ 오프라인 (싱글 연습 가능)";
        if (this.viewMode === "student") {
          this.switchViewMode("solo");
        }
      }
    }

    switchViewMode(mode) {
      this.viewMode = mode;
      el("btn-mode-student").classList.toggle("active", mode === "student");
      el("btn-mode-admin").classList.toggle("active", mode === "admin");
      el("btn-mode-solo").classList.toggle("active", mode === "solo");

      el("student-lobby-view").style.display = mode === "student" ? "block" : "none";
      el("admin-lobby-view").style.display = mode === "admin" ? "block" : "none";
      el("solo-lobby-view").style.display = mode === "solo" ? "block" : "none";
      el("online-footer-note").style.display = mode === "solo" ? "none" : "flex";

      if (mode === "student") {
        el("lobby-subtitle").innerHTML = "닉네임과 캐릭터를 고른 뒤 <b>준비완료</b>를 누르세요! (최대 30명 · 5v5 동시 3경기)";
        if (this.online) {
          const nickname = (el("input-nickname").value || "").trim() || "눈싸움대장";
          window.NetworkAdapter.joinLobby({ nickname, charId: this.selectedCharId });
        }
      } else if (mode === "admin") {
        el("lobby-subtitle").innerHTML = "👨‍🏫 모든 학생이 <b>준비완료</b>가 되면 시작 버튼을 눌러 5v5 동시 경기를 시작하세요!";
        if (this.online && this.adminVerified) window.NetworkAdapter.registerAdmin(this.adminPassword);
      } else {
        el("lobby-subtitle").innerHTML = "🤖 서버 없이 혼자서 AI 친구들과 자유롭게 연습하는 싱글 모드입니다.";
      }
    }

    _updateReadyButtonUI() {
      const btn = el("btn-ready-toggle");
      const hint = el("student-wait-hint");
      if (this.isReady) {
        btn.classList.add("ready-on");
        btn.textContent = "✅ 준비완료! (다시 누르면 취소)";
        hint.textContent = "🎉 준비가 끝났어요! 선생님이 경기를 시작하면 자동으로 경기장에 입장합니다.";
      } else {
        btn.classList.remove("ready-on");
        btn.textContent = "✋ 준비완료 누르기";
        hint.textContent = "준비완료를 누르면 선생님이 경기를 시작할 때 자동으로 팀이 편성됩니다.";
      }
    }

    updateLobbySnapshot(snap) {
      if (!snap) return;
      const charsById = new Map(window.CharacterRegistry.getAll().map((c) => [c.id, c]));

      // 학생 측 미니 명단
      const counter = el("student-ready-counter");
      if (counter) counter.textContent = `${snap.readyCount} / ${snap.totalCount}명 준비`;

      const mini = el("student-roster");
      if (mini) {
        mini.innerHTML = "";
        if (snap.players.length === 0) {
          mini.innerHTML = `<div style="color:#94a3b8;font-size:0.82rem;padding:8px;">아직 접속한 학생이 없습니다.</div>`;
        } else {
          snap.players.forEach((p) => {
            const c = charsById.get(p.charId);
            const chip = document.createElement("div");
            chip.className = "roster-chip" + (p.ready ? " ready" : "");
            chip.innerHTML = `<span>${c ? c.icon : "⛄"} ${p.nickname}</span><span>${p.ready ? "✅" : "⏳"}</span>`;
            mini.appendChild(chip);
          });
        }
      }

      // 관리자 대기실 명단 & 시작 버튼 상태
      const adminBadge = el("admin-ready-badge");
      if (adminBadge) {
        adminBadge.textContent = `준비완료 ${snap.readyCount} / ${snap.totalCount}명 (최대 ${snap.maxPlayers}명)`;
        adminBadge.classList.toggle("all-ready", snap.allReady);
      }

      const preview = el("admin-split-preview");
      if (preview) preview.textContent = calcSplitPreview(snap.totalCount);

      const grid = el("admin-roster-grid");
      if (grid) {
        grid.innerHTML = "";
        if (snap.players.length === 0) {
          grid.innerHTML = `<div class="admin-empty">아직 대기실에 들어온 학생이 없습니다.<br/>학생 태블릿으로 현재 주소에 접속해 닉네임과 캐릭터를 고르도록 안내해 주세요.</div>`;
        } else {
          snap.players.forEach((p) => {
            const c = charsById.get(p.charId);
            const card = document.createElement("div");
            card.className = "admin-student-card" + (p.ready ? " ready" : "");
            card.innerHTML = `
              <div class="asc-icon">${c ? c.icon : "⛄"}</div>
              <div class="asc-info">
                <div class="asc-name">${p.nickname}</div>
                <div class="asc-char">${c ? c.name : "복셀 꼬마"}</div>
              </div>
              <div class="asc-status ${p.ready ? "ok" : "wait"}">${p.ready ? "✅ 준비완료" : "⏳ 대기 중"}</div>
            `;
            grid.appendChild(card);
          });
        }
      }

      const startBtn = el("btn-admin-start");
      const forceBtn = el("btn-admin-force-start");
      if (startBtn) {
        startBtn.disabled = !snap.allReady;
        startBtn.textContent = snap.allReady
          ? `🚀 전원 준비완료 (${snap.totalCount}명)! 경기 시작하기`
          : `⏳ 준비 대기 중 (${snap.readyCount} / ${snap.totalCount}명)`;
      }
      if (forceBtn) {
        forceBtn.style.display = snap.totalCount > 0 && !snap.allReady ? "inline-block" : "none";
      }
    }

    updateAdminDashboard(dash) {
      if (!dash || !window.NetworkAdapter.isAdminMode()) return;
      const overlay = el("admin-dashboard-overlay");

      if (dash.phase === "lobby") {
        overlay.style.display = "none";
        el("lobby-overlay").style.display = "flex";
        return;
      }

      el("lobby-overlay").style.display = "none";
      overlay.style.display = "flex";
      el("admin-dash-title").textContent = `📺 실시간 경기 중계 대시보드 (라운드 ${dash.roundNumber})`;

      const grid = el("admin-arenas-grid");
      grid.innerHTML = "";
      dash.arenas.forEach((a) => {
        const mm = String(Math.floor(a.timeRemaining / 60)).padStart(2, "0");
        const ss = String(a.timeRemaining % 60).padStart(2, "0");
        const yPct = Math.min(100, (a.captureState.purple / a.captureState.req) * 100);
        const pPct = Math.min(100, (a.captureState.yellow / a.captureState.req) * 100);

        const card = document.createElement("div");
        card.className = "arena-dash-card" + (a.status === "ended" ? " ended" : "");
        card.innerHTML = `
          <div class="adc-head">
            <span class="adc-title">🏟️ ${a.title}</span>
            <span class="adc-timer ${a.isFeverTime ? "fever" : ""}">${a.status === "ended" ? "🏁 종료" : `${mm}:${ss}`}</span>
          </div>
          <div class="adc-score-row">
            <div class="adc-team purple">🟣 보라 ${a.teamHits.purple}</div>
            <div class="adc-vs">VS</div>
            <div class="adc-team yellow">${a.teamHits.yellow} 노랑 🟡</div>
          </div>
          ${a.status === "ended"
            ? `<div class="adc-winner">🏆 ${a.winReason}</div>`
            : `<div class="adc-cap-bars">
                 <div class="adc-cap-label">노랑 팀 점령도 ${a.captureState.purple}s / ${a.captureState.req}s</div>
                 <div class="adc-track"><div class="adc-fill yellow" style="width:${yPct}%"></div></div>
                 <div class="adc-cap-label">보라 팀 점령도 ${a.captureState.yellow}s / ${a.captureState.req}s</div>
                 <div class="adc-track"><div class="adc-fill purple" style="width:${pPct}%"></div></div>
               </div>`
          }
          <div class="adc-rosters">
            <div><b style="color:#c084fc">보라:</b> ${a.purplePlayers.map((p) => `${p.nickname}(${p.hits})`).join(", ")}</div>
            <div><b style="color:#fde047">노랑:</b> ${a.yellowPlayers.map((p) => `${p.nickname}(${p.hits})`).join(", ")}</div>
          </div>
          <div class="adc-feed">${a.recentFeed.map((f) => `<div>${f}</div>`).join("")}</div>
        `;
        grid.appendChild(card);
      });

      const classAwardsBox = el("admin-class-awards");
      const classAwardsGrid = el("admin-class-awards-grid");
      if (dash.classAwards && dash.classAwards.length > 0) {
        classAwardsBox.style.display = "block";
        classAwardsGrid.innerHTML = "";
        dash.classAwards.forEach((a) => {
          const c = document.createElement("div");
          c.className = "award-card";
          c.innerHTML = `
            <div class="award-badge">${a.badge}</div>
            <div class="award-title">${a.title}</div>
            <div class="award-winner">${a.winner}</div>
            <div class="award-stat">${a.stat}</div>
          `;
          classAwardsGrid.appendChild(c);
        });
      } else {
        classAwardsBox.style.display = "none";
      }
    }

    renderCharacterList() {
      const chars = window.CharacterRegistry.getAll();
      const badge = el("char-count-badge");
      if (badge) badge.textContent = `(${chars.length}종)`;

      if (!this.selectedCharId && chars.length > 0) {
        this.selectedCharId = chars[0].id;
      }

      ["char-list", "solo-char-list"].forEach((listId) => {
        const listEl = el(listId);
        if (!listEl) return;
        listEl.innerHTML = "";
        chars.forEach((c) => {
          const card = document.createElement("div");
          card.className = "char-card" + (c.id === this.selectedCharId ? " active" : "");
          card.innerHTML = `
            <div class="char-icon">${c.icon || "⛄"}</div>
            <div class="char-name">${c.name}</div>
            <div class="char-desc">${c.desc || ""}</div>
          `;
          card.addEventListener("click", () => {
            this.selectedCharId = c.id;
            this.renderCharacterList();
            if (this.online && this.viewMode === "student") {
              const nickname = (el("input-nickname").value || "").trim() || "눈싸움대장";
              window.NetworkAdapter.updateProfile({ nickname, charId: this.selectedCharId });
            }
          });
          listEl.appendChild(card);
        });
      });
    }

    showLobby() {
      this.isReady = false;
      this._updateReadyButtonUI();
      el("lobby-overlay").style.display = "flex";
      el("admin-dashboard-overlay").style.display = "none";
      el("hud-overlay").style.display = "none";
      el("touch-controls").style.display = "none";
      el("result-overlay").classList.remove("open");
      el("btn-back-lobby").style.display = "none";
      if (document.pointerLockElement) document.exitPointerLock();
    }

    showHud(isTouchDevice, { arenaTitle = null, teamName = null, isOnline = false } = {}) {
      el("lobby-overlay").style.display = "none";
      el("admin-dashboard-overlay").style.display = "none";
      el("result-overlay").classList.remove("open");
      el("hud-overlay").style.display = "block";
      el("btn-back-lobby").style.display = isOnline ? "none" : "inline-block";
      el("event-feed").innerHTML = "";

      const arenaBadge = el("arena-badge");
      if (arenaTitle && teamName) {
        arenaBadge.style.display = "inline-block";
        arenaBadge.textContent = `🏟️ ${arenaTitle} · ${teamName}`;
      } else {
        arenaBadge.style.display = "none";
      }

      const hitBanner = el("hit-success-banner");
      if (hitBanner) hitBanner.classList.remove("show");
      el("touch-controls").style.display = isTouchDevice ? "block" : "none";
    }

    showToast(msg, durationMs = 2600) {
      const banner = el("toast-banner");
      banner.textContent = msg;
      banner.classList.add("show");
      if (this.toastTimer) clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => banner.classList.remove("show"), durationMs);
    }

    showHitSuccess(targetNickname, team, newTeamScore, streak = 1) {
      const banner = el("hit-success-banner");
      const sub = el("hit-success-sub");
      if (!banner || !sub) return;

      const streakText = streak >= 2 ? ` · 🔥 ${streak}연속 명중!` : "";
      sub.textContent = `❄️ ${targetNickname} 명중! (+1점 · 팀 ${newTeamScore}점)${streakText}`;

      banner.classList.remove("show", "team-yellow", "team-purple");
      void banner.offsetWidth;
      banner.classList.add("show", team === "yellow" ? "team-yellow" : "team-purple");

      if (this.hitBannerTimer) clearTimeout(this.hitBannerTimer);
      this.hitBannerTimer = setTimeout(() => {
        banner.classList.remove("show");
      }, 1750);

      const ch = el("crosshair");
      if (ch) {
        ch.classList.remove("hit-flash");
        void ch.offsetWidth;
        ch.classList.add("hit-flash");
        if (this.crosshairFlashTimer) clearTimeout(this.crosshairFlashTimer);
        this.crosshairFlashTimer = setTimeout(() => ch.classList.remove("hit-flash"), 360);
      }
    }

    triggerScoreEffect(team, newScore, isPlayerHit = false) {
      const scoreEl = el(team === "yellow" ? "score-yellow" : "score-purple");
      const pillEl = el(team === "yellow" ? "pill-yellow" : "pill-purple");
      if (!scoreEl || !pillEl) return;

      scoreEl.textContent = newScore;
      scoreEl.classList.remove("score-pop", "score-pop-mega");
      void scoreEl.offsetWidth;
      scoreEl.classList.add(isPlayerHit ? "score-pop-mega" : "score-pop");

      const flashCls = team === "yellow" ? "score-flash-yellow" : "score-flash-purple";
      pillEl.classList.remove(flashCls);
      void pillEl.offsetWidth;
      pillEl.classList.add(flashCls);

      const plus = document.createElement("span");
      plus.className = "score-float-plus " + (team === "yellow" ? "yellow" : "purple") + (isPlayerHit ? " mega" : "");
      plus.textContent = isPlayerHit ? "⭐ +1" : "+1";
      pillEl.appendChild(plus);
      setTimeout(() => {
        if (plus.parentNode) plus.parentNode.removeChild(plus);
      }, 950);

      const count = isPlayerHit ? 16 : 8;
      const palette =
        team === "yellow"
          ? ["#fde047", "#f59e0b", "#ffffff", "#38bdf8", "#fb7185"]
          : ["#e9d5ff", "#c084fc", "#ffffff", "#38bdf8", "#fde047"];

      for (let i = 0; i < count; i++) {
        const sp = document.createElement("span");
        sp.className = "score-sparkle";
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
        const dist = (isPlayerHit ? 46 : 28) + Math.random() * (isPlayerHit ? 34 : 18);
        sp.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
        sp.style.setProperty("--dy", `${Math.sin(angle) * dist}px`);
        sp.style.background = palette[i % palette.length];
        sp.style.width = isPlayerHit ? "8px" : "6px";
        sp.style.height = isPlayerHit ? "8px" : "6px";
        pillEl.appendChild(sp);
        setTimeout(() => {
          if (sp.parentNode) sp.parentNode.removeChild(sp);
        }, 720);
      }
    }

    addFeed(text) {
      const feed = el("event-feed");
      const div = document.createElement("div");
      div.className = "feed-item";
      div.textContent = text;
      feed.prepend(div);
      while (feed.children.length > 5) {
        feed.removeChild(feed.lastChild);
      }
      setTimeout(() => {
        if (div.parentNode) div.parentNode.removeChild(div);
      }, 6500);
    }

    updateHud(world) {
      const human = world.human;
      if (!human) return;

      const rem = Math.max(0, Math.ceil(world.timeRemaining));
      const mm = String(Math.floor(rem / 60)).padStart(2, "0");
      const ss = String(rem % 60).padStart(2, "0");
      const timerEl = el("hud-timer");
      timerEl.textContent = `${mm}:${ss}`;
      timerEl.classList.toggle("fever", world.isFeverTime);

      el("score-purple").textContent = world.teamHits.purple;
      el("score-yellow").textContent = world.teamHits.yellow;

      const ballsEl = el("ammo-balls");
      if (human.isReloading) {
        ballsEl.textContent = "⛄ 눈 뭉치는 중...";
        ballsEl.style.fontSize = "0.9rem";
        el("reload-bar").style.display = "block";
        const pct = Math.max(0, Math.min(100, (1 - human.reloadTimer / window.GameConfig.RELOAD_DURATION) * 100));
        el("reload-fill").style.width = pct + "%";
      } else {
        el("reload-bar").style.display = "none";
        ballsEl.style.fontSize = "1.35rem";
        if (human.hasGiantNext) {
          ballsEl.textContent = "☃️" + "⚪".repeat(Math.max(0, human.ammo - 1));
        } else if (human.ammo > 0) {
          ballsEl.textContent = "⚪".repeat(human.ammo);
        } else {
          ballsEl.textContent = "비어 있음 (R)";
          ballsEl.style.fontSize = "0.88rem";
        }
      }

      const itemEl = el("item-slot-body");
      if (human.heldItem) {
        const info = window.GameConfig.ITEMS[human.heldItem];
        itemEl.textContent = `${info.icon} ${info.name}`;
        itemEl.style.color = info.color;
      } else {
        itemEl.textContent = "비어 있음";
        itemEl.style.color = "#64748b";
      }

      const ghostEl = el("ghost-banner");
      if (human.isGhost) {
        ghostEl.style.display = "block";
        el("ghost-countdown").textContent = `자기 팀 깃발 근처에서 ${Math.ceil(human.ghostTimer)}초 뒤 부활합니다!`;
      } else {
        ghostEl.style.display = "none";
      }

      el("stealth-badge").style.display = human.isInBush ? "block" : "none";

      const capBanner = el("capture-banner");
      const capY = world.captureState.yellow;
      const capP = world.captureState.purple;
      const activeCap = capP.progress >= capY.progress && capP.progress > 0
        ? { attacker: "yellow", target: "purple", progress: capP.progress, req: world.getCaptureRequiredTime() }
        : capY.progress > 0
          ? { attacker: "purple", target: "yellow", progress: capY.progress, req: world.getCaptureRequiredTime() }
          : null;

      if (activeCap) {
        capBanner.style.display = "block";
        const atkName = window.GameConfig.TEAMS[activeCap.attacker].name;
        const tgtName = window.GameConfig.TEAMS[activeCap.target].name;
        const leftSec = Math.max(0, activeCap.req - activeCap.progress).toFixed(1);
        el("capture-banner-text").textContent = `🚩 ${atkName}이 ${tgtName} 깃발 점령 중! (${leftSec}초)`;
        capBanner.style.borderColor = window.GameConfig.TEAMS[activeCap.attacker].colorHex;
        el("capture-progress-fill").style.width = Math.min(100, (activeCap.progress / activeCap.req) * 100) + "%";
      } else {
        capBanner.style.display = "none";
      }

      this.drawMinimap(world);
    }

    drawMinimap(world) {
      const ctx = this.minimapCtx;
      const w = 144;
      const h = 144;
      const toMapX = (x) => ((x + 56) / 112) * w;
      const toMapY = (z) => ((z + 56) / 112) * h;

      ctx.fillStyle = "#1e293b";
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = "rgba(125, 211, 252, 0.35)";
      ctx.fillRect(toMapX(-18), toMapY(-18), (36 / 112) * w, (36 / 112) * h);

      for (const c of world.chests) {
        if (c.opened || !c.active) continue;
        ctx.fillStyle = c.golden ? "#facc15" : "#38bdf8";
        ctx.fillRect(toMapX(c.x) - 2, toMapY(c.z) - 2, 4, 4);
      }

      const cfg = window.GameConfig;
      ["purple", "yellow"].forEach((t) => {
        const fp = cfg.TEAMS[t].flagPos;
        ctx.beginPath();
        ctx.arc(toMapX(fp.x), toMapY(fp.z), 5.5, 0, Math.PI * 2);
        ctx.fillStyle = cfg.TEAMS[t].colorHex;
        ctx.fill();
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });

      const viewerTeam = world.human ? world.human.team : "yellow";
      for (const f of world.fighters) {
        if (f.isGhost) continue;
        if (f.team !== viewerTeam && f.isInBush) continue;
        ctx.beginPath();
        ctx.arc(toMapX(f.x), toMapY(f.z), f.isHuman ? 4.2 : 2.8, 0, Math.PI * 2);
        ctx.fillStyle = f.isHuman ? "#ffffff" : cfg.TEAMS[f.team].colorHex;
        ctx.fill();
      }
    }

    showResult(winnerTeam, reasonText, fightersOrAwards, { isOnline = false, awardsOverride = null } = {}) {
      if (document.pointerLockElement) document.exitPointerLock();
      el("result-overlay").classList.add("open");

      const titleEl = el("winner-title");
      if (winnerTeam === "draw") {
        titleEl.textContent = "🤝 무승부! 멋진 승부였어요!";
        titleEl.style.color = "#e2e8f0";
      } else {
        const teamCfg = window.GameConfig.TEAMS[winnerTeam];
        titleEl.textContent = `🏆 ${teamCfg.name} 승리!`;
        titleEl.style.color = teamCfg.colorHex;
      }
      el("winner-sub").textContent = reasonText;

      el("result-online-wait").style.display = isOnline ? "block" : "none";
      el("result-solo-actions").style.display = isOnline ? "none" : "flex";

      let awards = awardsOverride;
      if (!awards) {
        const fighters = fightersOrAwards || [];
        const pickTop = (fn) => {
          let best = fighters[0] || { nickname: "-" };
          let bestVal = -1;
          fighters.forEach((f) => {
            const val = fn(f);
            if (val > bestVal) {
              bestVal = val;
              best = f;
            }
          });
          return { fighter: best, val: Math.max(0, bestVal) };
        };
        const sniper = pickTop((f) => f.stats.hits);
        const ghostKing = pickTop((f) => f.stats.timesHit);
        const hunter = pickTop((f) => f.stats.chestsOpened);
        const guardian = pickTop((f) => f.stats.flagDefenses);
        awards = [
          { badge: "🎯", title: "백발백중 스나이퍼", winner: sniper.fighter.nickname, stat: `눈덩이 ${sniper.val}회 명중` },
          { badge: "👻", title: "오늘의 유령왕", winner: ghostKing.fighter.nickname, stat: `'아야!' ${ghostKing.val}회` },
          { badge: "🎁", title: "보물 사냥꾼", winner: hunter.fighter.nickname, stat: `보물상자 ${hunter.val}개 개봉` },
          { badge: "🚩", title: "깃발 수호신", winner: guardian.fighter.nickname, stat: `깃발 수비 ${guardian.val}회` },
        ];
      }

      const grid = el("awards-grid");
      grid.innerHTML = "";
      awards.forEach((a) => {
        const card = document.createElement("div");
        card.className = "award-card";
        card.innerHTML = `
          <div class="award-badge">${a.badge}</div>
          <div class="award-title">${a.title}</div>
          <div class="award-winner">${a.winner}</div>
          <div class="award-stat">${a.stat}</div>
        `;
        grid.appendChild(card);
      });
    }
  }

  return { UI };
})();
