// 模型目录 —— 玻尔·科学空间（SciX）桌面端本地网关 /v1/models 的实测快照
//（2026-12-15，scix.exe 0.11.8，真机 127.0.0.1:2915）。
//
// 这些 id 是 Sigma 内部路由名，上游端点全部认：
//   POST https://www.bohrium.com/bohrapi/v1/sigma-search/api/v1/scix/llm/chat/completions?tag=shrimp-brain-v2
// 实测 dsflash-high / kimi-k3.1-pro 均 200；模型名是内部路由、不等于底层模型。
// usageMultiplier = 平台口径的光子消耗倍率（catalog presentation 字段原样）。

export const SIGMA_CHAT_URL =
  "https://www.bohrium.com/bohrapi/v1/sigma-search/api/v1/scix/llm/chat/completions?tag=shrimp-brain-v2"

// 光子余额查询（AK 鉴权通道；JWT 通道另有 quota/info，见 lib/quota.mjs）。
export const OPENAPI_BALANCE_URL = "https://open.bohrium.com/openapi/v1/billing/balance"

// [{id, name, context, output, multiplier, image, efforts, description}]
export const FALLBACK_MODELS = [
  {
    id: "dspro-high",
    name: "DeepSeek V4 Pro",
    context: 1_000_000,
    output: 384_000,
    multiplier: 0.5,
    description: "平衡速度与效果，适合多数文献检索、阅读、分析和写作任务",
  },
  {
    id: "dsflash-high",
    name: "DeepSeek V4.1 Flash",
    context: 1_000_000,
    output: 384_000,
    multiplier: 0.11,
  },
  {
    id: "glm-5.3f",
    name: "GLM-5.3-Flash",
    context: 1_000_000,
    output: 131_072,
    multiplier: 0.27,
    image: true,
    description: "适合从大量文档和图片中提取文字、整理表格，批量处理费用较低",
  },
  {
    id: "glm-5.4",
    name: "GLM-5.4",
    context: 1_000_000,
    output: 131_072,
    multiplier: 2.48,
    image: true,
  },
  {
    id: "kimi-k3",
    name: "Kimi K3",
    context: 1_050_000,
    output: 128_000,
    multiplier: 2,
  },
  {
    id: "kimi-k3.1-pro",
    name: "Kimi K3.1 Pro",
    context: 1_000_000,
    output: 128_000,
    multiplier: 2,
  },
  {
    id: "qwen4-max",
    name: "Qwen4-Max",
    context: 1_000_000,
    output: 262_144,
    multiplier: 1.26,
  },
]

// 目录条目 → magpie 模型目录（{id: Model}）。上游只有一个端点，
// 每条模型的 api.id 重指到同一路径（magpie 按模型 api.id 发请求）。
export function catalogToProviderModels(models, base = {}) {
  const out = {}
  for (const m of models) {
    if (!m?.id) continue
    const entry = {
      id: m.id,
      name: m.name || m.id,
      api: {
        id: m.id,
        url: SIGMA_CHAT_URL,
        npm: "@ai-sdk/openai-compatible",
      },
      limit: { context: m.context || 1_000_000, output: m.output || 32_768 },
      cost: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
      // base 展开放最后：用户在 plugins.json 里改过的字段（name 等）覆盖内置值，
      // 但 id/api/limit/cost 由内置表定稿（api.id 重指是协议必需，不许被 base 冲掉）。
      ...(base?.[m.id] ?? {}),
      id: m.id,
      api: {
        id: m.id,
        url: SIGMA_CHAT_URL,
        npm: "@ai-sdk/openai-compatible",
      },
      limit: { context: m.context || 1_000_000, output: m.output || 32_768 },
      cost: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
    }
    if (m.image) {
      entry.attachment = true
      entry.modalities = { input: ["text", "image"], output: ["text"] }
    }
    out[m.id] = entry
  }
  return out
}

// JWT payload identity 抽取（accountId 显示用；只取字段不解签名）。
export function jwtIdentity(token) {
  const t = String(token || "")
  const parts = t.split(".")
  if (parts.length !== 3 || !parts[0].startsWith("eyJ")) return null
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"))
    const exp = Number(payload.exp) || 0
    return {
      userId: payload.identity?.userId,
      orgId: payload.identity?.orgId,
      env: payload.identity?.env,
      exp,
      expired: exp > 0 && exp * 1000 < Date.now(),
    }
  } catch {
    return null
  }
}
