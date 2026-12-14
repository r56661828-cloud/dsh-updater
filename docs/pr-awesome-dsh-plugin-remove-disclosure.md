# PR 文案：移除 dsh-updater 条目的 HTTP 路由风险披露

> 用途：提交到 `awesome-dsh-plugin/awesome-dsh-plugin` 的 PR 正文，供直接粘贴。
> 前置条件：修复已在 <https://gitee.com/you-renjun/dsh-updater> 的 `main`（版本 1.4.0）。提交后把下面的 commit 占位替换为实际值。

## PR 标题

```
fix(dsh-updater): 改用 DSH 原生路由鉴权，移除风险披露
```

## 改动范围

只改一个文件：`data/plugins/r56661828-cloud__dsh-updater.yml`

### 改动前

```yaml
description:
  en: In-app updater for DSH that checks the latest channel every three hours, runs the install in a detached systemd scope so a restart cannot kill it, walks through backup, install, verify and restart steps, then runs an eight-point self-check (Linux with user systemd only). Its HTTP routes have no DSH access check, so a web page open in your browser could call them.
  zh: 在 DSH 里完成 DSH 自己的升级：每 3 小时检查一次 latest 频道，安装放进独立的 systemd scope，重启杀不掉它；分步走备份、安装、核对、重启，升级后跑八项自检（仅支持 Linux + user systemd）。其 HTTP 路由未做 DSH 权限校验，浏览器中打开的任意网页都可能直接调用。
```

### 改动后

```yaml
description:
  en: In-app updater for DSH that checks the latest channel every three hours, runs the install in a detached systemd scope so a restart cannot kill it, walks through backup, install, verify and restart steps, then runs a nine-point self-check (Linux with user systemd only).
  zh: 在 DSH 里完成 DSH 自己的升级：每 3 小时检查一次 latest 频道，安装放进独立的 systemd scope，重启杀不掉它；分步走备份、安装、核对、重启，升级后跑九项自检（仅支持 Linux + user systemd）。
```

即：删除中英描述末尾各一句风险披露，其余字段（`url`/`name`/`category`）不动。`eight-point` 改为 `nine-point` 是因为 1.4.0 的自检新增了第 9 项（见下）；若维护者希望本轮只删披露句，这一处可拆出去。

## 修复说明（维护者给出的路径 B：DSH 原生路由鉴权）

1.4.0 改为使用宿主自己的路由准入，不再在插件里手写鉴权：

- `package.json` 的 `engines.dsh` 由 `>=0.2.2-rc.1` 改为 **`>=0.3.0-rc.1`**（运行版本作下限，预发布后缀原样保留，符合 DSH 文档对 `engines.dsh` 的要求）。
- `index.js` 的路由注册显式声明 **`auth: 'required'`**：

  ```js
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/api/dsh-updater',
    auth: 'required',
    handler: async (req, res) => { /* ... */ },
  }), 'dsh-updater: API route');
  ```

  该字段由 `@deepseek-ai/dsh-host-webserver` 在分发前解析：未认证返回 401、Host/Origin 栅栏不过返回 403，**handler 只会被已通过准入的请求调用**。默认值本来就是 `required`，这里显式写死，避免默认值变动时静默失去保护。
- 原先 1.3.2 的手写守卫（`connection.requestRejection`，以及中间核对过的 `connection.admit` 版本）整段删除；`inject` 回到 `['webServer']`，不再依赖 `connection` / `connection.authentication`，也就没有“每请求认证两遍”的重复开销。

## 为什么这次能走路径 B（上次说走不了的更正）

2026-12-14 首次复核时本机 DSH 是 `0.2.2-rc.5`，`WebRoute` 还没有 `auth`，所以当时走了路径 A。当天宿主升级到 **`0.3.0-rc.1`** 后重新核对：

- `WebRoute.auth`（`WebAuthenticationRule`，默认 `required`）在 `dsh-host-webserver` 中已存在；npm 包逐版本核对：`0.2.2-rc.5` **没有**，`0.2.3-alpha.1` **有**——维护者当时给的 `>=0.2.3` 判断与实情一致。
- `connection.requestRejection` 在 `0.3.0-rc.1` 已移除，`connection.admit` 仍在；但 webserver 已统一准入，插件再调一次属于重复鉴权，因此不用。

## 验证结果（维护者要求的两件事）

在本机 DSH `0.3.0-rc.1` 上实测（`dsh-web` 运行中）：

| 验证项 | 命令 / 方式 | 结果 |
|---|---|---|
| 插件界面照常可用 | 打开 GUI，插件自身发起的同源 `POST /check` | 通过（服务端记录 `check-refresh: check ok`），页面无异常 |
| 不带登录态的请求 | `curl -i http://127.0.0.1:3080/api/dsh-updater/health` | **401**，响应带 `Cache-Control: no-store`、body `unauthorized`（来自 webserver 准入层） |
| 跨站页面调用 | 同请求加 `sec-fetch-site: cross-site` | **403**（body `forbidden`） |
| 跨源调用 | 同请求加 `Origin: http://evil.example` | **403** |
| 跨站调用写接口 | `POST .../restart` 加跨源 Origin | **403**，宿主未被重启（`ActiveEnterTimestamp` 未变） |

修复前同一请求返回 **200**（无任何校验），可见行为变化来自宿主准入层 + 本次显式声明。

## 单元测试

`npm test` → **8 个测试文件 / 78 条用例全绿**。与路由鉴权相关的用例紧住新的契约：

1. `apply(ctx)` 只调用一次 `webServer.register`，注册 `{ kind: 'prefix', path: '/api/dsh-updater', auth: 'required' }`
2. ctx **只给** `{ effect, webServer }`（故意不给 `connection`）：`apply` 正常完成，`GET /health` 仍返回 200
3. `GET /health` → 200，body `ok: true`、`version` 为字符串
4. 未知路径 → 404
5. 新增自检 S9：`profileRefusals(lines)` 能挑出 0.3.0 起宿主的两类拒绝日志（`skipping profile bundle` / `disabling profile plugin row`），S6 的通用错误正则覆盖不到后一类

## 其它

- 版本：1.4.0（要求 DSH ≥ 0.3.0-rc.1，minor 升级）
- 仓库：<https://gitee.com/you-renjun/dsh-updater>（`main`）
- 条目 `url` 指向的 GitHub 仓库为同一份代码的镜像
