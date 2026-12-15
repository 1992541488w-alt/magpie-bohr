# magpie-bohr

English | [中文](README.md)

Connect **Bohrium SciX** (玻尔·科学空间, DP Technology) research models to [magpie](https://usemagpie.ai) as a provider plugin.

> Looking for: **Bohrium** / 玻尔·科学空间 / bohrium.com / SciMaster / the "photon" compute credits — sometimes mistyped as "波尔" (a common Chinese homophone) or searched as "bohr", "boru", "Bohrium SciX desktop". Same thing: https://www.bohrium.com .

The Bohrium desktop app (SciMaster research assistant) calls its models through a cloud-side **Sigma LLM gateway** that accepts a normal user login token (brmToken JWT) with the standard OpenAI chat completions protocol. This plugin uses that gateway as its upstream and serves the 7 models from the desktop catalog (DeepSeek V4 Pro / V4.1 Flash, GLM-5.3-Flash / 5.4, Kimi K3 / K3.1 Pro, Qwen4-Max — 1M+ context).

## Sign-in (pick one)

| Method | When | How |
|---|---|---|
| **Bohrium desktop app (recommended)** | This machine has the Bohrium SciX desktop app (Windows / macOS) and it is signed in | The plugin reads the brmToken from the app's local credentials — zero steps |
| **Browser sign-in** | No desktop app | The plugin serves a local guide page → you sign in at bohrium.com → copy the Cookie request header from DevTools and paste it back on the page |
| **Paste brmToken** | Fallback | Paste the JWT, or the whole Cookie request header line |

brmToken is an RS256 JWT valid for 180 days (set on the `.bohrium.com` domain after sign-in). When it expires, sign in again.

## Usage (photons)

Bohrium bills in **photons**, its own compute-credit unit (a monthly pool plus a bonus pool). magpie's usage page shows the remaining balance:

- Data source: `platform-gateway.dp.tech/platform-gateway/v1/benefits/quota/info` (login-token auth)
- As of 2026-12-15, model calls on the Sigma desktop channel do not deduct photons (public-beta behavior, subject to change); the plugin assumes nothing and passes 429 through untouched.

## Protocol notes (from static analysis of the desktop client, live-verified)

- Upstream endpoint: `POST https://www.bohrium.com/bohrapi/v1/sigma-search/api/v1/scix/llm/chat/completions?tag=shrimp-brain-v2`
- Auth: `Authorization: Bearer <brmToken>` + `X-Bohrium-Platform: web` (an AccessKey gets 401 here; it only works on the separate `open.bohrium.com/openapi/v1/*` public channel)
- Request/response: standard OpenAI chat completions; thinking lives in `reasoning_content` (the plugin also writes it to `reasoning` for magpie)
- Streaming: SSE; upstream heartbeats are `: heartbeat` comment lines (the plugin skips them per SSE semantics, they never reach the message stream)
- Errors: 401 `{"code":401,"error":{"message":"unauthenticated"}}`; 429 `{"allowed":false,"tier":"free","reason":"model_not_allowed",...}`
- Live model catalog: `GET /bohrapi/v1/sigma-search/api/v1/scix/llm/models?tag=shrimp-brain-v2` (same JWT auth; `presentation.usageMultiplier` is the photon multiplier)
- Task completion events: `POST https://sb-cloud.dp.tech/api/v1/query-events` (Bearer brmToken; body carries userId/orgId/queryId/eventKey/task_key) — lights up the web / paper-reading / academic-writing / app tasks; the desktop-client task is not accepted

## Daily tasks

The plugin's check-in hook claims your daily tasks on the Bohrium community hub (`club.bohrium.com/#/daily`), then reports completion events through sb-cloud's `query-events` channel: the web / paper-reading / academic-writing / app tasks light up within seconds and their photon rewards post immediately — **no model calls, no photon cost** (live-verified 2026-12-16). The desktop-client task's event endpoint is not accepted upstream; it verifies after a real chat in the Bohrium desktop app — the plugin reports this honestly instead of faking it.

## Install

```bash
magpie plugin add github:aqiu817/magpie-bohr
magpie plugin login bohr
```

## Disclaimer

This plugin is for personal research-assistant use and calls the model channel of your own account on Bohrium (DP Technology's first-party product) — a first-party research platform with its own account system, its own billing unit (photons) and an official desktop client, not a third-party relay. The plugin is not affiliated with Bohrium / DP Technology. The protocol comes from static analysis of the desktop client and live verification, and may change upstream at any time.

## License

Apache-2.0
