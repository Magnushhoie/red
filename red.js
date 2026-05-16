const fs = require("fs");
const WebSocket = require("ws");

const HOST = "0-100-game-server.andershellmann.partykit.dev";
const QUESTIONS_FILE = "questions.json";
const MAX_GAMES = 200;

function connect(roomCode) {
  const id = crypto.randomUUID();
  const ws = new WebSocket(`wss://${HOST}/parties/main/${roomCode}?_pk=${id}`);
  ws.playerId = id;
  return ws;
}

function send(ws, msg) { ws.send(JSON.stringify(msg)); }

function autoRespond(ws) {
  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === "question")      send(ws, { type: "submit-answer", answer: 50 });
    if (msg.type === "reveal")        send(ws, { type: "next" });
    if (msg.type === "round-summary") send(ws, { type: "next" });
  });
}

function playGame(seenIds = []) {
  return new Promise((resolve, reject) => {
    const room = "H" + Math.random().toString(36).slice(2, 8);
    const collected = [];
    let player2;

    const host = connect(room);
    autoRespond(host);

    host.on("open", () => {
      send(host, { type: "join", playerName: "Bot1", seenQuestionIds: seenIds });
    });

    host.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());

      if (msg.type === "lobby-update" && !player2 && msg.players.length === 1) {
        player2 = connect(room);
        player2.on("open", () => send(player2, { type: "join", playerName: "Bot2", seenQuestionIds: [] }));
        autoRespond(player2);
        player2.on("error", reject);
      }

      if (msg.type === "lobby-update" && msg.players.length >= 2) {
        send(host, { type: "start-game" });
      }

      if (msg.type === "question") {
        collected.push({ question: msg.questionText, category: msg.category });
      }

      if (msg.type === "reveal") {
        collected[collected.length - 1].correctAnswer = msg.correctAnswer;
      }

      if (msg.type === "game-over") {
        host.close();
        player2?.close();
        resolve({ collected, questionIds: msg.questionIds });
      }

      if (msg.type === "error") {
        host.close();
        player2?.close();
        reject(new Error(msg.message));
      }
    });

    host.on("error", reject);
  });
}

function loadQuestions() {
  try { return JSON.parse(fs.readFileSync(QUESTIONS_FILE, "utf8")); }
  catch { return {}; }
}

function saveQuestions(questions) {
  fs.writeFileSync(QUESTIONS_FILE, JSON.stringify(questions, null, 2));
}

async function main() {
  const questions = loadQuestions();

  for (let game = 1; game <= MAX_GAMES; game++) {
    const seenIds = Object.keys(questions);
    const { collected, questionIds } = await playGame(seenIds);

    let newCount = 0;
    for (let i = 0; i < questionIds.length; i++) {
      const id = questionIds[i];
      if (!questions[id]) {
        questions[id] = { id, ...collected[i] };
        newCount++;
      }
    }

    saveQuestions(questions);
    const total = Object.keys(questions).length;
    console.log(`Game ${game}: +${newCount} new (${total} total)`);

    if (newCount === 0) {
      console.log("No new questions found. Question pool exhausted.");
      break;
    }
  }
}

main().catch(console.error);