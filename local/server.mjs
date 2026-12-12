// Local demo server: same protocol as the AWS version.
//   $connect    -> remember the client, announce the join to everyone else
//   sendMessage -> broadcast {type:"message", username, message, sentAt} to all
//   $disconnect -> forget the client
import { WebSocketServer } from "ws";

const port = Number(process.env.PORT || 8080);
const wss = new WebSocketServer({ port });
const clients = new Map(); // ws -> username

function broadcast(payload, except = null) {
  const data = JSON.stringify(payload);
  for (const client of clients.keys()) {
    if (client !== except && client.readyState === client.OPEN) client.send(data);
  }
}

wss.on("connection", (ws, req) => {
  const url = new URL(req.url, "http://localhost");
  const username = (url.searchParams.get("username") || "Anonymous").slice(0, 32);
  clients.set(ws, username);
  console.log(`${username} connected (${clients.size} online)`);
  broadcast(
    { type: "system", message: `${username} joined the chat`, sentAt: new Date().toISOString() },
    ws,
  );

  ws.on("message", (raw) => {
    let body;
    try {
      body = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (body.action !== "sendMessage") return;
    const message = String(body.message ?? "").trim().slice(0, 1000);
    if (!message) return;
    broadcast({
      type: "message",
      username: String(body.username || username).slice(0, 32),
      message,
      sentAt: new Date().toISOString(),
    });
  });

  ws.on("close", () => {
    clients.delete(ws);
    console.log(`${username} disconnected (${clients.size} online)`);
  });
});

console.log(`Local chat server listening on ws://localhost:${port}`);
