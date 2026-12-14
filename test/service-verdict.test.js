import { describe, it, expect } from 'vitest';
import { serviceVerdict } from '../index.js';

describe('serviceVerdict（S5 自检：is-active 输出 → 终态判定）', () => {
  it('成功终态：active', () => {
    expect(serviceVerdict('active')).toBe('active');
  });

  it('失败终态：failed / not-found → dead', () => {
    expect(serviceVerdict('failed')).toBe('dead');
    expect(serviceVerdict('not-found')).toBe('dead');
  });

  it('中间态与未知值 → pending（值得再等）', () => {
    expect(serviceVerdict('activating')).toBe('pending');
    expect(serviceVerdict('deactivating')).toBe('pending');
    expect(serviceVerdict('reloading')).toBe('pending');
    expect(serviceVerdict('inactive')).toBe('pending');
    expect(serviceVerdict('unknown')).toBe('pending');
  });

  it('空输入 → pending', () => {
    expect(serviceVerdict('')).toBe('pending');
    expect(serviceVerdict(null)).toBe('pending');
    expect(serviceVerdict(undefined)).toBe('pending');
  });

  it('前后空白与换行按 trim 后判定', () => {
    expect(serviceVerdict(' active\n')).toBe('active');
    expect(serviceVerdict(' deactivating \n')).toBe('pending');
    expect(serviceVerdict('failed\n')).toBe('dead');
  });

  it('非字符串入参不抛错，String 化后不匹配终态 → pending', () => {
    expect(serviceVerdict(123)).toBe('pending');
    expect(serviceVerdict({})).toBe('pending');
    expect(() => serviceVerdict(123)).not.toThrow();
    expect(() => serviceVerdict({})).not.toThrow();
  });
});
