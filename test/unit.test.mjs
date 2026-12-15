// catalog / credentials 纯函数单测（不发网络请求）。
import { test } from "node:test"
import assert from "node:assert/strict"
import { FALLBACK_MODELS, catalogToProviderModels, jwtIdentity, SIGMA_CHAT_URL } from "../lib/catalog.mjs"
import { parsePastedJwt, looksLikeJwt, resolveJwt } from "../lib/credentials.mjs"
import { photonToUsage } from "../lib/quota.mjs"
import { headersFor, toUpstreamBody, translateStreamLine, translateFullResponse, describeUpstreamError, DONE } from "../lib/upstream.mjs"

// ---- 构造测试用 JWT（形状合法，签名随便）----
function makeJwt(payload) {
  const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url")
  const header = b64u({ alg: "RS256", typ: "JWT" })
  const body = b64u(payload)
  return `${header}.${body}.${"A".repeat(64)}`
}

const FUTURE = Math.floor(Date.now() / 1000) + 86400
const PAST = Math.floor(Date.now() / 1000) - 3600
const goodJwt = makeJwt({ exp: FUTURE, identity: { userId: 1234567, orgId: 7654321, env: "prod" } })
const expiredJwt = makeJwt({ exp: PAST, identity: { userId: 1, env: "prod" } })

// ---- catalog ----
test("FALLBACK_MODELS 覆盖桌面端目录的可见模型", () => {
  const ids = FALLBACK_MODELS.map((m) => m.id)
  for (const want of ["dspro-high", "dsflash-high", "glm-5.3f", "glm-5.4", "kimi-k3", "kimi-k3.1-pro", "qwen4-max"]) {
    assert.ok(ids.includes(want), `缺少 ${want}`)
  }
})

test("catalogToProviderModels 每条模型重指 api.id 到 sigma 端点", () => {
  const cat = catalogToProviderModels(FALLBACK_MODELS)
  for (const [id, m] of Object.entries(cat)) {
    assert.equal(m.id, id)
    assert.equal(m.api.id, id)
    assert.equal(m.api.url, SIGMA_CHAT_URL)
    assert.ok(m.limit.context >= 1_000_000, `${id} 上下文应 >= 1M`)
    assert.equal(m.cost.input, 0)
  }
})

test("catalogToProviderModels 图像模型带 modalities", () => {
  const cat = catalogToProviderModels(FALLBACK_MODELS)
  assert.deepEqual(cat["glm-5.3f"].modalities.input, ["text", "image"])
  assert.equal(cat["dsflash-high"].modalities, undefined)
})

test("catalogToProviderModels 保留 base 展开的用户配置", () => {
  const base = { "dspro-high": { name: "我的名字" } }
  const cat = catalogToProviderModels(FALLBACK_MODELS, base)
  assert.equal(cat["dspro-high"].name, "我的名字")
  assert.equal(cat["dsflash-high"].name, "DeepSeek V4.1 Flash")
})

// ---- jwtIdentity ----
test("jwtIdentity 抽取 userId/exp，过期判定正确", () => {
  const id = jwtIdentity(goodJwt)
  assert.equal(id.userId, 1234567)
  assert.equal(id.expired, false)
  const ex = jwtIdentity(expiredJwt)
  assert.equal(ex.expired, true)
  assert.equal(jwtIdentity("not-a-jwt"), null)
  assert.equal(jwtIdentity(""), null)
})

// ---- parsePastedJwt ----
test("parsePastedJwt 接受裸 JWT", () => {
  assert.equal(parsePastedJwt(goodJwt), goodJwt)
  assert.equal(parsePastedJwt(`  ${goodJwt}  `), goodJwt)
})

test("parsePastedJwt 从 cookie 对和整行 Cookie 头抠 brmToken", () => {
  assert.equal(parsePastedJwt(`brmToken=${goodJwt}`), goodJwt)
  assert.equal(parsePastedJwt(`acw_tc=abc; brmToken=${goodJwt}; sso-brmToken=x; other=1`), goodJwt)
  // 只有 sso-brmToken 也可
  assert.equal(parsePastedJwt(`sso-brmToken=${goodJwt}`), goodJwt)
  // brmToken 优先于 sso
  assert.equal(parsePastedJwt(`sso-brmToken=${expiredJwt}; brmToken=${goodJwt}`), goodJwt)
})

test("parsePastedJwt 拒绝非 JWT 形状", () => {
  assert.equal(parsePastedJwt("hello"), null)
  assert.equal(parsePastedJwt("brmToken=abc.def"), null)
  assert.equal(parsePastedJwt(""), null)
  assert.equal(parsePastedJwt(null), null)
})

test("looksLikeJwt 形状判定", () => {
  assert.equal(looksLikeJwt(goodJwt), true)
  assert.equal(looksLikeJwt("a.b.c"), false)
})

// ---- resolveJwt（不含桌面端路径——目录不存在时回落失败）----
test("resolveJwt 粘贴优先、过期报错", () => {
  const r1 = resolveJwt(goodJwt)
  assert.equal(r1.ok, true)
  assert.equal(r1.source, "paste")
  const r2 = resolveJwt(expiredJwt)
  assert.equal(r2.ok, false)
  assert.equal(r2.reason, "expired")
})

// ---- photonToUsage ----
test("photonToUsage 合成月度池+赠送池窗口", () => {
  const u = photonToUsage({ quotaTotal: 4000, quotaAvailable: 3800, extraTotal: 11999 })
  assert.equal(u.windows.length, 1)
  const w = u.windows[0]
  assert.ok(w.display.includes("15999"))
  assert.ok(w.display.includes("光子"))
  assert.equal(w.limit, 15999)
  assert.equal(w.amount, 15799) // 3800 + 11999
  assert.ok(Math.abs(w.used - (200 / 15999) * 100) < 0.1)
})

test("photonToUsage 零额度给空窗口", () => {
  const u = photonToUsage({ quotaTotal: 0, quotaAvailable: 0, extraTotal: 0 })
  assert.deepEqual(u.windows, [])
})

// ---- upstream ----
test("headersFor 带 JWT 与平台头，流式分 Accept", () => {
  const h1 = headersFor(goodJwt, { stream: true })
  assert.equal(h1.Authorization, `Bearer ${goodJwt}`)
  assert.equal(h1["X-Bohrium-Platform"], "web")
  assert.equal(h1.Accept, "text/event-stream")
  const h2 = headersFor(goodJwt, { stream: false })
  assert.equal(h2.Accept, "application/json")
})

test("toUpstreamBody 剥 magpie 私有字段", () => {
  const out = toUpstreamBody({ model: "dsflash-high", messages: [], model_format: "x" })
  assert.equal(out.model_format, undefined)
  assert.equal(out.model, "dsflash-high")
})

test("translateStreamLine reasoning_content 双写 reasoning", () => {
  const line = 'data: {"choices":[{"index":0,"delta":{"reasoning_content":"思"},"finish_reason":null}],"model":"dsflash-high"}'
  const out = translateStreamLine(line)
  assert.ok(out.includes('"reasoning":"思"'))
  assert.ok(out.includes('"reasoning_content":"思"'))
})

test("translateStreamLine 透传普通 content 与 DONE", () => {
  const line = 'data: {"choices":[{"index":0,"delta":{"content":"好"},"finish_reason":null}]}'
  const out = translateStreamLine(line)
  assert.ok(out.startsWith("data: "))
  assert.ok(!out.includes('"reasoning"'))
  assert.equal(translateStreamLine("data: [DONE]"), DONE + "\n")
  assert.equal(translateStreamLine(": heartbeat"), null)
})

test("translateFullResponse 非流式 reasoning 双写", () => {
  const obj = { choices: [{ message: { content: "ok", reasoning_content: "想" } }] }
  const out = JSON.parse(translateFullResponse(obj))
  assert.equal(out.choices[0].message.reasoning, "想")
  assert.equal(out.choices[0].message.reasoning_content, "想")
})

test("describeUpstreamError 归一化 401/429", () => {
  const e401 = describeUpstreamError(401, '{"code":401,"error":{"message":"unauthenticated"}}')
  assert.ok(e401.includes("无效或过期"))
  const e429 = describeUpstreamError(429, '{"allowed":false,"reason":"model_not_allowed","detail":"Model x is not available"}')
  assert.ok(e429.includes("429"))
  const garbage = describeUpstreamError(500, "<html>oops")
  assert.ok(garbage.includes("500"))
})
