'use strict';

const config = require('../jest.config');

// 將原本靠 TESTING.md 人肉記憶的 worktree 過濾旗標（cb282ec、2e3216e）改由 jest.config.js 強制執行。
function compileIgnoreRegexes(rootDir) {
  return (config.testPathIgnorePatterns || []).map(pattern => {
    const escapedRoot = rootDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(pattern.replaceAll('<rootDir>', escapedRoot));
  });
}

describe('jest.config.js 設定不變量', () => {
  it('排除本樹底下的 .claude/worktrees 測試檔，同時保留 node_modules 排除', () => {
    const regexes = compileIgnoreRegexes('/repo/fan-fan-ba');
    const ignored = p => regexes.some(re => re.test(p));

    expect(ignored('/repo/fan-fan-ba/.claude/worktrees/wt1/tests/background.test.js')).toBe(true);
    expect(ignored('/repo/fan-fan-ba/node_modules/pkg/index.test.js')).toBe(true);
    expect(ignored('/repo/fan-fan-ba/tests/background.test.js')).toBe(false);
  });

  it('在 .claude/worktrees/<name> 內執行測試時，不誤排除該 worktree 自己的 tests/（2e3216e）', () => {
    const worktreeRoot = '/repo/fan-fan-ba/.claude/worktrees/wt1';
    const regexes = compileIgnoreRegexes(worktreeRoot);
    const ignored = p => regexes.some(re => re.test(p));

    expect(ignored(`${worktreeRoot}/tests/background.test.js`)).toBe(false);
    expect(ignored(`${worktreeRoot}/.claude/worktrees/nested/tests/background.test.js`)).toBe(true);
  });
});
