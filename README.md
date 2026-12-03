# dsh-proxy-console

DSH 侧边栏「代理」入口 + 本机 HTTP/HTTPS 正向代理控制面板，带代理配置管理。

- 面板：自动扫描本机代理（系统设置 / 环境变量 / 常见端口）、配置列表（切换、改名改址、删除）、每条配置的连通性小标、启停、运行数据、最近请求、一键复制代理地址、随 DSH 自启
- Host 面：`/dsh-proxy-console/api/{state,scan,probe,start,stop,config,profiles,profiles/update,profiles/delete,profiles/select}`
- 只绑定 `127.0.0.1`；上游仅支持 `http://`（含 CONNECT 隧道）

完整说明见 [docs/DETAIL.md](docs/DETAIL.md)，版本记录见 [CHANGELOG.md](CHANGELOG.md)。

## 目录

```
dsh-proxy-console/
├── package.json         # dsh.bundle.patch + dsh.client
├── cordis.patch.yml     # 插入一行插件实例
├── index.js             # Host 面：代理运行时 + 扫描/探测 + 配置 CRUD + 控制 API
├── client.js            # 浏览器面：侧栏图标 + 主面板
├── locale/{zh,en}.json  # 插件页标题/描述
├── icon.svg
└── docs/
    ├── DETAIL.md
    └── preview.png
```

## 安装

在 DSH 的 **设置 → 插件 → 添加插件** 选择本目录，或把目录 `link:` 进 profile 的 `dsh.profile.bundles`。装好后新开一个会话（或刷新页面）即可看到侧边栏「代理」。

## 开发

改 `client.js` 后由 client-hmr 热更；改 `index.js` 需要重启 DSH 才会加载新的 Host 模块（profile 文件变动也可能触发重组，此时旧实例可能仍占着 `/api` 前缀路由，新实例会自动退回精确路由）。
