// Three.js 기반 복셀 맵(InstancedMesh), 7파츠+장비 캐릭터 리깅, 장애물 가림 표시, 고디테일 깃발·보물상자·파티클 렌더러
window.VoxelEngine = (() => {
  function createFaceTexture(grid8x8, fallbackColor) {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (Array.isArray(grid8x8) && grid8x8.length > 0) {
      const rows = grid8x8.length;
      const cell = 64 / rows;
      for (let r = 0; r < rows; r++) {
        const row = grid8x8[r];
        if (!Array.isArray(row)) continue;
        for (let c = 0; c < row.length; c++) {
          ctx.fillStyle = row[c] || fallbackColor || "#ffffff";
          ctx.fillRect(c * cell, r * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    } else {
      ctx.fillStyle = fallbackColor || "#ffffff";
      ctx.fillRect(0, 0, 64, 64);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    return tex;
  }

  function createBlockMaterial(typeId, customBlocks) {
    if (typeId === "ice") {
      return new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        roughness: 0.12,
        metalness: 0.15,
        transparent: true,
        opacity: 0.86,
      });
    }
    if (typeId === "glow") {
      return new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 0.7,
        roughness: 0.2,
      });
    }
    if (typeId === "fence") {
      return new THREE.MeshStandardMaterial({
        color: 0x78350f,
        roughness: 0.85,
      });
    }
    const cb = customBlocks && customBlocks[typeId];
    if (cb && cb.faces) {
      const order = ["px", "nx", "py", "ny", "pz", "nz"];
      const isGlass = cb.renderStyle === "glass";
      const isGlow = cb.renderStyle === "glow";
      return order.map((faceKey) => {
        const tex = createFaceTexture(cb.faces[faceKey], cb.baseColor);
        return new THREE.MeshLambertMaterial({
          map: tex,
          transparent: isGlass,
          opacity: isGlass ? 0.88 : 1.0,
          emissive: isGlow ? new THREE.Color(cb.baseColor || "#ffffff") : new THREE.Color(0x000000),
          emissiveIntensity: isGlow ? 0.5 : 0,
        });
      });
    }
    return new THREE.MeshLambertMaterial({ color: 0xffffff });
  }

  function buildMapMeshes(mapData, scene) {
    const group = new THREE.Group();
    const { types, colors, customBlocks, voxels } = mapData;

    const byType = new Map();
    for (let i = 0; i < voxels.length; i++) {
      const v = voxels[i];
      const tIdx = v[3];
      if (!byType.has(tIdx)) byType.set(tIdx, []);
      byType.get(tIdx).push(v);
    }

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const fenceGeo = new THREE.BoxGeometry(0.36, 1, 0.36);
    const dummy = new THREE.Object3D();
    const tempColor = new THREE.Color();

    byType.forEach((list, tIdx) => {
      const typeId = types[tIdx];
      const mat = createBlockMaterial(typeId, customBlocks);
      const geo = typeId === "fence" ? fenceGeo : boxGeo;
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      const useInstanceColor = typeId === "glow" || typeId === "solid";

      for (let i = 0; i < list.length; i++) {
        const [x, y, z, , cIdx] = list[i];
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        if (useInstanceColor) {
          tempColor.set(colors[cIdx] || "#ffffff");
          mesh.setColorAt(i, tempColor);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (useInstanceColor && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    });

    const mountainMat = new THREE.MeshLambertMaterial({ color: 0xdbeafe });
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      const dist = 95 + (i % 3) * 14;
      const h = 26 + (i % 4) * 10;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(22, h, 4), mountainMat);
      cone.position.set(Math.cos(angle) * dist, h * 0.45 - 2, Math.sin(angle) * dist);
      cone.rotation.y = angle;
      group.add(cone);
    }

    scene.add(group);
    return group;
  }

  function createTextSprite(text, textColor, bgColor, { fontSize = 24, scaleX = 1.75, scaleY = 0.46, opacity = 0.7 } = {}) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 68;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = bgColor || "rgba(15, 23, 42, 0.34)";
    const r = 18;
    const w = 236;
    const h = 48;
    const x = 10;
    const y = 10;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();

    ctx.font = `700 ${fontSize}px "Pretendard", "Malgun Gothic", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.strokeText(text, canvas.width / 2, canvas.height / 2 + 1);
    ctx.fillStyle = textColor || "#ffffff";
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);

    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(scaleX, scaleY, 1);
    return sprite;
  }

  function createOccludedMarkerSprite(teamColorHex) {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    ctx.strokeStyle = teamColorHex;
    ctx.lineWidth = 8;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(64, 64, 48, 0, Math.PI * 2);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 0.78,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.1, 2.1, 1);
    sprite.visible = false;
    return sprite;
  }

  function resolvePartKey(rawPart, parts) {
    if (rawPart === "equipHead") return "head";
    if (rawPart === "itemL") return "armL";
    if (rawPart === "itemR") return "armR";
    return parts[rawPart] ? rawPart : "body";
  }

  function createCharacterVoxelMaterial(v) {
    const colorStr = v.color || "#ffffff";
    const t = v.type || "solid";
    if (t === "glass") {
      const mat = new THREE.MeshStandardMaterial({
        color: colorStr,
        roughness: 0.15,
        metalness: 0.1,
        transparent: true,
        opacity: 0.56,
      });
      mat.userData.baseTransparent = true;
      mat.userData.baseOpacity = 0.56;
      return mat;
    }
    if (t === "glow" || t === "cspec_1794746498017_335") {
      const isGold = t === "cspec_1794746498017_335";
      const col = new THREE.Color(isGold ? (colorStr || "#eab308") : colorStr);
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: isGold ? 0.32 : 0.65,
        metalness: isGold ? 0.65 : 0.1,
        roughness: isGold ? 0.25 : 0.2,
      });
      mat.userData.baseTransparent = false;
      mat.userData.baseOpacity = 1.0;
      return mat;
    }
    if (t === "cspec_1794839582111_667") {
      const mat = new THREE.MeshStandardMaterial({
        color: colorStr || "#94a3b8",
        metalness: 0.6,
        roughness: 0.32,
      });
      mat.userData.baseTransparent = false;
      mat.userData.baseOpacity = 1.0;
      return mat;
    }
    const mat = new THREE.MeshLambertMaterial({ color: colorStr });
    mat.userData.baseTransparent = false;
    mat.userData.baseOpacity = 1.0;
    return mat;
  }

  function buildCharacterRig(charData, teamCfg, nickname, isHuman = false) {
    const root = new THREE.Group();
    const modelWrap = new THREE.Group();
    const scale = window.GameConfig.PLAYER_SCALE;
    modelWrap.scale.set(scale, scale, scale);
    root.add(modelWrap);

    const voxels = charData.voxels || [];
    let minY = Infinity;
    let maxY = -Infinity;
    voxels.forEach((v) => {
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
    });
    if (!isFinite(minY)) {
      minY = 0;
      maxY = 6;
    }

    const parts = {
      body: new THREE.Group(),
      head: new THREE.Group(),
      armL: new THREE.Group(),
      armR: new THREE.Group(),
      legL: new THREE.Group(),
      legR: new THREE.Group(),
    };

    // 피벗 계산 시 무기/소품(itemL, itemR)은 팔 관절 기준점을 왜곡하지 않도록 기본 파츠만으로 경계 산출
    const partBounds = {};
    voxels.forEach((v) => {
      if (v.part === "itemL" || v.part === "itemR") return;
      const pKey = resolvePartKey(v.part, parts);
      if (!partBounds[pKey]) {
        partBounds[pKey] = { minX: v.x, maxX: v.x, minY: v.y, maxY: v.y, minZ: v.z, maxZ: v.z };
      } else {
        const b = partBounds[pKey];
        b.minX = Math.min(b.minX, v.x);
        b.maxX = Math.max(b.maxX, v.x);
        b.minY = Math.min(b.minY, v.y);
        b.maxY = Math.max(b.maxY, v.y);
        b.minZ = Math.min(b.minZ, v.z);
        b.maxZ = Math.max(b.maxZ, v.z);
      }
    });

    const pivots = {
      body: { x: 0, y: minY, z: 0 },
      head: partBounds.head ? { x: 0, y: partBounds.head.minY, z: 0 } : { x: 0, y: minY + 3, z: 0 },
      armL: partBounds.armL ? { x: partBounds.armL.minX, y: partBounds.armL.maxY, z: 0 } : { x: 1.5, y: minY + 3, z: 0 },
      armR: partBounds.armR ? { x: partBounds.armR.maxX, y: partBounds.armR.maxY, z: 0 } : { x: -1.5, y: minY + 3, z: 0 },
      legL: partBounds.legL ? { x: partBounds.legL.minX, y: partBounds.legL.maxY + 0.5, z: 0 } : { x: 0.7, y: minY + 1, z: 0 },
      legR: partBounds.legR ? { x: partBounds.legR.maxX, y: partBounds.legR.maxY + 0.5, z: 0 } : { x: -0.7, y: minY + 1, z: 0 },
    };

    Object.keys(parts).forEach((k) => {
      const pv = pivots[k];
      parts[k].position.set(pv.x, pv.y - minY + 0.5, pv.z);
      modelWrap.add(parts[k]);
    });

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const allMats = [];

    voxels.forEach((v) => {
      const pKey = resolvePartKey(v.part, parts);
      const pv = pivots[pKey];
      const mat = createCharacterVoxelMaterial(v);
      allMats.push(mat);
      const mesh = new THREE.Mesh(boxGeo, mat);
      mesh.position.set(v.x - pv.x, v.y - pv.y, v.z - pv.z);
      parts[pKey].add(mesh);
    });

    // 발밑 팀 링 표시
    const ringGeo = new THREE.RingGeometry(0.55, 0.74, 20);
    const ringMat = new THREE.MeshBasicMaterial({
      color: teamCfg.colorInt,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
    });
    const teamRing = new THREE.Mesh(ringGeo, ringMat);
    teamRing.rotation.x = -Math.PI / 2;
    teamRing.position.y = 0.06;
    root.add(teamRing);

    const charWorldHeight = (maxY - minY + 1) * scale;

    const occludedMarker = isHuman ? createOccludedMarkerSprite(teamCfg.colorHex) : null;
    if (occludedMarker) {
      occludedMarker.position.set(0, charWorldHeight * 0.55, 0);
      root.add(occludedMarker);
    }

    const nameSprite = createTextSprite(nickname, teamCfg.colorHex, teamCfg.badgeBg, {
      fontSize: 23,
      scaleX: 1.65,
      scaleY: 0.43,
      opacity: 0.68,
    });
    nameSprite.position.set(0, charWorldHeight + 0.56, 0);
    root.add(nameSprite);

    const ouchSprite = createTextSprite("💥 아야!", "#fef08a", "rgba(220, 38, 38, 0.86)", {
      fontSize: 32,
      scaleX: 2.1,
      scaleY: 0.58,
      opacity: 0.95,
    });
    ouchSprite.position.set(0, charWorldHeight + 1.25, 0);
    ouchSprite.visible = false;
    root.add(ouchSprite);

    let animPhase = Math.random() * 10;

    return {
      root,
      modelWrap,
      parts,
      nameSprite,
      ouchSprite,
      teamRing,
      setOccluded(occluded) {
        if (occludedMarker) occludedMarker.visible = occluded;
      },
      setGhost(isGhost) {
        allMats.forEach((m) => {
          const baseT = Boolean(m.userData.baseTransparent);
          const baseO = typeof m.userData.baseOpacity === "number" ? m.userData.baseOpacity : 1.0;
          m.transparent = isGhost ? true : baseT;
          m.opacity = isGhost ? Math.min(0.35, baseO) : baseO;
          m.needsUpdate = true;
        });
        teamRing.material.opacity = isGhost ? 0.25 : 0.65;
      },
      setBlink(visible) {
        modelWrap.visible = visible;
      },
      animate(dt, { speed, isReloading, throwAnimTimer, isGhost, bananaStunTimer }) {
        animPhase += dt * (speed > 0.3 ? 11.5 : 2.5);

        if (isGhost) {
          modelWrap.position.y = Math.sin(animPhase * 1.4) * 0.22 + 0.35;
          parts.armL.rotation.x = -0.5;
          parts.armR.rotation.x = -0.5;
          parts.legL.rotation.x = 0.25;
          parts.legR.rotation.x = -0.25;
          return;
        }

        modelWrap.position.y = isReloading ? -0.28 : 0;

        if (bananaStunTimer > 0) {
          modelWrap.rotation.y += dt * 14;
        } else {
          modelWrap.rotation.y = 0;
        }

        if (isReloading) {
          parts.body.rotation.x = 0.35;
          parts.armL.rotation.x = -1.1 + Math.sin(animPhase * 2.5) * 0.25;
          parts.armR.rotation.x = -1.1 - Math.sin(animPhase * 2.5) * 0.25;
          parts.legL.rotation.x = 0;
          parts.legR.rotation.x = 0;
        } else {
          parts.body.rotation.x = 0;
          const swing = speed > 0.3 ? Math.sin(animPhase) * 0.7 : 0;
          parts.legL.rotation.x = swing;
          parts.legR.rotation.x = -swing;
          parts.armL.rotation.x = -swing * 0.75;
          if (throwAnimTimer > 0) {
            parts.armR.rotation.x = -2.2 * (throwAnimTimer / 0.28);
          } else {
            parts.armR.rotation.x = swing * 0.75;
          }
        }
      },
    };
  }

  // 고디테일 깃발 텍스처 생성 (팀 컬러 그라데이션 + 테두리 장식 + 중앙 문양 + 깃발봉 연결부 아일렛)
  function createFlagTexture(teamCfg) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 320;
    const ctx = canvas.getContext("2d");

    const isYellow = teamCfg.colorHex.toLowerCase().includes("fde") || teamCfg.name.includes("노랑");
    const grad = ctx.createLinearGradient(0, 0, 512, 320);
    if (isYellow) {
      grad.addColorStop(0, "#f59e0b");
      grad.addColorStop(0.55, "#facc15");
      grad.addColorStop(1, "#fef08a");
    } else {
      grad.addColorStop(0, "#6d28d9");
      grad.addColorStop(0.55, "#9333ea");
      grad.addColorStop(1, "#c084fc");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 320);

    // 대각선 패브릭 패턴
    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    for (let i = -320; i < 640; i += 44) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 20, 0);
      ctx.lineTo(i + 180, 320);
      ctx.lineTo(i + 160, 320);
      ctx.closePath();
      ctx.fill();
    }

    // 위·아래 금빛/흰빛 테두리 띠
    ctx.fillStyle = isYellow ? "rgba(120, 53, 15, 0.28)" : "rgba(253, 224, 71, 0.85)";
    ctx.fillRect(28, 12, 472, 14);
    ctx.fillRect(28, 294, 472, 14);

    // 바깥 점선 스티치
    ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.strokeRect(36, 34, 456, 252);
    ctx.setLineDash([]);

    // 왼쪽 깃발봉 연결 슬리브 (보강 천 + 금속 아일렛 고리)
    ctx.fillStyle = isYellow ? "#92400e" : "#3b0764";
    ctx.fillRect(0, 0, 28, 320);
    [52, 160, 268].forEach((gy) => {
      ctx.beginPath();
      ctx.arc(14, gy, 9, 0, Math.PI * 2);
      ctx.fillStyle = "#fde68a";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(14, gy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = "#1e293b";
      ctx.fill();
    });

    // 중앙 엠블럼 (방패 원형 + 눈꽃/별 문양)
    const cx = 276;
    const cy = 160;
    ctx.beginPath();
    ctx.arc(cx, cy, 78, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(15, 23, 42, 0.24)";
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = isYellow ? "#fffbeb" : "#fef08a";
    ctx.stroke();

    // 6갈래 눈꽃 결정 문양
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 8;
    ctx.lineCap = "round";
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -52);
      ctx.moveTo(0, -28);
      ctx.lineTo(-14, -40);
      ctx.moveTo(0, -28);
      ctx.lineTo(14, -40);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fillStyle = isYellow ? "#fef08a" : "#e9d5ff";
    ctx.fill();
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    return tex;
  }

  function buildFlagObject(teamCfg, groundY) {
    const group = new THREE.Group();
    group.position.set(teamCfg.flagPos.x, groundY + 0.5, teamCfg.flagPos.z);

    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.72, roughness: 0.24 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.6, roughness: 0.26 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.75, metalness: 0.15 });

    // 1. 2단 받침대 (석재 베이스 + 금빛 테두리 링)
    const pedBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.9, 0.34, 8), stoneMat);
    pedBottom.position.y = 0.17;
    group.add(pedBottom);

    const pedTop = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.62, 0.28, 8), stoneMat);
    pedTop.position.y = 0.46;
    group.add(pedTop);

    const pedCollar = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 8, 16), goldMat);
    pedCollar.rotation.x = Math.PI / 2;
    pedCollar.position.y = 0.6;
    group.add(pedCollar);

    // 2. 깃발봉 (금속 기둥 + 중간 장식 링)
    const poleHeight = 7.4;
    const poleRadiusTop = 0.12;
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(poleRadiusTop, 0.18, poleHeight, 12),
      poleMat
    );
    pole.position.y = poleHeight * 0.5 + 0.3;
    group.add(pole);

    // 꼭대기 금빛 받침 + 팀 컬러 크리스탈 피니얼
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.15, 0.2, 12), goldMat);
    topCap.position.y = 7.75;
    group.add(topCap);

    const finial = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.38, 1),
      new THREE.MeshStandardMaterial({
        color: teamCfg.colorInt,
        emissive: teamCfg.colorInt,
        emissiveIntensity: 0.65,
        metalness: 0.3,
        roughness: 0.2,
      })
    );
    finial.position.y = 8.15;
    group.add(finial);

    // 3. 깃발봉-깃발 연결 클립/링 (상·중·하 3개 금빛 고리가 깃발봉을 감싸며 깃발을 단단히 고정)
    const flagW = 3.1;
    const flagH = 1.9;
    const flagCenterY = 6.55;
    [flagCenterY + flagH * 0.4, flagCenterY, flagCenterY - flagH * 0.4].forEach((ry) => {
      const clipRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.045, 8, 16), goldMat);
      clipRing.rotation.x = Math.PI / 2;
      clipRing.position.y = ry;
      group.add(clipRing);
    });

    // 4. 다중 세그먼트 펄럭이는 깃발 천 (왼쪽 x=0 변이 깃발봉 표면에 정확히 고정됨)
    const clothGeo = new THREE.PlaneGeometry(flagW, flagH, 18, 8);
    // PlaneGeometry의 기본 x 범위 [-flagW/2, +flagW/2]를 [0, flagW]로 이동시켜 왼쪽 끝(x=0)을 깃발봉에 밀착
    clothGeo.translate(flagW * 0.5, 0, 0);
    const posAttr = clothGeo.attributes.position;
    const basePositions = new Float32Array(posAttr.array.length);
    basePositions.set(posAttr.array);

    const flagTex = createFlagTexture(teamCfg);
    const clothMat = new THREE.MeshStandardMaterial({
      map: flagTex,
      side: THREE.DoubleSide,
      roughness: 0.42,
      metalness: 0.08,
      emissive: new THREE.Color(teamCfg.colorInt),
      emissiveIntensity: 0.14,
    });

    const cloth = new THREE.Mesh(clothGeo, clothMat);
    // 깃발봉 반지름(0.12)에 딱 붙도록 x = 0.11 위치에 배치 -> 깃발봉과 틈 없이 완전히 연결!
    cloth.position.set(0.11, flagCenterY, 0);
    group.add(cloth);

    // 점령 구역 링 & 빛 기둥
    const capRadius = window.GameConfig.FLAG_CAPTURE_RADIUS;
    const zoneRing = new THREE.Mesh(
      new THREE.RingGeometry(capRadius - 0.32, capRadius, 40),
      new THREE.MeshBasicMaterial({
        color: teamCfg.colorInt,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.65,
      })
    );
    zoneRing.rotation.x = -Math.PI / 2;
    zoneRing.position.y = 0.08;
    group.add(zoneRing);

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.72, 22, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: teamCfg.colorInt,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beacon.position.y = 11.2;
    group.add(beacon);

    return {
      group,
      cloth,
      zoneRing,
      update(t) {
        // u=0(깃발봉 연결부)에서는 변위가 정확히 0이므로 깃발봉에 완벽히 붙어 있고,
        // 끝자락(u=1)으로 갈수록 바람에 자연스럽게 펄럭임
        const arr = posAttr.array;
        for (let i = 0; i < posAttr.count; i++) {
          const i3 = i * 3;
          const bx = basePositions[i3];
          const by = basePositions[i3 + 1];
          const u = bx / flagW; // 0 (pole) -> 1 (fly edge)
          if (u <= 0.001) {
            arr[i3] = bx;
            arr[i3 + 1] = by;
            arr[i3 + 2] = 0;
          } else {
            const amp = Math.pow(u, 1.35);
            const waveZ =
              Math.sin(t * 5.2 - u * 4.4) * 0.34 * amp +
              Math.sin(t * 2.9 - u * 2.2 + by * 0.75) * 0.11 * u;
            const waveY = Math.sin(t * 4.1 - u * 3.2) * 0.08 * amp;
            const pullX = (1 - Math.cos(Math.min(0.7, u * 0.48))) * 0.24;
            arr[i3] = bx - pullX;
            arr[i3 + 1] = by + waveY;
            arr[i3 + 2] = waveZ;
          }
        }
        posAttr.needsUpdate = true;
        clothGeo.computeVertexNormals();

        finial.rotation.y = t * 1.4;
        zoneRing.material.opacity = 0.45 + Math.sin(t * 3.5) * 0.22;
      },
    };
  }

  // 고디테일 보물상자 목재/황금 판자 텍스처
  function createChestWoodTexture(isGolden) {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = isGolden ? "#eab308" : "#78350f";
    ctx.fillRect(0, 0, 128, 128);

    // 가로 판자 결 & 틈새 음영
    const plankCount = 4;
    const ph = 128 / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const y = i * ph;
      ctx.fillStyle = isGolden
        ? (i % 2 === 0 ? "#facc15" : "#d97706")
        : (i % 2 === 0 ? "#92400e" : "#7c2d12");
      ctx.fillRect(0, y + 2, 128, ph - 4);

      // 나뭇결/장식 줄무늬
      ctx.fillStyle = isGolden ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.14)";
      ctx.fillRect(0, y + ph * 0.45, 128, 3);

      // 판자 경계선
      ctx.fillStyle = isGolden ? "#a16207" : "#451a03";
      ctx.fillRect(0, y, 128, 3);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    return tex;
  }

  function buildChestObject(x, groundY, z, isGolden = false) {
    const group = new THREE.Group();
    group.position.set(x, groundY + 0.5, z);

    const woodTex = createChestWoodTexture(isGolden);
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: isGolden ? 0.28 : 0.62,
      metalness: isGolden ? 0.58 : 0.08,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: isGolden ? 0xfef08a : 0xf59e0b,
      roughness: 0.28,
      metalness: 0.72,
    });
    const darkIronMat = new THREE.MeshStandardMaterial({
      color: isGolden ? 0xd97706 : 0x334155,
      roughness: 0.4,
      metalness: 0.68,
    });
    const innerMat = new THREE.MeshStandardMaterial({ color: 0x1e1b18, roughness: 0.9 });

    const W = 1.24;
    const H = 0.66;
    const D = 0.88;

    // 1. 상자 본체 + 내부 어두운 바닥
    const base = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), woodMat);
    base.position.y = H * 0.5;
    group.add(base);

    const innerRim = new THREE.Mesh(new THREE.BoxGeometry(W - 0.14, 0.06, D - 0.14), innerMat);
    innerRim.position.y = H + 0.01;
    group.add(innerRim);

    // 내부 보물(황금 동전 & 얼음 보석) - 뚜껑이 열리면 보임
    const treasureGroup = new THREE.Group();
    const coinMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.45,
      metalness: 0.8,
      roughness: 0.2,
    });
    const gemMat = new THREE.MeshStandardMaterial({
      color: isGolden ? 0xf43f5e : 0x38bdf8,
      emissive: isGolden ? 0xf43f5e : 0x38bdf8,
      emissiveIntensity: 0.6,
      roughness: 0.15,
      metalness: 0.2,
    });
    const coinMound = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 0.16, 10), coinMat);
    coinMound.position.set(0, H + 0.05, 0);
    treasureGroup.add(coinMound);
    [-0.24, 0.22, 0].forEach((gx, idx) => {
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), gemMat);
      gem.position.set(gx, H + 0.14 + (idx === 2 ? 0.05 : 0), idx === 1 ? 0.12 : -0.08);
      treasureGroup.add(gem);
    });
    group.add(treasureGroup);

    // 2. 모서리 보강 기둥 4개 + 하단/상단 금속 띠 + 리벳
    const cornerOffsets = [
      [-W * 0.5, -D * 0.5],
      [W * 0.5, -D * 0.5],
      [-W * 0.5, D * 0.5],
      [W * 0.5, D * 0.5],
    ];
    cornerOffsets.forEach(([cx, cz]) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, H + 0.04, 0.11), metalMat);
      post.position.set(cx * 0.96, H * 0.5, cz * 0.96);
      group.add(post);
    });

    const bottomBand = new THREE.Mesh(new THREE.BoxGeometry(W + 0.05, 0.09, D + 0.05), darkIronMat);
    bottomBand.position.y = 0.05;
    group.add(bottomBand);

    const topBand = new THREE.Mesh(new THREE.BoxGeometry(W + 0.06, 0.08, D + 0.06), metalMat);
    topBand.position.y = H - 0.02;
    group.add(topBand);

    // 측면 손잡이 고리 (좌/우)
    [-1, 1].forEach((side) => {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.028, 6, 12), metalMat);
      handle.rotation.y = Math.PI / 2;
      handle.position.set(side * (W * 0.5 + 0.03), H * 0.52, 0);
      group.add(handle);
    });

    // 정면 자물쇠 플레이트 & 열쇠구멍
    const lockPlate = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.08), metalMat);
    lockPlate.position.set(0, H - 0.06, D * 0.5 + 0.02);
    group.add(lockPlate);

    const keyhole = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.11, 0.09), darkIronMat);
    keyhole.position.set(0, H - 0.08, D * 0.5 + 0.03);
    group.add(keyhole);

    // 3. 뒤쪽 경첩 기준 아치형(배럴) 뚜껑 그룹
    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, H, -D * 0.5);
    group.add(lidPivot);

    const lidRadius = D * 0.5;
    const archGeo = new THREE.CylinderGeometry(lidRadius, lidRadius, W, 14, 1, false, 0, Math.PI);
    archGeo.rotateZ(Math.PI / 2);
    archGeo.rotateY(Math.PI / 2);
    const lidArch = new THREE.Mesh(archGeo, woodMat);
    lidArch.position.set(0, 0, D * 0.5);
    lidPivot.add(lidArch);

    // 뚜껑 금속 아치 밴드 3개 (좌, 중, 우)
    [-W * 0.45, 0, W * 0.45].forEach((bx) => {
      const strapGeo = new THREE.CylinderGeometry(lidRadius + 0.03, lidRadius + 0.03, 0.1, 14, 1, false, 0, Math.PI);
      strapGeo.rotateZ(Math.PI / 2);
      strapGeo.rotateY(Math.PI / 2);
      const strap = new THREE.Mesh(strapGeo, metalMat);
      strap.position.set(bx, 0, D * 0.5);
      lidPivot.add(strap);
    });

    // 뚜껑 앞 걸쇠 & 뒤 경첩
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.08), metalMat);
    latch.position.set(0, 0.06, D + 0.03);
    lidPivot.add(latch);

    [-0.36, 0.36].forEach((hx) => {
      const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.08), darkIronMat);
      hinge.position.set(hx, 0.02, -0.02);
      lidPivot.add(hinge);
    });

    // 4. 바닥 발광 링 & 상단 부유 크리스탈 마커 (멀리서도 잘 보임)
    const glow = new THREE.Mesh(
      new THREE.RingGeometry(0.72, 1.0, 24),
      new THREE.MeshBasicMaterial({
        color: isGolden ? 0xfef08a : 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.65,
      })
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.06;
    group.add(glow);

    const floatSpark = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 0),
      new THREE.MeshBasicMaterial({
        color: isGolden ? 0xfef08a : 0x7dd3fc,
        transparent: true,
        opacity: 0.85,
      })
    );
    floatSpark.position.y = 1.45;
    group.add(floatSpark);

    return {
      group,
      lid: lidPivot,
      glow,
      setOpened() {
        lidPivot.rotation.x = -1.55;
        glow.visible = false;
        floatSpark.visible = false;
        treasureGroup.visible = false;
        woodMat.color.setHex(0x64748b);
        metalMat.color.setHex(0x94a3b8);
        metalMat.metalness = 0.25;
      },
      update(t, opened) {
        if (!opened) {
          group.rotation.y = Math.sin(t * 1.6) * 0.14;
          glow.scale.setScalar(1 + Math.sin(t * 4) * 0.09);
          floatSpark.position.y = 1.48 + Math.sin(t * 3.8) * 0.16;
          floatSpark.rotation.y = t * 2.4;
        }
      },
    };
  }

  function buildBananaMesh() {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const peel = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.22), mat);
      peel.position.set(Math.cos(a) * 0.22, 0.1, Math.sin(a) * 0.22);
      peel.rotation.y = -a;
      peel.rotation.z = -0.25;
      group.add(peel);
    }
    return group;
  }

  function buildSnowShieldMesh(teamColorInt) {
    const group = new THREE.Group();
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 2.2, 0.7),
      new THREE.MeshLambertMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.92 })
    );
    wall.position.y = 1.1;
    group.add(wall);

    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(3.5, 0.26, 0.76),
      new THREE.MeshBasicMaterial({ color: teamColorInt })
    );
    trim.position.y = 2.22;
    group.add(trim);
    return group;
  }

  function buildBlizzardMesh() {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xf1f5f9,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    for (let i = 0; i < 8; i++) {
      const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1 + (i % 3) * 0.5), mat);
      const a = (i / 8) * Math.PI * 2;
      puff.position.set(Math.cos(a) * 2.1, 1.5 + (i % 2) * 1.1, Math.sin(a) * 2.1);
      group.add(puff);
    }
    return group;
  }

  function createParticleSystem(scene) {
    const active = [];
    const geo = new THREE.BoxGeometry(0.22, 0.22, 0.22);

    return {
      burst(pos, count = 12, colorHex = 0xffffff, speedScale = 1.0, sizeScale = 1.0) {
        const mat = new THREE.MeshBasicMaterial({ color: colorHex });
        for (let i = 0; i < count; i++) {
          const m = new THREE.Mesh(geo, mat);
          m.position.copy(pos);
          m.scale.setScalar(sizeScale * (0.7 + Math.random() * 0.7));
          scene.add(m);
          active.push({
            mesh: m,
            vx: (Math.random() - 0.5) * 9 * speedScale,
            vy: (Math.random() * 6 + 2.5) * speedScale,
            vz: (Math.random() - 0.5) * 9 * speedScale,
            life: 0.45 + Math.random() * 0.35,
            maxLife: 0.8,
          });
        }
      },
      update(dt) {
        for (let i = active.length - 1; i >= 0; i--) {
          const p = active[i];
          p.life -= dt;
          if (p.life <= 0) {
            scene.remove(p.mesh);
            active.splice(i, 1);
            continue;
          }
          p.vy -= 18 * dt;
          p.mesh.position.x += p.vx * dt;
          p.mesh.position.y += p.vy * dt;
          p.mesh.position.z += p.vz * dt;
          p.mesh.rotation.x += dt * 6;
          p.mesh.rotation.y += dt * 6;
          p.mesh.scale.multiplyScalar(0.97);
        }
      },
    };
  }

  function createAmbientSnow(scene) {
    const count = 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 120;
      positions[i * 3 + 1] = Math.random() * 34 + 4;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 120;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.32, transparent: true, opacity: 0.75 });
    const pts = new THREE.Points(geo, mat);
    scene.add(pts);
    return {
      update(dt) {
        const arr = geo.attributes.position.array;
        for (let i = 0; i < count; i++) {
          arr[i * 3 + 1] -= dt * 2.8;
          arr[i * 3] += Math.sin(arr[i * 3 + 1] * 0.4) * dt * 0.5;
          if (arr[i * 3 + 1] < 2) arr[i * 3 + 1] = 36;
        }
        geo.attributes.position.needsUpdate = true;
      },
    };
  }

  return {
    buildMapMeshes,
    buildCharacterRig,
    buildFlagObject,
    buildChestObject,
    buildBananaMesh,
    buildSnowShieldMesh,
    buildBlizzardMesh,
    createParticleSystem,
    createAmbientSnow,
  };
})();
