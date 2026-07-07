import express from "express";
import { createServer } from "node:http";
import { Server } from "socket.io";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: "*" },
});

const size = 15;
const rooms = new Map();

app.use((req, res, next) => {
  const blocked = ["/server.js", "/package.json", "/package-lock.json", "/render.yaml", "/README.md"];
  if (blocked.includes(req.path)) {
    res.status(404).send("Not found");
    return;
  }
  next();
});

app.use(express.static(__dirname));

app.get("/health", (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

io.on("connection", (socket) => {
  socket.on("room:create", ({ rule = "freestyle" } = {}) => {
    const room = createRoomCode();
    const state = createRoomState(rule);
    state.players.black = socket.id;
    rooms.set(room, state);
    socket.join(room);
    socket.data.room = room;
    socket.data.color = "black";
    socket.emit("room:joined", { room, color: "black", state: publicState(state) });
  });

  socket.on("room:join", ({ room } = {}) => {
    const code = String(room || "").trim().toUpperCase();
    const state = rooms.get(code);
    if (!state) {
      socket.emit("room:error", { message: "找不到這個房間。" });
      return;
    }

    const color = assignColor(state, socket.id);
    socket.join(code);
    socket.data.room = code;
    socket.data.color = color;
    socket.emit("room:joined", { room: code, color, state: publicState(state) });
    io.to(code).emit("room:state", publicState(state));
  });

  socket.on("room:move", ({ room, x, y } = {}) => {
    const code = String(room || "").trim().toUpperCase();
    const state = rooms.get(code);
    if (!state) return;

    const color = colorForSocket(state, socket.id);
    if (!color || color !== state.current) {
      socket.emit("room:error", { message: "還沒輪到你。" });
      return;
    }

    const result = applyMove(state, Number(x), Number(y), color);
    if (!result.ok) {
      socket.emit("room:error", { message: result.message });
      return;
    }

    io.to(code).emit("room:state", publicState(state));
  });

  socket.on("room:restart", ({ room, rule = "freestyle" } = {}) => {
    const code = String(room || "").trim().toUpperCase();
    const state = rooms.get(code);
    if (!state) return;
    if (!Object.values(state.players).includes(socket.id)) return;

    const players = { ...state.players };
    const scores = { ...state.scores };
    const next = createRoomState(rule);
    next.players = {
      black: players.white,
      white: players.black,
    };
    next.scores = scores;
    rooms.set(code, next);
    emitRoomStateWithColors(code, next);
  });

  socket.on("room:rematch", ({ room, answer } = {}) => {
    const code = String(room || "").trim().toUpperCase();
    const state = rooms.get(code);
    if (!state) return;
    const color = colorForSocket(state, socket.id);
    if (!color) {
      socket.emit("room:error", { message: "觀戰者不能選擇再玩一盤。" });
      return;
    }

    if (answer !== "yes") {
      leaveCurrentRoom(socket);
      return;
    }

    state.rematchVotes[color] = true;
    const bothPlayers = Boolean(state.players.black && state.players.white);
    const bothYes = state.rematchVotes.black && state.rematchVotes.white;

    if (bothPlayers && bothYes) {
      const players = { ...state.players };
      const scores = { ...state.scores };
      const next = createRoomState(state.rule);
      next.players = {
        black: players.white,
        white: players.black,
      };
      next.scores = scores;
      rooms.set(code, next);
      emitRoomStateWithColors(code, next);
      return;
    }

    socket.emit("room:rematch-waiting", { message: "已選 Yes，等待對方選擇。" });
  });

  socket.on("room:leave", () => {
    leaveCurrentRoom(socket);
  });

  socket.on("disconnect", () => {
    leaveCurrentRoom(socket);
  });
});

function createRoomState(rule) {
  return {
    rule: rule === "renju" ? "renju" : "freestyle",
    board: Array.from({ length: size }, () => Array(size).fill(null)),
    moves: [],
    current: "black",
    gameOver: false,
    winner: null,
    winningLine: null,
    rematchVotes: { black: false, white: false },
    players: { black: null, white: null },
    scores: { black: 0, white: 0 },
    updatedAt: Date.now(),
  };
}

function createRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  do {
    code = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function assignColor(state, socketId) {
  if (state.players.black === socketId) return "black";
  if (state.players.white === socketId) return "white";
  if (!state.players.white) {
    state.players.white = socketId;
    return "white";
  }
  if (!state.players.black) {
    state.players.black = socketId;
    return "black";
  }
  return "spectator";
}

function colorForSocket(state, socketId) {
  if (state.players.black === socketId) return "black";
  if (state.players.white === socketId) return "white";
  return "";
}

function applyMove(state, x, y, color) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !inside(x, y)) {
    return { ok: false, message: "落子位置不合法。" };
  }
  if (state.gameOver) return { ok: false, message: "本局已結束。" };
  if (state.board[y][x]) return { ok: false, message: "這裡已經有棋子。" };

  const violation = getRuleViolation(state, x, y, color);
  if (violation) return { ok: false, message: violation };

  state.board[y][x] = color;
  state.moves.push({ x, y, color });

  const result = getWinner(state, x, y, color);
  if (result.win) {
    state.gameOver = true;
    state.winner = color;
    state.winningLine = result.line;
    state.scores[color] += 1;
  } else if (state.moves.length === size * size) {
    state.gameOver = true;
  } else {
    state.current = color === "black" ? "white" : "black";
  }
  state.updatedAt = Date.now();
  return { ok: true };
}

function getRuleViolation(state, x, y, color) {
  if (state.rule !== "renju" || color !== "black") return "";
  state.board[y][x] = color;
  const overline = countLine(state.board, x, y, 1, 0, color) > 5 ||
    countLine(state.board, x, y, 0, 1, color) > 5 ||
    countLine(state.board, x, y, 1, 1, color) > 5 ||
    countLine(state.board, x, y, 1, -1, color) > 5;
  const openThrees = countOpenPatterns(state.board, x, y, color, 3);
  const openFours = countOpenPatterns(state.board, x, y, color, 4);
  state.board[y][x] = null;

  if (overline) return "Renju 規則：黑子不可長連。";
  if (openThrees >= 2) return "Renju 規則：黑子不可雙活三。";
  if (openFours >= 2) return "Renju 規則：黑子不可雙四。";
  return "";
}

function getWinner(state, x, y, color) {
  const lines = [
    getLine(state.board, x, y, 1, 0, color),
    getLine(state.board, x, y, 0, 1, color),
    getLine(state.board, x, y, 1, 1, color),
    getLine(state.board, x, y, 1, -1, color),
  ];
  const bestLine = lines.sort((a, b) => b.length - a.length)[0];
  const best = bestLine.length;

  if (state.rule === "freestyle" && best >= 5) return { win: true, line: bestLine };
  if (state.rule === "renju" && best === 5) return { win: true, line: bestLine };
  if (state.rule === "renju" && color === "white" && best > 5) return { win: true, line: bestLine };
  return { win: false, line: null };
}

function getLine(board, x, y, dx, dy, color) {
  const before = countDirection(board, x, y, -dx, -dy, color);
  const after = countDirection(board, x, y, dx, dy, color);
  return {
    length: before + after + 1,
    start: { x: x - dx * before, y: y - dy * before },
    end: { x: x + dx * after, y: y + dy * after },
  };
}

function countLine(board, x, y, dx, dy, color) {
  return 1 + countDirection(board, x, y, dx, dy, color) + countDirection(board, x, y, -dx, -dy, color);
}

function countDirection(board, x, y, dx, dy, color) {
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

function countOpenPatterns(board, x, y, color, target) {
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

function inside(x, y) {
  return x >= 0 && x < size && y >= 0 && y < size;
}

function publicState(state) {
  return {
    rule: state.rule,
    board: state.board,
    moves: state.moves,
    current: state.current,
    gameOver: state.gameOver,
    winner: state.winner,
    winningLine: state.winningLine,
    scores: state.scores,
  };
}

function emitRoomStateWithColors(room, state) {
  const payload = publicState(state);
  if (state.players.black) {
    io.to(state.players.black).emit("room:state", { ...payload, yourColor: "black" });
  }
  if (state.players.white) {
    io.to(state.players.white).emit("room:state", { ...payload, yourColor: "white" });
  }
  io.to(room).except([state.players.black, state.players.white].filter(Boolean)).emit("room:state", payload);
}

function leaveCurrentRoom(socket) {
  const room = socket.data.room;
  if (!room) return;
  const state = rooms.get(room);
  if (state) {
    if (state.players.black === socket.id) state.players.black = null;
    if (state.players.white === socket.id) state.players.white = null;
    socket.to(room).emit("room:opponent-left", { message: "對方已經退出遊戲間。" });
    if (!state.players.black && !state.players.white) rooms.delete(room);
  }
  socket.leave(room);
  socket.data.room = "";
  socket.data.color = "";
}

setInterval(() => {
  const expires = Date.now() - 1000 * 60 * 60 * 6;
  for (const [room, state] of rooms) {
    if (state.updatedAt < expires) rooms.delete(room);
  }
}, 1000 * 60 * 30);

const port = process.env.PORT || 3000;
httpServer.listen(port, () => {
  console.log(`Gomoku server listening on http://localhost:${port}`);
});
