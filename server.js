
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const QRCode = require("qrcode");
const os = require("os");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));

let game = {
  status: "waiting",
  timeLeft: 90,
  teams: {
    red: { score: 0, players: {} },
    blue: { score: 0, players: {} }
  }
};

let timer = null;

function getIP() {
  const interfaces = os.networkInterfaces();

  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name] || []) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }

  return "localhost";
}

// QR-кодтарға интернеттегі Render HTTPS мекенжайын беру
app.get("/api/qr", async (req, res) => {
  try {
    const base = (
      process.env.RENDER_EXTERNAL_URL ||
      process.env.PUBLIC_URL ||
      `http://${getIP()}:${PORT}`
    ).replace(/\/$/, "");

    const redUrl = `${base}/join.html?team=red`;
    const blueUrl = `${base}/join.html?team=blue`;

    const redQR = await QRCode.toDataURL(redUrl);
    const blueQR = await QRCode.toDataURL(blueUrl);

    res.json({
      red: redQR,
      blue: blueQR,
      redUrl,
      blueUrl
    });
  } catch (error) {
    console.error("QR қатесі:", error);
    res.status(500).json({
      error: "QR-код жасау мүмкін болмады"
    });
  }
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
    for (const player of Object.values(game.teams[team].players)) {
      result.push({
        ...player,
        team
      });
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

function sendCurrentState(socket) {
  socket.emit("game:update", {
    status: game.status,
    timeLeft: game.timeLeft,
    scores: totals(),
    players: publicPlayers()
  });
}

io.on("connection", socket => {
  console.log("Қосылды:", socket.id);

  sendCurrentState(socket);

  socket.on("player:join", data => {
    if (!data) return;

    const team = data.team;

    if (!["red", "blue"].includes(team)) return;

    const playerName = String(data.name || "Қатысушы")
      .trim()
      .slice(0, 30);

    game.teams[team].players[socket.id] = {
      name: playerName || "Қатысушы",
      score: 0
    };

    socket.data.team = team;

    console.log("Қатысушы қосылды:", playerName, team);

    broadcast();
  });

  socket.on("player:clap", count => {
    const team = socket.data.team;

    if (game.status !== "running") return;
    if (!["red", "blue"].includes(team)) return;

    const player = game.teams[team].players[socket.id];

    if (!player) return;

    const amount = Number(count);

    if (!Number.isFinite(amount) || amount <= 0) return;

    // Бір оқиғаға бір шапалақ есептеледі
    player.score += 1;
    game.teams[team].score += 1;

    broadcast();
  });

  socket.on("disconnect", () => {
    const team = socket.data.team;

    if (team && game.teams[team].players[socket.id]) {
      delete game.teams[team].players[socket.id];

      console.log("Қатысушы ажыратылды:", socket.id);

      broadcast();
    }
  });
});

// Ойынды бастау
app.post("/api/start", (req, res) => {
  if (game.status === "running") {
    return res.status(409).json({
      error: "Ойын жүріп жатыр"
    });
  }

  clearInterval(timer);

  for (const team of ["red", "blue"]) {
    game.teams[team].score = 0;

    for (const player of Object.values(game.teams[team].players)) {
      player.score = 0;
    }
  }

  // Жаңа ойын уақыты: 90 секунд
  game.timeLeft = 90;
  game.status = "running";

  broadcast();

  timer = setInterval(() => {
    game.timeLeft--;

    if (game.timeLeft <= 0) {
      game.timeLeft = 0;
      game.status = "finished";

      clearInterval(timer);
      timer = null;
    }

    broadcast();
  }, 1000);

  res.json({ ok: true });
});

// Сервер күйін тексеру
app.get("/health", (req, res) => {
  res.json({
    ok: true,
    game: "SHAPALAK SHOW",
    status: game.status
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("ШАПАЛАҚ ШОУ сервері іске қосылды");
  console.log(`Жергілікті мекенжай: http://localhost:${PORT}`);
});
