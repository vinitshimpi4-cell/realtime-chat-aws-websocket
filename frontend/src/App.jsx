import { useEffect, useRef, useState } from "react";

const WS_URL = import.meta.env.VITE_WEBSOCKET_URL || "ws://localhost:8080";

export default function App() {
  const [username, setUsername] = useState("");
  const [joined, setJoined] = useState(false);
  const [status, setStatus] = useState("disconnected"); // disconnected | connecting | connected
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const socketRef = useRef(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => () => socketRef.current?.close(), []);

  function join(e) {
    e.preventDefault();
    const name = username.trim();
    if (!name) return;
    setStatus("connecting");
    const ws = new WebSocket(`${WS_URL}?username=${encodeURIComponent(name)}`);
    socketRef.current = ws;

    ws.onopen = () => {
      setStatus("connected");
      setJoined(true);
    };
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        setMessages((prev) =>
          data.clientMsgId && prev.some((m) => m.clientMsgId === data.clientMsgId)
            ? prev
            : [...prev, { ...data, id: data.clientMsgId || `${Date.now()}-${Math.random()}` }],
        );
      } catch {
        /* ignore non-JSON frames */
      }
    };
    ws.onclose = () => setStatus("disconnected");
    ws.onerror = () => setStatus("disconnected");
  }

  function send(e) {
    e.preventDefault();
    const message = draft.trim();
    if (!message || socketRef.current?.readyState !== WebSocket.OPEN) return;
    const clientMsgId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    // Render our own message immediately; the server echo (if it arrives)
    // is de-duplicated by clientMsgId above.
    setMessages((prev) => [
      ...prev,
      {
        type: "message",
        username: username.trim(),
        message,
        sentAt: new Date().toISOString(),
        clientMsgId,
        id: clientMsgId,
      },
    ]);
    socketRef.current.send(
      JSON.stringify({ action: "sendMessage", username: username.trim(), message, clientMsgId }),
    );
    setDraft("");
  }

  if (!joined) {
    return (
      <main className="join">
        <h1>💬 Real-time Chat</h1>
        <p>Lambda + API Gateway WebSocket + DynamoDB</p>
        <form onSubmit={join}>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Your name"
            autoFocus
            maxLength={32}
          />
          <button type="submit" disabled={status === "connecting"}>
            {status === "connecting" ? "Connecting…" : "Join chat"}
          </button>
        </form>
        <small>Server: {WS_URL}</small>
      </main>
    );
  }

  return (
    <main className="chat">
      <header>
        <strong>💬 Real-time Chat</strong>
        <span className={`dot ${status}`} /> {status}
        <span className="me">as {username.trim()}</span>
      </header>

      <section className="messages">
        {messages.map((m) =>
          m.type === "system" ? (
            <div key={m.id} className="system">{m.message}</div>
          ) : (
            <div
              key={m.id}
              className={`bubble ${m.username === username.trim() ? "mine" : "theirs"}`}
            >
              <div className="meta">
                {m.username}
                <time>{new Date(m.sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
              </div>
              <div>{m.message}</div>
            </div>
          ),
        )}
        <div ref={bottomRef} />
      </section>

      <form className="composer" onSubmit={send}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Type a message…"
          maxLength={1000}
          autoFocus
        />
        <button type="submit" disabled={status !== "connected"}>Send</button>
      </form>
    </main>
  );
}
