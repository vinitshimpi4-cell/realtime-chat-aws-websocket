# Real-time Chat on AWS — portfolio & interview notes
Prepared 2026-12-12 after deployment.

## What was built and deployed
- Real-time, Slack-style chat: React (hooks) client using the browser WebSocket API.
- Backend: Amazon API Gateway WebSocket API + 4 AWS Lambda handlers
  (`$connect`, `$disconnect`, `sendMessage`, `$default`) in Node.js.
- Amazon DynamoDB stores live `connectionId` + username rows; broadcast uses
  `PostToConnection`, stale connections (HTTP 410) are pruned, rows carry a
  1-day TTL as a backstop.
- Infrastructure as code: AWS SAM `template.yaml` (WebSocket API, Lambdas,
  DynamoDB table) deployed as CloudFormation stack `realtime-chat`.
- Deployed 2026-12-12 to Vinit's AWS Free Tier account in ap-south-1 (Mumbai),
  stack CREATE_COMPLETE, live WebSocket URL:
  `wss://k0n70yoazi.execute-api.ap-south-1.amazonaws.com/prod`
- Local demo server speaks the identical JSON protocol, so the app can be
  demoed with no AWS account. Backend unit tests: 4/4 passed at build time;
  a two-client local end-to-end test delivered join notice + message to both.

## Honest status / gaps
- Backend is live; the React frontend is NOT publicly hosted yet — it runs
  locally (`npm run dev`, http://localhost:5173) pointed at the live `wss://`
  URL. A shareable demo link needs the built `dist/` hosted (e.g. S3 +
  CloudFront or Amplify Hosting) — that creates new AWS resources and needs
  Vinit's approval first.
- No auth, no rooms/channels, no message history yet (see README extension
  ideas: Cognito authorizer, room attribute + DynamoDB GSI, history table,
  GitHub Actions CI/CD, Terraform re-implementation).
- Cleanup when done demoing: `sam delete --stack-name realtime-chat --region ap-south-1`
  (API Gateway/Lambda/DynamoDB are pay-per-use; a demo should cost little to
  nothing, but it is Vinit's account).

## 60-second interview explanation
"I built a serverless real-time chat. The React client opens a WebSocket to
API Gateway. On `$connect`, a Lambda saves the connection ID and username in
DynamoDB; on `sendMessage`, a Lambda scans the connections table and pushes
the message to every client with PostToConnection, deleting any connection
that returns 410 Gone. `$disconnect` cleans up its row, and a TTL is the
backstop. Everything is defined in a SAM template and deployed to Mumbai
with one `sam deploy`, so the whole backend is infrastructure as code and
scales to zero when nobody is chatting."

## Likely interview follow-ups to prepare
- Why WebSocket API Gateway instead of REST polling? (server push, latency,
  connection management)
- How do you broadcast to many users, and what breaks at scale? (table scan
  is fine for a demo; at scale use a GSI / rooms and paginate)
- How are stale connections handled? (410 pruning + TTL)
- How would you add auth / rooms / history? (Cognito JWT authorizer on
  `$connect`; room attribute + GSI; second table + GET /messages)
- How would you CI/CD this? (GitHub Actions: `npm test`, `sam build`,
  `sam deploy` on push — ties into the Jenkins CI/CD module)

## Draft post (only post with Vinit's approval; LinkedIn not yet connected)
Built and deployed a real-time chat app on AWS today 🚀
React + WebSocket API (API Gateway) + Lambda + DynamoDB, defined with AWS SAM
and deployed to ap-south-1 (Mumbai). Connect/disconnect/sendMessage handlers,
connection tracking in DynamoDB, stale-connection pruning, and a local demo
server speaking the same protocol. Next up: hosting the frontend for a public
demo link, then rooms and auth. #AWS #DevOps #Serverless #Lambda
