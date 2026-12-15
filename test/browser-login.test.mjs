// 浏览器登录回流端到端单测。verifyJwt 会打真网（无效 JWT → 上游 401 → jwt-rejected），
// 失败语义 = 页面报错 + flow 保持等待（用户可重试），成功/超时/中止才 settle。
import { test } from "node:test"
import assert from "node:assert/strict"
import { browserLoginFlow } from "../lib/browser-login.mjs"

function makeJwt(payload) {
  const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url")
  return `${b64u({ alg: "RS256", typ: "JWT" })}.${b64u(payload)}.${"A".repeat(64)}`
}

test("browserLoginFlow：说明页可达、提交失败不结束、超时兜底", async () => {
  const { url, done } = await browserLoginFlow({ timeoutMs: 2500 })
  assert.ok(url.startsWith("http://127.0.0.1:"))

  // 说明页可达且包含指引
  const page = await fetch(url)
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.ok(html.includes("bohrium.com"))
  assert.ok(html.includes("brmToken"))

  // 提交非 JWT 内容 → 页面报错（不结束 flow）
  const r1 = await fetch(url + "submit", { method: "POST", body: "hello world" })
  const j1 = await r1.json()
  assert.equal(j1.ok, false)
  assert.ok(j1.error.includes("brmToken"))

  // 提交形状合法但签名无效的 JWT → 上游 401 → 页面报错（仍不结束）
  const fakeJwt = makeJwt({ exp: Math.floor(Date.now() / 1000) + 999, identity: { userId: 1, env: "prod" } })
  const r2 = await fetch(url + "submit", { method: "POST", body: `acw_tc=xx; brmToken=${fakeJwt}` })
  const j2 = await r2.json()
  assert.equal(j2.ok, false)
  assert.ok(j2.error.includes("校验失败"))

  // 超时兜底
  const result = await done
  assert.equal(result.ok, false)
  assert.equal(result.reason, "timeout")
}, { timeout: 10_000 })

test("browserLoginFlow 提交过期 JWT 即时页面报错（不打真网）", async () => {
  const { url, done } = await browserLoginFlow({ timeoutMs: 2000 })
  const expired = makeJwt({ exp: Math.floor(Date.now() / 1000) - 3600, identity: { userId: 1 } })
  const r = await fetch(url + "submit", { method: "POST", body: `brmToken=${expired}` })
  const j = await r.json()
  assert.equal(j.ok, false)
  assert.ok(j.error.includes("已过期"))
  await done // 超时收尾
}, { timeout: 8000 })
