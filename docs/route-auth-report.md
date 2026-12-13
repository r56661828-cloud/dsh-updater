# 收录评审意见与处理建议：HTTP 路由准入

> 状态：**未处理**。本文只记录 awesome-dsh-plugin 维护者的评审原话和处理建议，没有改动任何代码。
>
> 来源：收录 PR [#22511](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22511)，已于 2026-12-12 16:22 UTC 合入。
> 维护者 fkysly 于 16:30 UTC 留下评论：[原文](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22511#issuecomment-7655591672)。

## 一、评审原话

> 已合入！复核代码发现插件通过 `webServer.register` 注册了 HTTP 路由且未接入 DSH 宿主准入层（`connection.requestRejection` / `connection.admit` 或 `connection.fetch.register`），同时 `engines.dsh` 未限定为 `>=0.2.3`，因此合入后已在描述末尾补充了中英文 HTTP 路由风险披露。
>
> 后续如需移除该提示，可任选以下两条路径之一调整并在新 PR 中同步更新描述：
> 1. **路径 A**：在路由入口接入 `connection.requestRejection(req)` / `connection.admit(req)` 或迁移至 `connection.fetch.register`。
> 2. **路径 B**：若改用 DSH 0.2.3+ 原生路由鉴权，请在 `package.json` 中将 `engines.dsh` 限定为 `>=0.2.3` 并声明路由 `auth: "required"`。

条目描述的末尾因此被追加了一句，中英文各一条：

> 其 HTTP 路由未做 DSH 权限校验，浏览器中打开的任意网页都可能直接调用。
>
> Its HTTP routes have no DSH access check, so a web page open in your browser could call them.

## 二、建议

### 本仓库的实际情况

- `index.js:329` 用 `webServer.register` 以 prefix 方式挂了 `/api/dsh-updater` 下的 7 个接口，整个处理函数里没有任何调用方校验。插件只注入了 `webServer`，没有注入 `connection`。
- 其中 `POST /start` 会开始安装升级，`POST /restart` 会重启宿主，`POST /selfcheck` 会重跑自检，这三个都是写操作。
- `engines.dsh` 目前是 `>=0.2.2-rc.1`。

三个被同时收录的插件里，这个最该优先处理：维护者说的风险在这里完全成立，而且能被调用的接口会改动机器上的 DSH。

### 建议怎么处理

1. **走路径 A。** 本机安装的 DSH（`@deepseek-ai/dsh` 0.2.0-rc.2）里，`connection` 服务已经有 `requestRejection(req)`：先过 Host/Origin 栅栏，不过返回 403；再查浏览器登录态，没登录返回 401。做法是给 `inject` 加上 `connection`，在处理函数开头调用它，被拒就按状态码返回。插件自己的界面是带登录态的同源请求，功能不受影响。
2. **路径 B 目前走不了。** 上面这个版本的 `WebRoute` 只有 `kind`、`path`、`handler` 三个字段，没有 `auth`。要走这条路得先升级到 DSH 0.2.3+，并把 `engines.dsh` 提到 `>=0.2.3`。
3. **修复之前，别把端口暴露到本机之外。** DSH web 保持只监听 `127.0.0.1`，不做端口转发或隧道。路由没有栅栏，暴露出去就等于把升级和重启接口对外开放。
4. **改完开新 PR，请维护者去掉那句披露。** 只改自己的条目文件 `data/plugins/r56661828-cloud__dsh-updater.yml`，在说明里写明加了哪一层校验。验证时确认两件事：插件界面照常可用；不带登录态的请求返回 401。
