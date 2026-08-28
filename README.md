# OpsArena

AI-powered cloud incident simulation arena.

OpsArena is a safe training environment for developers and cloud learners. It presents a realistic AWS production failure, gives the responder metrics, logs, a service topology, and an incident timeline, then evaluates each remediation decision. The infrastructure is simulated; OpsArena never creates or changes real customer infrastructure.

## Features

- Twelve AWS-inspired incidents across compute, serverless, database, network, data, and application failure modes
- Beginner, intermediate, and expert difficulty levels
- Amazon Bedrock-generated incident briefs, commander guidance, action evaluations, and postmortems
- Deterministic simulation engine for consistent, explainable consequences
- Dynamic health, scoring, hints, action history, and investigation points
- Daily challenge refreshed by an EventBridge schedule
- Anonymous local responder profile with achievements, recent runs, and leaderboard
- Shareable result links backed by persisted simulation state

## Architecture

The browser is served from a public Lambda Function URL. The Lambda function serves the static console and routes JSON API requests. DynamoDB stores simulation state, daily challenge state, and completed scores. Amazon Bedrock with Amazon Nova Lite provides the generative layer, while the local playbook engine validates consequences and keeps the training scenario coherent. An EventBridge scheduled event refreshes the daily challenge.

```text
Browser
  └── Lambda Function URL
        └── OpsArena Lambda
              ├── DynamoDB
              ├── Amazon Bedrock / Nova Lite
              └── EventBridge daily schedule
```

## Local development

```bash
npm install
npm test
npm run check
sam validate --lint
sam build
```

## Deployment

AWS credentials and SAM must be configured locally.

```bash
sam build
sam deploy --guided
```

The deployed stack creates the Lambda function, public Function URL, DynamoDB table, IAM permissions, and daily EventBridge schedule.

## API

- `POST /api/simulations` — create an incident
- `GET /api/simulations/{id}` — retrieve persisted state
- `POST /api/simulations/{id}/action` — evaluate a remediation
- `POST /api/simulations/{id}/ask` — ask the Incident Commander
- `POST /api/simulations/{id}/hint` — request a scored hint
- `POST /api/simulations/{id}/finish` — generate the postmortem
- `GET /api/daily` — retrieve today's challenge
- `GET /api/profile/{playerId}` — retrieve anonymous progress
- `GET /api/leaderboard` — retrieve resolved scores

## Challenge

Built for the AWS Builder Center Summer Builds Showcase Weekend Challenge.
