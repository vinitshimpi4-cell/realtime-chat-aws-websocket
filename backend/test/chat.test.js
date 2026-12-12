import { test } from "node:test";
import assert from "node:assert/strict";
import { createHandlers, parseUsername } from "../src/chat.js";

function fakeWorld() {
  const store = new Map();
  const delivered = [];
  const handlers = createHandlers({
    db: {
      put: async (item) => store.set(item.connectionId, item),
      delete: async (id) => store.delete(id),
      scanAll: async () => [...store.values()],
    },
    postToConnection: async (connectionId, payload) => {
      if (connectionId === "stale-1") {
        const err = new Error("Gone");
        err.statusCode = 410;
        throw err;
      }
      delivered.push({ connectionId, payload });
    },
  });
  return { store, delivered, handlers };
}

const evt = (connectionId, extra = {}) => ({
  requestContext: { connectionId, domainName: "example.execute-api.ap-south-1.amazonaws.com", stage: "prod" },
  ...extra,
});

test("connect stores the connection and announces the join to others", async () => {
  const { store, delivered, handlers } = fakeWorld();
  await handlers.onConnect(evt("c1", { queryStringParameters: { username: "Vinit" } }));
  await handlers.onConnect(evt("c2", { queryStringParameters: { username: "Asha" } }));
  assert.equal(store.size, 2);
  assert.equal(store.get("c1").username, "Vinit");
  // Only c1 hears about Asha joining; nobody hears about themselves.
  assert.deepEqual(delivered.map((d) => d.connectionId), ["c1"]);
  assert.match(delivered[0].payload.message, /Asha joined/);
});

test("sendMessage broadcasts JSON to every connected client", async () => {
  const { delivered, handlers } = fakeWorld();
  await handlers.onConnect(evt("c1", { queryStringParameters: { username: "Vinit" } }));
  await handlers.onConnect(evt("c2", { queryStringParameters: { username: "Asha" } }));
  delivered.length = 0;
  const res = await handlers.onSendMessage(
    evt("c1", { body: JSON.stringify({ action: "sendMessage", username: "Vinit", message: "hello" }) }),
  );
  assert.equal(res.statusCode, 200);
  assert.deepEqual(delivered.map((d) => d.connectionId).sort(), ["c1", "c2"]);
  assert.equal(delivered[0].payload.type, "message");
  assert.equal(delivered[0].payload.message, "hello");
});

test("stale connections are pruned on broadcast", async () => {
  const { store, handlers } = fakeWorld();
  await handlers.onConnect(evt("stale-1", { queryStringParameters: { username: "Ghost" } }));
  await handlers.onConnect(evt("c1", { queryStringParameters: { username: "Vinit" } }));
  await handlers.onSendMessage(
    evt("c1", { body: JSON.stringify({ action: "sendMessage", username: "Vinit", message: "hi" }) }),
  );
  assert.equal(store.has("stale-1"), false);
});

test("disconnect removes the connection; bad input is rejected", async () => {
  const { store, handlers } = fakeWorld();
  await handlers.onConnect(evt("c1"));
  await handlers.onDisconnect(evt("c1"));
  assert.equal(store.size, 0);
  assert.equal((await handlers.onSendMessage(evt("c1", { body: "not json" }))).statusCode, 400);
  assert.equal(
    (await handlers.onSendMessage(evt("c1", { body: JSON.stringify({ message: "  " }) }))).statusCode,
    400,
  );
  assert.equal(parseUsername({}), "Anonymous");
});
