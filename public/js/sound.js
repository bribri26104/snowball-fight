// Web Audio API 기반 경량 프로시저럴 효과음 모듈 (외부 음원 파일 없이 오프라인 동작)
window.SoundFX = (() => {
  let ctx = null;
  let muted = false;

  function ensureCtx() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone(freqStart, freqEnd, duration, type = "sine", vol = 0.14) {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playNoise(duration, vol = 0.12, highpass = 600) {
    const c = ensureCtx();
    if (!c) return;
    const bufferSize = Math.floor(c.sampleRate * duration);
    const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const src = c.createBufferSource();
    src.buffer = buffer;
    const filter = c.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = highpass;
    const gain = c.createGain();
    gain.gain.value = vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(c.destination);
    src.start();
  }

  return {
    toggleMute() {
      muted = !muted;
      return muted;
    },
    isMuted() {
      return muted;
    },
    throwSnow() {
      playTone(460, 190, 0.13, "triangle", 0.14);
      playNoise(0.09, 0.08, 1200);
    },
    throwGiant() {
      playTone(220, 75, 0.25, "sawtooth", 0.16);
      playNoise(0.18, 0.12, 400);
    },
    snowSplat() {
      playNoise(0.14, 0.14, 900);
      playTone(180, 90, 0.1, "sine", 0.09);
    },
    hitPlayer() {
      playTone(620, 260, 0.18, "square", 0.12);
      playNoise(0.16, 0.15, 700);
    },
    hitSuccess() {
      playTone(659, 880, 0.11, "triangle", 0.16);
      setTimeout(() => playTone(880, 1318, 0.18, "triangle", 0.17), 75);
      setTimeout(() => playTone(1318, 1568, 0.14, "sine", 0.11), 150);
    },
    reloadPack() {
      playNoise(0.12, 0.09, 1400);
      playTone(320, 480, 0.12, "triangle", 0.09);
    },
    reloadDone() {
      playTone(523, 784, 0.16, "sine", 0.12);
    },
    openChest() {
      playTone(523, 659, 0.12, "triangle", 0.15);
      setTimeout(() => playTone(659, 1046, 0.22, "triangle", 0.15), 90);
    },
    bananaSlip() {
      playTone(880, 280, 0.24, "sine", 0.14);
      setTimeout(() => playTone(320, 760, 0.2, "sine", 0.12), 140);
    },
    speedBoost() {
      playTone(350, 920, 0.26, "sawtooth", 0.1);
    },
    captureTick() {
      playTone(740, 820, 0.09, "sine", 0.08);
    },
    victory() {
      const notes = [523, 659, 784, 1046];
      notes.forEach((n, i) => {
        setTimeout(() => playTone(n, n * 1.02, 0.28, "triangle", 0.16), i * 130);
      });
    },
  };
})();
