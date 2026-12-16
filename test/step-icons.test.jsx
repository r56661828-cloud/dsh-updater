// 步骤状态图标回归：统一内联 SVG（正圆/几何图形），替代 Unicode 字形与 ::before 边框环
// 用户反馈：.dupd-step-icon 的字形（✓ ✗ ⚠ ☰ ◌ ○）与 CSS 边框环在不同字体回退下渲染成
// 竖椭圆/带缺口，不够圆。契约：
//   S1 phase=running 且六种状态齐备：每个 .dupd-step-icon 内含一个 svg（viewBox 0 0 16 16），
//      图标 textContent 为空（不再有 Unicode 字形）。
//   S2 running 图标带 dupd-icon-spin class 且含 track+弧两个图形元素；
//      pending 图标含 circle 轮廓（正圆），不是文字。
//   S3 styles.js：不再有 .dupd-running .dupd-step-icon::before 与 font-size: 0；
//      包含 dupd-icon-spin 与 @keyframes dupd-spin。
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { UpdaterRoot } from '../src/UpdaterRoot.jsx';
import { CSS } from '../src/styles.js';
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

const STEPS = [
  { id: 'backup', title: '备份配置', state: 'done', result: '', ts: 1 },
  { id: 'install', title: '安装新版', state: 'failed', result: 'boom', ts: 2 },
  { id: 'lint', title: '日志快照', state: 'warn', result: '', ts: 3 },
  { id: 'gui', title: '需手动处理', state: 'manual', result: '', ts: 4 },
  { id: 'now', title: '正在进行', state: 'running', result: '', ts: 5 },
  { id: 'later', title: '尚未开始', state: 'pending', result: '', ts: 6 },
];
const RUNNING_STATUS = { phase: 'running', steps: STEPS };

const GLYPHS = ['✓', '✗', '⚠', '☰', '◌', '○'];

describe('步骤图标统一为内联 SVG（S1）', () => {
  it('S1：六种状态图标均为 svg，viewBox 0 0 16 16，textContent 为空', async () => {
    const { container } = await openPanel({ lang: 'zh', api: makeApi({ status: RUNNING_STATUS }) });
    const icons = await waitFor(() => {
      const els = container.querySelectorAll('.dupd-step-icon');
      expect(els.length).toBe(6);
      return Array.from(els);
    });
    const svgs = [];
    for (const icon of icons) {
      const svg = icon.querySelector('svg');
      expect(svg, '每个步骤图标必须是内联 svg').toBeTruthy();
      expect(svg.getAttribute('viewBox')).toBe('0 0 16 16');
      expect(icon.textContent).toBe('');
      svgs.push(svg);
    }
    expect(container.textContent).not.toContain('○');
  });
});

describe('running 与 pending 的图形契约（S2）', () => {
  it('S2：running svg 带 dupd-icon-spin 且含 track+弧；pending svg 含 circle', async () => {
    const { container } = await openPanel({ lang: 'zh', api: makeApi({ status: RUNNING_STATUS }) });
    const row = await waitFor(() => {
      const el = container.querySelector('li.dupd-running');
      expect(el).toBeTruthy();
      return el;
    });
    const runningSvg = row.querySelector('.dupd-step-icon svg');
    expect(runningSvg.getAttribute('class').split(/\s+/)).toContain('dupd-icon-spin');
    const shapes = runningSvg.querySelectorAll('circle, path');
    expect(shapes.length).toBeGreaterThanOrEqual(2); // track + 可见弧段
    expect(runningSvg.textContent).toBe('');

    const pendingRow = container.querySelector('li.dupd-pending');
    expect(pendingRow).toBeTruthy();
    const pendingSvg = pendingRow.querySelector('.dupd-step-icon svg');
    expect(pendingSvg).toBeTruthy();
    expect(pendingSvg.querySelector('circle')).toBeTruthy();
    expect(pendingSvg.textContent).toBe('');
  });
});

describe('styles.css spinner 迁移（S3）', () => {
  it('S3：无 ::before 环与 font-size: 0，含 dupd-icon-spin 与 @keyframes dupd-spin', () => {
    expect(CSS).not.toContain('::before');
    expect(CSS).not.toContain('font-size: 0');
    expect(CSS).toContain('dupd-icon-spin');
    expect(CSS).toContain('@keyframes dupd-spin');
  });
});
