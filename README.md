# dsh-proxy-console

DSH（DeepSeek Harness）侧边栏「代理」入口：扫描本机可用代理、管理成配置列表、起一个只绑回环的 HTTP/HTTPS 正向代理，并在面板里看流量。

![预览](docs/preview.png)

---

## 一句话安装

**复制下面这段，直接发给你的 AI Agent：**

````text
帮我安装 dsh-proxy-console 这个 DSH 插件，仓库地址：
https://github.com/kdeightx/dsh-proxy-console

按这个流程做：

1. 克隆到任意目录，例如 ~/.dsh/plugin-src/dsh-proxy-console：
   git clone https://github.com/kdeightx/dsh-proxy-console.git ~/.dsh/plugin-src/dsh-proxy-console

2. 确认目标 profile。如果是 desktop（DeepSeek Harness.app）：
   CLI 不允许安装 —— 它会报 "profile desktop is managed exclusively by the Electron application"。
   所以复制到本机常驻目录再链接过去：
     mkdir -p ~/.dsh/plugins
     rm -rf ~/.dsh/plugins/dsh-proxy-console
     cp -R ~/.dsh/plugin-src/dsh-proxy-console ~/.dsh/plugins/dsh-proxy-console
     rm -rf ~/.dsh/plugins/dsh-proxy-console/.git
     ln -sfn ~/.dsh/plugins/dsh-proxy-console ~/.dsh/profiles/desktop/node_modules/dsh-proxy-console
   然后在 ~/.dsh/profiles/desktop/package.json 里：
     - dependencies 加 "dsh-proxy-console": "link:<上一步的绝对路径>"
     - dsh.profile.bundles 数组里加 "dsh-proxy-console"
   改之前先备份 package.json。

3. 如果目标 profile 不是 desktop（比如 web、tui 或自建 profile），直接用 CLI：
   dsh plugin --profile <名字> add ~/.dsh/plugin-src/dsh-proxy-console

4. 装完检查三件事，缺一件插件都不会加载：
   - ~/.dsh/profiles/<profile>/node_modules/dsh-proxy-console 存在且可解析
   - package.json 的 dependencies 里有它
   - package.json 的 dsh.profile.bundles 里有它

5. 重启 DSH，左侧栏应该出现「代理」图标。

装完告诉我：装到了哪个 profile、三条检查的结果、重启后侧栏有没有图标。
````

---

## 手动安装

```bash
git clone https://github.com/kdeightx/dsh-proxy-console.git
cd dsh-proxy-console

# desktop profile（Electron 应用独占，CLI 装不了）
mkdir -p ~/.dsh/plugins
cp -R . ~/.dsh/plugins/dsh-proxy-console
ln -sfn ~/.dsh/plugins/dsh-proxy-console \
        ~/.dsh/profiles/desktop/node_modules/dsh-proxy-console
# 再手动补 package.json 的 dependencies 与 bundles

# 其它 profile
dsh plugin --profile web add "$PWD"
```

重启 DSH 后生效。

---

## 能做什么

1. **自动扫描本机代理**：面板打开时扫一次，也可手动重扫。来源三类——macOS `scutil --proxy` 的系统代理设置、`HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` 环境变量、常见代理端口。按地址去重后逐个实测连通性，可一键保存为配置。
2. **代理配置列表**：每条带名称、地址、连通性小标。点「使用」切换上游并重启监听；行内改名改址；删除需点两次。内置「直连」行不可删。
3. **连通性小标**：经代理发 `CONNECT example.com:443`（失败回退 `www.baidu.com:443`），200 才算可连接，显示往返毫秒，失败悬停看原因。
4. **启停本机代理**：默认端口 `17891`，只绑 `127.0.0.1`。
5. **运行数据**：请求数、活跃连接、上下行字节、失败数、运行时长。
6. **最近请求**：时间、方法、目标、状态码、耗时，最多 40 条。
7. **一键复制代理地址**，附 `export HTTPS_PROXY=...` 与 `curl -x ...` 示例。
8. **随 DSH 启动**：勾选后写入设置文件，插件下次加载自动拉起。

![面板](docs/preview.png)

---

## 边界（重要）

1. **只监听回环地址，不做鉴权**——本机任何进程都能用它出网。不要改绑 `0.0.0.0` 当公共代理。
2. **上游只支持 `http://`**（含 CONNECT 隧道）。`socks5://` 能被扫描到但会标记「仅 http」，不能保存、不能选。
3. **扫到端口 ≠ 可用代理**——能扫到只说明有进程在监听，能否转发由连通性小标决定。
4. **连通性小标不等于全站可达**——它测的是能不能到 `example.com:443`，目标站点被单独封锁时小标仍可能显示可连接。
5. **只记元数据**——方法/目标/状态/耗时/字节数，不落请求体与响应体。
6. **重载即断连**——插件重载或 DSH 重启会中断进行中的连接；勾了自启才会恢复监听。
7. **端口占用时启动失败**——面板顶部会给出原因，换个端口即可。

---

## 接口

Host 面挂在 `/dsh-proxy-console/api/` 下：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/state` | 当前状态、配置列表、最近请求、统计 |
| GET | `/scan` | 扫描本机代理并逐个探测 |
| POST | `/probe` | 探测指定地址的可达性与延迟 |
| POST | `/start` | 启动监听（可带端口） |
| POST | `/stop` | 停止监听 |
| POST | `/config` | 改端口、自启等设置 |
| POST | `/profiles` | 新增配置 |
| POST | `/profiles/update` | 改名 / 改地址 |
| POST | `/profiles/delete` | 删除配置 |
| POST | `/profiles/select` | 切换当前上游 |

---

## 目录

```
dsh-proxy-console/
├── package.json         # dsh.bundle.patch + dsh.client
├── cordis.patch.yml     # 插入插件实例
├── index.js             # Host 面：代理运行时 + 扫描/探测 + 配置 CRUD + 控制 API
├── client.js            # 浏览器面：侧栏图标 + 主面板
├── locale/{zh,en}.json  # 插件页标题与描述
├── icon.svg
├── docs/DETAIL.md       # 完整说明：功能、用法、存储位置、边界、接口
├── docs/preview.png
├── CHANGELOG.md
└── README.md
```

---

## 开发

无构建步骤，源码即产物：

- 改完代码，把仓库复制到 `~/.dsh/plugins/` 或重新安装，然后重启 DSH 生效
- 版本遵循 SemVer，改动记入 `CHANGELOG.md`
- 当前版本 `0.1.2`，仍未到 1.0，接口可能变

已知未做：

- `socks5://` 上游（当前只支持 http 代理）
- 单元测试（`package.json` 无 scripts）
- 统计持久化（重启归零）

---

## License

MIT
