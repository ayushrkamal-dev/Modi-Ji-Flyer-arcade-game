import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  query,
  orderBy,
  limit,
  getDocs,
  serverTimestamp,
  increment,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ==========================================
// 0. FIREBASE INITIALIZATION
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyAnczO7j1Le0OJxSN1ppaPGCezGyDlrwtI",
  authDomain: "modi-flyer-game.firebaseapp.com",
  projectId: "modi-flyer-game",
  storageBucket: "modi-flyer-game.firebasestorage.app",
  messagingSenderId: "276838706493",
  appId: "1:276838706493:web:55c373169452c171e2a954",
  measurementId: "G-74RKBJZWEF",
};

const app = initializeApp(firebaseConfig);
try {
  getAnalytics(app);
} catch (_) {
  // Analytics optional in local/offline environments
}

const db = getFirestore(app);
let isCloudActive = true;

// ==========================================
// 1. AUTH & DATABASE PLAYER MANAGER
// ==========================================
const loginScreen = document.getElementById("login-screen");
const loginForm = document.getElementById("login-form");
const nameInput = document.getElementById("player-name");
const phoneInput = document.getElementById("player-phone");
const loginStatus = document.getElementById("login-status");
const loginBtn = document.getElementById("login-btn");
const topBar = document.getElementById("top-bar");
const playerBadge = document.getElementById("player-badge");
const switchUserBtn = document.getElementById("switch-user-btn");
const leaderboardList = document.getElementById("leaderboard-list");

let currentUser = null; // { id, name, phone, highScore, gamesPlayed }

phoneInput.addEventListener("input", () => {
  phoneInput.value = phoneInput.value.replace(/\D/g, "").slice(0, 10);
});

function validateLogin(rawName, rawPhone) {
  const cleanName = rawName.trim().replace(/\s+/g, " ");
  const cleanPhone = rawPhone.replace(/\D/g, "");

  if (cleanName.length < 2) {
    return { error: "Kam se kam 2 letters ka valid naam daalo." };
  }
  if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
    return {
      error: "Valid 10-digit Indian mobile number daalo (6-9 se start).",
    };
  }
  return { cleanName, cleanPhone };
}

function getLocalPlayerKey(phone) {
  return `modi_flyer_player_${phone}`;
}

function getAllLocalPlayers() {
  const list = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith("modi_flyer_player_")) {
      try {
        const parsed = JSON.parse(localStorage.getItem(key));
        if (parsed && parsed.name) {
          list.push({
            name: parsed.name,
            highScore: Number(parsed.highScore) || 0,
          });
        }
      } catch (_) {}
    }
  }
  return list.sort((a, b) => b.highScore - a.highScore).slice(0, 5);
}

async function renderLeaderboard() {
  let entries = [];

  if (isCloudActive) {
    try {
      const q = query(
        collection(db, "players"),
        orderBy("highScore", "desc"),
        limit(5),
      );
      const snap = await getDocs(q);
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        entries.push({
          name: d.name || "Player",
          highScore: Number(d.highScore) || 0,
        });
      });
    } catch (err) {
      console.warn("Leaderboard cloud fetch fallback:", err.message);
    }
  }

  if (entries.length === 0) {
    entries = getAllLocalPlayers();
  }

  if (entries.length === 0) {
    leaderboardList.innerHTML =
      "<li>Abhi koi score nahi hai. Pehla record banao!</li>";
    return;
  }

  leaderboardList.innerHTML = entries
    .map(
      (item) =>
        `<li><strong>${escapeHtml(item.name)}</strong> — ${item.highScore} pts</li>`,
    )
    .join("");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function loginOrRegisterPlayer(cleanName, cleanPhone) {
  const docId = `+91${cleanPhone}`;
  const localKey = getLocalPlayerKey(cleanPhone);
  const localSaved = JSON.parse(localStorage.getItem(localKey) || "null");

  let playerRecord = {
    id: docId,
    name: cleanName,
    phone: cleanPhone,
    highScore: Number(localSaved?.highScore) || 0,
    gamesPlayed: Number(localSaved?.gamesPlayed) || 0,
  };

  if (isCloudActive) {
    try {
      const userRef = doc(db, "players", docId);
      const snap = await getDoc(userRef);

      if (snap.exists()) {
        const data = snap.data();
        const cloudHigh = Number(data.highScore) || 0;
        const mergedHigh = Math.max(cloudHigh, playerRecord.highScore);

        await updateDoc(userRef, {
          name: cleanName,
          highScore: mergedHigh,
          lastLoginAt: serverTimestamp(),
        });

        playerRecord.highScore = mergedHigh;
        playerRecord.gamesPlayed = Number(data.gamesPlayed) || 0;
      } else {
        await setDoc(userRef, {
          name: cleanName,
          phone: cleanPhone,
          highScore: playerRecord.highScore,
          gamesPlayed: playerRecord.gamesPlayed,
          createdAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.warn(
        "Firestore unavailable, continuing with local save:",
        err.message,
      );
      isCloudActive = false;
    }
  }

  localStorage.setItem("modi_flyer_active_phone", cleanPhone);
  localStorage.setItem(localKey, JSON.stringify(playerRecord));
  return playerRecord;
}

async function syncScoreToDatabase(finalScore, didFinishRun = true) {
  if (!currentUser) return;

  const achievedBest = Math.max(Number(currentUser.highScore) || 0, finalScore);
  currentUser.highScore = achievedBest;
  if (didFinishRun) {
    currentUser.gamesPlayed = (Number(currentUser.gamesPlayed) || 0) + 1;
  }

  localStorage.setItem(
    getLocalPlayerKey(currentUser.phone),
    JSON.stringify(currentUser),
  );

  if (isCloudActive) {
    try {
      const userRef = doc(db, "players", currentUser.id);
      const payload = {
        name: currentUser.name,
        highScore: currentUser.highScore,
        updatedAt: serverTimestamp(),
      };
      if (didFinishRun) {
        payload.gamesPlayed = increment(1);
      }
      await updateDoc(userRef, payload);
    } catch (err) {
      console.warn("Firestore score sync warning:", err.message);
    }
  }
}

function applyLoggedInUser(record) {
  currentUser = record;
  highScore = record.highScore;
  playerBadge.textContent = `${record.name} | Best: ${record.highScore}`;
  topBar.classList.remove("hidden");
  loginScreen.classList.add("hidden");
  resetGame();
}

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const { error, cleanName, cleanPhone } = validateLogin(
    nameInput.value,
    phoneInput.value,
  );

  if (error) {
    loginStatus.style.color = "#ff6b6b";
    loginStatus.textContent = error;
    return;
  }

  loginBtn.disabled = true;
  loginStatus.style.color = "#f7d59c";
  loginStatus.textContent = "Profile sync ho raha hai...";

  try {
    const record = await loginOrRegisterPlayer(cleanName, cleanPhone);
    applyLoggedInUser(record);
  } catch (err) {
    console.error(err);
    loginStatus.style.color = "#ff6b6b";
    loginStatus.textContent = "Login mein dikkat aayi, dobara try karo.";
  } finally {
    loginBtn.disabled = false;
  }
});

switchUserBtn.addEventListener("click", async () => {
  stopSound(ASSETS.crashSound);
  gameState = "START";
  ASSETS.bgMusic.pause();
  ASSETS.bgMusic.currentTime = 0;
  loginStatus.textContent = "";
  if (currentUser) {
    nameInput.value = currentUser.name;
    phoneInput.value = currentUser.phone;
  }
  loginScreen.classList.remove("hidden");
  await renderLeaderboard();
});

const lastPhone = localStorage.getItem("modi_flyer_active_phone");
if (lastPhone) {
  const saved = JSON.parse(
    localStorage.getItem(getLocalPlayerKey(lastPhone)) || "null",
  );
  if (saved) {
    nameInput.value = saved.name || "";
    phoneInput.value = saved.phone || "";
  }
}
renderLeaderboard();

// ==========================================
// 2. GAME ASSETS & AUDIO (DEFAULT FLAP & SCORE)
// ==========================================
const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const ASSETS = {
  playerImg: new Image(),
  obstacleImg: new Image(),
  bgImg: new Image(),
  crashSound: new Audio("crash.mp3"),
  bgMusic: new Audio("bg.mp3"),
};

ASSETS.bgMusic.loop = true;
ASSETS.bgMusic.volume = 0.4;

let cleanPlayerCanvas = null;
let cleanObstacleCanvas = null;
let isCustomBgLoaded = false;

ASSETS.bgImg.onload = () => {
  isCustomBgLoaded = true;
};

function loadSmartImage(imgElement, possibleNames) {
  let index = 0;
  imgElement.onerror = () => {
    index++;
    if (index < possibleNames.length) {
      imgElement.src = possibleNames[index];
    }
  };
  imgElement.src = possibleNames[0];
}

function cleanModiFace(img) {
  const tempCanvas = document.createElement("canvas");
  const tCtx = tempCanvas.getContext("2d");
  const w = img.width;
  const h = img.height;

  tempCanvas.width = w;
  tempCanvas.height = h;
  tCtx.drawImage(img, 0, 0, w, h);

  const imgData = tCtx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const visited = new Uint8Array(w * h);

  function isWhiteBg(idx) {
    const p = idx * 4;
    return data[p] > 235 && data[p + 1] > 235 && data[p + 2] > 235;
  }

  const stack = [];
  for (let x = 0; x < w; x++) {
    if (isWhiteBg(x)) {
      stack.push(x);
      visited[x] = 1;
    }
  }
  for (let y = 0; y < h; y++) {
    const left = y * w;
    const right = y * w + (w - 1);
    if (isWhiteBg(left) && !visited[left]) {
      stack.push(left);
      visited[left] = 1;
    }
    if (isWhiteBg(right) && !visited[right]) {
      stack.push(right);
      visited[right] = 1;
    }
  }

  while (stack.length > 0) {
    const curr = stack.pop();
    data[curr * 4 + 3] = 0;

    const cx = curr % w;
    const cy = Math.floor(curr / w);
    const neighbors = [
      cy > 0 ? curr - w : -1,
      cy < h - 1 ? curr + w : -1,
      cx > 0 ? curr - 1 : -1,
      cx < w - 1 ? curr + 1 : -1,
    ];

    for (let n of neighbors) {
      if (n !== -1 && !visited[n] && isWhiteBg(n)) {
        visited[n] = 1;
        stack.push(n);
      }
    }
  }

  tCtx.putImageData(imgData, 0, 0);

  const finalCanvas = document.createElement("canvas");
  finalCanvas.width = w;
  finalCanvas.height = h;
  const fCtx = finalCanvas.getContext("2d");

  fCtx.beginPath();
  fCtx.ellipse(w / 2, h * 0.48, w * 0.47, h * 0.47, 0, 0, Math.PI * 2);
  fCtx.closePath();
  fCtx.clip();
  fCtx.drawImage(tempCanvas, 0, 0);

  return finalCanvas;
}

function cleanRahulSafe(img) {
  const tempCanvas = document.createElement("canvas");
  const tCtx = tempCanvas.getContext("2d");
  const w = img.width;
  const h = img.height;

  tempCanvas.width = w;
  tempCanvas.height = h;
  tCtx.drawImage(img, 0, 0, w, h);

  const imgData = tCtx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const visited = new Uint8Array(w * h);

  function isChecker(idx) {
    const p = idx * 4;
    const r = data[p],
      g = data[p + 1],
      b = data[p + 2],
      a = data[p + 3];
    if (a < 50) return true;
    const isNeutral = Math.abs(r - g) < 10 && Math.abs(g - b) < 10 && r > 175;
    return isNeutral;
  }

  const stack = [0, w - 1];
  visited[0] = 1;
  visited[w - 1] = 1;

  while (stack.length > 0) {
    const curr = stack.pop();
    const cx = curr % w;
    const cy = Math.floor(curr / w);

    if (cy > h * 0.42) continue;

    if (isChecker(curr)) {
      data[curr * 4 + 3] = 0;

      const neighbors = [
        cy > 0 ? curr - w : -1,
        cy < h * 0.42 ? curr + w : -1,
        cx > 0 ? curr - 1 : -1,
        cx < w - 1 ? curr + 1 : -1,
      ];

      for (let n of neighbors) {
        if (n !== -1 && !visited[n] && isChecker(n)) {
          visited[n] = 1;
          stack.push(n);
        }
      }
    }
  }

  tCtx.putImageData(imgData, 0, 0);

  let minX = w,
    maxX = 0;
  for (let y = 0; y < h * 0.35; y++) {
    for (let x = 0; x < w; x++) {
      const alpha = data[(y * w + x) * 4 + 3];
      if (alpha > 50) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
  }

  const cropStart = Math.max(0, minX - 18);
  const cropEnd = Math.min(w, maxX + 18);
  const trimW = cropEnd > cropStart ? cropEnd - cropStart : w;

  const finalCanvas = document.createElement("canvas");
  finalCanvas.width = trimW;
  finalCanvas.height = h;
  finalCanvas
    .getContext("2d")
    .drawImage(tempCanvas, cropStart, 0, trimW, h, 0, 0, trimW, h);

  return finalCanvas;
}

ASSETS.playerImg.onload = () => {
  cleanPlayerCanvas = cleanModiFace(ASSETS.playerImg);
};

ASSETS.obstacleImg.onload = () => {
  cleanObstacleCanvas = cleanRahulSafe(ASSETS.obstacleImg);
};

loadSmartImage(ASSETS.playerImg, ["modi.jpg", "modi.png", "modi.jpeg"]);
loadSmartImage(ASSETS.obstacleImg, ["rahul.png", "rahul.jpg", "rahul.jpeg"]);
loadSmartImage(ASSETS.bgImg, [
  "bg.jpg",
  "bg.png",
  "background.jpg",
  "background.png",
]);

let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

// Default Retro Arcade Flap Sound
function playDefaultFlapSound() {
  const ac = getAudioContext();
  if (!ac) return;

  const now = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();

  osc.type = "triangle";
  osc.frequency.setValueAtTime(260, now);
  osc.frequency.exponentialRampToValueAtTime(540, now + 0.08);

  gain.gain.setValueAtTime(0.18, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

  osc.connect(gain);
  gain.connect(ac.destination);

  osc.start(now);
  osc.stop(now + 0.09);
}

// Default Retro Arcade Score Sound
function playDefaultScoreSound() {
  const ac = getAudioContext();
  if (!ac) return;

  const now = ac.currentTime;
  const notes = [987.77, 1318.51];

  notes.forEach((freq, idx) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    const startTime = now + idx * 0.065;

    osc.type = "square";
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.11, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.12);

    osc.connect(gain);
    gain.connect(ac.destination);

    osc.start(startTime);
    osc.stop(startTime + 0.12);
  });
}

function playSound(audio, fallbackType = null) {
  if (fallbackType === "flap") {
    playDefaultFlapSound();
    return;
  }
  if (fallbackType === "score") {
    playDefaultScoreSound();
    return;
  }
  if (!audio) return;
  audio.currentTime = 0;
  audio.play().catch(() => {});
}

function stopSound(audio) {
  if (!audio) return;
  audio.pause();
  audio.currentTime = 0;
}

// ==========================================
// 3. GAME SETTINGS & REALISTIC BACKGROUND
// ==========================================
let gameState = "START";
let score = 0;
let highScore = 0;
let distanceTraveled = 0;
const groundHeight = 90;

const player = {
  x: 65,
  y: 250,
  width: 62,
  height: 74,
  gravity: 0.3,
  lift: -6.4,
  velocity: 0,
};

const pipes = [];
const pipeWidth = 86;
let currentSpeed = 2.8;
let currentGap = 175;
const pipeSpacing = 270;

const clouds = [
  { x: 40, y: 75, scale: 0.9, speed: 0.25 },
  { x: 210, y: 125, scale: 1.15, speed: 0.35 },
  { x: 340, y: 60, scale: 0.75, speed: 0.2 },
];

let skylineOffset = 0;
let treesOffset = 0;
let groundOffset = 0;

function drawFluffyCloud(x, y, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  ctx.fillStyle = "rgba(215, 230, 245, 0.75)";
  ctx.beginPath();
  ctx.arc(0, 8, 22, 0, Math.PI * 2);
  ctx.arc(22, 6, 26, 0, Math.PI * 2);
  ctx.arc(46, 10, 20, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
  ctx.beginPath();
  ctx.arc(-2, 2, 20, 0, Math.PI * 2);
  ctx.arc(20, -4, 26, 0, Math.PI * 2);
  ctx.arc(44, 3, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDelhiSkyline(offsetX) {
  const baseY = canvas.height - groundHeight;
  ctx.save();
  ctx.translate(offsetX, 0);

  ctx.fillStyle = "rgba(92, 125, 152, 0.55)";
  ctx.fillRect(15, baseY - 95, 35, 95);
  ctx.fillRect(55, baseY - 70, 28, 70);
  ctx.fillRect(215, baseY - 105, 42, 105);
  ctx.fillRect(265, baseY - 80, 38, 80);
  ctx.fillRect(315, baseY - 65, 30, 65);

  const igX = 115;
  ctx.fillStyle = "rgba(138, 114, 92, 0.72)";
  ctx.fillRect(igX, baseY - 115, 72, 115);
  ctx.fillRect(igX - 5, baseY - 123, 82, 10);
  ctx.fillRect(igX + 8, baseY - 131, 56, 8);

  ctx.fillStyle = "#e8be84";
  ctx.beginPath();
  ctx.arc(igX + 36, baseY - 48, 17, Math.PI, 0);
  ctx.lineTo(igX + 53, baseY);
  ctx.lineTo(igX + 19, baseY);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawTreeLine(offsetX) {
  const baseY = canvas.height - groundHeight;
  ctx.save();
  ctx.translate(offsetX, 0);

  const treePositions = [10, 55, 105, 160, 210, 265, 315];
  treePositions.forEach((tx, idx) => {
    const radius = idx % 2 === 0 ? 32 : 26;
    ctx.fillStyle = "#2b592c";
    ctx.beginPath();
    ctx.arc(tx + 15, baseY - 10, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#3e7d3b";
    ctx.beginPath();
    ctx.arc(tx + 12, baseY - 15, radius * 0.85, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.restore();
}

function drawRealisticBackground(isMoving) {
  if (isCustomBgLoaded) {
    ctx.drawImage(ASSETS.bgImg, 0, 0, canvas.width, canvas.height);
    return;
  }

  const skyGrad = ctx.createLinearGradient(
    0,
    0,
    0,
    canvas.height - groundHeight,
  );
  skyGrad.addColorStop(0, "#1e6fa8");
  skyGrad.addColorStop(0.55, "#6bb9e8");
  skyGrad.addColorStop(0.88, "#f7d59c");
  skyGrad.addColorStop(1, "#f2b872");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height - groundHeight);

  const sunX = 285;
  const sunY = 115;
  const sunGlow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 95);
  sunGlow.addColorStop(0, "rgba(255, 252, 220, 0.95)");
  sunGlow.addColorStop(0.3, "rgba(255, 230, 150, 0.45)");
  sunGlow.addColorStop(1, "rgba(255, 210, 120, 0)");
  ctx.fillStyle = sunGlow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 95, 0, Math.PI * 2);
  ctx.fill();

  clouds.forEach((c) => {
    if (isMoving) {
      c.x -= c.speed;
      if (c.x < -120) c.x = canvas.width + 80;
    }
    drawFluffyCloud(c.x, c.y, c.scale);
  });

  if (isMoving) {
    skylineOffset = (skylineOffset + currentSpeed * 0.18) % 360;
  }
  drawDelhiSkyline(-skylineOffset);
  drawDelhiSkyline(-skylineOffset + 360);

  if (isMoving) {
    treesOffset = (treesOffset + currentSpeed * 0.45) % 360;
  }
  drawTreeLine(-treesOffset);
  drawTreeLine(-treesOffset + 360);
}

function drawRealisticGround(isMoving) {
  const groundY = canvas.height - groundHeight;

  if (isMoving) {
    groundOffset = (groundOffset + currentSpeed) % 32;
  }

  const earthGrad = ctx.createLinearGradient(0, groundY + 18, 0, canvas.height);
  earthGrad.addColorStop(0, "#5c4938");
  earthGrad.addColorStop(0.25, "#3d332c");
  earthGrad.addColorStop(1, "#241e1a");
  ctx.fillStyle = earthGrad;
  ctx.fillRect(0, groundY + 18, canvas.width, groundHeight - 18);

  ctx.fillStyle = "rgba(255, 225, 150, 0.35)";
  for (let x = -groundOffset; x < canvas.width; x += 64) {
    ctx.fillRect(x, groundY + 50, 32, 5);
  }

  const grassGrad = ctx.createLinearGradient(0, groundY, 0, groundY + 20);
  grassGrad.addColorStop(0, "#68b832");
  grassGrad.addColorStop(0.6, "#438a22");
  grassGrad.addColorStop(1, "#275414");
  ctx.fillStyle = grassGrad;
  ctx.fillRect(0, groundY, canvas.width, 20);

  ctx.fillStyle = "#85d945";
  for (let x = -groundOffset; x < canvas.width; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x, groundY + 6);
    ctx.lineTo(x + 6, groundY);
    ctx.lineTo(x + 12, groundY + 6);
    ctx.fill();
  }

  ctx.fillStyle = "#1b3b0d";
  ctx.fillRect(0, groundY, canvas.width, 2);
}

// ==========================================
// 4. CONTROLS & GAME FLOW
// ==========================================
function isLoginActive() {
  return !loginScreen.classList.contains("hidden");
}

function jump() {
  if (isLoginActive() || !currentUser) return;

  if (gameState === "START") {
    stopSound(ASSETS.crashSound);
    gameState = "PLAYING";
    player.velocity = player.lift;
    playSound(null, "flap");
    ASSETS.bgMusic.play().catch(() => {});
  } else if (gameState === "PLAYING") {
    player.velocity = player.lift;
    playSound(null, "flap");
  } else if (gameState === "GAMEOVER") {
    resetGame();
  }
}

function togglePause() {
  if (isLoginActive()) return;
  if (gameState === "PLAYING") {
    gameState = "PAUSED";
    ASSETS.bgMusic.pause();
  } else if (gameState === "PAUSED") {
    gameState = "PLAYING";
    ASSETS.bgMusic.play().catch(() => {});
  }
}

window.addEventListener("keydown", (e) => {
  if (isLoginActive()) return;
  if (e.code === "Space" || e.code === "ArrowUp") jump();
  if (e.code === "KeyP") togglePause();
});

canvas.addEventListener("mousedown", jump);
canvas.addEventListener("touchstart", (e) => {
  if (isLoginActive()) return;
  e.preventDefault();
  jump();
});

function resetGame() {
  stopSound(ASSETS.crashSound);
  player.y = 250;
  player.velocity = 0;
  pipes.length = 0;
  score = 0;
  distanceTraveled = 0;
  currentSpeed = 2.8;
  currentGap = 175;
  gameState = "START";
}

// ==========================================
// 5. UPDATE & DRAW
// ==========================================
function update() {
  if (gameState !== "PLAYING" || isLoginActive()) return;

  currentSpeed = Math.min(5.6, 2.8 + score * 0.14);
  currentGap = Math.max(132, 175 - score * 1.8);

  player.velocity += player.gravity;
  player.y += player.velocity;

  if (
    player.y + player.height >= canvas.height - groundHeight ||
    player.y <= 0
  ) {
    triggerGameOver();
    return;
  }

  distanceTraveled += currentSpeed;
  if (pipes.length === 0 || distanceTraveled >= pipeSpacing) {
    distanceTraveled = 0;
    const minHeight = 65;
    const maxHeight = canvas.height - groundHeight - currentGap - minHeight;
    const topHeight = Math.floor(
      Math.random() * (maxHeight - minHeight + 1) + minHeight,
    );

    pipes.push({
      x: canvas.width,
      top: topHeight,
      bottom: canvas.height - groundHeight - (topHeight + currentGap),
      passed: false,
    });
  }

  for (let i = pipes.length - 1; i >= 0; i--) {
    let p = pipes[i];
    p.x -= currentSpeed;

    const padX = 12;
    const padY = 10;
    if (
      player.x + player.width - padX > p.x + 6 &&
      player.x + padX < p.x + pipeWidth - 6 &&
      (player.y + padY < p.top ||
        player.y + player.height - padY >
          canvas.height - groundHeight - p.bottom)
    ) {
      triggerGameOver();
      return;
    }

    if (!p.passed && p.x + pipeWidth < player.x) {
      score++;
      p.passed = true;
      playSound(null, "score");
      if (score > highScore) {
        highScore = score;
        if (currentUser) {
          playerBadge.textContent = `${currentUser.name} | Best: ${highScore}`;
        }
      }
    }

    if (p.x + pipeWidth < 0) {
      pipes.splice(i, 1);
    }
  }
}

function triggerGameOver() {
  if (gameState === "GAMEOVER") return;
  gameState = "GAMEOVER";
  ASSETS.bgMusic.pause();
  ASSETS.bgMusic.currentTime = 0;
  playSound(ASSETS.crashSound);
  syncScoreToDatabase(score, true);
}

function drawPoleImage(img, x, y, w, h, flipVertical) {
  if (h <= 0) return;
  const aspect = img.height / img.width;
  const drawW = w;
  const drawH = Math.max(h, w * aspect);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 4;

  if (flipVertical) {
    ctx.translate(x + drawW / 2, y + h);
    ctx.scale(1, -1);
    ctx.drawImage(img, -drawW / 2, 0, drawW, drawH);
  } else {
    ctx.drawImage(img, x, y, drawW, drawH);
  }
  ctx.restore();
}

function draw() {
  const isMoving = gameState === "PLAYING" || gameState === "START";

  drawRealisticBackground(isMoving);

  pipes.forEach((p) => {
    if (cleanObstacleCanvas) {
      drawPoleImage(cleanObstacleCanvas, p.x, 0, pipeWidth, p.top, true);
      const bottomY = canvas.height - groundHeight - p.bottom;
      drawPoleImage(
        cleanObstacleCanvas,
        p.x,
        bottomY,
        pipeWidth,
        p.bottom,
        false,
      );
    } else {
      ctx.fillStyle = "#73bf2e";
      ctx.fillRect(p.x, 0, pipeWidth, p.top);
      const bottomY = canvas.height - groundHeight - p.bottom;
      ctx.fillRect(p.x, bottomY, pipeWidth, p.bottom);
    }
  });

  drawRealisticGround(isMoving);

  ctx.save();
  ctx.translate(player.x + player.width / 2, player.y + player.height / 2);
  let angle = Math.min(
    Math.PI / 4,
    Math.max(-Math.PI / 4, player.velocity * 0.08),
  );
  ctx.rotate(angle);

  ctx.shadowColor = "rgba(0, 0, 0, 0.4)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 5;

  if (cleanPlayerCanvas) {
    ctx.drawImage(
      cleanPlayerCanvas,
      -player.width / 2,
      -player.height / 2,
      player.width,
      player.height,
    );
  } else {
    ctx.fillStyle = "#ff9933";
    ctx.beginPath();
    ctx.arc(0, 0, player.width / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  if (!isLoginActive()) {
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 4;
    ctx.font = "bold 44px Courier New";
    ctx.textAlign = "center";
    ctx.strokeText(score, canvas.width / 2, 82);
    ctx.fillText(score, canvas.width / 2, 82);
  }

  if (!isLoginActive()) {
    if (gameState === "START") {
      ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
      ctx.fillRect(40, 260, 280, 90);
      ctx.strokeStyle = "#f7d59c";
      ctx.lineWidth = 2;
      ctx.strokeRect(40, 260, 280, 90);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 20px Courier New";
      ctx.fillText("TAP OR SPACE TO FLY!", canvas.width / 2, 312);
    } else if (gameState === "PAUSED") {
      ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
      ctx.fillRect(60, 260, 240, 80);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 24px Courier New";
      ctx.fillText("PAUSED (Press P)", canvas.width / 2, 308);
    } else if (gameState === "GAMEOVER") {
      ctx.fillStyle = "rgba(25, 29, 44, 0.94)";
      ctx.strokeStyle = "#f7d59c";
      ctx.lineWidth = 3;
      ctx.fillRect(45, 215, 270, 175);
      ctx.strokeRect(45, 215, 270, 175);

      ctx.fillStyle = "#ff9933";
      ctx.font = "bold 28px Courier New";
      ctx.fillText("GAME OVER", canvas.width / 2, 258);

      ctx.fillStyle = "#fff";
      ctx.font = "bold 17px Courier New";
      ctx.fillText(`Score: ${score}`, canvas.width / 2, 295);
      ctx.fillText(`Best:  ${highScore}`, canvas.width / 2, 322);
      ctx.fillStyle = "#85d945";
      ctx.font = "bold 15px Courier New";
      ctx.fillText("Click to Restart", canvas.width / 2, 362);
    }
  }
}

function gameLoop() {
  update();
  draw();
  requestAnimationFrame(gameLoop);
}

gameLoop();
