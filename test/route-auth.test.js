// 路由定义与 handler 回归（0.3.0 宿主统一准入版）：插件不再自带鉴权守卫，
// 路由显式声明 auth: 'required'，未登录 401 / 跨站 403 全部由 dsh-host-webserver
// 在分发前完成，handler 只会被已通过准入的请求调用（插件测不到也不该测）。
// 手段：HOME 沙盒重定向 STATE_DIR/LOG_PATH（index.js 在模块顶层读 os.homedir()，须在动态 import 前改）。
// 契约：
//   A1 路由注册：apply(ctx) 后 webServer.register 恰好被调用一次，def 满足
//      { kind: 'prefix', path: '/api/dsh-updater', auth: 'required' } 且 handler 是函数。
//   A2 服务面收窄：ctx 只给 { effect, webServer }（故意不给 connection）——证明插件
//      不再依赖 connection 准入服务，apply 也不因其缺失而抛错。
//   A3 GET /health → 200，JSON ok:true，version 是字符串。
//   A4 未知路径 → 404。
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ── HOME 沙盒：必须在动态 import index.js 之前重定向（STATE_DIR/LOG_PATH 在模块顶层求值）──
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-updater-auth-'));
process.env.HOME = sandbox;
const STATE_DIR = path.join(sandbox, '.dsh', 'updater');
const STATUS_PATH = path.join(STATE_DIR, 'status.json');

// 假 launcher：launcherVersion() 沿 argv[1] 向上找 name=@deepseek-ai/dsh 的 package.json；
// 测试环境没有宿主 bin，造一个受控假包让 /health 的 version 有确定值（字符串）。
const launcherDir = path.join(sandbox, 'fake-dsh');
fs.mkdirSync(path.join(launcherDir, 'bin'), { recursive: true });
fs.writeFileSync(path.join(launcherDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '1.2.3-test' }));
const fakeBin = path.join(launcherDir, 'bin', 'dsh');
fs.writeFileSync(fakeBin, '#!/bin/sh\n');
const realArgv1 = process.argv[1];
process.argv[1] = fakeBin; // launcherEntry() 在 handler 调用时才读，import 前置好即可
const { apply } = await import('../index.js');

afterAll(() => { process.argv[1] = realArgv1; });

let routeDef = null;
let registerCalls = 0;
// ctx 故意只含 { effect, webServer }：无 connection 服务，apply 必须照常完成路由注册
apply({
  effect: (fn) => fn(),
  webServer: { register: (def) => { registerCalls += 1; routeDef = def; } },
});
if (!routeDef) throw new Error('webServer.register 未被调用：apply() 注册失败');

// 按需重写沙盒内 status.json（readStatus 每次现读，phase 用例间互不污染）
function writeStatus(phase) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(STATUS_PATH, JSON.stringify({
    v: 1, target: '9.9.9', phase, selfcheckPending: false, steps: [], startedAt: Date.now(), error: null,
  }));
}

// 极简请求桩：readBody 注册 'data'/'end' 监听后同步各触发一次（data 在前、end 在后，与注册顺序一致）
function makeReq(method, p, body) {
  return {
    method,
    url: '/api/dsh-updater' + p,
    headers: {},
    on(ev, cb) {
      if (ev === 'data' && body !== undefined) cb(body);
      if (ev === 'end') cb();
    },
  };
}

async function call(method, p, body) {
  const res = { writeHead: vi.fn(), end: vi.fn() };
  await routeDef.handler(makeReq(method, p, body), res);
  return res;
}

describe('路由定义与 handler（鉴权交给宿主 auth: required）', () => {
  beforeEach(() => {
    writeStatus('idle');
  });

  it('A1 注册一次，def = { kind: prefix, path: /api/dsh-updater, auth: required }，handler 是函数', () => {
    expect(registerCalls).toBe(1);
    expect(routeDef).toMatchObject({ kind: 'prefix', path: '/api/dsh-updater', auth: 'required' });
    expect(typeof routeDef.handler).toBe('function');
  });

  it('A2 ctx 只给 { effect, webServer }（无 connection）：apply 正常完成，health 仍可达', async () => {
    // apply 已在模块顶层以无 connection 的 ctx 跑通；这里补一个 handler 可用性证明
    const res = await call('GET', '/health');
    expect(res.writeHead.mock.calls[0][0]).toBe(200);
  });

  it('A3 GET /health → 200，JSON ok:true，version 是字符串', async () => {
    const res = await call('GET', '/health');
    expect(res.writeHead.mock.calls[0][0]).toBe(200);
    expect(res.writeHead.mock.calls[0][1]).toMatchObject({ 'content-type': 'application/json' });
    const body = JSON.parse(res.end.mock.calls[0][0]);
    expect(body.ok).toBe(true);
    expect(typeof body.version).toBe('string');
  });

  it('A4 未知路径 → 404', async () => {
    const res = await call('GET', '/no-such-path');
    expect(res.writeHead.mock.calls[0][0]).toBe(404);
    expect(JSON.parse(res.end.mock.calls[0][0]).ok).toBe(false);
  });
});
