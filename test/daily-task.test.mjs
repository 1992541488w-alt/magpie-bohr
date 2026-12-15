// 每日任务客户端单测（注入 list/claim/sendEvent/wait，不发网络请求）。
import { test } from "node:test"
import assert from "node:assert/strict"
import { runDailyCheckin } from "../lib/daily-task.mjs"
import { EVENT_TASK_KEYS } from "../lib/query-events.mjs"

const TASKS = {
  taskDate: "2026-12-16",
  list: [
    { id: 1, taskKey: "bohrium_science_space_web", publisher: "bohrium-user-community", titleZh: "Web 端", status: -1, rewardAmount: 500 },
    { id: 2, taskKey: "bohrium_science_space_client", publisher: "bohrium-user-community", titleZh: "客户端", status: -1, rewardAmount: 2000 },
    { id: 3, taskKey: "bohrium_literature_reading", publisher: "bohrium-user-community", titleZh: "文献阅读", status: -1, rewardAmount: 1000 },
    { id: 4, taskKey: "bohrium_academic_writing", publisher: "bohrium-user-community", titleZh: "学术写作", status: -1, rewardAmount: 1000 },
  ],
}

// 可点亮的任务在事件上报后翻转为 1；client 永远保持 0。
function makeHarness({ eventWorks = true, eventFails = [], finalStatus = null } = {}) {
  const state = { list: structuredClone(TASKS) }
  const calls = { claim: [], event: [] }
  const deps = {
    list: async () => ({ ok: true, data: structuredClone(state.list) }),
    claim: async (taskKey) => {
      calls.claim.push(taskKey)
      const t = state.list.list.find((x) => x.taskKey === taskKey)
      if (t && t.status === -1) t.status = 0
      return { ok: true }
    },
    sendEvent: async (_jwt, taskKey) => {
      calls.event.push(taskKey)
      if (!eventWorks || eventFails.includes(taskKey)) return { ok: false, reason: "rejected", msg: "not supported" }
      const t = state.list.list.find((x) => x.taskKey === taskKey)
      if (t) t.status = 1
      return { ok: true }
    },
    wait: async () => {}, // 测试不等 5 秒
  }
  return { deps, calls, state }
}

test("领任务后逐项上报事件，可点亮项全完成并报奖励", async () => {
  const h = makeHarness()
  const r = await runDailyCheckin("jwt", h.deps)
  assert.equal(r.outcome, "done")
  // web(500)+client(2000 不点亮)+literature(1000)+writing(1000) —— client 未完成不计入奖励
  assert.equal(r.credit, 2500)
  assert.deepEqual(h.calls.claim.sort(), ["bohrium_academic_writing", "bohrium_literature_reading", "bohrium_science_space_client", "bohrium_science_space_web"])
  // client 不发事件（接口不认）
  assert.ok(!h.calls.event.includes("bohrium_science_space_client"))
  assert.equal(h.calls.event.length, 3)
  assert.ok(r.message.includes("3/4"))
  assert.ok(r.message.includes("2500 光子"))
  assert.ok(r.message.includes("客户端任务需在玻尔桌面端"))
})

test("无可领任务且全完成时只读汇报", async () => {
  const all = { taskDate: "2026-12-16", list: TASKS.list.map((t) => ({ ...t, status: 1 })) }
  const r = await runDailyCheckin("jwt", { list: async () => ({ ok: true, data: all }) })
  assert.equal(r.outcome, "done")
  assert.equal(r.credit, 4500)
  assert.ok(r.message.includes("4/4"))
})

test("事件上报失败时如实列出", async () => {
  const h = makeHarness({ eventFails: ["bohrium_literature_reading"] })
  const r = await runDailyCheckin("jwt", h.deps)
  assert.ok(r.message.includes("事件上报失败 1 项"))
  assert.ok(r.message.includes("文献阅读"))
})

test("jwt 失效报 failed + 提示重新登录", async () => {
  const r = await runDailyCheckin("jwt", {
    list: async () => ({ ok: false, reason: "jwt-rejected", status: 403 }),
  })
  assert.equal(r.outcome, "failed")
  assert.ok(r.message.includes("重新登录"))
})

test("空任务列表报 inactive", async () => {
  const r = await runDailyCheckin("jwt", {
    list: async () => ({ ok: true, data: { taskDate: "2026-12-17", list: [] } }),
  })
  assert.equal(r.outcome, "inactive")
})

test("非本 publisher 的任务被过滤", async () => {
  const mixed = {
    taskDate: "2026-12-16",
    list: [
      ...TASKS.list,
      { id: 9, taskKey: "other", publisher: "someone-else", status: -1, rewardAmount: 999 },
    ],
  }
  const seen = []
  await runDailyCheckin("jwt", {
    list: async () => ({ ok: true, data: mixed }),
    claim: async (taskKey) => {
      seen.push(taskKey)
      return { ok: true }
    },
    sendEvent: async () => ({ ok: true }),
    wait: async () => {},
  })
  assert.ok(!seen.includes("other"))
})

test("EVENT_TASK_KEYS 不含 client（事件接口不认）", () => {
  assert.ok(!EVENT_TASK_KEYS.includes("bohrium_science_space_client"))
  assert.deepEqual([...EVENT_TASK_KEYS].sort(), [
    "bohrium_academic_writing",
    "bohrium_literature_reading",
    "bohrium_science_space_app",
    "bohrium_science_space_web",
  ])
})
