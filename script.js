const videoElement = document.getElementsByClassName("input_video")[0];
const canvasElement = document.getElementsByClassName("output_canvas")[0];
const canvasCtx = canvasElement.getContext("2d");

const loadingScreen = document.getElementById("loading");
const startScreen = document.getElementById("startScreen");
const namePromptScreen = document.getElementById("namePromptScreen");
const gameOverScreen = document.getElementById("gameOverScreen");
const winnerTextDisplay = document.getElementById("winnerTextDisplay");
const scoreLeftEl = document.getElementById("scoreLeft");
const scoreRightEl = document.getElementById("scoreRight");

let playerNames = { left: "Player 1", right: "Player 2" };
let gameMode = "2p";

// --- Initialize Brain.js Neural Network ---
const aiNet = new brain.NeuralNetwork();
const trainingData = [
  { input: [-1, 0], output: [0] }, 
  { input: [-1, 1], output: [0.1] }, 
  { input: [0, 0.5], output: [0.4] }, 
  { input: [1, 0], output: [0.8] }, 
  { input: [1, 1], output: [0.6] }, 
];
aiNet.train(trainingData, { iterations: 2000 });

// Game Constants
const CW = canvasElement.width;
const CH = canvasElement.height;
const GOAL_SIZE = 240;
const GOAL_TOP = CH / 2 - GOAL_SIZE / 2;
const GOAL_BOTTOM = CH / 2 + GOAL_SIZE / 2;

let gameState = "loading"; 

// Mallets (Paddles)
const MALLET_RADIUS = 40;
let leftMallet = {
  x: CW / 4,
  y: CH / 2,
  r: MALLET_RADIUS,
  targetX: CW / 4,
  targetY: CH / 2,
  dx: 0,
  dy: 0,
  lastX: CW / 4,
  lastY: CH / 2,
};
let rightMallet = {
  x: (3 * CW) / 4,
  y: CH / 2,
  r: MALLET_RADIUS,
  targetX: (3 * CW) / 4,
  targetY: CH / 2,
  dx: 0,
  dy: 0,
  lastX: (3 * CW) / 4,
  lastY: CH / 2,
};

// Puck
const PUCK_RADIUS = 25;
const puck = {
  x: CW / 2,
  y: CH / 2,
  r: PUCK_RADIUS,
  dx: 0,
  dy: 0,
  friction: 0.992,
  baseSpeed: 10,
};

let score = { left: 0, right: 0 };
const WIN_SCORE = 3;

function resetPuck(direction) {
  puck.x = CW / 2;
  puck.y = CH / 2;
  puck.dy = (Math.random() * 2 - 1) * 3;
  puck.dx = direction === "left" ? -puck.baseSpeed : puck.baseSpeed;
}

function updateScore() {
  scoreLeftEl.innerText = score.left;
  scoreRightEl.innerText = score.right;
  if (score.left >= WIN_SCORE || score.right >= WIN_SCORE) {
    if (gameState !== "gameover") {
      gameState = "gameover";
      let winnerText =
        score.left >= WIN_SCORE
          ? `${playerNames.left} WINS!`
          : `${playerNames.right} WINS!`;
      winnerTextDisplay.innerText = winnerText;
      gameOverScreen.style.display = "flex";
      handleWin();
    }
  }
}

async function fetchLeaderboard() {
  try {
    const response = await fetch("/api/leaderboard");
    const data = await response.json();
    const list = document.getElementById("leaderboardList");
    if (!list) return;
    list.innerHTML = "";
    if (data.length === 0) {
      list.innerHTML = "<li>No games played yet.</li>";
      return;
    }
    data.forEach((player) => {
      const li = document.createElement("li");
      li.innerHTML = `<span>${player.player_name}</span> <span class="wins">${player.wins} Wins</span>`;
      list.appendChild(li);
    });
  } catch (err) {
    console.error("Leaderboard fetch error:", err);
  }
}

let winRecorded = false;
async function handleWin() {
  if (winRecorded) return;
  winRecorded = true;

  let winnerName =
    score.left >= WIN_SCORE ? playerNames.left : playerNames.right;


  setTimeout(async () => {
    try {
      await fetch("/api/win", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          player_name: winnerName,
          winner_score: Math.max(score.left, score.right),
          loser_score: Math.min(score.left, score.right),
          loser_name:
            winnerName === playerNames.left
              ? playerNames.right
              : playerNames.left,
        }),
      });
      fetchLeaderboard();
    } catch (e) {
      console.error("Failed to record win", e);
    }
  }, 500);
}

function circleCollision(mallet, p) {
  let dx = p.x - mallet.x;
  let dy = p.y - mallet.y;
  let dist = Math.sqrt(dx * dx + dy * dy);

  if (dist < mallet.r + p.r) {
    // Resolve overlap
    let overlap = mallet.r + p.r - dist;
    let nx = dx / dist;
    let ny = dy / dist;

    p.x += nx * overlap;
    p.y += ny * overlap;

    // Relative velocity
    let rvx = p.dx - mallet.dx;
    let rvy = p.dy - mallet.dy;

    let velAlongNormal = rvx * nx + rvy * ny;
    if (velAlongNormal > 0) return; // already separating

    // Bounce (Restitution)
    let e = 0.8;
    let j = -(1 + e) * velAlongNormal;

    p.dx += j * nx + mallet.dx * 0.4;
    p.dy += j * ny + mallet.dy * 0.4;

    // Speed limit
    let speed = Math.sqrt(p.dx * p.dx + p.dy * p.dy);
    const MAX_SPEED = 30;
    if (speed > MAX_SPEED) {
      p.dx = (p.dx / speed) * MAX_SPEED;
      p.dy = (p.dy / speed) * MAX_SPEED;
    }
  }
}

let aiTargetY = CH / 2;
let aiTargetX = (3 * CW) / 4;

function updateAI() {
  let scoreDiff = (score.right - score.left) / WIN_SCORE;
  let speed = Math.sqrt(puck.dx * puck.dx + puck.dy * puck.dy) / 30;
  let result = aiNet.run([scoreDiff, speed]);
  let reactionDelay = result && result[0] !== undefined ? result[0] : 0.5;

  let moveSpeed = 0.5 - reactionDelay * 0.4;
  if (moveSpeed < 0.1) moveSpeed = 0.1;

  // AI Logic
  if (puck.x > CW / 2) {
    // Puck is in AI's territory. Go get it!
    // Move towards the puck
    aiTargetY = puck.y;

    if (puck.x > rightMallet.x - 30) {
      // If the puck is very close or behind the mallet, retreat quickly to get behind it
      aiTargetX = puck.x + 50;
    } else {
      // If we are behind the puck, SMASH it forward!
      aiTargetX = puck.x - 50;
    }
  } else if (puck.dx > 0) {
    // Puck is in Player's territory but moving towards AI. Prepare to intercept.
    let simX = puck.x;
    let simY = puck.y;
    let simDy = puck.dy;
    let simDx = puck.dx;

    let interceptX = (3 * CW) / 4;

    let time = (interceptX - simX) / simDx;
    if (time > 0 && time < 1000) {
      // prevent infinite while loops
      let interceptY = simY + simDy * time;

      // Reflect off walls using math instead of a slow while loop
      let bounces = Math.floor(Math.abs(interceptY) / CH);
      let remY = Math.abs(interceptY) % CH;
      if (bounces % 2 === 1) {
        interceptY = CH - remY;
      } else {
        interceptY = remY;
      }

      let errorMargin = (Math.random() * 200 - 100) * reactionDelay;
      aiTargetY = interceptY + errorMargin;
      aiTargetX = interceptX;
    } else {
      aiTargetY = CH / 2;
      aiTargetX = (3 * CW) / 4;
    }
  } else {
    // Puck is on Player's side and moving away. Return to neutral defensive stance.
    aiTargetY += (CH / 2 - aiTargetY) * 0.05;
    aiTargetX += ((3 * CW) / 4 - aiTargetX) * 0.05;
  }

  // Move AI Mallet smoothly towards target
  rightMallet.targetY = aiTargetY;
  rightMallet.targetX = aiTargetX;

  rightMallet.lastX = rightMallet.x;
  rightMallet.lastY = rightMallet.y;
  rightMallet.x += (rightMallet.targetX - rightMallet.x) * moveSpeed;
  rightMallet.y += (rightMallet.targetY - rightMallet.y) * moveSpeed;

  // Constrain to its own half
  rightMallet.x = Math.max(
    CW / 2 + rightMallet.r + 5,
    Math.min(CW - rightMallet.r, rightMallet.x),
  );
  rightMallet.y = Math.max(
    rightMallet.r,
    Math.min(CH - rightMallet.r, rightMallet.y),
  );

  rightMallet.dx = rightMallet.x - rightMallet.lastX;
  rightMallet.dy = rightMallet.y - rightMallet.lastY;
}

function updateGame() {
  if (gameState !== "playing") return;

  // --- Update Mallets ---
  // Left
  leftMallet.lastX = leftMallet.x;
  leftMallet.lastY = leftMallet.y;
  leftMallet.x += (leftMallet.targetX - leftMallet.x) * 0.4;
  leftMallet.y += (leftMallet.targetY - leftMallet.y) * 0.4;

  // Constrain left mallet to its half
  leftMallet.x = Math.max(
    leftMallet.r,
    Math.min(CW / 2 - leftMallet.r - 5, leftMallet.x),
  );
  leftMallet.y = Math.max(
    leftMallet.r,
    Math.min(CH - leftMallet.r, leftMallet.y),
  );

  leftMallet.dx = leftMallet.x - leftMallet.lastX;
  leftMallet.dy = leftMallet.y - leftMallet.lastY;

  // Right
  if (gameMode === "1p") {
    updateAI();
  } else {
    rightMallet.lastX = rightMallet.x;
    rightMallet.lastY = rightMallet.y;
    rightMallet.x += (rightMallet.targetX - rightMallet.x) * 0.4;
    rightMallet.y += (rightMallet.targetY - rightMallet.y) * 0.4;

    rightMallet.x = Math.max(
      CW / 2 + rightMallet.r + 5,
      Math.min(CW - rightMallet.r, rightMallet.x),
    );
    rightMallet.y = Math.max(
      rightMallet.r,
      Math.min(CH - rightMallet.r, rightMallet.y),
    );

    rightMallet.dx = rightMallet.x - rightMallet.lastX;
    rightMallet.dy = rightMallet.y - rightMallet.lastY;
  }

  // --- Update Puck ---
  puck.x += puck.dx;
  puck.y += puck.dy;

  // Friction
  puck.dx *= puck.friction;
  puck.dy *= puck.friction;

  // Collisions with walls
  // Top & Bottom
  if (puck.y - puck.r < 0) {
    puck.y = puck.r;
    puck.dy *= -0.9;
  }
  if (puck.y + puck.r > CH) {
    puck.y = CH - puck.r;
    puck.dy *= -0.9;
  }

  // Left Wall
  if (puck.x - puck.r < 0) {
    if (puck.y > GOAL_TOP && puck.y < GOAL_BOTTOM) {
      score.right++;
      updateScore();
      if (gameState === "playing") resetPuck("left");
    } else {
      puck.x = puck.r;
      puck.dx *= -0.9;
    }
  }
  // Right Wall
  if (puck.x + puck.r > CW) {
    if (puck.y > GOAL_TOP && puck.y < GOAL_BOTTOM) {
      score.left++;
      updateScore();
      if (gameState === "playing") resetPuck("right");
    } else {
      puck.x = CW - puck.r;
      puck.dx *= -0.9;
    }
  }

  // Collisions with Mallets
  circleCollision(leftMallet, puck);
  circleCollision(rightMallet, puck);
}

function drawRink() {
  // Background already white from CSS, but let's clear it just in case
  // (We will actually overlay the video, so we draw semi-transparent white over the video)
  canvasCtx.fillStyle = "rgba(255, 255, 255, 0.85)";
  canvasCtx.fillRect(0, 0, CW, CH);

  canvasCtx.lineWidth = 4;

  // Center Red Line
  canvasCtx.strokeStyle = "#c0392b";
  canvasCtx.beginPath();
  canvasCtx.moveTo(CW / 2, 0);
  canvasCtx.lineTo(CW / 2, CH);
  canvasCtx.stroke();

  // Center Circle
  canvasCtx.beginPath();
  canvasCtx.arc(CW / 2, CH / 2, 100, 0, Math.PI * 2);
  canvasCtx.stroke();

  // Blue Lines
  canvasCtx.strokeStyle = "#2980b9";
  canvasCtx.beginPath();
  canvasCtx.moveTo(CW / 4, 0);
  canvasCtx.lineTo(CW / 4, CH);
  canvasCtx.stroke();

  canvasCtx.beginPath();
  canvasCtx.moveTo((3 * CW) / 4, 0);
  canvasCtx.lineTo((3 * CW) / 4, CH);
  canvasCtx.stroke();

  // Goals (Red Crease)
  canvasCtx.strokeStyle = "#c0392b";
  canvasCtx.fillStyle = "rgba(192, 57, 43, 0.2)";

  // Left Goal
  canvasCtx.beginPath();
  canvasCtx.arc(0, CH / 2, GOAL_SIZE / 2, -Math.PI / 2, Math.PI / 2);
  canvasCtx.fill();
  canvasCtx.stroke();

  // Right Goal
  canvasCtx.beginPath();
  canvasCtx.arc(CW, CH / 2, GOAL_SIZE / 2, Math.PI / 2, -Math.PI / 2);
  canvasCtx.fill();
  canvasCtx.stroke();

  // Face-off dots
  canvasCtx.fillStyle = "#c0392b";
  const dots = [
    [CW / 4, CH / 4],
    [CW / 4, (3 * CH) / 4],
    [(3 * CW) / 4, CH / 4],
    [(3 * CW) / 4, (3 * CH) / 4],
  ];
  for (let d of dots) {
    canvasCtx.beginPath();
    canvasCtx.arc(d[0], d[1], 15, 0, Math.PI * 2);
    canvasCtx.fill();
  }
}

function drawMallet(m, colorOuter, colorInner) {
  // Shadow
  canvasCtx.fillStyle = "rgba(0,0,0,0.3)";
  canvasCtx.beginPath();
  canvasCtx.arc(m.x + 5, m.y + 5, m.r, 0, Math.PI * 2);
  canvasCtx.fill();

  // Base
  canvasCtx.fillStyle = colorOuter;
  canvasCtx.beginPath();
  canvasCtx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
  canvasCtx.fill();

  // Handle
  canvasCtx.fillStyle = colorInner;
  canvasCtx.beginPath();
  canvasCtx.arc(m.x, m.y, m.r * 0.5, 0, Math.PI * 2);
  canvasCtx.fill();
}

function drawGame() {
  drawRink();

  if (gameState === "playing" || gameState === "gameover") {
    // Draw Left Mallet (Blue)
    drawMallet(leftMallet, "#2980b9", "#3498db");

    // Draw Right Mallet (Red)
    drawMallet(rightMallet, "#c0392b", "#e74c3c");

    // Draw Puck
    // Shadow
    canvasCtx.fillStyle = "rgba(0,0,0,0.2)";
    canvasCtx.beginPath();
    canvasCtx.arc(puck.x + 3, puck.y + 3, puck.r, 0, Math.PI * 2);
    canvasCtx.fill();

    // Body
    canvasCtx.fillStyle = "#2c3e50";
    canvasCtx.beginPath();
    canvasCtx.arc(puck.x, puck.y, puck.r, 0, Math.PI * 2);
    canvasCtx.fill();

    // Inner detail
    canvasCtx.fillStyle = "#34495e";
    canvasCtx.beginPath();
    canvasCtx.arc(puck.x, puck.y, puck.r * 0.6, 0, Math.PI * 2);
    canvasCtx.fill();
  }
}

// MediaPipe Hands callback
function onResults(results) {
  canvasCtx.save();
  canvasCtx.clearRect(0, 0, CW, CH);

  // Draw the mirrored video frame in background
  canvasCtx.translate(CW, 0);
  canvasCtx.scale(-1, 1);
  canvasCtx.drawImage(results.image, 0, 0, CW, CH);
  canvasCtx.restore();

  let resetGestureDetected = false;

  if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
    let handsAboveHead = 0;

    for (const landmarks of results.multiHandLandmarks) {
      // Draw skeleton
      canvasCtx.save();
      canvasCtx.translate(CW, 0);
      canvasCtx.scale(-1, 1);
      drawConnectors(canvasCtx, landmarks, HAND_CONNECTIONS, {
        color: "rgba(0, 255, 0, 0.8)",
        lineWidth: 3,
      });
      drawLandmarks(canvasCtx, landmarks, {
        color: "rgba(255, 0, 0, 0.8)",
        lineWidth: 1,
        radius: 3,
      });
      canvasCtx.restore();

      // Use index finger tip or middle finger tip
      // We use 9 (middle finger MCP base) as a more stable center point for the hand
      const handCenter = landmarks[9];

      const visualX = (1 - handCenter.x) * CW;
      const visualY = handCenter.y * CH;

      // Check if hand is raised high to reset
      if (visualY < CH * 0.2) {
        handsAboveHead++;
      }

      // Target mapping (allowing full X and Y movement within their respective halves)
      if (visualX < CW / 2) {
        leftMallet.targetX = visualX;
        leftMallet.targetY = visualY;
      } else if (gameMode === "2p") {
        rightMallet.targetX = visualX;
        rightMallet.targetY = visualY;
      }
    }

    if (handsAboveHead >= 2 && gameState === "gameover") {
      score.left = 0;
      score.right = 0;
      updateScore();
      resetPuck("left");
      winRecorded = false;
      gameOverScreen.style.display = "none";
      gameState = "playing";
    }
  }

  if (gameState === "playing") {
    updateGame();
  }

  // Draw the rink and game objects ON TOP of the video
  drawGame();
}

const hands = new Hands({
  locateFile: (file) => {
    return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
  },
});
hands.setOptions({
  maxNumHands: 2,
  modelComplexity: 1,
  minDetectionConfidence: 0.5,
  minTrackingConfidence: 0.5,
});
hands.onResults(onResults);

const camera = new Camera(videoElement, {
  onFrame: async () => {
    await hands.send({ image: videoElement });
  },
  width: 1280,
  height: 720,
});

// Start flow
camera
  .start()
  .then(() => {
    loadingScreen.style.display = "none";
    startScreen.style.display = "flex";
    gameState = "start";
    fetchLeaderboard();
  })
  .catch((err) => {
    loadingScreen.innerHTML =
      "<h2>Camera Access Denied or Unavailable.</h2><p>Please allow camera access and reload.</p>";
  });

document.getElementById("btn1P").addEventListener("click", () => {
  gameMode = "1p";
  startScreen.style.display = "none";
  document.getElementById("p2InputDiv").style.display = "none";
  namePromptScreen.style.display = "flex";
});

document.getElementById("btn2P").addEventListener("click", () => {
  gameMode = "2p";
  startScreen.style.display = "none";
  document.getElementById("p2InputDiv").style.display = "block";
  namePromptScreen.style.display = "flex";
});

document.getElementById("startGameFinalBtn").addEventListener("click", () => {
  playerNames.left =
    document.getElementById("p1Input").value.trim() || "Player 1";

  if (gameMode === "2p") {
    playerNames.right =
      document.getElementById("p2Input").value.trim() || "Player 2";
  } else {
    playerNames.right = "AI Opponent";
  }

  namePromptScreen.style.display = "none";
  gameState = "playing";
  resetPuck("left");
});

document.getElementById("mainMenuBtn").addEventListener("click", () => {
  gameOverScreen.style.display = "none";
  startScreen.style.display = "flex";
  score.left = 0;
  score.right = 0;
  scoreLeftEl.innerText = score.left;
  scoreRightEl.innerText = score.right;
  winRecorded = false;
  gameState = "start";
  fetchLeaderboard();
});
