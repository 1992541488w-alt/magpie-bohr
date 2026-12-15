# Changelog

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
