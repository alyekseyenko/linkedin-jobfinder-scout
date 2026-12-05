# Slack and Mattermost (how we use them)

Stated 2026-11-23. Slack is already in production. Mattermost is the same integration pattern, self-hosted. Do not invent a live HabitArmos Mattermost server until Vadym names the host.

## Slack (confirmed)

- Risk Radar (Riskyfractor) sends Slack and Telegram when Prometheus risk scores flag a container, host, or n8n workflow.
- Path: Alertmanager or n8n HTTP node to an incoming webhook. Message is short: what failed, where, link to Grafana.
- Secrets stay in env, not in the workflow export.
- Replica control-tower alerts today also go to Discord. Slack is the risk-radar channel, not a replacement for that Discord tower unless a workflow is pointed there.

## Mattermost (user-stated capability)

- Used when the company wants the same chat on its own server.
- Docker, one incoming webhook per channel (ops, incidents, commercial).
- n8n, Alertmanager, or a small Python bot post to the webhook. Bot token is an env secret.
- Moving a notification from Slack to Mattermost is a webhook URL change.

## Day to day

People do not open Grafana to learn that something broke. The channel they already use gets the alert. No custom chat product. Webhook, channel, and an owner for the alert.
