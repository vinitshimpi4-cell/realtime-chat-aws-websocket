// Core chat logic, kept separate from the Lambda entry points so it can be
// unit-tested with fake DynamoDB / API Gateway clients.
//
// Message protocol (JSON over the WebSocket):
//   Client -> server : { "action": "sendMessage", "username": "Vinit", "message": "hi" }
//   Server -> clients: { "type": "message", "username": "Vinit", "message": "hi", "sentAt": "..." }
//                      { "type": "system",  "message": "Vinit joined the chat", "sentAt": "..." }

const TABLE = () => process.env.CONNECTIONS_TABLE;

function clean(value, max) {
  return String(value ?? "").trim().slice(0, max);
}

export function parseUsername(event) {
  const fromQuery = event?.queryStringParameters?.username;
  return clean(fromQuery, 32) || "Anonymous";
}

export function createHandlers({ db, postToConnection }) {
  // db: { put(item), delete(connectionId), scanAll() -> items[] }
  // postToConnection(connectionId, payloadObject) -> Promise, throws {statusCode:410} for stale

  async function broadcast(payload, exceptConnectionId = null) {
    const connections = await db.scanAll();
    const stale = [];
    await Promise.all(
      connections
        .filter((c) => c.connectionId !== exceptConnectionId)
        .map(async (c) => {
          try {
            await postToConnection(c.connectionId, payload);
          } catch (err) {
            if (err?.statusCode === 410 || err?.name === "GoneException") {
              stale.push(c.connectionId);
            } else {
              console.error("postToConnection failed", c.connectionId, err);
            }
          }
        }),
    );
    await Promise.all(stale.map((id) => db.delete(id).catch(() => {})));
    return { deliveredTo: connections.length - stale.length, pruned: stale.length };
  }

  async function onConnect(event) {
    const connectionId = event.requestContext.connectionId;
    const username = parseUsername(event);
    await db.put({
      connectionId,
      username,
      connectedAt: new Date().toISOString(),
      // TTL: auto-clean abandoned connections after a day.
      ttl: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
    });
    await broadcast(
      { type: "system", message: `${username} joined the chat`, sentAt: new Date().toISOString() },
      connectionId,
    );
    return { statusCode: 200, body: "Connected." };
  }

  async function onDisconnect(event) {
    const connectionId = event.requestContext.connectionId;
    await db.delete(connectionId);
    return { statusCode: 200, body: "Disconnected." };
  }

  async function onSendMessage(event) {
    const connectionId = event.requestContext.connectionId;
    let body;
    try {
      body = JSON.parse(event.body ?? "{}");
    } catch {
      return { statusCode: 400, body: "Body must be JSON." };
    }
    const username = clean(body.username, 32) || "Anonymous";
    const message = clean(body.message, 1000);
    if (!message) return { statusCode: 400, body: "message is required." };

    const payload = { type: "message", username, message, sentAt: new Date().toISOString() };
    const clientMsgId = clean(body.clientMsgId, 64);
    if (clientMsgId) payload.clientMsgId = clientMsgId;
    // Broadcast to everyone, including the sender, so every client renders
    // from the same server-confirmed stream.
    const result = await broadcast(payload);
    console.log(`sendMessage from ${connectionId}:`, result);
    return { statusCode: 200, body: "Message sent." };
  }

  async function onDefault() {
    return { statusCode: 400, body: 'Unknown action. Use {"action":"sendMessage", ...}.' };
  }

  return { onConnect, onDisconnect, onSendMessage, onDefault, broadcast };
}

// ---- Real AWS clients (created lazily; SDK v3 ships with the Lambda runtime) ----

let cached;
export async function realHandlers(event) {
  if (!cached) {
    const { DynamoDBClient } = await import("@aws-sdk/client-dynamodb");
    const { DynamoDBDocumentClient, PutCommand, DeleteCommand, ScanCommand } =
      await import("@aws-sdk/lib-dynamodb");
    const { ApiGatewayManagementApiClient, PostToConnectionCommand } =
      await import("@aws-sdk/client-apigatewaymanagementapi");

    const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));
    const { domainName, stage } = event.requestContext;
    const apigw = new ApiGatewayManagementApiClient({
      endpoint: `https://${domainName}/${stage}`,
    });

    cached = createHandlers({
      db: {
        put: (item) => doc.send(new PutCommand({ TableName: TABLE(), Item: item })),
        delete: (connectionId) =>
          doc.send(new DeleteCommand({ TableName: TABLE(), Key: { connectionId } })),
        scanAll: async () => {
          const items = [];
          let ExclusiveStartKey;
          do {
            const page = await doc.send(
              new ScanCommand({ TableName: TABLE(), ExclusiveStartKey }),
            );
            items.push(...(page.Items ?? []));
            ExclusiveStartKey = page.LastEvaluatedKey;
          } while (ExclusiveStartKey);
          return items;
        },
      },
      postToConnection: (connectionId, payload) =>
        apigw.send(
          new PostToConnectionCommand({
            ConnectionId: connectionId,
            Data: Buffer.from(JSON.stringify(payload)),
          }),
        ),
    });
  }
  return cached;
}
