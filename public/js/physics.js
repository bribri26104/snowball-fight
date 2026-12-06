// 복셀 지형 물리 엔진: 높이맵, 벽 충돌, 1칸 단차 자동 오르기, 얼음 미끄러짐, 수풀 은신 판정
window.VoxelPhysics = (() => {
  class PhysicsWorld {
    constructor(mapData) {
      this.groundHeight = new Map();
      this.surfaceType = new Map();
      this.solidVoxels = new Set();
      this.cameraOccluders = new Set();
      this.bushColumns = new Set();
      this.minBound = -53.5;
      this.maxBound = 52.5;

      const { types, customBlocks, voxels } = mapData;
      const bushTypeIds = new Set();
      types.forEach((t) => {
        if (customBlocks && customBlocks[t] && customBlocks[t].passable === "water") {
          bushTypeIds.add(t);
        }
      });

      const walkableTypes = new Set([
        "cspec_1796475378197_432", // 겨울 눈
        "cspec_1794747297068_86",  // 고운흙땅
        "ice",
        "cspec_1794745592997_424", // 동굴바위
        "solid",
      ]);

      for (let i = 0; i < voxels.length; i++) {
        const [x, y, z, tIdx] = voxels[i];
        const t = types[tIdx];
        const colKey = `${x},${z}`;

        // 나무 잎사귀(수풀블록) 포함 모든 불투명 지형지물은 카메라 장애물 자동 당김 대상에 등록
        this.cameraOccluders.add(`${x},${y},${z}`);

        if (bushTypeIds.has(t)) {
          this.bushColumns.add(colKey);
          continue; // 수풀은 캐릭터 이동 충돌 없이 통과
        }

        this.solidVoxels.add(`${x},${y},${z}`);

        if (walkableTypes.has(t)) {
          const prev = this.groundHeight.get(colKey);
          if (prev === undefined || y > prev) {
            this.groundHeight.set(colKey, y);
            this.surfaceType.set(colKey, t);
          }
        } else {
          // 나무 기둥, 울타리, 가로등 등 장애물도 높이가 높으면 벽으로 인식되도록 유지
          const prev = this.groundHeight.get(colKey);
          if (prev === undefined || y > prev) {
            this.groundHeight.set(colKey, y);
            this.surfaceType.set(colKey, t);
          }
        }
      }
    }

    getGroundY(x, z) {
      const gx = Math.round(x);
      const gz = Math.round(z);
      const val = this.groundHeight.get(`${gx},${gz}`);
      return val !== undefined ? val : 2;
    }

    getSurfaceType(x, z) {
      const gx = Math.round(x);
      const gz = Math.round(z);
      return this.surfaceType.get(`${gx},${gz}`) || "cspec_1796475378197_432";
    }

    isOnIce(x, z) {
      return this.getSurfaceType(x, z) === "ice";
    }

    isInBush(x, z) {
      const gx = Math.round(x);
      const gz = Math.round(z);
      return this.bushColumns.has(`${gx},${gz}`);
    }

    isSolidAt(x, y, z) {
      return this.solidVoxels.has(`${Math.round(x)},${Math.round(y)},${Math.round(z)}`);
    }

    // 카메라 렌즈 반경(0.32)까지 고려해 나무·언덕·벽 등에 카메라가 파고들지 않도록 판정
    isCameraBlockedAt(x, y, z) {
      const r = 0.32;
      const checks = [
        [x, y, z],
        [x + r, y, z],
        [x - r, y, z],
        [x, y, z + r],
        [x, y, z - r],
        [x, y - 0.25, z],
        [x, y + 0.25, z],
      ];
      for (let i = 0; i < checks.length; i++) {
        const [cx, cy, cz] = checks[i];
        if (this.cameraOccluders.has(`${Math.round(cx)},${Math.round(cy)},${Math.round(cz)}`)) {
          return true;
        }
      }
      return false;
    }

    canStepTo(currFootY, targetX, targetZ, isGhost) {
      if (targetX < this.minBound || targetX > this.maxBound || targetZ < this.minBound || targetZ > this.maxBound) {
        return false;
      }
      if (isGhost) return true;

      const targetGround = this.getGroundY(targetX, targetZ) + 0.5;
      // 1.35칸 이내 단차는 자연스럽게 오르고, 나무/높은 절벽은 막음
      if (targetGround - currFootY > 1.35) {
        return false;
      }
      // 목표 지점의 캐릭터 가슴 높이에 단단한 장애물(나무 기둥 등)이 있으면 차단
      const checkY = Math.round(targetGround + 0.9);
      if (this.isSolidAt(targetX, checkY, targetZ)) {
        return false;
      }
      return true;
    }

    stepCharacter(entity, wishVx, wishVz, dt) {
      const cfg = window.GameConfig;
      const onIce = !entity.isGhost && this.isOnIce(entity.x, entity.z);

      if (onIce) {
        entity.vx = entity.vx * cfg.ICE_FRICTION + wishVx * (1 - cfg.ICE_FRICTION) * 1.45;
        entity.vz = entity.vz * cfg.ICE_FRICTION + wishVz * (1 - cfg.ICE_FRICTION) * 1.45;
      } else {
        entity.vx = wishVx;
        entity.vz = wishVz;
      }

      const nextX = entity.x + entity.vx * dt;
      const nextZ = entity.z + entity.vz * dt;

      // X, Z 축 분리 충돌로 벽에 부드럽게 미끄러지도록 처리
      if (this.canStepTo(entity.y, nextX, entity.z, entity.isGhost)) {
        entity.x = nextX;
      } else {
        entity.vx = 0;
      }

      if (this.canStepTo(entity.y, entity.x, nextZ, entity.isGhost)) {
        entity.z = nextZ;
      } else {
        entity.vz = 0;
      }

      // 유령 상태일 때는 자기 팀 깃발 근처 반경 내에서만 자유롭게 떠다님
      if (entity.isGhost) {
        const flag = cfg.TEAMS[entity.team].flagPos;
        const dx = entity.x - flag.x;
        const dz = entity.z - flag.z;
        const dist = Math.hypot(dx, dz);
        if (dist > cfg.GHOST_ROAM_RADIUS) {
          const ratio = cfg.GHOST_ROAM_RADIUS / dist;
          entity.x = flag.x + dx * ratio;
          entity.z = flag.z + dz * ratio;
        }
      }

      // 중력 및 지면 추적
      const groundTop = this.getGroundY(entity.x, entity.z) + 0.5;
      entity.vy -= cfg.GRAVITY * dt;
      entity.y += entity.vy * dt;

      if (entity.y <= groundTop) {
        entity.y = groundTop;
        entity.vy = 0;
        entity.onGround = true;
      } else {
        entity.onGround = false;
      }

      entity.isInBush = !entity.isGhost && this.isInBush(entity.x, entity.z);
    }
  }

  return { PhysicsWorld };
})();
