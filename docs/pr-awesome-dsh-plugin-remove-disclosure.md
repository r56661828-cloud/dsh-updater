# PR 文案：移除 dsh-updater 条目的 HTTP 路由风险披露

> 用途：提交到 `awesome-dsh-plugin/awesome-dsh-plugin` 的 PR 正文，供直接粘贴。
> 前置条件：修复已合入 <https://gitee.com/you-renjun/dsh-updater> 的 `main`（commit `768b2e4`，版本 1.3.2）。

## PR 标题

```
fix(dsh-updater): 路由已接入 DSH 准入层，移除风险披露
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
  en: In-app updater for DSH that checks the latest channel every three hours, runs the install in a detached systemd scope so a restart cannot kill it, walks through backup, install, verify and restart steps, then runs an eight-point self-check (Linux with user systemd only).
  zh: 在 DSH 里完成 DSH 自己的升级：每 3 小时检查一次 latest 频道，安装放进独立的 systemd scope，重启杀不掉它；分步走备份、安装、核对、重启，升级后跑八项自检（仅支持 Linux + user systemd）。
```

即：删除中英描述末尾各一句风险披露，其余字段（`url`/`name`/`category`）不动。

## 修复说明（路径 A）

按维护者给出的**路径 A** 接入宿主准入层，未使用 `connection.fetch.register` 迁移，也未改动 `engines.dsh`。

- `index.js` 的 `inject` 由 `['webServer']` 改为 `['webServer', 'connection']`
- 在 `/api/dsh-updater` 的 prefix handler **首行**（早于 `new URL()` 解析与请求体读取）调用
  `connection.requestRejection(req)`，覆盖该前缀下**全部 7 个接口**
  - 返回 `401`（未登录）或 `403`（Host/Origin 不可信）时：设置状态码、结束响应，并写一条 `route-guard` warn 日志
  - 返回 `undefined` 时放行，接口行为与原先完全一致
- fail-closed：`connection` 服务缺失或 `requestRejection` 抛错时一律 403 并写 error 日志，不静默放行
- 写操作接口（`POST /start`、`POST /restart`、`POST /selfcheck`）一并受同一守卫约束

实现对照宿主自带插件 `@deepseek-ai/dsh-host-open-in-app` 的同名用法（该插件同样在 handler 首行调用 `requestRejection`）。

## 验证结果（维护者要求的两件事）

在本机 DSH `0.2.2-rc.5` 上实测：

| 验证项 | 命令 / 方式 | 结果 |
|---|---|---|
| 插件界面照常可用 | 打开 GUI，插件自身发起的同源 `POST /check` | 通过（服务端记录 `check-refresh: check ok`），页面无异常 |
| 不带登录态的请求 | `curl http://127.0.0.1:3080/api/dsh-updater/status` | **401** |
| 跨站页面调用 | 同请求加 `sec-fetch-site: cross-site` | **403** |
| 跨源调用 | 同请求加 `Origin: http://evil.example` | **403** |
| 跨站调用写接口 | `POST .../restart` 加跨源 Origin | **403**，宿主未被重启（`ActiveEnterTimestamp` 未变） |

修复前同一请求返回 **200**（无任何校验），可见行为变化来自本次改动。

## 单元测试

`npm test` → **7 个测试文件 / 76 条用例全绿**，其中新增 6 条守卫用例：

1. `requestRejection` 返回 403 → 响应 403 且**副作用未发生**（`start`/`restart` 未被调用）
2. 返回 401 → 响应 401，同样无副作用
3. 返回 `undefined` → 正常走通（`GET /health` 200）
4. `connection` 服务缺失 → 403（fail-closed）且落 error 日志
5. `requestRejection` 抛错 → 403（fail-closed）且落 error 日志
6. 守卫先于请求体解析：无权限 + 非法 body → 403（而非先解析 body 报错）

## 其它

- 版本：1.3.2（安全修复，patch）
- `engines.dsh` 保持 `>=0.2.2-rc.1`：校验所用 API 在该版本即已存在（已核对 `dsh-client-connection@0.2.2-rc.1` 的类型定义）
- 仓库：<https://gitee.com/you-renjun/dsh-updater>（`main`，commit `768b2e4`）；条目 `url` 指向的 GitHub 仓库为同一份代码的镜像
