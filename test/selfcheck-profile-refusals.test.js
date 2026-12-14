// 自检 S9（selfcheck-profile-refusals）的纯函数回归：profileRefusals(lines) 从 journal
// 原始行中挑出宿主对不兼容插件的两种拒绝——bundle 被整包跳过 / 单行被禁用。
// 夹具取自 0.3.0-rc.1 宿主真实日志行；S6 的通用错误正则（error|failed|not found…）
// 覆盖不到 "disabling … is incompatible"，所以单独成项。
import { describe, expect, it } from 'vitest';
import { profileRefusals } from '../index.js';

const REFUSAL_BUNDLE = 'dsh: skipping profile bundle "dsh-mcp-connector": Error: Plugin dsh-mcp-connector@0.2.125 is incompatible with host 0.3.0-rc.1';
const REFUSAL_ROW = 'dsh: disabling profile plugin row "agentmemory-hooks": Plugin @deepseek-ai/dsh-hooks-claude-code@0.2.2-rc.5 is incompatible with host 0.3.0-rc.1';

describe('profileRefusals：journal 里的插件兼容性拒绝行', () => {
  it('bundle 被整包跳过 → 命中 1 条，原文返回', () => {
    const out = profileRefusals([REFUSAL_BUNDLE]);
    expect(out).toEqual([REFUSAL_BUNDLE]);
  });

  it('插件行被禁用 → 命中', () => {
    expect(profileRefusals([REFUSAL_ROW])).toEqual([REFUSAL_ROW]);
  });

  it('混合日志：只挑出拒绝行，patch 缺失/普通 info/空行不命中', () => {
    const lines = [
      'dsh: [~/.dsh/profiles/web/cordis.patch.yml] patch: entry "talk-map" not found',
      'systemd[1]: Started dsh-web.service.',
      REFUSAL_BUNDLE,
      '',
      'dsh: plugin dsh-updater apply ok',
      REFUSAL_ROW,
    ];
    expect(profileRefusals(lines)).toEqual([REFUSAL_BUNDLE, REFUSAL_ROW]);
  });

  it('非数组入参（null/字符串/undefined）→ 返回 []', () => {
    expect(profileRefusals(null)).toEqual([]);
    expect(profileRefusals(undefined)).toEqual([]);
    expect(profileRefusals('skipping profile bundle "x"')).toEqual([]);
  });
});
