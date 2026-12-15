// UI 文案走 locale + 长耗时阶段进度条回归（DSH 0.3.0-rc.2 ui-plugin 规范对齐）
// 契约：
//   U1 en 字典渲染终态摘要：英文 'Previous upgrade: …' + 'Start upgrade'，不残留硬编码中文。
//   U2 zh 字典渲染同场景：'上次升级记录：' + '点「开始升级」发起本次升级'。
//   U3 phase=running（可测量）：progressbar 有 aria-valuenow/max，宽度按步数比例。
//   U4 phase=restarting（不可测量）：progressbar 不定态（无 aria-valuenow，内层 indeterminate）。
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { UpdaterRoot } from '../src/UpdaterRoot.jsx';
import { DICT } from '../src/i18n.js';

const h = React.createElement;
const tOf = (lang) => (k) => DICT[lang][k] || k;
const INFO = { updateAvailable: true, current: '0.3.0-rc.1', latest: '0.3.0-rc.2' };

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ json: () => Promise.resolve({}) }));
});
afterEach(() => vi.unstubAllGlobals());

function makeApi({ info = INFO, status = { phase: 'idle', steps: [] } } = {}) {
  return vi.fn((path) => {
    if (path === '/check') return Promise.resolve(info);
    if (path === '/status') return Promise.resolve(status);
    return Promise.resolve({});
  });
}

async function openPanel({ lang, api }) {
  const rtl = render(h(UpdaterRoot, { api, t: tOf(lang) }));
  const chipLabel = lang === 'en' ? '⬆ Update' : '⬆ 更新';
  await waitFor(() => expect(screen.getByText(chipLabel)).toBeTruthy());
  fireEvent.click(screen.getByText(chipLabel));
  await screen.findByText(DICT[lang]['title']);
  return rtl;
}

describe('终态摘要走 locale（lastrun.summary）', () => {
  const failedStatus = {
    phase: 'failed', finishedAt: Date.now(), target: '0.3.0-rc.2', steps: [],
  };

  it('U1 en：摘要为英文，含 Previous upgrade: 与 Start upgrade，无中文残留', async () => {
    const { container } = await openPanel({ lang: 'en', api: makeApi({ status: failedStatus }) });
    await waitFor(() => expect(container.querySelector('.dupd-empty')).toBeTruthy());
    const text = container.querySelector('.dupd-empty').textContent;
    expect(text).toContain('Previous upgrade:');
    expect(text).toContain('Start upgrade');
    expect(text).toContain('0.3.0-rc.2');
    expect(container.textContent).not.toContain('上次升级记录');
  });

  it('U2 zh：摘要含 上次升级记录： 与 点「开始升级」发起本次升级', async () => {
    const { container } = await openPanel({ lang: 'zh', api: makeApi({ status: failedStatus }) });
    await waitFor(() => expect(container.querySelector('.dupd-empty')).toBeTruthy());
    const text = container.querySelector('.dupd-empty').textContent;
    expect(text).toContain('上次升级记录：');
    expect(text).toContain('点「开始升级」发起本次升级');
  });
});

describe('长耗时阶段进度条', () => {
  it('U3 phase=running：progressbar 可测量，aria-valuenow=1 / max=2，内层宽 50%', async () => {
    const status = {
      phase: 'running', steps: [
        { id: 'backup', title: '备份配置', state: 'done', result: '', ts: 1 },
        { id: 'install', title: 'npm i -g @deepseek-ai/dsh', state: 'running', result: '', ts: 2 },
      ],
    };
    const { container } = await openPanel({ lang: 'zh', api: makeApi({ status }) });
    const bar = await waitFor(() => {
      const el = container.querySelector('[role="progressbar"]');
      expect(el).toBeTruthy();
      return el;
    });
    expect(bar.getAttribute('aria-valuenow')).toBe('1');
    expect(bar.getAttribute('aria-valuemax')).toBe('2');
    const inner = container.querySelector('.dupd-progress-bar');
    expect(inner.style.width).toBe('50%');
    expect(inner.className.split(/\s+/)).not.toContain('dupd-progress-indeterminate');
  });

  it('U4 phase=restarting：progressbar 不定态，无 aria-valuenow，内层 indeterminate', async () => {
    const { container } = await openPanel({
      lang: 'zh', api: makeApi({ status: { phase: 'restarting', steps: [] } }),
    });
    const bar = await waitFor(() => {
      const el = container.querySelector('[role="progressbar"]');
      expect(el).toBeTruthy();
      return el;
    });
    expect(bar.getAttribute('aria-valuenow')).toBeNull();
    expect(bar.getAttribute('aria-valuemax')).toBeNull();
    const inner = container.querySelector('.dupd-progress-bar');
    expect(inner.className.split(/\s+/)).toContain('dupd-progress-indeterminate');
  });
});
