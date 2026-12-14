// 路由准入守卫回归：POST /start、/restart、/selfcheck 等写操作原先零调用方校验（评审收录问题）
// 修复照抄 DSH 官方 host 插件 @deepseek-ai/dsh-host-open-in-app 的权威做法：
//   inject 增加 'connection'；handler 首行调用 connection.requestRejection(req)，
//   返回 401（未登录）/ 403（Host·Origin 不可信）时直接 res.statusCode = code; res.end()，
//   undefined 放行。
// 手段：HOME 沙盒重定向 STATE_DIR/LOG_PATH（index.js 在模块顶层读 os.homedir()，须在动态 import 前改）。
// 契约：
//   G1 403 拒绝：响应 403 且副作用未发生——start() 未被调用（无其 pre-upgrade 日志、status.json 未动、res.end() 无 body）。
//   G2 401 拒绝：响应 401 且 restart() 未被调用（无其 restart 拒绝日志）。
//   G3 放行：返回 undefined 时正常走通，GET /health 返回 200 且 body 含 ok:true，且守卫确实被调过。
//   G4 fail-closed（服务缺失）：ctx 无 connection → 403，且 updater.log 有 level=error、tag=route-guard 记录。
//   G5 fail-closed（抛错）：requestRejection 抛异常 → 403，且日志有 error 记录。
//   G6 守卫先于一切：/start body 非法时，无权限应返回 403 而不是先解析 body 报 500。
// 安全备注（红→绿跑法）：G1 用 busy 状态的 /start（start() 会走 busy 早退，不触网不 spawn）；
//   G2 用 idle 状态的 /restart（restart() 只记 warn 日志后拒绝，不 spawn systemctl）——
//   两例在实现前跑红、实现后跑绿，全程不会触发真实升级/重启。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ── HOME 沙盒：必须在动态 import index.js 之前重定向（STATE_DIR/LOG_PATH 在模块顶层求值）──
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-updater-guard-'));
process.env.HOME = sandbox;
const STATE_DIR = path.join(sandbox, '.dsh', 'updater');
const STATUS_PATH = path.join(STATE_DIR, 'status.json');
const LOG_PATH = path.join(STATE_DIR, 'logs', 'updater.log');
const { apply } = await import('../index.js');

let routeDef = null;
// 按用例构造 ctx 并注册路由（cordis effect 直接执行），捕获 kind:prefix 路由定义与 handler；
// connection 传 undefined 表示 ctx 故意缺该服务（G4 的 fail-closed 场景）
function makeCtx(connection) {
  const ctx = {
    effect: (fn) => fn(),
    webServer: { register: (def) => { routeDef = def; } },
  };
  if (connection !== undefined) ctx.connection = connection;
  apply(ctx);
}
makeCtx({ requestRejection: () => undefined }); // 先注册一份，防 routeDef 为空的误用
if (!routeDef) throw new Error('webServer.register 未被调用：apply() 注册失败');

// 按需重写沙盒内 status.json（readStatus 每次现读，phase 用例间互不污染）
function writeStatus(phase) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(STATUS_PATH, JSON.stringify({
    v: 1, target: '9.9.9', phase, selfcheckPending: false, steps: [], startedAt: Date.now(), error: null,
  }));
}

function readLogLines() {
  try {
    return fs.readFileSync(LOG_PATH, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  } catch { return []; }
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

// 守卫路径直接写 res.statusCode（无 writeHead）；json() 路径走 writeHead——两者取其一为响应码
const codeOf = (res) => (res.writeHead.mock.calls.length ? res.writeHead.mock.calls[0][0] : res.statusCode);

describe('路由准入守卫（connection.requestRejection，fail-closed）', () => {
  beforeEach(() => {
    writeStatus('idle');
  });

  it('G1 requestRejection 返回 403：403 响应，且 start() 未被调用（副作用未发生）', async () => {
    writeStatus('running'); // busy：若守卫失效，start() 会被调用并返回 busy 拒绝（200 + pre-upgrade 日志）
    const rej = vi.fn(() => 403);
    makeCtx({ requestRejection: rej });
    const logBefore = readLogLines().length;
    const res = await call('POST', '/start', JSON.stringify({ target: '9.9.9' }));
    expect(codeOf(res)).toBe(403);
    expect(rej).toHaveBeenCalledTimes(1);
    expect(rej.mock.calls[0][0]).toMatchObject({ method: 'POST', url: '/api/dsh-updater/start' });
    // 守卫路径直接 res.end()，不写任何 body
    expect(res.end.mock.calls[0].length).toBe(0);
    // start() 未跑：无其 pre-upgrade 日志（busy 拒绝会落 tag=pre-upgrade 的 warn）
    expect(readLogLines().slice(logBefore).some(l => l.tag === 'pre-upgrade')).toBe(false);
    // status.json 未被改写
    expect(JSON.parse(fs.readFileSync(STATUS_PATH, 'utf8')).phase).toBe('running');
  });

  it('G2 requestRejection 返回 401：401 响应，且 restart() 未被调用（副作用未发生）', async () => {
    const rej = vi.fn(() => 401);
    makeCtx({ requestRejection: rej });
    const logBefore = readLogLines().length;
    const res = await call('POST', '/restart');
    expect(codeOf(res)).toBe(401);
    expect(rej).toHaveBeenCalledTimes(1);
    expect(res.end.mock.calls[0].length).toBe(0);
    // restart() 未跑：不可重启态会落 tag=restart 的 warn（restart rejected）
    expect(readLogLines().slice(logBefore).some(l => l.tag === 'restart')).toBe(false);
  });

  it('G3 requestRejection 返回 undefined：放行，GET /health 返回 200 且 body 含 ok:true', async () => {
    const rej = vi.fn(() => undefined);
    makeCtx({ requestRejection: rej });
    const res = await call('GET', '/health');
    expect(codeOf(res)).toBe(200);
    expect(JSON.parse(res.end.mock.calls[0][0])).toMatchObject({ ok: true });
    // 放行不是漏调：守卫确实被调用过并拿到了 undefined
    expect(rej).toHaveBeenCalledTimes(1);
  });

  it('G4 服务缺失（fail-closed）：ctx 无 connection → 403，且日志有 level=error、tag=route-guard 记录', async () => {
    makeCtx(undefined); // 故意不提供 connection 服务
    const logBefore = readLogLines().length;
    const res = await call('GET', '/health');
    expect(codeOf(res)).toBe(403);
    const errs = readLogLines().slice(logBefore).filter(l => l.level === 'error' && l.tag === 'route-guard');
    expect(errs.length).toBeGreaterThan(0);
    expect(errs[0].msg).toContain('connection service unavailable');
    expect(res.end.mock.calls[0].length).toBe(0);
  });

  it('G5 抛错（fail-closed）：requestRejection 抛异常 → 403，且日志有 error 记录', async () => {
    makeCtx({ requestRejection: vi.fn(() => { throw new Error('boom'); }) });
    const logBefore = readLogLines().length;
    const res = await call('GET', '/status');
    expect(codeOf(res)).toBe(403);
    const errs = readLogLines().slice(logBefore).filter(l => l.level === 'error' && l.tag === 'route-guard');
    expect(errs.length).toBeGreaterThan(0);
    expect(errs[0].msg).toContain('requestRejection threw');
    expect(res.end.mock.calls[0].length).toBe(0);
  });

  it('G6 守卫先于一切：/start body 非法时，无权限应返回 403 而不是先解析 body 报 500', async () => {
    makeCtx({ requestRejection: vi.fn(() => 403) });
    const res = await call('POST', '/start', '{not-json');
    expect(codeOf(res)).toBe(403);
  });
});
