# Real-time Chat — Lambda + WebSocket + API Gateway

A Slack-style real-time chat built the serverless way, following the reference
video *"Build a chat using Lambda + WebSocket + API Gateway"*:
https://youtu.be/BcWD-M2PJ-8

```
Browser (React + hooks, native WebSocket API)
   │  wss://…/prod?username=Vinit
   ▼
Amazon API Gateway  (WebSocket API, route selection: $request.body.action)
   ├─ $connect     ──► Lambda ──► DynamoDB (store connectionId + username)
   ├─ $disconnect  ──► Lambda ──► DynamoDB (delete connectionId)
   ├─ sendMessage  ──► Lambda ──► scan connections, PostToConnection to each
   └─ $default     ──► Lambda (400 for unknown actions)
```

## Message protocol

Client → server (JSON over the socket):

```json
{ "action": "sendMessage", "username": "Vinit", "message": "hello" }
```

Server → every connected client:

```json
{ "type": "message", "username": "Vinit", "message": "hello", "sentAt": "2026-12-12T12:00:00.000Z" }
{ "type": "system",  "message": "Asha joined the chat", "sentAt": "…" }
```

Stale connections (HTTP 410 from `PostToConnection`) are pruned from DynamoDB
automatically, and rows carry a 1-day TTL as a backstop.

## Run it locally first (no AWS needed)

Terminal 1 — local server speaking the same protocol:

```bash
cd local
npm install
npm start            # ws://localhost:8080
```

Terminal 2 — frontend:

```bash
cd frontend
cp .env.example .env # already points at ws://localhost:8080
npm install
npm run dev          # http://localhost:5173
```

Open the page in two browser windows, join with two names, and chat.

## Deploy to AWS (SAM)

Prerequisites: an AWS account, AWS CLI configured (`aws configure`), and the
[AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html).
This creates real AWS resources — API Gateway, Lambda and DynamoDB are all
pay-per-use and this app sits comfortably in/near the free tier for a demo,
but it is still your account and your bill, so deploy deliberately.

```bash
sam build
sam deploy --guided        # pick a region, e.g. ap-south-1 (Mumbai)
```

`sam deploy` prints a `WebSocketUrl` output like
`wss://xxxxxxxxxx.execute-api.ap-south-1.amazonaws.com/prod`. Put it in
`frontend/.env`:

```
VITE_WEBSOCKET_URL=wss://xxxxxxxxxx.execute-api.ap-south-1.amazonaws.com/prod
```

Then `cd frontend && npm run dev` (or `npm run build` and host `dist/` on
S3 + CloudFront / Amplify Hosting).

Quick smoke test without the UI:

```bash
npx wscat -c "wss://xxxxxxxxxx.execute-api.ap-south-1.amazonaws.com/prod?username=Vinit"
> {"action":"sendMessage","username":"Vinit","message":"hello from wscat"}
```

Tear it down when you're done: `sam delete`.

## Tests

```bash
cd backend && npm test     # node:test, fake DynamoDB/API Gateway clients
```

## Project layout

| Path | What |
| --- | --- |
| `frontend/` | React (hooks) client using the browser WebSocket API |
| `backend/src/chat.js` | Core connect/disconnect/broadcast logic (unit-tested) |
| `backend/src/*.js` | Thin Lambda entry points, one per route |
| `template.yaml` | SAM template: WebSocket API, 4 Lambdas, DynamoDB table |
| `local/` | Local WebSocket server with the identical protocol, for demos |

## Ideas to extend it (good DevOps-course practice)

- Rooms/channels: add a `room` attribute + a DynamoDB GSI, broadcast per room.
- Message history: a second table + a REST `GET /messages` Lambda.
- Auth: a Lambda authorizer on `$connect` checking a Cognito JWT.
- CI/CD: GitHub Actions running `npm test` + `sam deploy` on push.
- IaC alternative: re-implement `template.yaml` in Terraform.
