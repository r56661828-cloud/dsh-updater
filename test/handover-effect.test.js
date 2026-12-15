// 跨重启接棒自检的 setTimeout 归 ctx.effect 管理（DSH 0.3.0-rc.2 host-plugin 生命周期规范对齐）
// 手段：与 selfcheck-endpoint.test.js 相同的 HOME 沙盒（STATE_DIR 在 index.js 模块顶层读 os.homedir()，
//       必须在动态 import 前重定向）+ selfcheck.run 执行体替换 + vi.useFakeTimers()。
// 契约：
//   H1 接棒定时器注册在 ctx.effect 中，effect 返回清理函数（clearTimeout）。
//   H2 status(phase=restarting, selfcheckPending=true) 时 apply 后 4999ms 内不触发、第 5000ms 触发一次 selfcheck.run。
//   H3 在 5s 前调用 disposer，定时器被取消：继续推进 6s，selfcheck.run 不被调用。
// 说明：模块级 STATE_DIR 在 import 时求值；vitest 每个测试文件独立 worker，无需重载模块。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ── HOME 沙盒：必须在动态 import index.js 之前重定向 ──
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-updater-handover-'));
process.env.HOME = sandbox;
const STATE_DIR = path.join(sandbox, '.dsh', 'updater');
const STATUS_PATH = path.join(STATE_DIR, 'status.json');
const { apply, selfcheck } = await import('../index.js');

function writeStatus() {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(STATUS_PATH, JSON.stringify({
    v: 1, target: '0.3.0-rc.2', phase: 'restarting', selfcheckPending: true,
    steps: [], startedAt: Date.now(), restartedAt: Date.now(), error: null,
  }));
}

// apply 的 effect 只收集不执行后的清理函数（真实宿主语义：fn() 返回 disposer）
function runApply() {
  const disposers = [];
  apply({
    effect(fn) { const d = fn(); if (typeof d === 'function') disposers.push(d); },
    webServer: { register: () => () => {} },
  });
  return disposers;
}

beforeEach(() => {
  vi.useFakeTimers();
  writeStatus();
  selfcheck.run = vi.fn(() => Promise.resolve());
  selfcheck.running = false;
});

afterEach(() => {
  vi.useRealTimers();
  selfcheck.running = false;
});

describe('接棒自检定时器归 ctx.effect 管理', () => {
  it('H1 apply 注册了至少一个返回清理函数的 effect，且路由 effect 仍在', () => {
    const disposers = runApply();
    expect(disposers.length).toBeGreaterThanOrEqual(2); // 接棒 effect + API 路由 effect
    for (const d of disposers) expect(typeof d).toBe('function');
  });

  it('H2 4999ms 不触发，第 5000ms 触发 selfcheck.run 一次（走 selfcheck.run 可注入）', async () => {
    runApply();
    vi.advanceTimersByTime(4999);
    expect(selfcheck.run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(selfcheck.run).toHaveBeenCalledTimes(1);
  });

  it('H3 5s 前调用 disposer 后定时器被取消：继续推进 6s 不触发', async () => {
    const disposers = runApply();
    // 先证明定时器确实已排上（非空跑）：4999ms 时未触发
    vi.advanceTimersByTime(4999);
    expect(selfcheck.run).not.toHaveBeenCalled();
    // 在 5s 内调用清理（路由 disposer 是 no-op，逐个调用安全）
    for (const d of disposers) d();
    vi.advanceTimersByTime(6000);
    expect(selfcheck.run).not.toHaveBeenCalled();
  });
});
