// 아군·적군 AI 봇 컨트롤러 (깃발 공격/수비, 보물상자 탐색, 포물선 눈싸움)
window.AIController = (() => {
  class BotBrain {
    constructor(fighter, role) {
      this.fighter = fighter;
      this.role = role; // 'attacker' | 'defender' | 'roamer'
      this.strafeDir = Math.random() < 0.5 ? 1 : -1;
      this.strafeTimer = 1 + Math.random() * 2;
      this.decisionTimer = 0;
    }

    update(dt, world) {
      const f = this.fighter;
      const cfg = window.GameConfig;
      const enemyTeam = f.team === "yellow" ? "purple" : "yellow";
      const myFlag = cfg.TEAMS[f.team].flagPos;
      const enemyFlag = cfg.TEAMS[enemyTeam].flagPos;

      if (f.bananaStunTimer > 0) {
        world.physics.stepCharacter(f, 0, 0, dt);
        return;
      }

      // 유령 상태일 때는 자기 깃발 주변을 둥실둥실 배회
      if (f.isGhost) {
        this.strafeTimer -= dt;
        const a = world.elapsed * 0.9 + (f.id.charCodeAt(0) || 0);
        const tx = myFlag.x + Math.cos(a) * 5;
        const tz = myFlag.z + Math.sin(a) * 5;
        const dx = tx - f.x;
        const dz = tz - f.z;
        const d = Math.hypot(dx, dz) || 1;
        f.yaw = Math.atan2(dx, dz);
        world.physics.stepCharacter(f, (dx / d) * f.getMoveSpeed() * 0.6, (dz / d) * f.getMoveSpeed() * 0.6, dt);
        return;
      }

      // 눈덩이가 없고 얼음 위라면 눈밭으로 이동
      if (f.ammo <= 0 && !f.isReloading) {
        if (!world.physics.isOnIce(f.x, f.z)) {
          f.startReload(world);
        }
      }

      // 가장 가까운 활성 적 탐색
      let nearestEnemy = null;
      let nearestDist = 26;
      for (const other of world.fighters) {
        if (other.team === f.team || other.isGhost) continue;
        // 수풀에 숨어있으면 인식 거리 단축
        const maxDetect = other.isInBush ? 8.5 : 26;
        const d = Math.hypot(other.x - f.x, other.z - f.z);
        if (d < maxDetect && d < nearestDist) {
          nearestDist = d;
          nearestEnemy = other;
        }
      }

      // 보유 아이템 사용 판단
      if (f.heldItem) {
        if (f.heldItem === "speed" || f.heldItem === "rapid6" || f.heldItem === "giant") {
          f.useItem(world);
        } else if (f.heldItem === "banana" && nearestEnemy && nearestDist < 12) {
          f.useItem(world);
        } else if (f.heldItem === "shield" && nearestEnemy && nearestDist < 16) {
          f.useItem(world);
        } else if (f.heldItem === "blizzard" && nearestEnemy && nearestDist < 14) {
          f.useItem(world);
        }
      }

      // 목표 지점 선정
      let targetX = enemyFlag.x;
      let targetZ = enemyFlag.z;

      // 아군 깃발이 점령당하고 있으면 우선 방어
      const myFlagBeingCapped = world.captureState[f.team] && world.captureState[f.team].progress > 0;
      if (myFlagBeingCapped && Math.hypot(f.x - myFlag.x, f.z - myFlag.z) < 42) {
        targetX = myFlag.x;
        targetZ = myFlag.z;
      } else if (!f.heldItem) {
        // 근처 안 열린 보물상자 탐색
        let bestChest = null;
        let bestCDist = 18;
        for (const c of world.chests) {
          if (c.opened || !c.active) continue;
          const cd = Math.hypot(c.x - f.x, c.z - f.z);
          if (cd < bestCDist) {
            bestCDist = cd;
            bestChest = c;
          }
        }
        if (bestChest) {
          targetX = bestChest.x;
          targetZ = bestChest.z;
        } else if (this.role === "defender") {
          targetX = myFlag.x + (f.team === "yellow" ? -10 : 10);
          targetZ = Math.sin(world.elapsed * 0.6) * 10;
        }
      }

      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeDir *= -1;
        this.strafeTimer = 1.2 + Math.random() * 1.8;
      }

      const dx = targetX - f.x;
      const dz = targetZ - f.z;
      const distToTarget = Math.hypot(dx, dz) || 1;
      let moveX = dx / distToTarget;
      let moveZ = dz / distToTarget;

      // 상대 깃발 점령 존에 이미 들어왔으면 안에서 버티기
      const distEnemyFlag = Math.hypot(enemyFlag.x - f.x, enemyFlag.z - f.z);
      if (distEnemyFlag < cfg.FLAG_CAPTURE_RADIUS - 0.8 && !myFlagBeingCapped) {
        moveX = -moveZ * this.strafeDir * 0.35;
        moveZ = moveX * this.strafeDir * 0.35;
      } else if (nearestEnemy && nearestDist < 15) {
        // 교전 중 좌우 무빙 추가
        moveX = moveX * 0.6 - (dz / distToTarget) * this.strafeDir * 0.55;
        moveZ = moveZ * 0.6 + (dx / distToTarget) * this.strafeDir * 0.55;
      }

      const mLen = Math.hypot(moveX, moveZ) || 1;
      const spd = f.getMoveSpeed();
      world.physics.stepCharacter(f, (moveX / mLen) * spd, (moveZ / mLen) * spd, dt);

      // 시선 및 눈덩이 투척
      if (nearestEnemy && nearestDist < 22 && f.ammo > 0 && !f.isReloading) {
        const ex = nearestEnemy.x - f.x;
        const ey = (nearestEnemy.y + 1.0) - (f.y + 1.4);
        const ez = nearestEnemy.z - f.z;
        f.yaw = Math.atan2(ex, ez);

        // 약간의 인간적인 오차(분산) 추가
        const spread = 0.08;
        const aimDir = new THREE.Vector3(
          ex + (Math.random() - 0.5) * nearestDist * spread,
          ey + nearestDist * 0.06,
          ez + (Math.random() - 0.5) * nearestDist * spread
        ).normalize();
        f.tryThrow(aimDir, world);
      } else if (mLen > 0.1) {
        f.yaw = Math.atan2(moveX, moveZ);
      }
    }
  }

  return { BotBrain };
})();
