const size = 15;
const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");
const statusText = document.getElementById("statusText");
const moveList = document.getElementById("moveList");
const blackScore = document.getElementById("blackScore");
const whiteScore = document.getElementById("whiteScore");
const difficultySelect = document.getElementById("difficultySelect");
const difficultyGroup = document.getElementById("difficultyGroup");
const networkBox = document.getElementById("networkBox");
const networkHint = document.getElementById("networkHint");
const roomCode = document.getElementById("roomCode");
const celebration = document.getElementById("celebration");
const boardWinIntro = document.getElementById("boardWinIntro");
const boardWinIntroText = boardWinIntro.querySelector("strong");
const rematchPrompt = document.getElementById("rematchPrompt");
const rematchYesBtn = document.getElementById("rematchYesBtn");
const rematchNoBtn = document.getElementById("rematchNoBtn");

let board = createBoard();
let current = "black";
let rule = "freestyle";
let mode = "local";
let gameOver = false;
let moves = [];
let scores = { black: 0, white: 0 };
let aiThinking = false;
let celebrationTimer = null;
let celebrationIntroTimer = null;
let rematchPromptTimer = null;
let winningLine = null;
let computerPlayerColor = "black";
let computerAiColor = "white";
let socket = null;
let network = {
  connected: false,
  room: "",
  playerColor: "",
  opponentConnected: false,
};

const labels = {
  black: "黑子",
  white: "白子",
  beginner: "初級",
  intermediate: "中級",
  advanced: "高級",
  pro: "職業",
};

function createBoard() {
  return Array.from({ length: size }, () => Array(size).fill(null));
}

function drawBoard() {
  const w = canvas.width;
  const margin = 42;
  const cell = (w - margin * 2) / (size - 1);

  ctx.clearRect(0, 0, w, w);
  ctx.fillStyle = "#d8a35d";
  ctx.fillRect(0, 0, w, w);

  ctx.strokeStyle = "#5f3c1e";
  ctx.lineWidth = 2;
  for (let i = 0; i < size; i += 1) {
    const p = margin + i * cell;
    ctx.beginPath();
    ctx.moveTo(margin, p);
    ctx.lineTo(w - margin, p);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p, margin);
    ctx.lineTo(p, w - margin);
    ctx.stroke();
  }

  [[3, 3], [11, 3], [7, 7], [3, 11], [11, 11]].forEach(([x, y]) => drawStar(x, y, margin, cell));

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (board[y][x]) drawStone(x, y, board[y][x], margin, cell);
    }
  }

  drawLastMoveMarker(margin, cell);
  drawWinningLine(margin, cell);
}

function drawStar(x, y, margin, cell) {
  ctx.beginPath();
  ctx.arc(margin + x * cell, margin + y * cell, 5, 0, Math.PI * 2);
  ctx.fillStyle = "#5f3c1e";
  ctx.fill();
}

function drawStone(x, y, color, margin, cell) {
  const px = margin + x * cell;
  const py = margin + y * cell;
  const radius = cell * 0.38;
  const grad = ctx.createRadialGradient(px - 8, py - 10, 4, px, py, radius);

  if (color === "black") {
    grad.addColorStop(0, "#5b6472");
    grad.addColorStop(1, "#050505");
  } else {
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(1, "#d6dde8");
  }

  ctx.beginPath();
  ctx.arc(px, py, radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = color === "black" ? "#000" : "#9aa4b2";
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawLastMoveMarker(margin, cell) {
  const lastMove = moves[moves.length - 1];
  if (!lastMove) return;
  const px = margin + lastMove.x * cell;
  const py = margin + lastMove.y * cell;

  ctx.beginPath();
  ctx.arc(px, py, Math.max(4, cell * 0.105), 0, Math.PI * 2);
  ctx.fillStyle = "#ef233c";
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawWinningLine(margin, cell) {
  if (!winningLine) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(margin + winningLine.start.x * cell, margin + winningLine.start.y * cell);
  ctx.lineTo(margin + winningLine.end.x * cell, margin + winningLine.end.y * cell);
  ctx.strokeStyle = "#ef233c";
  ctx.lineWidth = Math.max(6, cell * 0.16);
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(255, 255, 255, 0.95)";
  ctx.shadowBlur = 8;
  ctx.stroke();
  ctx.restore();
}

function canvasToPoint(event) {
  const rect = canvas.getBoundingClientRect();
  const scale = canvas.width / rect.width;
  const margin = 42;
  const cell = (canvas.width - margin * 2) / (size - 1);
  const x = Math.round(((event.clientX - rect.left) * scale - margin) / cell);
  const y = Math.round(((event.clientY - rect.top) * scale - margin) / cell);
  if (x < 0 || x >= size || y < 0 || y >= size) return null;
  return { x, y };
}

function placeStone(x, y, color, source = "player") {
  if (mode === "network" && source === "player") {
    requestNetworkMove(x, y);
    return false;
  }

  return applyMove(x, y, color, source);
}

function applyMove(x, y, color, source = "player") {
  if (gameOver || board[y][x] || aiThinking) return false;
  const violation = getRuleViolation(x, y, color);
  if (violation) {
    statusText.textContent = violation;
    return false;
  }

  board[y][x] = color;
  moves.push({ x, y, color, source });
  drawBoard();
  renderMoves();

  const result = getWinner(x, y, color);
  if (result.win) {
    endGame(color, result.message, result.line);
    return true;
  }

  if (moves.length === size * size) {
    gameOver = true;
    statusText.textContent = "棋盤已滿，平手。";
    return true;
  }

  current = color === "black" ? "white" : "black";
  updateStatus();

  if (mode === "computer" && current === computerAiColor && source !== "ai") {
    queueComputerMove();
  }
  return true;
}

function getRuleViolation(x, y, color) {
  if (rule !== "renju" || color !== "black") return "";
  board[y][x] = color;
  const overline = countLine(x, y, 1, 0, color) > 5 ||
    countLine(x, y, 0, 1, color) > 5 ||
    countLine(x, y, 1, 1, color) > 5 ||
    countLine(x, y, 1, -1, color) > 5;
  const openThrees = countOpenPatterns(x, y, color, 3);
  const openFours = countOpenPatterns(x, y, color, 4);
  board[y][x] = null;

  if (overline) return "Renju 規則：黑子不可長連。";
  if (openThrees >= 2) return "Renju 規則：黑子不可雙活三。";
  if (openFours >= 2) return "Renju 規則：黑子不可雙四。";
  return "";
}

function countOpenPatterns(x, y, color, target) {
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  let total = 0;
  for (const [dx, dy] of dirs) {
    const line = [];
    for (let i = -5; i <= 5; i += 1) {
      const nx = x + dx * i;
      const ny = y + dy * i;
      if (!inside(nx, ny)) line.push("x");
      else if (board[ny][nx] === color) line.push("o");
      else if (board[ny][nx]) line.push("x");
      else line.push(".");
    }
    const pattern = target === 3 ? ".ooo." : ".oooo.";
    if (line.join("").includes(pattern)) total += 1;
  }
  return total;
}

function getWinner(x, y, color) {
  const lines = [
    getLine(x, y, 1, 0, color),
    getLine(x, y, 0, 1, color),
    getLine(x, y, 1, 1, color),
    getLine(x, y, 1, -1, color),
  ];
  const bestLine = lines.sort((a, b) => b.length - a.length)[0];
  const best = bestLine.length;

  if (rule === "freestyle" && best >= 5) {
    return { win: true, message: `${labels[color]}五子連線獲勝。`, line: bestLine };
  }
  if (rule === "renju" && best === 5) {
    return { win: true, message: `${labels[color]}五子連線獲勝。`, line: bestLine };
  }
  if (rule === "renju" && color === "white" && best > 5) {
    return { win: true, message: "白子長連獲勝。", line: bestLine };
  }
  return { win: false, message: "" };
}

function getLine(x, y, dx, dy, color) {
  const before = countDirection(x, y, -dx, -dy, color);
  const after = countDirection(x, y, dx, dy, color);
  return {
    length: before + after + 1,
    start: { x: x - dx * before, y: y - dy * before },
    end: { x: x + dx * after, y: y + dy * after },
  };
}

function countLine(x, y, dx, dy, color) {
  return 1 + countDirection(x, y, dx, dy, color) + countDirection(x, y, -dx, -dy, color);
}

function countDirection(x, y, dx, dy, color) {
  let total = 0;
  let nx = x + dx;
  let ny = y + dy;
  while (inside(nx, ny) && board[ny][nx] === color) {
    total += 1;
    nx += dx;
    ny += dy;
  }
  return total;
}

function inside(x, y) {
  return x >= 0 && x < size && y >= 0 && y < size;
}

function endGame(color, message, line) {
  gameOver = true;
  winningLine = line;
  drawBoard();
  scores[color] += 1;
  blackScore.textContent = scores.black;
  whiteScore.textContent = scores.white;
  statusText.textContent = message;
  if (mode === "computer") {
    if (color === computerPlayerColor) {
      showVictorySequence("你贏了!!", showRematchPrompt);
    } else {
      showBoardResult("你輸了", { type: "lose" });
      rematchPromptTimer = window.setTimeout(showRematchPrompt, 2000);
    }
  }
}

function clearCelebrationTimers() {
  if (celebrationTimer) window.clearTimeout(celebrationTimer);
  if (celebrationIntroTimer) window.clearTimeout(celebrationIntroTimer);
  if (rematchPromptTimer) window.clearTimeout(rematchPromptTimer);
  celebrationTimer = null;
  celebrationIntroTimer = null;
  rematchPromptTimer = null;
  boardWinIntro.classList.remove("show");
  boardWinIntro.classList.remove("lose");
  boardWinIntro.setAttribute("aria-hidden", "true");
}

function showBoardResult(message, options = {}) {
  clearCelebrationTimers();
  boardWinIntroText.textContent = message;
  boardWinIntro.classList.toggle("lose", options.type === "lose");
  boardWinIntro.classList.add("show");
  boardWinIntro.setAttribute("aria-hidden", "false");
}

function showVictorySequence(message = "你贏了!!", onComplete = null) {
  showBoardResult(message);

  celebrationIntroTimer = window.setTimeout(() => {
    boardWinIntro.classList.remove("show");
    boardWinIntro.setAttribute("aria-hidden", "true");
    celebrationIntroTimer = null;
    showCelebration(10000, onComplete);
  }, 2000);
}

function showCelebration(duration = 10000, onComplete = null) {
  clearCelebrationTimers();
  celebration.classList.add("show");
  celebration.setAttribute("aria-hidden", "false");
  celebrationTimer = window.setTimeout(() => {
    celebration.classList.remove("show");
    celebration.setAttribute("aria-hidden", "true");
    celebrationTimer = null;
    if (typeof onComplete === "function") onComplete();
  }, duration);
}

function showRematchPrompt() {
  if (mode === "network" && !network.room) return;
  if (mode !== "network" && mode !== "computer") return;
  clearCelebrationTimers();
  celebration.classList.remove("show");
  celebration.setAttribute("aria-hidden", "true");
  rematchYesBtn.disabled = false;
  rematchNoBtn.disabled = false;
  rematchPrompt.classList.add("show");
  rematchPrompt.setAttribute("aria-hidden", "false");
  networkHint.textContent = mode === "network"
    ? "請選擇是否再玩一盤。雙方都選 Yes 後才會開始下一盤。"
    : "請選擇是否再來一盤。選 Yes 會交換黑白子。";
  if (mode === "computer") {
    statusText.textContent = "請選擇是否再來一盤。選 Yes 會交換黑白子。";
  }
}

function hideRematchPrompt() {
  rematchPrompt.classList.remove("show");
  rematchPrompt.setAttribute("aria-hidden", "true");
  rematchYesBtn.disabled = false;
  rematchNoBtn.disabled = false;
}

function queueComputerMove() {
  aiThinking = true;
  statusText.textContent = `${labels[difficultySelect.value]}電腦思考中...`;
  window.setTimeout(() => {
    const move = chooseComputerMove(difficultySelect.value);
    aiThinking = false;
    if (move) applyMove(move.x, move.y, computerAiColor, "ai");
  }, difficultySelect.value === "pro" ? 520 : 360);
}

function chooseComputerMove(level) {
  const candidates = getCandidateMoves();
  if (!candidates.length) return { x: 7, y: 7 };

  if (level === "beginner") {
    return candidates[Math.floor(Math.random() * Math.min(candidates.length, 18))];
  }

  const scored = candidates.map((move) => ({
    ...move,
    score: scoreMove(move.x, move.y, "white", level) + scoreMove(move.x, move.y, "black", level) * defenseWeight(level),
  })).sort((a, b) => b.score - a.score);

  if (level === "intermediate") {
    return scored[Math.floor(Math.random() * Math.min(scored.length, 4))];
  }
  if (level === "advanced") return scored[0];
  return chooseProMove(scored.slice(0, 10));
}

function defenseWeight(level) {
  if (level === "intermediate") return 0.86;
  if (level === "advanced") return 1.05;
  return 1.18;
}

function chooseProMove(topMoves) {
  let best = topMoves[0];
  for (const move of topMoves) {
    board[move.y][move.x] = "white";
    const reply = getCandidateMoves()
      .map((candidate) => scoreMove(candidate.x, candidate.y, "black", "pro"))
      .sort((a, b) => b - a)[0] || 0;
    board[move.y][move.x] = null;
    const value = move.score - reply * 0.42 + centerBonus(move.x, move.y);
    if (!best || value > best.value) best = { ...move, value };
  }
  return best;
}

function getCandidateMoves() {
  if (!moves.length) return [{ x: 7, y: 7 }];
  const seen = new Set();
  const candidates = [];
  for (const move of moves) {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const x = move.x + dx;
        const y = move.y + dy;
        const key = `${x},${y}`;
        if (inside(x, y) && !board[y][x] && !seen.has(key)) {
          seen.add(key);
          candidates.push({ x, y });
        }
      }
    }
  }
  return candidates.sort((a, b) => centerBonus(b.x, b.y) - centerBonus(a.x, a.y));
}

function scoreMove(x, y, color, level) {
  const enemy = color === "black" ? "white" : "black";
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  let score = centerBonus(x, y);

  board[y][x] = color;
  for (const [dx, dy] of dirs) {
    score += patternValue(countLine(x, y, dx, dy, color), openEnds(x, y, dx, dy, color));
  }
  board[y][x] = null;

  if (level === "advanced" || level === "pro") {
    board[y][x] = enemy;
    for (const [dx, dy] of dirs) {
      score += patternValue(countLine(x, y, dx, dy, enemy), openEnds(x, y, dx, dy, enemy)) * 0.14;
    }
    board[y][x] = null;
  }
  return score;
}

function patternValue(length, open) {
  if (length >= 5) return 1000000;
  if (length === 4 && open === 2) return 120000;
  if (length === 4 && open === 1) return 26000;
  if (length === 3 && open === 2) return 9500;
  if (length === 3 && open === 1) return 1300;
  if (length === 2 && open === 2) return 620;
  if (length === 2 && open === 1) return 120;
  return length * 12 + open * 8;
}

function openEnds(x, y, dx, dy, color) {
  return Number(edgeAfterLine(x, y, dx, dy, color)) + Number(edgeAfterLine(x, y, -dx, -dy, color));
}

function edgeAfterLine(x, y, dx, dy, color) {
  let nx = x + dx;
  let ny = y + dy;
  while (inside(nx, ny) && board[ny][nx] === color) {
    nx += dx;
    ny += dy;
  }
  return inside(nx, ny) && !board[ny][nx];
}

function centerBonus(x, y) {
  return 18 - Math.abs(7 - x) - Math.abs(7 - y);
}

function renderMoves() {
  moveList.innerHTML = moves
    .map((move) => `<li>${labels[move.color]}：${String.fromCharCode(65 + move.x)}${move.y + 1}</li>`)
    .join("");
  moveList.scrollTop = moveList.scrollHeight;
}

function updateStatus() {
  if (mode === "network") {
    if (!network.connected) {
      statusText.textContent = "網路尚未連線，請確認用部署網址或本機 Node 伺服器開啟。";
      return;
    }
    if (!network.room) {
      statusText.textContent = "網路模式：請建立房間或加入房間。";
      return;
    }
    const role = network.playerColor ? `你是${labels[network.playerColor]}` : "你是觀戰者";
    const turn = current === network.playerColor ? "輪到你" : `輪到${labels[current]}`;
    statusText.textContent = `${role}，房間 ${network.room}，${turn}。`;
    return;
  }
  if (mode === "computer") {
    const role = `你是${labels[computerPlayerColor]}`;
    const turn = current === computerPlayerColor ? "輪到你" : "輪到電腦";
    statusText.textContent = `${role}，${turn}。`;
    return;
  }
  statusText.textContent = `輪到${labels[current]}。`;
}

function resetLocalState(keepScore = true) {
  board = createBoard();
  current = "black";
  gameOver = false;
  moves = [];
  aiThinking = false;
  winningLine = null;
  clearCelebrationTimers();
  hideRematchPrompt();
  celebration.classList.remove("show");
  celebration.setAttribute("aria-hidden", "true");
  if (!keepScore) scores = { black: 0, white: 0 };
  drawBoard();
  renderMoves();
  updateStatus();
  if (mode === "computer" && computerAiColor === "black") {
    queueComputerMove();
  }
}

function restart(keepScore = true) {
  if (mode === "network" && network.room && socket?.connected) {
    socket.emit("room:restart", { room: network.room, rule });
    return;
  }
  resetLocalState(keepScore);
}

function setMode(nextMode) {
  if (mode === "network" && nextMode !== "network") leaveNetworkRoom();
  mode = nextMode;
  if (mode === "computer") {
    computerPlayerColor = "black";
    computerAiColor = "white";
  }
  document.querySelectorAll("[data-mode]").forEach((button) => {
    button.classList.toggle("active", button.dataset.mode === mode);
  });
  difficultyGroup.style.display = mode === "computer" ? "block" : "none";
  networkBox.classList.toggle("visible", mode === "network");
  resetLocalState();
  if (mode === "network") initSocket();
}

function setRule(nextRule) {
  rule = nextRule;
  document.querySelectorAll("[data-rule]").forEach((button) => {
    button.classList.toggle("active", button.dataset.rule === rule);
  });
  if (mode === "network" && network.room && socket?.connected) {
    socket.emit("room:restart", { room: network.room, rule });
    return;
  }
  resetLocalState();
}

function undo() {
  if (mode === "network") {
    networkHint.textContent = "網路對戰暫不提供悔棋，避免雙方狀態不同步。";
    return;
  }
  if (aiThinking || !moves.length) return;
  const steps = mode === "computer" && moves.length > 1 ? 2 : 1;
  for (let i = 0; i < steps; i += 1) {
    const move = moves.pop();
    if (move) board[move.y][move.x] = null;
  }
  current = moves.length % 2 === 0 ? "black" : "white";
  gameOver = false;
  winningLine = null;
  clearCelebrationTimers();
  celebration.classList.remove("show");
  celebration.setAttribute("aria-hidden", "true");
  drawBoard();
  renderMoves();
  updateStatus();
}

function initSocket() {
  if (!window.io) {
    networkHint.textContent = "目前不是透過 Node/Socket.IO 伺服器開啟，無法使用真正網路對戰。";
    network.connected = false;
    updateStatus();
    return;
  }
  if (socket) return;

  socket = window.io();
  socket.on("connect", () => {
    network.connected = true;
    networkHint.textContent = "已連上網路對戰伺服器。";
    updateStatus();
  });
  socket.on("disconnect", () => {
    network.connected = false;
    networkHint.textContent = "已與對戰伺服器斷線。";
    updateStatus();
  });
  socket.on("room:joined", ({ room, color, state }) => {
    network.room = room;
    network.playerColor = color;
    roomCode.value = room;
    networkHint.textContent = color === "spectator"
      ? `房間 ${room} 已滿，你正在觀戰。`
      : `已加入房間 ${room}，你是${labels[color]}。`;
    syncNetworkState(state);
  });
  socket.on("room:state", syncNetworkState);
  socket.on("room:error", ({ message }) => {
    networkHint.textContent = message;
  });
  socket.on("room:opponent-left", ({ message } = {}) => {
    network.opponentConnected = false;
    networkHint.textContent = message || "對方已經退出遊戲間。";
    hideRematchPrompt();
  });
  socket.on("room:rematch-waiting", ({ message } = {}) => {
    networkHint.textContent = message || "已選 Yes，等待對方選擇。";
    rematchYesBtn.disabled = true;
  });
}

function createNetworkRoom() {
  initSocket();
  if (!socket?.connected) {
    networkHint.textContent = "尚未連上對戰伺服器。";
    return;
  }
  socket.emit("room:create", { rule });
}

function joinNetworkRoom() {
  initSocket();
  if (!socket?.connected) {
    networkHint.textContent = "尚未連上對戰伺服器。";
    return;
  }
  const code = roomCode.value.trim().toUpperCase();
  if (!code) {
    networkHint.textContent = "請先輸入房間代碼。";
    return;
  }
  socket.emit("room:join", { room: code });
}

function leaveNetworkRoom(showMessage = false) {
  const hadRoom = Boolean(network.room);
  if (network.room && socket?.connected) {
    socket.emit("room:leave", { room: network.room });
  }
  network.room = "";
  network.playerColor = "";
  network.opponentConnected = false;
  hideRematchPrompt();
  if (showMessage && hadRoom) {
    networkHint.textContent = "已退出遊戲間。";
    resetLocalState();
  }
}

function requestNetworkMove(x, y) {
  if (!socket?.connected || !network.room) {
    networkHint.textContent = "請先建立或加入房間。";
    return;
  }
  if (gameOver) return;
  if (network.playerColor !== current) {
    networkHint.textContent = "還沒輪到你。";
    return;
  }
  socket.emit("room:move", { room: network.room, x, y });
}

function syncNetworkState(state) {
  if (!state) return;
  const wasGameOver = gameOver;
  if (state.yourColor) {
    network.playerColor = state.yourColor;
  }
  rule = state.rule || rule;
  board = state.board || createBoard();
  moves = state.moves || [];
  current = state.current || "black";
  gameOver = Boolean(state.gameOver);
  winningLine = state.winningLine || null;
  scores = state.scores || scores;
  blackScore.textContent = scores.black;
  whiteScore.textContent = scores.white;
  document.querySelectorAll("[data-rule]").forEach((button) => {
    button.classList.toggle("active", button.dataset.rule === rule);
  });
  drawBoard();
  renderMoves();
  updateStatus();

  if (!state.gameOver) {
    hideRematchPrompt();
  }

  if (state.gameOver && !wasGameOver && state.winner) {
    if (state.winner === network.playerColor) {
      showVictorySequence("你贏了!!", showRematchPrompt);
    } else if (network.playerColor === "black" || network.playerColor === "white") {
      showBoardResult("你輸了", { type: "lose" });
      rematchPromptTimer = window.setTimeout(showRematchPrompt, 12000);
    }
  }
}

function voteRematch(answer) {
  if (mode === "computer") {
    if (answer === "yes") {
      const previousPlayerColor = computerPlayerColor;
      computerPlayerColor = computerAiColor;
      computerAiColor = previousPlayerColor;
      hideRematchPrompt();
      resetLocalState();
    } else {
      hideRematchPrompt();
      clearCelebrationTimers();
      celebration.classList.remove("show");
      celebration.setAttribute("aria-hidden", "true");
      drawBoard();
      statusText.textContent = "已結束電腦對戰，可調整設定後重新開始。";
    }
    return;
  }

  if (!socket?.connected || !network.room) {
    networkHint.textContent = "目前不在遊戲間。";
    return;
  }
  rematchYesBtn.disabled = true;
  rematchNoBtn.disabled = true;
  socket.emit("room:rematch", { room: network.room, answer });
  if (answer === "yes") {
    networkHint.textContent = "已選 Yes，等待對方選擇。";
  } else {
    networkHint.textContent = "已選 No，正在退出遊戲間。";
    network.room = "";
    network.playerColor = "";
    network.opponentConnected = false;
    hideRematchPrompt();
    resetLocalState();
  }
}

canvas.addEventListener("click", (event) => {
  if (mode === "computer" && current !== computerPlayerColor) return;
  const point = canvasToPoint(event);
  if (!point) return;
  placeStone(point.x, point.y, current);
});

document.querySelectorAll("[data-mode]").forEach((button) => {
  button.addEventListener("click", () => setMode(button.dataset.mode));
});

document.querySelectorAll("[data-rule]").forEach((button) => {
  button.addEventListener("click", () => setRule(button.dataset.rule));
});

document.getElementById("restartBtn").addEventListener("click", () => restart());
document.getElementById("undoBtn").addEventListener("click", undo);
document.getElementById("createRoomBtn").addEventListener("click", createNetworkRoom);
document.getElementById("joinRoomBtn").addEventListener("click", joinNetworkRoom);
document.getElementById("leaveRoomBtn").addEventListener("click", () => leaveNetworkRoom(true));
rematchYesBtn.addEventListener("click", () => voteRematch("yes"));
rematchNoBtn.addEventListener("click", () => voteRematch("no"));
difficultySelect.addEventListener("change", () => {
  if (mode === "computer") resetLocalState();
});

difficultyGroup.style.display = "none";
drawBoard();
updateStatus();
