// 게임 전역 설정 및 밸런스 상수 (추후 온라인 멀티플레이 서버와 공유할 규격)
window.GameConfig = {
  MATCH_DURATION: 300, // 5분 (초)
  FEVER_TIME_REMAINING: 60, // 종료 1분 전 피버 타임 (황금 보물상자 + 점령/부활 가속)
  FLAG_CAPTURE_TIME: 5.0, // 깃발 점령 유지 시간 (초)
  FLAG_CAPTURE_RADIUS: 4.2, // 깃발 점령 반경 (블록)
  GHOST_DURATION: 10.0, // 피격 후 유령 상태 지속 시간 (초)
  RESPAWN_INVULN_TIME: 2.0, // 부활 직후 무적 시간 (초)
  GHOST_ROAM_RADIUS: 11.0, // 유령 상태에서 자기 팀 깃발 근처 이동 가능 반경

  // 캐릭터 이동 및 물리 (기본 이동 속도 15% 하향: 8.6 -> 7.3)
  PLAYER_SCALE: 0.28, // 7~9복셀 캐릭터가 맵 약 2.0~2.4블록 크기로 보이도록 축소
  MOVE_SPEED: 7.3,
  BOOST_MULTIPLIER: 1.5,
  RELOAD_MOVE_MULTIPLIER: 0.55,
  JUMP_VELOCITY: 10.8,
  GRAVITY: 28.0,
  ICE_FRICTION: 0.94, // 얼음 위 미끄러짐 관성

  // 눈덩이
  BASE_AMMO: 2,
  RELOAD_DURATION: 1.35, // 바닥에서 눈 보충 소요 시간 (초)
  THROW_COOLDOWN: 0.36,
  RAPID_THROW_COOLDOWN: 0.16,
  SNOWBALL_SPEED: 25.5,
  SNOWBALL_GRAVITY: 18.0,
  SNOWBALL_HIT_RADIUS: 1.15,
  GIANT_SNOWBALL_RADIUS: 3.4, // 거대 눈덩이 범위 폭발 반경

  // 팀 정의 (닉네임 배경 투명도 상향)
  TEAMS: {
    yellow: {
      id: "yellow",
      name: "노랑 팀",
      colorHex: "#fde047",
      colorInt: 0xfde047,
      accentHex: "#facc15",
      badgeBg: "rgba(113, 63, 18, 0.34)",
      flagPos: { x: 45, z: 0 },
      spawns: [
        { x: 35, z: -4 },
        { x: 35, z: 4 },
        { x: 38, z: -7 },
        { x: 38, z: 7 },
        { x: 41, z: -5 },
        { x: 41, z: 5 },
      ],
    },
    purple: {
      id: "purple",
      name: "보라 팀",
      colorHex: "#c084fc",
      colorInt: 0xc084fc,
      accentHex: "#a855f7",
      badgeBg: "rgba(59, 7, 100, 0.34)",
      flagPos: { x: -46, z: 0 },
      spawns: [
        { x: -36, z: -4 },
        { x: -36, z: 4 },
        { x: -39, z: -7 },
        { x: -39, z: 7 },
        { x: -42, z: -5 },
        { x: -42, z: 5 },
      ],
    },
  },

  // 양 진영 대칭 일회용 보물상자 12개 (보라 6개 + 노랑 6개)
  CHEST_POSITIONS: [
    // 보라 진영 6개
    { id: "chest_p1", x: -28, z: -16, side: "purple" },
    { id: "chest_p2", x: -28, z: 15, side: "purple" },
    { id: "chest_p3", x: -16, z: -28, side: "purple" },
    { id: "chest_p4", x: -16, z: 27, side: "purple" },
    { id: "chest_p5", x: -38, z: -22, side: "purple" },
    { id: "chest_p6", x: -38, z: 21, side: "purple" },
    // 노랑 진영 6개 (180도 대칭)
    { id: "chest_y1", x: 27, z: 15, side: "yellow" },
    { id: "chest_y2", x: 27, z: -16, side: "yellow" },
    { id: "chest_y3", x: 15, z: 27, side: "yellow" },
    { id: "chest_y4", x: 15, z: -28, side: "yellow" },
    { id: "chest_y5", x: 37, z: 21, side: "yellow" },
    { id: "chest_y6", x: 37, z: -22, side: "yellow" },
  ],

  // 피버 타임 중앙 황금 보물상자 2개
  GOLDEN_CHEST_POSITIONS: [
    { id: "chest_gold_1", x: -5, z: 0, golden: true },
    { id: "chest_gold_2", x: 4, z: 0, golden: true },
  ],

  // 아이템 정의 (구상 4종 + 기획안 추천 2종)
  ITEMS: {
    rapid6: {
      id: "rapid6",
      name: "눈 6연발",
      icon: "❄️",
      desc: "즉시 눈덩이 6발 충전 + 빠른 연사!",
      color: "#38bdf8",
    },
    giant: {
      id: "giant",
      name: "거대 눈덩이",
      icon: "☃️",
      desc: "다음 1발이 거대해져 주변 적을 한 번에 명중!",
      color: "#e0f2fe",
    },
    banana: {
      id: "banana",
      name: "바나나 설치",
      icon: "🍌",
      desc: "바닥에 바나나 설치! 밟은 적은 2.5초 빙글빙글!",
      color: "#facc15",
    },
    speed: {
      id: "speed",
      name: "빠르게 달리기",
      icon: "⚡",
      desc: "7초간 이동 속도 1.5배 부스트!",
      color: "#fb923c",
    },
    shield: {
      id: "shield",
      name: "눈사람 방패",
      icon: "🛡️",
      desc: "앞에 5초간 눈덩이를 막아주는 임시 눈벽 설치!",
      color: "#93c5fd",
    },
    blizzard: {
      id: "blizzard",
      name: "눈보라 탄",
      icon: "🌨️",
      desc: "전방에 4초간 하얀 눈보라 안개 생성!",
      color: "#cbd5e1",
    },
  },

  BOT_NAMES: [
    "눈송이", "겨울곰", "펭귄왕", "호빵맨", "붕어빵",
    "군고구마", "눈사람", "썰매꾼", "산타요정", "루돌프",
    "얼음별", "솜사탕", "겨울토끼", "고드름", "핫초코",
  ],
};
