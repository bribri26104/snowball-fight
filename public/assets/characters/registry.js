// 캐릭터 등록 및 추가 Voxel Studio JSON 캐릭터 런타임 불러오기 모듈
window.GAME_ASSETS = window.GAME_ASSETS || { maps: {}, characters: [] };

window.CharacterRegistry = {
  getAll() {
    return window.GAME_ASSETS.characters || [];
  },

  getById(id) {
    const list = this.getAll();
    return list.find((c) => c.id === id) || list[0] || null;
  },

  // 복셀 스튜디오에서 저장한 새 캐릭터 JSON 파일을 대기실에서 바로 추가 테스트할 수 있도록 지원
  registerFromJson(fileName, jsonData) {
    if (!jsonData || !Array.isArray(jsonData.voxels) || jsonData.voxels.length === 0) {
      throw new Error("유효한 복셀 캐릭터 JSON 파일이 아닙니다.");
    }
    const cleanName = fileName
      .replace(/voxel_creature\.json$/i, "")
      .replace(/\.json$/i, "")
      .trim() || "새 캐릭터";
    const id = "custom_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
    const cleanVoxels = jsonData.voxels.map((v) => ({
      x: v.x,
      y: v.y,
      z: v.z,
      color: v.color || "#ffffff",
      type: v.type || "solid",
      part: v.part || "body",
    }));
    const entry = {
      id,
      name: cleanName,
      icon: "⛄",
      desc: "복셀 스튜디오에서 불러온 캐릭터",
      voxels: cleanVoxels,
    };
    window.GAME_ASSETS.characters.push(entry);
    return entry;
  },
};
