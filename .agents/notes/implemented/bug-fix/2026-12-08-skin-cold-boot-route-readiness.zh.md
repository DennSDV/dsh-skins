# Agent Note: 皮肤中心冷启动路由就绪

Status: implemented

## Problem

冷启动时 renderer 可能在皮肤中心 fiber 注册 `/api/skin-center/v2/catalog` 与 `/active` 之前就加载客户端 bundle。在此之前宿主鉴权门返回 401。`bootSkinRuntime()` 只请求一次 catalog，失败后静默回退官方默认且不重试，于是已持久化的皮肤在刷新页面或切换插件前一直未上色（issue #115）。

## Decision

- 启动状态按一次尝试读取：刷新 catalog，然后在文档没有皮肤标记时解析 `/active`。catalog 或 active 的非 OK 响应都视为错误；active 响应必须先显式检查再解析 JSON。
- 该尝试使用有界退避：250 ms、500 ms、1 s、2 s、4 s、6 s 以及两次 8 s，共九次、约 30 秒。测试可通过 `bootRetryDelaysMs` 注入延迟。
- 窗口耗尽后停止重试，记录一次明确的启动状态失败并保留官方默认。不会把路由改成匿名，也不会延长既有的 adopt 重试；后者仍只覆盖启动读取成功后的样式表失败。
- 释放会停止后续尝试；稍后成功的尝试会读取持久化选择并走既有采纳路径。

## Testing

- `tests/skin-boot-retry.spec.ts` 覆盖：catalog 401 在两次退避后恢复、catalog 成功后 active 路由 401、窗口耗尽后保留默认并记录真实错误，以及既有 adopt 重试用例。

## Alternatives considered

- 把 `/api/skin-center/v2/*` 改成真正匿名以便早期请求返回数据：拒绝。路由鉴权是安全契约，既有的宿主 connection 或 loopback 围栏必须保持权威。
- 无限重试：拒绝。插件确实缺失或停用时会让后台循环常驻，页面也永远无法落定。
- 只立即重试一次：拒绝。其他插件可能在 renderer 之后数十秒才激活，一次重试覆盖不了观察到的冷启动窗口。
- 刷新页面：拒绝。会丢失会话界面，而且仍然与同一路由注册竞争。

## Consequences

- 冷启动可能在落定官方默认前等待约 30 秒。
- 每次重试都会重复 catalog 请求；等待有界且请求便宜，但网络记录中会看到该延迟。
- 对真正未授权客户端的鉴权行为不变，启动失败现在会出现在控制台而不是静默消失。
