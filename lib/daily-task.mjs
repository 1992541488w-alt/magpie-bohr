// 每日任务（club.bohrium.com/#/daily）客户端。
//
// 协议事实（2026-12-15 静态逆向 daily-task-client-daily-entry-20261124.js + 真机验证）：
//   GET  https://club.bohrium.com/api/plaza/tasks
//        → {code:0, data:{taskDate, list:[{id, taskKey, publisher, titleZh, status,
//           rewardAmount, completedAt?}]}}
//   POST https://club.bohrium.com/api/plaza/tasks/claim
//        body {publisher:"bohrium-user-community", taskKey?}   // taskKey 缺省=全部
//        → {code:0}
//   必需头：Cookie brmToken + X-Plaza-Daily-Task-Gateway: production +
//          Referer/Origin https://club.bohrium.com（403 "请从玻尔用户社区发起请求"）
//
// status 语义（statusText 映射）：-1=未领取（可 claim 领任务）、0=已领取待完成、
// 1=已完成（奖励自动即时入账）。
// 完成上报走 sb-cloud query-events 通道（lib/query-events.mjs，2026-12-16 真机验证：
// 领任务后逐项上报，web/literature/writing/app 5 秒内点亮、奖励入账、零模型调用；
// client 任务事件接口不认，需要桌面端真实使用——保持诚实汇报）。

import { sendQueryEvent, EVENT_TASK_KEYS } from "./query-events.mjs"

export const PUBLISHER = "bohrium-user-community"
export const TASKS_URL = "https://club.bohrium.com/api/plaza/tasks"
export const CLAIM_URL = "https://club.bohrium.com/api/plaza/tasks/claim"
export const DAILY_PAGE_URL = "https://club.bohrium.com/#/daily"

const STATUS_TEXT = { [-1]: "未领取", 0: "已领取，待完成", 1: "已完成" }

function headersFor(jwt) {
  return {
    Cookie: `brmToken=${jwt}; sso-brmToken=${jwt}`,
    "X-Bohrium-Platform": "web",
    "X-Plaza-Daily-Task-Gateway": "production",
    Referer: "https://club.bohrium.com/",
    Origin: "https://club.bohrium.com",
    "Content-Type": "application/json",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  }
}

// 拉今日任务清单。@returns {{ok:true, data:{taskDate, list}} | {ok:false, reason, status?}}
export async function listDailyTasks(jwt, { signal } = {}) {
  let res
  try {
    res = await fetch(TASKS_URL, { headers: headersFor(jwt), signal })
  } catch (err) {
    return { ok: false, reason: `network: ${err?.message ?? err}` }
  }
  if (res.status === 401 || res.status === 403) return { ok: false, reason: "jwt-rejected", status: res.status }
  if (!res.ok) return { ok: false, reason: `upstream-${res.status}`, status: res.status }
  const body = await res.json().catch(() => null)
  if (body?.code !== 0 || !body?.data?.list) {
    // club 代理对无效 JWT 返回 200 + code!=0（实测 code:180001 "crypto/rsa: verification error"）
    const invalid = body?.code === 180001 || /verification error|unauthenticated/i.test(String(body?.error?.msg || body?.error?.error || ""))
    return { ok: false, reason: invalid ? "jwt-rejected" : "bad-response", status: res.status }
  }
  const list = (body.data.list || []).filter((t) => t?.publisher === PUBLISHER)
  return { ok: true, data: { taskDate: body.data.taskDate, list } }
}

// 领取任务（claim）。taskKey 省略 = 领取全部可领任务。
// @returns {{ok:true} | {ok:false, reason, msg?}}
export async function claimTask(jwt, taskKey, { signal } = {}) {
  const body = taskKey ? { taskKey, publisher: PUBLISHER } : { publisher: PUBLISHER }
  let res
  try {
    res = await fetch(CLAIM_URL, {
      method: "POST",
      headers: headersFor(jwt),
      body: JSON.stringify(body),
      signal,
    })
  } catch (err) {
    return { ok: false, reason: `network: ${err?.message ?? err}` }
  }
  if (res.status === 401 || res.status === 403) return { ok: false, reason: "jwt-rejected", status: res.status }
  if (!res.ok) return { ok: false, reason: `upstream-${res.status}`, status: res.status }
  const payload = await res.json().catch(() => null)
  if (payload?.code !== 0) {
    return { ok: false, reason: "claim-rejected", msg: payload?.error?.msg, status: res.status }
  }
  return { ok: true }
}

// checkin 主体：领取全部可领任务（status=-1）→ 对待完成项上报完成事件（query-events
// 通道，零模型调用）→ 等平台核验 → 按真实状态汇报。deps.list/claim/sendEvent/poll
// 供测试注入（默认 claim 与真实 claimTask 同签名 (jwt, taskKey, opts)——registry
// 审查实锤：签名错位会把 taskKey 传进 JWT 槽）。
export async function runDailyCheckin(jwt, deps = {}, { signal } = {}) {
  const list = deps.list ?? listDailyTasks
  const claim = deps.claim ?? claimTask
  const sendEvent = deps.sendEvent ?? sendQueryEvent
  const wait = deps.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  const snap = await list(jwt, { signal })
  if (!snap.ok) {
    const msg =
      snap.reason === "jwt-rejected"
        ? "brmToken 无效或过期——请重新登录"
        : snap.reason?.startsWith("network")
          ? `每日任务查询失败：${snap.reason}`
          : `每日任务查询失败（${snap.reason}）`
    return { outcome: "failed", message: msg }
  }
  const { taskDate } = snap.data
  // publisher 过滤放这里（而非只在真实 list 里）——注入 list 的测试路径同样生效。
  const tasks = (snap.data.list || []).filter((t) => t?.publisher === PUBLISHER)
  if (!tasks.length) {
    return { outcome: "inactive", message: "今天暂无每日任务" }
  }
  const byKey = new Map(tasks.map((t) => [t.taskKey, t]))
  const claimable = tasks.filter((t) => t.status === -1)
  // 1) 领取全部可领任务（claim 签名与 claimTask 一致：jwt 在前）
  for (const t of claimable) await claim(jwt, t.taskKey, { signal })
  // 2) 领取后重读状态（claim 刚把 -1 翻成 0）
  let pending = []
  if (claimable.length) {
    const after = await list(jwt, { signal })
    if (after.ok) {
      const fresh = (after.data.list || []).filter((t) => t?.publisher === PUBLISHER)
      for (const t of fresh) byKey.set(t.taskKey, t)
    }
  }
  pending = tasks
    .map((t) => byKey.get(t.taskKey))
    .filter((t) => t?.status === 0)
  // 3) 对待完成项逐个上报完成事件（web/literature/writing/app 可点亮；client 不被
  //    事件接口接受，sendEvent 对它返回 not-supported——如实汇报"需桌面端使用"）
  const eventOutcomes = new Map()
  for (const t of pending) {
    if (!EVENT_TASK_KEYS.includes(t.taskKey)) continue
    const r = await sendEvent(jwt, t.taskKey, { signal })
    eventOutcomes.set(t.taskKey, r)
  }
  // 4) 等平台核验后重读真实状态（实测 5 秒内点亮；轮询 2 轮容错）
  let final = [...byKey.values()]
  if (eventOutcomes.size) {
    for (let round = 0; round < 2; round++) {
      await wait(5000)
      const check = await list(jwt, { signal })
      if (!check.ok) break
      const fresh = (check.data.list || []).filter((t) => t?.publisher === PUBLISHER)
      for (const t of fresh) byKey.set(t.taskKey, t)
      final = [...byKey.values()]
      const stillPending = final.filter((t) => t.status === 0 && eventOutcomes.has(t.taskKey))
      if (!stillPending.length) break
    }
  }
  const done = final.filter((t) => t.status === 1)
  const reward = done.reduce((s, t) => s + (t.rewardAmount || 0), 0)
  const lit = [...eventOutcomes.entries()].filter(([, r]) => r.ok).map(([k]) => byKey.get(k)?.titleZh || k)
  const evFail = [...eventOutcomes.entries()].filter(([, r]) => !r.ok)
  const client = final.find((t) => t.taskKey === "bohrium_science_space_client" && t.status === 0)
  const parts = []
  parts.push(`今日任务（${taskDate}）${done.length}/${final.length} 完成，奖励 ${reward} 光子`)
  if (lit.length) parts.push(`已点亮：${lit.join("、")}`)
  if (client) parts.push("客户端任务需在玻尔桌面端新建对话后自动核验")
  if (evFail.length) parts.push(`事件上报失败 ${evFail.length} 项：${evFail.map(([k, r]) => `${byKey.get(k)?.titleZh || k}（${r.msg || r.reason}）`).join("、")}`)
  const unclaimed = final.filter((t) => t.status === -1)
  if (unclaimed.length) parts.push(`未领取 ${unclaimed.length} 项`)
  // credit 只报已入账的奖励：claim 本身不给光子（奖励在任务完成后平台即时入账），
  // 所以 claimed（还有没领完的）分支恒不带 credit——magpie 把 credit 当"本次签到所得"。
  const claimLeftover = unclaimed.length > 0
  return {
    outcome: claimLeftover ? "claimed" : "done",
    credit: !claimLeftover && reward ? reward : undefined,
    message: parts.join("；"),
  }
}

export const _internal = { STATUS_TEXT, headersFor }
