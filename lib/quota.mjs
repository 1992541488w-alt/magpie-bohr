// quota —— 光子余额与用量窗口。
//
// 光子（photon）= Bohrium 自有等效计算单位，两个查询端点：
//   1. open API（AK 鉴权）：GET https://open.bohrium.com/openapi/v1/billing/balance
//      → {"balance":{"amount","currency"},"photon":15999,"plan":"standard"}
//      需要 AccessKey，brmToken 走不通（2026-12-15 实测 401）。
//   2. platform-gateway（cookie 鉴权）：GET https://platform-gateway.dp.tech/platform-gateway/v1/benefits/quota/info
//      → {"quotaTotal":4000,"quotaAvailable":4000,"extraTotal":11999,...}
//      brmToken cookie 可用（月度池 + 赠送池；4000+11999=15999=photon 总量）。
//
// magpie usage 返回 {plan, windows:[{name, used, limit, display, resetsAt, span}]}。
// 光子没有已知的重置时间（nextResetDate 空串），窗口用 span 近似月度。

import { jwtIdentity } from "./catalog.mjs"

const GATEWAY_QUOTA_URL =
  "https://platform-gateway.dp.tech/platform-gateway/v1/benefits/quota/info"

export async function fetchPhotonBalance(jwt, { signal } = {}) {
  const res = await fetch(GATEWAY_QUOTA_URL, {
    headers: {
      Cookie: `brmToken=${jwt}; sso-brmToken=${jwt}`,
      "X-Bohrium-Platform": "web",
      "User-Agent": "Mozilla/5.0 magpie-bohr",
    },
    signal,
  })
  if (res.status === 401) return { ok: false, reason: "jwt-rejected" }
  if (!res.ok) return { ok: false, reason: `upstream-${res.status}` }
  const body = await res.json().catch(() => null)
  const d = body?.data
  if (body?.code !== 0 || !d) return { ok: false, reason: "bad-response" }
  return { ok: true, data: d }
}

// quota/info 数据 → magpie usage。月度池+赠送池合成一个窗口（同一池子消费）。
export function photonToUsage(d, identity = null) {
  const total = Number(d?.quotaTotal) || 0
  const available = Number(d?.quotaAvailable) || 0
  const extra = Number(d?.extraTotal) || 0
  const used = Math.max(0, total - available) // extra 无已用口径，只报剩余
  const limit = total + extra
  const remaining = available + extra
  const windows = []
  if (limit > 0) {
    windows.push({
      name: "光子（月度池 + 赠送池）",
      used: Math.round((used / limit) * 1000) / 10,
      span: 30 * 86400,
      display: `剩 ${remaining} / ${limit} 光子`,
      amount: remaining,
      limit,
      unit: "photon",
    })
  }
  const envTag = identity?.env && identity.env !== "prod" ? `${identity.env} ` : ""
  const out = { plan: `Bohrium ${envTag}光子`, windows }
  if (identity?.userId) out.user = `bohr-${identity.userId}`
  return out
}

export const _internal = {}
