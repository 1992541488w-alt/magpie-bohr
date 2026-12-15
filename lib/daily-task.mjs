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
// 1=已完成（奖励自动发放）。claim 的语义是「领任务」而非「领奖」——任务完成后
// 服务端自动发光子（前端文案："完成后自动发放光子"）。
// 任务完成判定在服务端按产品端会话进行（web=club 网页聊天、client=桌面端 run、
// app=手机 App、literature=领任务后传 PDF 提问、writing=发写作任务），
// 纯 API 调用不算完成（实测 web 任务调 sigma 端点后仍是 0）。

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

// checkin 主体：领取全部可领任务（status=-1），返回 magpie auth.checkin 形状。
// deps.list/claim 供测试注入。
export async function runDailyCheckin(jwt, deps = {}, { signal } = {}) {
  const list = deps.list ?? listDailyTasks
  const claim = deps.claim ?? claimTask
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
  const claimable = tasks.filter((t) => t.status === -1)
  if (!claimable.length) {
    const done = tasks.filter((t) => t.status === 1)
    const reward = done.reduce((s, t) => s + (t.rewardAmount || 0), 0)
    return {
      outcome: "done",
      credit: reward || undefined,
      message: `今日任务已领取（${taskDate}）：${done.length}/${tasks.length} 完成，奖励 ${reward} 光子${tasks.some((t) => t.status === 0) ? "，完成后自动发放" : ""}`,
    }
  }
  let claimed = 0
  let claimedReward = 0
  const failures = []
  for (const t of claimable) {
    const r = await claim(t.taskKey, { signal })
    if (r.ok) {
      claimed++
      claimedReward += t.rewardAmount || 0
    } else {
      failures.push(`${t.titleZh || t.taskKey}: ${r.msg || r.reason}`)
    }
  }
  if (claimed === 0) {
    return { outcome: "failed", message: `任务领取失败：${failures.join("；")}` }
  }
  return {
    outcome: "claimed",
    credit: claimedReward || undefined,
    message: `领取 ${claimed}/${claimable.length} 项任务（${taskDate}），奖励 ${claimedReward} 光子${failures.length ? `，失败 ${failures.length} 项：${failures.join("；")}` : "，完成后自动发放"}`,
  }
}

export const _internal = { STATUS_TEXT, headersFor }
