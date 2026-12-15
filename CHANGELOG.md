# Changelog

## 0.2.1（2026-12-16）

- 修复 provider 页常驻的 "couldn't get its vendor's list" 报错（config 不再给 `api` 兜底 URL；模型列表与请求一直正常，纯显示问题）

## 0.2.0（2026-12-16）

- **每日任务自动完成**：签到钩子在领取任务后，用 sb-cloud 的 `query-events` 通道上报完成事件——Web 端 / 文献阅读 / 学术写作 / App 端四项在数秒内点亮，奖励即时入账，**全程零模型调用、零光子消耗**（2026-12-16 真机验证 +3000 光子）。客户端任务的事件接口不被上游接受，需在玻尔桌面端新建对话后自动核验——如实汇报，不伪造。
- **模型倍率实时匹配**：目录从 Sigma models 端点拉取 `presentation.usageMultiplier`（10 分钟缓存、失败回落静态快照），并校准上下文 / 输出上限 / 图片输入 / 推理档位；`cost` 字段现在反映倍率的相对值（1 光子 = ¥0.01 口径，绝对单价上游无端点）。顺带修正：kimi-k3 与 kimi-k3.1-pro 实际支持图片输入。
- **修复（registry 审查反馈）**：签到 claim 调用参数错位（taskKey 传进了 JWT 槽，任何有未领任务的任务中心都会失败）——修正为 `(jwt, taskKey, opts)` 并补真 `claimTask` 请求形状测试；`claimed` 分支不再报 `credit`（领取本身不发光子）；流式回复在上游已发 `[DONE]` 时不再补第二个。
- **修复 provider 页 "couldn't get its vendor's list" 报错**：config 不再给 `api` 兜底 URL——Sigma 的 `/models` 需要 `tag` 参数与鉴权，宿主按 OpenAI 兼容约定自动拉取必然 401/400 并在 provider 页常驻一条报错（模型列表本身一直正常，属显示噪声；真凶用宿主入参探针 + 逐变量隔离实验定位）。
- **桌面端自动读取支持 macOS**：按 Tauri app_data_dir 惯例尝试 `~/Library/Application Support/com.bohrium.scix`（Windows 路径不变）；本地登录页 `/submit` 校验 `Origin` 同源（防浏览器其它页面跨源 POST）。

## 0.1.1（2026-12-16）

- README 加常见误搜提示（玻尔常被写成「波尔」），补 Bohrium/SciMaster/光子等搜索关键词
- package.json：description 与 keywords 扩充（bohrium-scix / photon / dp-technology / ai-for-science）；无代码变化

## 0.1.0（2026-12-15）

首发。

- 供应商 `bohr`：玻尔·科学空间（SciX）桌面端模型通道（Sigma LLM 网关）
- 7 个模型：dspro-high / dsflash-high / glm-5.3f / glm-5.4 / kimi-k3 / kimi-k3.1-pro / qwen4-max（1M 上下文）
- 三种登录方式：桌面端自动读取（.cookies → localStorage LevelDB 兜底）、浏览器登录回流（本地说明页 + DevTools Cookie 粘贴）、粘贴 brmToken/Cookie
- `reasoning_content` → `reasoning` 双写（流式/非流式）
- 用量页显示光子余额（月度池 + 赠送池合成窗口）
- 错误透传：401 标账号、429 故障转移，错误消息归一化为可读中文
- 每日任务签到钩子（`auth.checkin`）：领取玻尔用户社区任务中心的可领任务并汇报进度（完成判定在服务端，插件不伪造）
- TextDecoder stream:true 防 UTF-8 多字节 chunk 截断
