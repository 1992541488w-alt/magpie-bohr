// 凭据读取 —— 三种来源归一到 { jwt, source }：
//   1. paste：用户直接粘贴 brmToken JWT（或整段 cookie 头）
//   2. desktop：玻尔·科学空间桌面端本地凭据自动读取（EBWebView cookie 罐 + localStorage LevelDB）
//   3. browser：浏览器登录回流（lib/browser-login.mjs 起本地回调页，用户在网页登录后把
//      brmToken cookie 送回本地端口）
//
// brmToken 是 RS256 JWT（180 天有效，实测 exp-orig_iat≈15552000s），明文出现在：
//   - %LOCALAPPDATA%\com.bohrium.scix\.cookies（JSON 数组，domain Suffix bohrium.com）
//   - %LOCALAPPDATA%\com.bohrium.scix\EBWebView\Default\Local Storage\leveldb\*.log
//     （键 scix-auth-token:prod，Tauri localStorage）
// 两者都是当前用户 DPAPI 保护之外的普通文件（本地应用数据），读前校验 JWT 形状。

import { existsSync, readFileSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { jwtIdentity } from "./catalog.mjs"

export const SCIX_LOCALAPPDATA = join(
  process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"),
  "com.bohrium.scix",
)

const JWT_RE = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{32,}$/

export function looksLikeJwt(s) {
  return JWT_RE.test(String(s || "").trim())
}

// 粘贴材料 → JWT。接受三种形状：裸 JWT、`brmToken=<jwt>` cookie 对、
// DevTools 复制的整行 Cookie 头（在里面找 brmToken / sso-brmToken）。
export function parsePastedJwt(input) {
  const text = String(input || "").trim()
  if (!text) return null
  if (looksLikeJwt(text)) return text
  // cookie 对 / Cookie 头：按分号拆
  const pairs = text.split(/[\n;]+/)
  let sso = null
  for (const pair of pairs) {
    const eq = pair.indexOf("=")
    if (eq < 0) continue
    const name = pair.slice(0, eq).trim()
    const value = pair.slice(eq + 1).trim()
    if (name === "brmToken" && looksLikeJwt(value)) return value
    if (name === "sso-brmToken" && looksLikeJwt(value)) sso = value
  }
  return sso
}

// .cookies 文件 → brmToken（数组条目 {raw_cookie, domain}）。
export function readCookiesFile(path = join(SCIX_LOCALAPPDATA, ".cookies")) {
  if (!existsSync(path)) return null
  try {
    const arr = JSON.parse(readFileSync(path, "utf8"))
    if (!Array.isArray(arr)) return null
    let sso = null
    for (const c of arr) {
      const raw = String(c?.raw_cookie || "")
      const eq = raw.indexOf("=")
      if (eq < 0) continue
      const name = raw.slice(0, eq).trim()
      const value = raw.slice(eq + 1, raw.indexOf(";") < 0 ? undefined : raw.indexOf(";")).trim()
      const domain = c?.domain || {}
      const isBohrium = domain.Suffix === "bohrium.com" || (typeof domain === "string" && domain.includes("bohrium.com"))
      if (!isBohrium) continue
      if (name === "brmToken" && looksLikeJwt(value)) return value
      if (name === "sso-brmToken" && looksLikeJwt(value)) sso = value
    }
    return sso
  } catch {
    return null
  }
}

// localStorage LevelDB 日志 → brmToken。LevelDB .log/.ldb 是追加型记录，
// 键值明文可见；拿「最新 exp」的那条（登录会刷新）。
export function readLocalStorageJwt(dir = join(SCIX_LOCALAPPDATA, "EBWebView", "Default", "Local Storage", "leveldb")) {
  if (!existsSync(dir)) return null
  const re = /scix-auth-token:prod[\s\S]{0,40}?(eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{32,})/g
  let best = null
  let bestExp = 0
  for (const name of readdirSync(dir)) {
    if (!/\.(log|ldb)$/.test(name)) continue
    let buf
    try {
      buf = readFileSync(join(dir, name))
    } catch {
      continue // 被桌面端锁住的文件跳过
    }
    const text = buf.toString("latin1")
    for (const m of text.matchAll(re)) {
      const token = m[1]
      const id = jwtIdentity(token)
      if (id && id.exp > bestExp) {
        bestExp = id.exp
        best = token
      }
    }
  }
  return best
}

// 桌面端自动读取：优先 .cookies（结构化），回落 localStorage。
// @returns {{ok:true, jwt:string, source:string, identity:object} | {ok:false, reason:string}}
export function readDesktopJwt() {
  if (!existsSync(SCIX_LOCALAPPDATA)) return { ok: false, reason: "not-installed" }
  const fromCookies = readCookiesFile()
  if (fromCookies) {
    const id = jwtIdentity(fromCookies)
    if (id && !id.expired) return { ok: true, jwt: fromCookies, source: "cookies", identity: id }
  }
  const fromLs = readLocalStorageJwt()
  if (fromLs) {
    const id = jwtIdentity(fromLs)
    if (id && !id.expired) return { ok: true, jwt: fromLs, source: "local-storage", identity: id }
  }
  return { ok: false, reason: "not-signed-in" }
}

// 统一入口：优先显式粘贴，其次桌面端。
export function resolveJwt(input) {
  const pasted = parsePastedJwt(input)
  if (pasted) {
    const id = jwtIdentity(pasted)
    if (id?.expired) return { ok: false, reason: "expired", identity: id }
    return { ok: true, jwt: pasted, source: "paste", identity: id }
  }
  const desktop = readDesktopJwt()
  if (desktop.ok) return { ...desktop, identity: jwtIdentity(desktop.jwt) }
  if (!input) return desktop
  return { ok: false, reason: "invalid-input" }
}

export const _internal = { JWT_RE, SCIX_LOCALAPPDATA }
