// 플레이어(로컬·원격) 및 AI 봇 공통 캐릭터 엔티티 (온라인 상태 보간 및 서버 동기화 지원)
window.GameEntities = (() => {
  class Fighter {
    constructor({ id, nickname, team, charData, isHuman, isRemote = false, isBot = false, spawnPos, physics, scene }) {
      const cfg = window.GameConfig;
      this.id = id;
      this.nickname = nickname;
      this.team = team;
      this.isHuman = isHuman;
      this.isRemote = isRemote;
      this.isBot = isBot;
      this.charData = charData;

      this.x = spawnPos.x;
      this.z = spawnPos.z;
      this.y = physics.getGroundY(spawnPos.x, spawnPos.z) + 0.5;
      this.targetX = this.x;
      this.targetY = this.y;
      this.targetZ = this.z;
      this.targetYaw = team === "yellow" ? -Math.PI / 2 : Math.PI / 2;

      this.vx = 0;
      this.vy = 0;
      this.vz = 0;
      this.yaw = this.targetYaw;
      this.onGround = true;
      this.isInBush = false;

      // 눈덩이 & 재장전
      this.ammo = cfg.BASE_AMMO;
      this.maxAmmo = cfg.BASE_AMMO;
      this.isReloading = false;
      this.reloadTimer = 0;
      this.throwCooldown = 0;
      this.throwAnimTimer = 0;

      // 상태 효과
      this.isGhost = false;
      this.ghostTimer = 0;
      this.invulnTimer = 0;
      this.ouchTimer = 0;
      this.speedBoostTimer = 0;
      this.bananaStunTimer = 0;
      this.hasGiantNext = false;
      this.rapidMode = false;
      this.heldItem = null;

      // 연속 명중 카운트
      this.hitStreak = 0;
      this.lastHitElapsed = -999;

      // 연말 시상식용 통계
      this.stats = {
        hits: 0,
        timesHit: 0,
        chestsOpened: 0,
        bananaHits: 0,
        flagDefenses: 0,
      };

      this.rig = window.VoxelEngine.buildCharacterRig(charData, cfg.TEAMS[team], nickname, isHuman);
      this.rig.root.position.set(this.x, this.y, this.z);
      scene.add(this.rig.root);
    }

    applyRemoteState(state) {
      this.targetX = state.x;
      this.targetY = state.y;
      this.targetZ = state.z;
      this.targetYaw = state.yaw;
      this.vx = state.vx || 0;
      this.vz = state.vz || 0;
      this.isReloading = Boolean(state.isReloading);
      this.isInBush = Boolean(state.isInBush);
      this.bananaStunTimer = state.bananaStun ? 0.25 : 0;
      this.speedBoostTimer = state.speedBoost ? 0.25 : 0;
      if (typeof state.isGhost === "boolean" && state.isGhost !== this.isGhost) {
        this.isGhost = state.isGhost;
        this.rig.setGhost(this.isGhost);
      }
    }

    getMoveSpeed() {
      const cfg = window.GameConfig;
      let spd = cfg.MOVE_SPEED;
      if (this.speedBoostTimer > 0) spd *= cfg.BOOST_MULTIPLIER;
      if (this.isReloading) spd *= cfg.RELOAD_MOVE_MULTIPLIER;
      if (this.isGhost) spd *= 1.15;
      return spd;
    }

    jump() {
      if (this.onGround && !this.isGhost && this.bananaStunTimer <= 0) {
        this.vy = window.GameConfig.JUMP_VELOCITY;
        this.onGround = false;
      }
    }

    startReload(world) {
      if (this.isGhost || this.isReloading || this.ammo >= this.maxAmmo) return;
      if (world.physics.isOnIce(this.x, this.z)) {
        if (this.isHuman) {
          world.ui.showToast("❄️ 얼음 위에서는 눈을 보충할 수 없어요! 눈밭으로 이동하세요.");
        }
        return;
      }
      this.isReloading = true;
      this.reloadTimer = window.GameConfig.RELOAD_DURATION;
      this.rapidMode = false;
      this.maxAmmo = window.GameConfig.BASE_AMMO;
      if (this.isHuman) window.SoundFX.reloadPack();
    }

    tryThrow(aimDir, world) {
      if (this.isGhost || this.bananaStunTimer > 0 || this.isReloading || this.throwCooldown > 0) {
        return false;
      }
      if (this.ammo <= 0) {
        this.startReload(world);
        return false;
      }

      const cfg = window.GameConfig;
      const isGiant = this.hasGiantNext;
      this.hasGiantNext = false;

      this.ammo -= 1;
      this.throwCooldown = this.rapidMode ? cfg.RAPID_THROW_COOLDOWN : cfg.THROW_COOLDOWN;
      this.throwAnimTimer = 0.28;

      const startPos = new THREE.Vector3(
        this.x + aimDir.x * 0.9,
        this.y + 1.55,
        this.z + aimDir.z * 0.9
      );

      const speed = isGiant ? cfg.SNOWBALL_SPEED * 0.85 : cfg.SNOWBALL_SPEED;
      const vel = new THREE.Vector3(
        aimDir.x * speed,
        aimDir.y * speed + 4.4,
        aimDir.z * speed
      );

      world.spawnSnowball({
        owner: this,
        ownerId: this.id,
        team: this.team,
        pos: startPos,
        vel,
        isGiant,
        isLocalAuth: true,
      });

      if (world.isOnlineMatch) {
        window.NetworkAdapter.sendThrow({
          ownerId: this.id,
          team: this.team,
          pos: { x: startPos.x, y: startPos.y, z: startPos.z },
          vel: { x: vel.x, y: vel.y, z: vel.z },
          isGiant,
        });
      }

      if (this.isHuman) {
        if (isGiant) window.SoundFX.throwGiant();
        else window.SoundFX.throwSnow();
      }

      if (this.ammo <= 0) {
        this.rapidMode = false;
        this.maxAmmo = cfg.BASE_AMMO;
        if (!world.physics.isOnIce(this.x, this.z)) {
          this.startReload(world);
        } else if (this.isHuman) {
          world.ui.showToast("❄️ 눈덩이가 없어요! 눈밭으로 이동해 보충(R)하세요.");
        }
      }
      return true;
    }

    giveItem(itemId, world) {
      this.heldItem = itemId;
      this.stats.chestsOpened += 1;
      const info = window.GameConfig.ITEMS[itemId];
      if (this.isHuman && info) {
        window.SoundFX.openChest();
        world.ui.showToast(`🎁 아이템 획득: ${info.icon} ${info.name} — ${info.desc}`);
      }
    }

    useItem(world) {
      if (!this.heldItem || this.isGhost || this.bananaStunTimer > 0) return false;
      const itemId = this.heldItem;
      this.heldItem = null;

      if (itemId === "rapid6") {
        this.isReloading = false;
        this.maxAmmo = 6;
        this.ammo = 6;
        this.rapidMode = true;
        if (this.isHuman) {
          window.SoundFX.reloadDone();
          world.ui.showToast("❄️ 6연발 눈덩이 장전 완료!");
        }
      } else if (itemId === "giant") {
        this.hasGiantNext = true;
        if (this.ammo <= 0) this.ammo = 1;
        this.isReloading = false;
        if (this.isHuman) {
          window.SoundFX.reloadDone();
          world.ui.showToast("☃️ 거대 눈덩이 준비! 다음 투척이 범위 폭발합니다!");
        }
      } else if (itemId === "banana") {
        const backX = this.x - Math.sin(this.yaw) * 1.4;
        const backZ = this.z - Math.cos(this.yaw) * 1.4;
        world.spawnBanana(this, backX, backZ);
        if (world.isOnlineMatch) {
          window.NetworkAdapter.sendUseItem({ itemId, ownerId: this.id, team: this.team, x: backX, z: backZ });
        }
        if (this.isHuman) world.ui.showToast("🍌 바닥에 바나나를 설치했어요!");
      } else if (itemId === "speed") {
        this.speedBoostTimer = 7.0;
        if (this.isHuman) {
          window.SoundFX.speedBoost();
          world.ui.showToast("⚡ 빠르게 달리기 발동! (7초)");
        }
      } else if (itemId === "shield") {
        const frontX = this.x + Math.sin(this.yaw) * 2.4;
        const frontZ = this.z + Math.cos(this.yaw) * 2.4;
        world.spawnSnowShield(this, frontX, frontZ, this.yaw);
        if (world.isOnlineMatch) {
          window.NetworkAdapter.sendUseItem({ itemId, ownerId: this.id, team: this.team, x: frontX, z: frontZ, yaw: this.yaw });
        }
        if (this.isHuman) {
          window.SoundFX.reloadPack();
          world.ui.showToast("🛡️ 눈사람 방패 설치! (5초간 눈덩이 방어)");
        }
      } else if (itemId === "blizzard") {
        const frontX = this.x + Math.sin(this.yaw) * 6.5;
        const frontZ = this.z + Math.cos(this.yaw) * 6.5;
        world.spawnBlizzard(this, frontX, frontZ);
        if (world.isOnlineMatch) {
          window.NetworkAdapter.sendUseItem({ itemId, ownerId: this.id, team: this.team, x: frontX, z: frontZ });
        }
        if (this.isHuman) {
          window.SoundFX.throwGiant();
          world.ui.showToast("🌨️ 전방에 눈보라 안개를 퍼뜨렸어요!");
        }
      }
      return true;
    }

    // 싱글 모드 및 서버 확정 피격 공통 연출
    applyConfirmedHit(attacker, world, { respawnPos = null, ghostDuration = null, teamHitsOverride = null } = {}) {
      const cfg = window.GameConfig;
      this.stats.timesHit += 1;
      if (attacker) {
        attacker.stats.hits += 1;
        if (teamHitsOverride) {
          world.teamHits = { ...teamHitsOverride };
        } else {
          world.teamHits[attacker.team] += 1;
        }
        if (world.elapsed - attacker.lastHitElapsed <= 7.0) {
          attacker.hitStreak += 1;
        } else {
          attacker.hitStreak = 1;
        }
        attacker.lastHitElapsed = world.elapsed;

        const atkFlag = cfg.TEAMS[attacker.team].flagPos;
        if (Math.hypot(this.x - atkFlag.x, this.z - atkFlag.z) < 12) {
          attacker.stats.flagDefenses += 1;
        }
      }

      this.isGhost = true;
      this.ghostTimer = ghostDuration != null ? ghostDuration : (world.isFeverTime ? 5.0 : cfg.GHOST_DURATION);
      this.ouchTimer = 1.8;
      this.isReloading = false;
      this.bananaStunTimer = 0;
      this.rig.ouchSprite.visible = true;
      this.rig.setGhost(true);

      world.particles.burst(new THREE.Vector3(this.x, this.y + 1.2, this.z), 18, 0xffffff, 1.15, 1.25);
      if (attacker && attacker.isHuman) {
        world.particles.burst(new THREE.Vector3(this.x, this.y + 1.5, this.z), 14, cfg.TEAMS[attacker.team].colorInt, 1.35, 1.15);
      }

      const teamSpawns = cfg.TEAMS[this.team].spawns;
      const sp = respawnPos || teamSpawns[Math.floor(Math.random() * teamSpawns.length)];
      this.x = sp.x;
      this.z = sp.z;
      this.y = world.physics.getGroundY(sp.x, sp.z) + 0.5;
      this.targetX = this.x;
      this.targetY = this.y;
      this.targetZ = this.z;

      if (attacker && attacker.isHuman) {
        window.SoundFX.hitSuccess();
        world.ui.showHitSuccess(this.nickname, attacker.team, world.teamHits[attacker.team], attacker.hitStreak);
      } else if (this.isHuman) {
        window.SoundFX.hitPlayer();
      }

      if (attacker) {
        world.ui.triggerScoreEffect(attacker.team, world.teamHits[attacker.team], Boolean(attacker.isHuman));
        world.ui.addFeed(`❄️ ${attacker.nickname} → ${this.nickname} (아야!)`);
      }
      return true;
    }

    takeHit(attacker, world) {
      if (this.isGhost || this.invulnTimer > 0) return false;
      if (world.isOnlineMatch) {
        // 온라인 모드에서는 서버 검증을 통해 중복 피격 없이 모든 클라이언트에 동기화
        if (attacker) {
          window.NetworkAdapter.sendHit(attacker.id, this.id);
        }
        return true;
      }
      return this.applyConfirmedHit(attacker, world);
    }

    update(dt, world, viewerTeam) {
      const cfg = window.GameConfig;

      // 원격 플레이어 / 비호스트 봇은 수신 좌표를 부드럽게 보간
      if (this.isRemote) {
        const alpha = Math.min(1, dt * 14);
        this.x += (this.targetX - this.x) * alpha;
        this.y += (this.targetY - this.y) * alpha;
        this.z += (this.targetZ - this.z) * alpha;
        let diff = this.targetYaw - this.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.yaw += diff * alpha;
      }

      if (this.throwCooldown > 0) this.throwCooldown -= dt;
      if (this.throwAnimTimer > 0) this.throwAnimTimer = Math.max(0, this.throwAnimTimer - dt);
      if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
      if (this.speedBoostTimer > 0) {
        this.speedBoostTimer = Math.max(0, this.speedBoostTimer - dt);
        if (Math.random() < dt * 12) {
          world.particles.burst(new THREE.Vector3(this.x, this.y + 0.2, this.z), 1, 0xfde047, 0.35, 0.7);
        }
      }
      if (this.bananaStunTimer > 0) this.bananaStunTimer = Math.max(0, this.bananaStunTimer - dt);

      if (this.ouchTimer > 0) {
        this.ouchTimer -= dt;
        if (this.ouchTimer <= 0) this.rig.ouchSprite.visible = false;
      }

      if (this.isGhost && !this.isRemote) {
        this.ghostTimer -= dt;
        if (this.ghostTimer <= 0) {
          this.isGhost = false;
          this.invulnTimer = cfg.RESPAWN_INVULN_TIME;
          this.ammo = cfg.BASE_AMMO;
          this.maxAmmo = cfg.BASE_AMMO;
          this.rapidMode = false;
          this.rig.setGhost(false);
          world.particles.burst(new THREE.Vector3(this.x, this.y + 1.0, this.z), 12, cfg.TEAMS[this.team].colorInt, 0.9, 1.0);
          if (this.isHuman) {
            window.SoundFX.reloadDone();
            world.ui.showToast("✨ 부활 완료! 다시 눈싸움에 참여하세요!");
          }
        }
      }

      if (this.isReloading && !this.isRemote) {
        if (world.physics.isOnIce(this.x, this.z)) {
          this.isReloading = false;
        } else {
          this.reloadTimer -= dt;
          if (this.reloadTimer <= 0) {
            this.isReloading = false;
            this.ammo = this.maxAmmo;
            if (this.isHuman) window.SoundFX.reloadDone();
          }
        }
      }

      if (this.invulnTimer > 0) {
        this.rig.setBlink(Math.floor(this.invulnTimer * 12) % 2 === 0);
      } else {
        this.rig.setBlink(true);
      }

      if (this.team !== viewerTeam && this.isInBush && world.human) {
        const distToViewer = Math.hypot(this.x - world.human.x, this.z - world.human.z);
        this.rig.nameSprite.visible = distToViewer < 7.5;
      } else {
        this.rig.nameSprite.visible = true;
      }

      this.rig.root.position.set(this.x, this.y, this.z);
      this.rig.root.rotation.y = this.yaw;
      const horizSpeed = Math.hypot(this.vx, this.vz);
      this.rig.animate(dt, {
        speed: horizSpeed,
        isReloading: this.isReloading,
        throwAnimTimer: this.throwAnimTimer,
        isGhost: this.isGhost,
        bananaStunTimer: this.bananaStunTimer,
      });
    }
  }

  return { Fighter };
})();
