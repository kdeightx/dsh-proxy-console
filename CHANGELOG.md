## 0.1.2 — 2026-12-03

- 发布 copy 副本/指针至 profile `desktop`

## 0.1.2 — 2026-12-03

- 发布 copy 副本/指针至 profile `desktop`

# CHANGELOG

## 0.1.0 — 2026-11-24

代理管理器：从「单条上游」升级为「可扫描、可列表管理」。

- 新增：自动扫描本机代理——macOS 系统代理设置（`scutil --proxy`）、代理环境变量、本机常见代理端口，按地址去重后逐个实测连通性，可直接保存为配置。
- 新增：代理配置列表——名称/地址/连通性小标，支持选中切换（选中即重启监听）、行内改名改址、删除（两次点击确认）；内置 `直连` 行不可删除。
- 新增：连通性检测——经代理发起 `CONNECT` 隧道（example.com:443，失败回退 www.baidu.com:443），200 即可连接并给出往返毫秒，悬停显示原因。
- 新增接口：`GET /scan`、`POST /probe`、`POST /profiles`、`POST /profiles/update`、`POST /profiles/delete`、`POST /profiles/select`。
- 设置文件升级：`profiles[]` + `activeId`；旧版只有 `port`/`upstream` 的文件自动迁移为一条配置。
- 变更：`/start` 与 `/config` 不再接受 `upstream`，上游一律由选中的配置决定。
- 修复：同一插件的上一代实例仍占用 `/api` 前缀路由时，新一代退回按端点注册精确路由，避免热重载后接口 404。
- 修复：隧道类请求的耗时显示为 `<1ms` 而不是误导性的 `0ms`。

## 0.0.1 — 2026-11-24

首个可用版本。

- 新增侧边栏「代理」入口（`sidebar.panellist`）与中央主面板（`main: proxy`）。
- Host 面新增本机 HTTP/HTTPS 正向代理：绝对地址转发、`CONNECT` 隧道、可选 HTTP 上游跳转（支持 `user:pass`）。
- 新增控制接口 `/dsh-proxy-console/api/{state,start,stop,config}`。
- 面板提供端口/上游编辑、启停、运行计数（请求、活跃连接、上下行、失败、时长）、最近 40 条请求、代理地址复制、随 DSH 自启开关。
- 设置持久化到 `<profile>/proxy-console/settings.json`。
