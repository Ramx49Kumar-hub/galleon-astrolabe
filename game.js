(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const hudTitleEl = document.getElementById("hud-title");
  const levelEl = document.getElementById("level-val");
  const scoreEl = document.getElementById("score-val");
  const beaconsEl = document.getElementById("beacons-val");
  const speedEl = document.getElementById("speed-val");
  const headingEl = document.getElementById("heading-val");
  const hullEl = document.getElementById("hull-val");
  const startOverlay = document.getElementById("start-overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDesc = document.getElementById("overlay-desc");
  const startBtn = document.getElementById("start-btn");
  const muteBtn = document.getElementById("mute-btn");
  const pauseBtn = document.getElementById("pause-btn");
  const restartBtn = document.getElementById("restart-btn");

  let width = 0;
  let height = 0;
  let dpr = 1;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);
  resize();

  const keys = new Set();
  const mouse = { down: false, x: width / 2, y: height / 2 };

  canvas.addEventListener("mousedown", (e) => {
    if (e.button === 0) {
      mouse.down = true;
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    } else if (e.button === 2 && gameRunning) {
      triggerPulse();
    }
  });
  window.addEventListener("mousemove", (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
  });
  window.addEventListener("mouseup", () => {
    mouse.down = false;
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
      e.preventDefault();
    }
    keys.add(e.code);
    if (e.code === "Space" && gameRunning) {
      e.preventDefault();
      triggerPulse();
    }
    if ((e.code === "Escape" || e.code === "KeyP") && (gameRunning || isPaused)) {
      togglePause();
    }
    if (e.code === "KeyM") {
      toggleMute();
    }
    if (e.code === "KeyR") {
      isPaused = false;
      resetGame();
      gameRunning = true;
      startOverlay.classList.add("hidden");
    }
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));

  let gameRunning = false;
  let isPaused = false;
  let time = 0;
  let score = 0;
  let level = 1;
  const MAX_LEVEL = 5;
  const LEVEL_NAMES = [
    "Calm Shoals",
    "Tradewind Straits",
    "Starlight Archipelago",
    "Maelstrom Reach",
    "Astrolabe Abyss",
  ];
  const LEVEL_PALETTES = [
    ["#050d1a", "#08182e", "#0b223d"],
    ["#05111e", "#0a2033", "#0f2e47"],
    ["#070d1f", "#0d1a3a", "#14274f"],
    ["#090d1a", "#14182e", "#1c2240"],
    ["#040812", "#091024", "#101b38"],
  ];
  let shakeTime = 0;
  let bannerText = "";
  let bannerTimer = 0;
  let audioCtx = null;
  let masterGain = null;
  let isMuted = false;
  let musicStarted = false;

  function initAudio() {
    if (!audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      audioCtx = new AudioContext();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = isMuted ? 0 : 1;
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    if (!musicStarted && audioCtx) {
      musicStarted = true;
      const notes = [146.83, 220.0, 261.63, 329.63]; // D3, A3, C4, E4
      let step = 0;
      setInterval(() => {
        if (!gameRunning || isMuted || !audioCtx) return;
        playTone(notes[step % notes.length], 1.4, "sine", 0.025);
        if (step % 4 === 0) {
          playTone(73.42, 2.2, "triangle", 0.02); // D2 bass
        }
        step += 1;
      }, 1600);
    }
  }

  function toggleMute() {
    isMuted = !isMuted;
    if (masterGain && audioCtx) {
      masterGain.gain.setValueAtTime(isMuted ? 0 : 1, audioCtx.currentTime);
    }
    muteBtn.textContent = isMuted ? "Sound: Off" : "Sound: On";
  }

  function showBanner(text, duration = 2.0) {
    bannerText = text;
    bannerTimer = duration;
  }

  function playTone(freq, duration, type = "sine", vol = 0.08) {
    if (!audioCtx || !masterGain) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }

  const wind = {
    angle: -Math.PI / 4,
    speed: 45,
    targetAngle: -Math.PI / 4,
  };

  const ship = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: -Math.PI / 2,
    angularVel: 0,
    sailOpen: 0.4,
    sailVisual: 0.4,
    bank: 0,
    pulseCooldown: 0,
    hull: 100,
    invuln: 0,
    radius: 22,
  };

  const camera = { x: 0, y: 0 };

  const wake = [];
  const particles = [];
  const rings = [];
  const floatingTexts = [];
  let damageFlash = 0;

  function addFloatingText(x, y, text, color = "#f5d77f") {
    floatingTexts.push({ x, y, text, color, life: 1.0, maxLife: 1.0 });
  }
  const stars = Array.from({ length: 140 }, () => ({
    x: (Math.random() - 0.5) * 3000,
    y: (Math.random() - 0.5) * 3000,
    r: 0.7 + Math.random() * 1.6,
    phase: Math.random() * Math.PI * 2,
  }));

  const windRibbons = Array.from({ length: 28 }, () => ({
    x: (Math.random() - 0.5) * 2000,
    y: (Math.random() - 0.5) * 2000,
    len: 50 + Math.random() * 80,
    alpha: 0.08 + Math.random() * 0.14,
  }));

  let waypoint = spawnWaypoint(0, 0);
  const beacons = [];
  const rocks = [];
  const platforms = [];
  const whirlpools = [];

  function spawnBeacons() {
    beacons.length = 0;
    const count = level >= 4 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 160 + Math.random() * 200;
      beacons.push({
        x: waypoint.x + Math.cos(ang) * dist,
        y: waypoint.y + Math.sin(ang) * dist,
        radius: 22,
        lit: false,
      });
    }
  }

  function spawnRocks() {
    rocks.length = 0;
    const count = 18 + level * 8;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 280 + Math.random() * 1850;
      const rx = ship.x + Math.cos(ang) * dist;
      const ry = ship.y + Math.sin(ang) * dist;
      const radius = 24 + Math.random() * 34;
      if (Math.hypot(rx - waypoint.x, ry - waypoint.y) < radius + 90) continue;
      rocks.push({
        x: rx,
        y: ry,
        radius,
        seed: Math.random() * Math.PI * 2,
      });
    }
  }

  function spawnPlatforms() {
    platforms.length = 0;
    const count = 6 + level * 2;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 280 + Math.random() * 1500;
      platforms.push({
        x: ship.x + Math.cos(ang) * dist,
        y: ship.y + Math.sin(ang) * dist,
        radius: 34,
        type: i % 2 === 0 ? "repair" : "boost",
        cooldown: 0,
      });
    }
  }

  function spawnWhirlpools() {
    whirlpools.length = 0;
    const count = 1 + level;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 360 + Math.random() * 1400;
      const wx = ship.x + Math.cos(ang) * dist;
      const wy = ship.y + Math.sin(ang) * dist;
      if (Math.hypot(wx - waypoint.x, wy - waypoint.y) < 160) continue;
      whirlpools.push({
        x: wx,
        y: wy,
        pullRadius: 115,
        coreRadius: 24,
        rot: Math.random() * Math.PI * 2,
      });
    }
  }

  spawnRocks();
  spawnPlatforms();
  spawnWhirlpools();
  spawnBeacons();

  function spawnWaypoint(fromX, fromY) {
    const dist = 420 + Math.random() * 380;
    const ang = Math.random() * Math.PI * 2;
    return {
      x: fromX + Math.cos(ang) * dist,
      y: fromY + Math.sin(ang) * dist,
      radius: 36,
      rot: 0,
    };
  }

  function triggerPulse() {
    if (ship.pulseCooldown > 0) return;
    ship.pulseCooldown = 2.2;
    ship.vx += Math.cos(ship.angle) * 140;
    ship.vy += Math.sin(ship.angle) * 140;
    playTone(220, 0.22, "triangle", 0.09);
    rings.push({ x: ship.x, y: ship.y, r: 16, maxR: 130, life: 0.45, maxLife: 0.45, color: "#f5d77f" });

    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      particles.push({
        x: ship.x,
        y: ship.y,
        vx: Math.cos(a) * (90 + Math.random() * 60),
        vy: Math.sin(a) * (90 + Math.random() * 60),
        life: 0.8,
        maxLife: 0.8,
        color: "#f5d77f",
        size: 2.5,
      });
    }
  }

  function update(dt) {
    time += dt;

    // Gentle wind shift
    if (Math.random() < dt * 0.15) {
      wind.targetAngle += (Math.random() - 0.5) * 0.9;
    }
    wind.angle += (wind.targetAngle - wind.angle) * dt * 0.3;

    if (!gameRunning) {
      camera.x = Math.sin(time * 0.15) * 60;
      camera.y = Math.cos(time * 0.12) * 40;
      return;
    }

    if (ship.pulseCooldown > 0) {
      ship.pulseCooldown = Math.max(0, ship.pulseCooldown - dt);
    }
    if (ship.invuln > 0) {
      ship.invuln = Math.max(0, ship.invuln - dt);
    }
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
    }
    if (bannerTimer > 0) {
      bannerTimer = Math.max(0, bannerTimer - dt);
    }
    if (damageFlash > 0) {
      damageFlash = Math.max(0, damageFlash - dt * 2.5);
    }

    const turnLeft = keys.has("KeyA") || keys.has("ArrowLeft");
    const turnRight = keys.has("KeyD") || keys.has("ArrowRight");
    const sailUp = keys.has("KeyW") || keys.has("ArrowUp");
    const sailDown = keys.has("KeyS") || keys.has("ArrowDown");

    let turnInput = (turnRight ? 1 : 0) - (turnLeft ? 1 : 0);
    if (mouse.down && turnInput === 0) {
      const targetAngle = Math.atan2(mouse.y - height / 2, mouse.x - width / 2);
      const diff = Math.atan2(Math.sin(targetAngle - ship.angle), Math.cos(targetAngle - ship.angle));
      turnInput = Math.max(-1, Math.min(1, diff * 2.2));
      ship.sailOpen = Math.min(1, ship.sailOpen + dt * 1.1);
    }
    ship.angularVel += turnInput * 3.4 * dt;
    ship.angularVel *= Math.pow(0.06, dt);
    ship.angle += ship.angularVel * dt;

    if (sailUp) ship.sailOpen = Math.min(1, ship.sailOpen + dt * 1.1);
    if (sailDown) ship.sailOpen = Math.max(0, ship.sailOpen - dt * 1.4);
    ship.sailVisual += (ship.sailOpen - ship.sailVisual) * Math.min(1, dt * 8);
    ship.bank += (ship.angularVel * 0.14 - ship.bank) * Math.min(1, dt * 7);

    // Wind alignment bonus
    const windAlign = Math.cos(ship.angle - wind.angle);
    const thrust = (170 + Math.max(0, windAlign) * 95) * ship.sailOpen;

    ship.vx += Math.cos(ship.angle) * thrust * dt;
    ship.vy += Math.sin(ship.angle) * thrust * dt;

    // Water drag
    const drag = sailDown ? 0.18 : 0.42;
    ship.vx *= Math.pow(drag, dt);
    ship.vy *= Math.pow(drag, dt);

    ship.x += ship.vx * dt;
    ship.y += ship.vy * dt;

    // Basic circle-to-circle collision with sea rocks
    for (const rock of rocks) {
      const dx = ship.x - rock.x;
      const dy = ship.y - rock.y;
      const dist = Math.hypot(dx, dy);
      const minDist = ship.radius + rock.radius;
      if (dist < minDist && dist > 0.001) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        ship.x += nx * overlap;
        ship.y += ny * overlap;

        const vn = ship.vx * nx + ship.vy * ny;
        if (vn < 0) {
          ship.vx -= 1.55 * vn * nx;
          ship.vy -= 1.55 * vn * ny;
        }

        if (ship.invuln <= 0) {
          ship.hull = Math.max(0, ship.hull - 20);
          ship.invuln = 1.0;
          shakeTime = 0.28;
          damageFlash = 0.45;
          playTone(95, 0.25, "sawtooth", 0.1);
          addFloatingText(ship.x, ship.y - 24, "-20% HULL", "#fda4af");
          hullEl.textContent = `${ship.hull}%`;
          for (let i = 0; i < 16; i++) {
            const a = Math.random() * Math.PI * 2;
            particles.push({
              x: ship.x - nx * ship.radius,
              y: ship.y - ny * ship.radius,
              vx: Math.cos(a) * (60 + Math.random() * 80),
              vy: Math.sin(a) * (60 + Math.random() * 80),
              life: 0.6,
              maxLife: 0.6,
              color: "#fda4af",
              size: 2.5,
            });
          }
          if (ship.hull <= 0) {
            gameRunning = false;
            overlayTitle.textContent = "Hull Breached";
            overlayDesc.textContent = `You charted ${score} celestial ring${score === 1 ? "" : "s"} before the reef claimed your galleon.`;
            startBtn.textContent = "Sail Again";
            startOverlay.classList.remove("hidden");
          }
        }
      }
    }

    // Smooth camera with slight look-ahead
    const targetCamX = ship.x + ship.vx * 0.25;
    const targetCamY = ship.y + ship.vy * 0.25;
    camera.x += (targetCamX - camera.x) * Math.min(1, dt * 4.5);
    camera.y += (targetCamY - camera.y) * Math.min(1, dt * 4.5);

    const speed = Math.hypot(ship.vx, ship.vy);

    // Wake trail & bow spray
    if (speed > 18 && wake.length < 80 && Math.random() < dt * 28) {
      wake.push({
        x: ship.x - Math.cos(ship.angle) * 28,
        y: ship.y - Math.sin(ship.angle) * 28,
        r: 4 + Math.random() * 4,
        life: 1.4,
        maxLife: 1.4,
      });
    }
    if (speed > 95 && particles.length < 180 && Math.random() < dt * 24) {
      const side = Math.random() < 0.5 ? 1 : -1;
      const sprayAng = ship.angle + side * (Math.PI * 0.68);
      particles.push({
        x: ship.x + Math.cos(ship.angle) * 24,
        y: ship.y + Math.sin(ship.angle) * 24,
        vx: Math.cos(sprayAng) * (25 + Math.random() * 35),
        vy: Math.sin(sprayAng) * (25 + Math.random() * 35),
        life: 0.45,
        maxLife: 0.45,
        color: "#e0f2fe",
        size: 1.8,
      });
    }

    for (let i = wake.length - 1; i >= 0; i--) {
      wake[i].life -= dt;
      wake[i].r += dt * 10;
      if (wake[i].life <= 0) wake.splice(i, 1);
    }

    // Wind ribbons
    for (const r of windRibbons) {
      r.x += Math.cos(wind.angle) * wind.speed * 2.2 * dt;
      r.y += Math.sin(wind.angle) * wind.speed * 2.2 * dt;
      if (r.x - camera.x > width) r.x -= width * 2;
      if (r.x - camera.x < -width) r.x += width * 2;
      if (r.y - camera.y > height) r.y -= height * 2;
      if (r.y - camera.y < -height) r.y += height * 2;
    }

    // Star Beacon puzzle interactions
    let allBeaconsLit = true;
    for (const b of beacons) {
      if (!b.lit) {
        allBeaconsLit = false;
        if (Math.hypot(ship.x - b.x, ship.y - b.y) < b.radius + ship.radius) {
          b.lit = true;
          playTone(440, 0.2, "sine", 0.08);
          rings.push({ x: b.x, y: b.y, r: 12, maxR: 90, life: 0.45, maxLife: 0.45, color: "#c084fc" });
          if (beacons.every((item) => item.lit)) {
            showBanner("BEACONS ALIGNED — RING UNLOCKED!", 1.8);
          }
          for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2;
            particles.push({
              x: b.x,
              y: b.y,
              vx: Math.cos(a) * 85,
              vy: Math.sin(a) * 85,
              life: 0.65,
              maxLife: 0.65,
              color: "#c084fc",
              size: 2.5,
            });
          }
        }
      }
    }

    // Waypoint check (unlocked once all beacons are lit)
    waypoint.rot += dt * 0.9;
    const distToWp = Math.hypot(ship.x - waypoint.x, ship.y - waypoint.y);
    if (allBeaconsLit && distToWp < waypoint.radius + 22) {
      score += 1;
      scoreEl.textContent = score;
      playTone(587.33, 0.3, "sine", 0.08);
      addFloatingText(waypoint.x, waypoint.y - 24, "+1 CHART", "#f5d77f");
      if (score % 3 === 0) {
        if (level >= MAX_LEVEL) {
          gameRunning = false;
          playTone(880, 0.5, "sine", 0.1);
          overlayTitle.textContent = "Voyage Complete!";
          overlayDesc.textContent = `You mastered all ${MAX_LEVEL} seas and charted ${score} celestial rings!`;
          startBtn.textContent = "Sail Again";
          startOverlay.classList.remove("hidden");
        } else {
          level += 1;
          levelEl.textContent = `${level}/5`;
          hudTitleEl.textContent = `GALLEON ASTROLABE — ${LEVEL_NAMES[level - 1].toUpperCase()}`;
          showBanner(`LEVEL ${level} — ${LEVEL_NAMES[level - 1].toUpperCase()}`, 2.4);
          playTone(783.99, 0.4, "sine", 0.1);
          spawnRocks();
          spawnPlatforms();
          spawnWhirlpools();
        }
      }
      for (let i = 0; i < 32; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 50 + Math.random() * 140;
        particles.push({
          x: waypoint.x,
          y: waypoint.y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 1.0,
          maxLife: 1.0,
          color: i % 2 === 0 ? "#7dd3fc" : "#f5d77f",
          size: 3,
        });
      }
      waypoint = spawnWaypoint(ship.x, ship.y);
      spawnBeacons();
    }

    // Whirlpool pull & core collision
    for (const wp of whirlpools) {
      wp.rot += dt * 2.2;
      const dx = wp.x - ship.x;
      const dy = wp.y - ship.y;
      const dist = Math.hypot(dx, dy);
      if (dist < wp.pullRadius && dist > 1) {
        const strength = (1 - dist / wp.pullRadius) * (110 + level * 12);
        ship.vx += (dx / dist) * strength * dt;
        ship.vy += (dy / dist) * strength * dt;
        if (dist < wp.coreRadius + ship.radius && ship.invuln <= 0) {
          ship.hull = Math.max(0, ship.hull - 10);
          ship.invuln = 1.0;
          shakeTime = 0.2;
          playTone(130, 0.22, "triangle", 0.09);
          hullEl.textContent = `${ship.hull}%`;
          ship.vx = -(dx / dist) * 160;
          ship.vy = -(dy / dist) * 160;
          if (ship.hull <= 0) {
            gameRunning = false;
            overlayTitle.textContent = "Hull Breached";
            overlayDesc.textContent = `You charted ${score} celestial ring${score === 1 ? "" : "s"} before the maelstrom claimed your galleon.`;
            startBtn.textContent = "Sail Again";
            startOverlay.classList.remove("hidden");
          }
        }
      }
    }

    // Interactive platforms
    for (const plat of platforms) {
      if (plat.cooldown > 0) {
        plat.cooldown = Math.max(0, plat.cooldown - dt);
        continue;
      }
      if (Math.hypot(ship.x - plat.x, ship.y - plat.y) < plat.radius + ship.radius) {
        plat.cooldown = 6.0;
        if (plat.type === "repair") {
          ship.hull = Math.min(100, ship.hull + 25);
          hullEl.textContent = `${ship.hull}%`;
          addFloatingText(plat.x, plat.y - 20, "+25% HULL", "#34d399");
        } else {
          ship.vx += Math.cos(ship.angle) * 180;
          ship.vy += Math.sin(ship.angle) * 180;
          addFloatingText(plat.x, plat.y - 20, "BOOST!", "#38bdf8");
        }
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2;
          particles.push({
            x: plat.x,
            y: plat.y,
            vx: Math.cos(a) * 90,
            vy: Math.sin(a) * 90,
            life: 0.7,
            maxLife: 0.7,
            color: plat.type === "repair" ? "#34d399" : "#38bdf8",
            size: 2.5,
          });
        }
      }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.life -= dt;
      r.r += ((r.maxR - r.r) * dt * 6);
      if (r.life <= 0) rings.splice(i, 1);
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.y -= 28 * dt;
      ft.life -= dt;
      if (ft.life <= 0) floatingTexts.splice(i, 1);
    }

    // HUD updates
    const litCount = beacons.filter((b) => b.lit).length;
    beaconsEl.textContent = `${litCount}/${beacons.length}`;
    const knots = (speed / 14).toFixed(1);
    speedEl.textContent = `${knots} kn`;
    let deg = Math.round(((ship.angle * 180) / Math.PI + 90 + 360) % 360);
    headingEl.textContent = `${String(deg).padStart(3, "0")}°`;
  }

  function drawOcean() {
    const pal = LEVEL_PALETTES[Math.min(level - 1, LEVEL_PALETTES.length - 1)];
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, pal[0]);
    grad.addColorStop(0.5, pal[1]);
    grad.addColorStop(1, pal[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Moonlit atmospheric glow
    const moonX = width * 0.82 - camera.x * 0.03;
    const moonY = height * 0.16 - camera.y * 0.03;
    const moonHalo = ctx.createRadialGradient(moonX, moonY, 18, moonX, moonY, 190);
    moonHalo.addColorStop(0, "rgba(254, 243, 199, 0.22)");
    moonHalo.addColorStop(0.4, "rgba(125, 211, 252, 0.08)");
    moonHalo.addColorStop(1, "rgba(5, 13, 26, 0)");
    ctx.fillStyle = moonHalo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 190, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(254, 249, 195, 0.9)";
    ctx.beginPath();
    ctx.arc(moonX, moonY, 22, 0, Math.PI * 2);
    ctx.fill();

    // Subtle wave grid
    ctx.save();
    ctx.strokeStyle = "rgba(125, 211, 252, 0.05)";
    ctx.lineWidth = 1.5;
    const step = 90;
    const offsetX = ((-camera.x % step) + step) % step;
    const offsetY = ((-camera.y % step) + step) % step;

    for (let y = offsetY - step; y < height + step; y += step) {
      ctx.beginPath();
      for (let x = 0; x <= width; x += 40) {
        const waveY = y + Math.sin((x + camera.x) * 0.015 + time * 1.6) * 8;
        if (x === 0) ctx.moveTo(x, waveY);
        else ctx.lineTo(x, waveY);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawStars() {
    ctx.save();
    const screenStars = [];
    for (const s of stars) {
      const sx = ((s.x - camera.x * 0.15) % width + width) % width;
      const sy = ((s.y - camera.y * 0.15) % height + height) % height;
      screenStars.push({ sx, sy });
      const alpha = 0.25 + 0.35 * Math.sin(time * 2 + s.phase);
      ctx.fillStyle = `rgba(255, 246, 214, ${alpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle constellation lines
    ctx.strokeStyle = "rgba(212, 175, 55, 0.08)";
    ctx.lineWidth = 1;
    for (let i = 0; i < screenStars.length - 1; i += 3) {
      const a = screenStars[i];
      const b = screenStars[i + 1];
      if (Math.hypot(a.sx - b.sx, a.sy - b.sy) < 110) {
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawWindRibbons() {
    ctx.save();
    const cos = Math.cos(wind.angle);
    const sin = Math.sin(wind.angle);
    for (const r of windRibbons) {
      const rx = r.x - camera.x + width / 2;
      const ry = r.y - camera.y + height / 2;
      ctx.strokeStyle = `rgba(186, 230, 253, ${r.alpha})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + cos * r.len, ry + sin * r.len);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBeacons() {
    for (const b of beacons) {
      const bx = b.x - camera.x + width / 2;
      const by = b.y - camera.y + height / 2;
      if (bx < -80 || bx > width + 80 || by < -80 || by > height + 80) continue;

      ctx.save();
      ctx.translate(bx, by);
      ctx.strokeStyle = b.lit ? "#f5d77f" : "#c084fc";
      ctx.lineWidth = 2;
      const r = b.lit ? b.radius : b.radius + Math.sin(time * 4) * 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = b.lit ? "rgba(245, 215, 127, 0.28)" : "rgba(192, 132, 252, 0.16)";
      ctx.fill();

      ctx.fillStyle = b.lit ? "#f5d77f" : "#e9d5ff";
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawWaypoint() {
    const wx = waypoint.x - camera.x + width / 2;
    const wy = waypoint.y - camera.y + height / 2;

    ctx.save();
    ctx.translate(wx, wy);

    // Outer glow
    const glow = ctx.createRadialGradient(0, 0, 8, 0, 0, waypoint.radius * 1.8);
    glow.addColorStop(0, "rgba(245, 215, 127, 0.28)");
    glow.addColorStop(1, "rgba(245, 215, 127, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, waypoint.radius * 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Rotating astrolabe ring
    ctx.rotate(waypoint.rot);
    ctx.strokeStyle = "#f5d77f";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, waypoint.radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(125, 211, 252, 0.7)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, waypoint.radius * 0.68, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (waypoint.radius * 0.68), Math.sin(a) * (waypoint.radius * 0.68));
      ctx.lineTo(Math.cos(a) * waypoint.radius, Math.sin(a) * waypoint.radius);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawWhirlpools() {
    for (const wp of whirlpools) {
      const wx = wp.x - camera.x + width / 2;
      const wy = wp.y - camera.y + height / 2;
      if (wx < -150 || wx > width + 150 || wy < -150 || wy > height + 150) continue;

      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(wp.rot);

      ctx.strokeStyle = "rgba(56, 189, 248, 0.25)";
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.arc(0, 0, wp.pullRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(125, 211, 252, 0.55)";
      ctx.beginPath();
      ctx.arc(0, 0, wp.coreRadius, 0, Math.PI * 1.5);
      ctx.stroke();

      ctx.fillStyle = "rgba(2, 6, 23, 0.65)";
      ctx.beginPath();
      ctx.arc(0, 0, wp.coreRadius * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPlatforms() {
    for (const plat of platforms) {
      const px = plat.x - camera.x + width / 2;
      const py = plat.y - camera.y + height / 2;
      if (px < -100 || px > width + 100 || py < -100 || py > height + 100) continue;

      ctx.save();
      ctx.translate(px, py);
      ctx.globalAlpha = plat.cooldown > 0 ? 0.25 : 0.9;
      const color = plat.type === "repair" ? "#34d399" : "#38bdf8";

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, plat.radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = plat.type === "repair" ? "rgba(52, 211, 153, 0.14)" : "rgba(56, 189, 248, 0.14)";
      ctx.fill();

      ctx.fillStyle = color;
      ctx.font = "bold 12px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(plat.type === "repair" ? "+HULL" : "BOOST", 0, 0);
      ctx.restore();
    }
  }

  function drawRocks() {
    for (const rock of rocks) {
      const rx = rock.x - camera.x + width / 2;
      const ry = rock.y - camera.y + height / 2;
      if (rx < -120 || rx > width + 120 || ry < -120 || ry > height + 120) continue;

      ctx.save();
      ctx.translate(rx, ry);

      // Underwater reef shadow
      ctx.fillStyle = "rgba(2, 6, 23, 0.35)";
      ctx.beginPath();
      ctx.arc(4, 5, rock.radius + 10, 0, Math.PI * 2);
      ctx.fill();

      // Foam ring
      ctx.strokeStyle = "rgba(186, 230, 253, 0.22)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, rock.radius + 5 + Math.sin(time * 2.2 + rock.seed) * 2, 0, Math.PI * 2);
      ctx.stroke();

      // Rock body
      ctx.fillStyle = "#1e293b";
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 2;
      ctx.beginPath();
      const sides = 7;
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2 + rock.seed;
        const r = rock.radius * (0.85 + 0.15 * Math.sin(i * 2.3 + rock.seed));
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawShip() {
    if (ship.invuln > 0 && Math.floor(ship.invuln * 12) % 2 === 0) return;
    const sx = ship.x - camera.x + width / 2;
    const sy = ship.y - camera.y + height / 2;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ship.angle);
    const bob = 1 + Math.sin(time * 2.6) * 0.025;
    ctx.scale(bob, (1 - Math.min(0.18, Math.abs(ship.bank) * 0.45)) * bob);

    // Animated rudder
    ctx.save();
    ctx.translate(-25, 0);
    ctx.rotate(-ship.angularVel * 0.35);
    ctx.fillStyle = "#4a2e18";
    ctx.fillRect(-7, -2, 7, 4);
    ctx.restore();

    // Bowsprit
    ctx.strokeStyle = "#8b5a2b";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.lineTo(44, 0);
    ctx.stroke();

    // Hull
    ctx.fillStyle = "#5c3a21";
    ctx.strokeStyle = "#d4af37";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(31, 0);
    ctx.quadraticCurveTo(14, 15, -22, 12);
    ctx.lineTo(-26, 0);
    ctx.lineTo(-22, -12);
    ctx.quadraticCurveTo(14, -15, 31, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Deck & planks
    ctx.fillStyle = "#7c4f2b";
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.quadraticCurveTo(10, 10, -18, 8);
    ctx.lineTo(-20, 0);
    ctx.lineTo(-18, -8);
    ctx.quadraticCurveTo(10, -10, 22, 0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(42, 24, 12, 0.45)";
    ctx.lineWidth = 1;
    for (const py of [-4, 0, 4]) {
      ctx.beginPath();
      ctx.moveTo(-16, py);
      ctx.lineTo(14, py);
      ctx.stroke();
    }

    // Sails with wind flutter
    const flutter = Math.sin(time * 7) * 1.4 * ship.sailVisual;
    const sailBulge = 3 + ship.sailVisual * 12 + flutter;
    const masts = [-8, 6];
    for (const mx of masts) {
      ctx.fillStyle = "#f8fafc";
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mx, -15);
      ctx.quadraticCurveTo(mx + sailBulge, 0, mx, 15);
      ctx.lineTo(mx - 2, 15);
      ctx.quadraticCurveTo(mx + sailBulge - 4, 0, mx - 2, -15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Mast cap
      ctx.fillStyle = "#d4af37";
      ctx.beginPath();
      ctx.arc(mx, 0, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Stern lantern halo & core
    const lanternGlow = ctx.createRadialGradient(-24, 0, 1, -24, 0, 16);
    lanternGlow.addColorStop(0, "rgba(253, 224, 71, 0.65)");
    lanternGlow.addColorStop(1, "rgba(253, 224, 71, 0)");
    ctx.fillStyle = lanternGlow;
    ctx.beginPath();
    ctx.arc(-24, 0, 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.arc(-24, 0, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawAstrolabeHUD() {
    const cx = width - 86;
    const cy = height - 86;
    const r = 56;

    ctx.save();
    ctx.translate(cx, cy);

    // Brass dial background
    ctx.fillStyle = "rgba(8, 18, 34, 0.78)";
    ctx.strokeStyle = "rgba(212, 175, 55, 0.7)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pulse readiness arc
    const pulseReady = 1 - ship.pulseCooldown / 2.2;
    ctx.strokeStyle = pulseReady >= 1 ? "#f5d77f" : "rgba(245, 215, 127, 0.35)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pulseReady);
    ctx.stroke();

    ctx.strokeStyle = "rgba(212, 175, 55, 0.3)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r - 8, 0, Math.PI * 2);
    ctx.stroke();

    // Wind arrow
    ctx.save();
    ctx.rotate(wind.angle);
    ctx.strokeStyle = "#7dd3fc";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-r + 14, 0);
    ctx.lineTo(r - 14, 0);
    ctx.lineTo(r - 22, -5);
    ctx.moveTo(r - 14, 0);
    ctx.lineTo(r - 22, 5);
    ctx.stroke();
    ctx.restore();

    // Waypoint bearing indicator
    const wpAngle = Math.atan2(waypoint.y - ship.y, waypoint.x - ship.x);
    ctx.fillStyle = "#f5d77f";
    ctx.beginPath();
    ctx.arc(Math.cos(wpAngle) * (r - 4), Math.sin(wpAngle) * (r - 4), 4, 0, Math.PI * 2);
    ctx.fill();

    // Ship heading needle
    ctx.save();
    ctx.rotate(ship.angle);
    ctx.fillStyle = "#f43f5e";
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(-6, 5);
    ctx.lineTo(-6, -5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  function render() {
    ctx.save();
    if (shakeTime > 0) {
      const mag = shakeTime * 18;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }
    drawOcean();
    drawStars();
    drawWindRibbons();

    // Wake
    ctx.save();
    for (const w of wake) {
      const wx = w.x - camera.x + width / 2;
      const wy = w.y - camera.y + height / 2;
      const alpha = (w.life / w.maxLife) * 0.25;
      ctx.strokeStyle = `rgba(224, 242, 254, ${alpha})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(wx, wy, w.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    drawWhirlpools();
    drawPlatforms();
    drawRocks();
    drawBeacons();
    drawWaypoint();
    drawShip();

    // Particles
    ctx.save();
    for (const p of particles) {
      const px = p.x - camera.x + width / 2;
      const py = p.y - camera.y + height / 2;
      if (px < -20 || px > width + 20 || py < -20 || py > height + 20) continue;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(px, py, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Shockwave rings
    ctx.save();
    for (const r of rings) {
      const rx = r.x - camera.x + width / 2;
      const ry = r.y - camera.y + height / 2;
      ctx.globalAlpha = Math.max(0, r.life / r.maxLife) * 0.7;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(rx, ry, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Floating feedback texts
    ctx.save();
    ctx.font = "bold 14px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    for (const ft of floatingTexts) {
      const fx = ft.x - camera.x + width / 2;
      const fy = ft.y - camera.y + height / 2;
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, fx, fy);
    }
    ctx.restore();

    // Subtle atmospheric vignette
    const vig = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.35, width / 2, height / 2, Math.max(width, height) * 0.75);
    vig.addColorStop(0, "rgba(0, 0, 0, 0)");
    vig.addColorStop(1, "rgba(2, 6, 16, 0.42)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);

    drawAstrolabeHUD();

    if (damageFlash > 0) {
      ctx.fillStyle = `rgba(244, 63, 94, ${damageFlash * 0.35})`;
      ctx.fillRect(0, 0, width, height);
    }

    // Floating event banner
    if (bannerTimer > 0 && bannerText) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, bannerTimer * 1.5);
      ctx.fillStyle = "#f5d77f";
      ctx.font = "bold 16px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
      ctx.shadowBlur = 8;
      ctx.fillText(bannerText, width / 2, 74);
      ctx.restore();
    }

    ctx.restore();
  }

  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  function resetGame() {
    ship.x = 0;
    ship.y = 0;
    ship.vx = 0;
    ship.vy = 0;
    ship.angle = -Math.PI / 2;
    ship.angularVel = 0;
    ship.sailOpen = 0.4;
    ship.sailVisual = 0.4;
    ship.bank = 0;
    ship.pulseCooldown = 0;
    ship.hull = 100;
    ship.invuln = 0;
    score = 0;
    level = 1;
    wake.length = 0;
    particles.length = 0;
    rings.length = 0;
    floatingTexts.length = 0;
    mouse.down = false;
    damageFlash = 0;
    bannerTimer = 0;
    levelEl.textContent = "1/5";
    hudTitleEl.textContent = `GALLEON ASTROLABE — ${LEVEL_NAMES[0].toUpperCase()}`;
    scoreEl.textContent = "0";
    beaconsEl.textContent = "0/2";
    hullEl.textContent = "100%";
    waypoint = spawnWaypoint(0, 0);
    spawnRocks();
    spawnPlatforms();
    spawnWhirlpools();
    spawnBeacons();
  }

  function togglePause() {
    if (ship.hull <= 0 || (level >= MAX_LEVEL && score >= MAX_LEVEL * 3)) return;
    isPaused = !isPaused;
    if (isPaused) {
      gameRunning = false;
      overlayTitle.textContent = "Voyage Paused";
      overlayDesc.textContent = "Take a breather, navigator. Your galleon holds steady.";
      startBtn.textContent = "Resume";
      startOverlay.classList.remove("hidden");
    } else {
      gameRunning = true;
      startOverlay.classList.add("hidden");
    }
  }

  pauseBtn.addEventListener("click", () => {
    if (gameRunning || isPaused) togglePause();
  });

  restartBtn.addEventListener("click", () => {
    isPaused = false;
    resetGame();
    gameRunning = true;
    startOverlay.classList.add("hidden");
  });

  muteBtn.addEventListener("click", () => {
    initAudio();
    toggleMute();
  });

  startBtn.addEventListener("click", () => {
    initAudio();
    if (ship.hull <= 0 || (level >= MAX_LEVEL && score >= MAX_LEVEL * 3)) {
      resetGame();
    }
    isPaused = false;
    levelEl.textContent = `${level}/5`;
    gameRunning = true;
    startOverlay.classList.add("hidden");
  });

  requestAnimationFrame(loop);
})();
