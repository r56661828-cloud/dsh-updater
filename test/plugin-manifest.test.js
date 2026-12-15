// 插件清单规范回归（DSH 0.3.0-rc.2 对齐）：package.json 版本/引擎/导出/打包文件 + locale 详情页文案
// 手段：node:fs + import.meta.url 读盘（不 require），对 package.json 与两个 locale json 做静态断言。
// 契约：
//   M1 版本推进 1.5.0，engines.dsh 锁 >=0.3.0-rc.2（与运行时 DSH 一致）。
//   M2 exports 暴露四类入口（host / client / locale / icon）。
//   M3 files 打包清单完整（含 cordis.patch.yml 与 assets/upgrade.mjs）。
//   M4 dsh.bundle.patch 与 dsh.client.platform 指向正确。
//   M5 两个 locale 的 meta.title 非空、meta.description 非空；en meta.title 用句子式大小写
//      'DSH updater'，且 en meta.description 说清能力（latest 频道）与入口（sidebar/侧栏 + Update/更新）。
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const locale = {
  en: JSON.parse(readFileSync(join(ROOT, 'locale', 'en.json'), 'utf8')),
  zh: JSON.parse(readFileSync(join(ROOT, 'locale', 'zh.json'), 'utf8')),
};

describe('package.json 清单规范', () => {
  it('M1 version 1.5.0 且 engines.dsh >=0.3.0-rc.2', () => {
    expect(pkg.version).toBe('1.5.0');
    expect(pkg.engines.dsh).toBe('>=0.3.0-rc.2');
  });

  it('M2 exports 含 . / ./client / ./locale/*.json / ./icon 四类入口', () => {
    for (const key of ['.', './client', './locale/*.json', './icon']) {
      expect(Object.keys(pkg.exports), `exports[${key}]`).toContain(key);
    }
  });

  it('M3 files 打包清单完整', () => {
    for (const f of ['index.js', 'client.js', 'cordis.patch.yml', 'assets/upgrade.mjs', 'locale/*.json', 'icon.svg']) {
      expect(pkg.files, `files 含 ${f}`).toContain(f);
    }
  });

  it('M4 dsh.bundle.patch 与 dsh.client.platform', () => {
    expect(pkg.dsh.bundle.patch).toBe('./cordis.patch.yml');
    expect(pkg.dsh.client.platform).toBe('web');
  });
});

describe('locale 详情页文案规范', () => {
  it('M5a 两个 locale 的 meta.title 与 meta.description 均非空', () => {
    for (const lang of ['en', 'zh']) {
      expect(String(locale[lang].meta.title).trim(), `${lang} meta.title 非空`).not.toBe('');
      expect(String(locale[lang].meta.description).trim(), `${lang} meta.description 非空`).not.toBe('');
    }
  });

  it('M5b en meta.title 为句子式大小写 DSH updater；zh meta.title 保持 dsh 版本更新', () => {
    expect(locale.en.meta.title).toBe('DSH updater');
    expect(locale.zh.meta.title).toBe('dsh 版本更新');
  });

  it('M5c en meta.description 说清能力与入口：latest 频道 + sidebar + Update 入口', () => {
    const d = locale.en.meta.description;
    expect(d).toContain('latest');
    expect(d).toMatch(/sidebar|侧栏/);
    expect(d).toMatch(/Update|更新/);
  });
});
