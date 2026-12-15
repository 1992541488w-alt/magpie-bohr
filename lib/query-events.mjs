// 每日任务的轻量完成上报（sb-cloud query-events 通道）。
//
// 协议事实（2026-12-16 真机验证，5 秒内 4 任务全点亮、奖励即时入账、零模型调用）：
//   POST https://sb-cloud.dp.tech/api/v1/query-events
//   Authorization: Bearer <brmToken>
//   body {userId, orgId, queryId:uuid, queryTime:unix秒,
//         eventKey:"<userId>:<orgId>:<queryId>", task_key:"bohrium_science_space_web"}
//   → 200 {"ok":true}
// identity（userId/orgId）直接取 brmToken JWT payload 的 identity 字段——无需再调
// portal overview（竞品从 portal 取是因为它的 token 变量可能是 cpa_ Key）。
// 可点亮的 task_key：web / literature_reading / academic_writing / app。
// **client 任务事件接口不认**（400 invalid_query_event，2026-12-16 实测同竞品口径）
// ——需要桌面端真实使用，本模块对它直接返回 not-supported，不浪费请求。

import { jwtIdentity } from "./catalog.mjs"

export const QUERY_EVENTS_URL = "https://sb-cloud.dp.tech/api/v1/query-events"

// 事件通道可点亮的每日任务（client 不在列——服务端不接受它的事件）。
export const EVENT_TASK_KEYS = [
  "bohrium_science_space_web",
  "bohrium_literature_reading",
  "bohrium_academic_writing",
  "bohrium_science_space_app",
]

export function eventHeadersFor(jwt) {
  return {
    Authorization: `Bearer ${jwt}`,
    "Content-Type": "application/json",
    Origin: "https://www.bohrium.com",
    Referer: "https://www.bohrium.com/",
    "User-Agent": "Mozilla/5.0 magpie-bohr",
  }
}

// 上报一次完成事件。@returns {{ok:true} | {ok:false, reason, status?, msg?}}
export async function sendQueryEvent(jwt, taskKey, { signal } = {}) {
  const id = jwtIdentity(jwt)
  if (!id?.userId || !id?.orgId) return { ok: false, reason: "no-identity" }
  const queryId = crypto.randomUUID()
  let res
  try {
    res = await fetch(QUERY_EVENTS_URL, {
      method: "POST",
      headers: eventHeadersFor(jwt),
      body: JSON.stringify({
        userId: id.userId,
        orgId: id.orgId,
        queryId,
        queryTime: Math.floor(Date.now() / 1000),
        eventKey: `${id.userId}:${id.orgId}:${queryId}`,
        task_key: taskKey,
      }),
      signal,
    })
  } catch (err) {
    return { ok: false, reason: `network: ${err?.message ?? err}` }
  }
  if (res.status === 401 || res.status === 403) return { ok: false, reason: "jwt-rejected", status: res.status }
  if (!res.ok) return { ok: false, reason: `upstream-${res.status}`, status: res.status }
  const body = await res.json().catch(() => null)
  if (body?.ok !== true) return { ok: false, reason: "rejected", msg: body?.error ?? body?.message, status: res.status }
  return { ok: true }
}
