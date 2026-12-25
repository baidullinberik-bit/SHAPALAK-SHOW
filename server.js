
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const QRCode = require("qrcode");
const os = require("os");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const PORT = process.env.PORT || 3000;

let game = {
  status: "waiting",
  timeLeft: 120,
  teams: {
    red: { score: 0, players: {} },
    blue: { score: 0, players: {} }
  }
};

function getIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name] || []) {
      if (net.family === "IPv4" && !net.internal) return net.address;
    }
  }
  return "localhost";
}

app.get("/api/qr", async (req, res) => {
  const host = process.env.PUBLIC_URL || `http://${getIP()}:${PORT}`;
  const base = host.replace(/\/$/, "");
  res.json({
    red: await QRCode.toDataURL(`${base}/join.html?team=red`),
    blue: await QRCode.toDataURL(`${base}/join.html?team=blue`)
  });
});

function totals() {
  return {
    red: game.teams.red.score,
    blue: game.teams.blue.score
  };
}

function publicPlayers() {
  const result = [];
  for (const team of ["red", "blue"]) {
    for (const p of Object.values(game.teams[team].players)) {
      result.push({ ...p, team });
    }
  }
  return result;
}

function broadcast() {
  io.emit("game:update", {
    status: game.status,
    timeLeft: game.timeLeft,
    scores: totals(),
    players: publicPlayers()
  });
}

io.on("connection", socket => {
  socket.emit("game:update", {
    status: game.status,
    timeLeft: game.timeLeft,
    scores: totals(),
    players: publicPlayers()
  });

  socket.on("player:join", ({ name, team }) => {
    if (!["red", "blue"].includes(team)) return;
    const playerName = String(name || "Қатысушы").trim().slice(0, 30);
    game.teams[team].players[socket.id] = {
      name: playerName || "Қатысушы",
      score: 0
    };
    socket.data.team = team;
    broadcast();
  });

  socket.on("player:clap", count => {
    const team = socket.data.team;
    if (game.status !== "running") return;
    if (!["red", "blue"].includes(team)) return;

    const player = game.teams[team].players[socket.id];
    if (!player) return;

    const amount = Math.max(0, Math.min(1, Number(count) || 0));
    if (!amount) return;

    player.score += 1;
    game.teams[team].score += 1;
    broadcast();
  });

  socket.on("disconnect", () => {
    const team = socket.data.team;
    if (team && game.teams[team].players[socket.id]) {
      delete game.teams[team].players[socket.id];
      broadcast();
    }
  });
});

let timer = null;

app.post("/api/start", (req, res) => {
  if (game.status === "running") {
    return res.status(409).json({ error: "Ойын жүріп жатыр" });
  }

  for (const team of ["red", "blue"]) {
    game.teams[team].score = 0;
    for (const player of Object.values(game.teams[team].players)) {
      player.score = 0;
    }
  }

  game.timeLeft = 120;
  game.status = "running";
  clearInterval(timer);
  broadcast();

  timer = setInterval(() => {
    game.timeLeft--;
    if (game.timeLeft <= 0) {
      game.timeLeft = 0;
      game.status = "finished";
      clearInterval(timer);
    }
    broadcast();
  }, 1000);

  res.json({ ok: true });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`SHAPALAK SHOW: http://localhost:${PORT}`);
});
