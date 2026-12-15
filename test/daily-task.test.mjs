// 每日任务客户端单测（注入 list/claim，不发网络请求）。
import { test } from "node:test"
import assert from "node:assert/strict"
import { runDailyCheckin } from "../lib/daily-task.mjs"

const TASKS = {
  taskDate: "2026-12-15",
  list: [
    { id: 1, taskKey: "web", publisher: "bohrium-user-community", titleZh: "Web 端", status: 0, rewardAmount: 500 },
    { id: 2, taskKey: "client", publisher: "bohrium-user-community", titleZh: "客户端", status: 1, rewardAmount: 2000, completedAt: "2026-12-15T21:01:16+08:00" },
    { id: 3, taskKey: "paper", publisher: "bohrium-user-community", titleZh: "文献阅读", status: -1, rewardAmount: 1000 },
    { id: 4, taskKey: "writing", publisher: "bohrium-user-community", titleZh: "学术写作", status: -1, rewardAmount: 1000 },
  ],
}

test("有可领任务时逐个 claim 并报 claimed + 总奖励", async () => {
  const claimedKeys = []
  const r = await runDailyCheckin("jwt", {
    list: async () => ({ ok: true, data: TASKS }),
    claim: async (taskKey) => {
      claimedKeys.push(taskKey)
      return { ok: true }
    },
  })
  assert.equal(r.outcome, "claimed")
  assert.equal(r.credit, 2000)
  assert.deepEqual(claimedKeys.sort(), ["paper", "writing"])
  assert.ok(r.message.includes("2/2"))
  assert.ok(r.message.includes("2000 光子"))
})

test("无可领任务时报 done + 已完成奖励", async () => {
  const all = { ...TASKS, list: TASKS.list.map((t) => ({ ...t, status: 1 })) }
  const r = await runDailyCheckin("jwt", {
    list: async () => ({ ok: true, data: all }),
    claim: async () => {
      throw new Error("不应调用 claim")
    },
  })
  assert.equal(r.outcome, "done")
  assert.equal(r.credit, 4500)
  assert.ok(r.message.includes("4/4"))
})

test("部分 claim 失败仍报 claimed 并列失败项", async () => {
  const r = await runDailyCheckin("jwt", {
    list: async () => ({ ok: true, data: TASKS }),
    claim: async (taskKey) => (taskKey === "paper" ? { ok: true } : { ok: false, reason: "claim-rejected", msg: "手太快" }),
  })
  assert.equal(r.outcome, "claimed")
  assert.equal(r.credit, 1000) // 只成功领取的 paper 任务（1000）；writing 失败不计
  assert.ok(r.message.includes("失败 1 项"))
  assert.ok(r.message.includes("手太快"))
})

test("全部失败报 failed", async () => {
  const r = await runDailyCheckin("jwt", {
    list: async () => ({ ok: true, data: TASKS }),
    claim: async () => ({ ok: false, reason: "upstream-500" }),
  })
  assert.equal(r.outcome, "failed")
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
    list: async () => ({ ok: true, data: { taskDate: "2026-12-16", list: [] } }),
  })
  assert.equal(r.outcome, "inactive")
})

test("非本 publisher 的任务被过滤", async () => {
  const mixed = {
    taskDate: "2026-12-15",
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
  })
  assert.ok(!seen.includes("other"))
})
