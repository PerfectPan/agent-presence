import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import * as z from 'zod/mini';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const rootFile = 'src/cli/harness.ts';
const forbidden =
  /\b(?:runPromise|runPromiseExit|runSync|runSyncExit|runFork|runCallback|ManagedRuntime)\b|\bRuntime\s*\./;

describe('harness runtime boundary', () => {
  it('keeps runner names at the CLI harness root', () => {
    // This check is lexical; comments and strings count, and aliases are out of scope.
    // Colocated tests are not part of the production runtime boundary.
    for (const file of globSync('src/**/*.ts', { cwd: repoRoot }).filter(
      (file) => file !== rootFile && !file.endsWith('.test.ts')
    )) {
      const source = readFileSync(join(repoRoot, file), 'utf8');
      expect({ file, match: source.match(forbidden)?.[0] }).toEqual({ file, match: undefined });
    }
    expect([...readFileSync(join(repoRoot, rootFile), 'utf8').matchAll(/\brunPromiseExit\b/g)]).toHaveLength(1);
  });

  it('resolves one Effect version satisfying the kit peer and shared by both kit packages', () => {
    const kitUrl = new URL(import.meta.resolve('@rivus/agent-kit/package.json'));
    const collabUrl = new URL(import.meta.resolve('@rivus/agent-kit-collab/package.json'));
    const kitSchema = z.object({ version: z.string(), peerDependencies: z.object({ effect: z.string() }) });
    const kit = kitSchema.parse(JSON.parse(readFileSync(kitUrl, 'utf8')));
    const collab = kitSchema.parse(JSON.parse(readFileSync(collabUrl, 'utf8')));
    const pkg = z
      .object({ dependencies: z.record(z.string(), z.string()) })
      .parse(JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')));
    const version = kit.version;
    const peerRange = kit.peerDependencies.effect;
    const effect = pkg.dependencies.effect;
    expect(peerRange).toMatch(/^\^\d+\.\d+\.\d+$/);
    expect(collab.peerDependencies.effect).toBe(peerRange);
    expect(effect).toMatch(/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
    expect(effect?.split('.')[0]).toBe(peerRange.slice(1).split('.')[0]);
    expect(pkg.dependencies['@rivus/agent-kit']).toBe(version);
    expect(pkg.dependencies['@rivus/agent-kit-collab']).toBe(version);
    const lockfile = readFileSync(join(repoRoot, 'pnpm-lock.yaml'), 'utf8');
    const packages = (lockfile.split('\n---\n').at(-1) ?? '').split('\nsnapshots:')[0] ?? '';
    expect([...packages.matchAll(/^  effect@([^:]+):$/gm)].map((match) => match[1])).toEqual([effect]);
    expect([...new Set([...lockfile.matchAll(/^  effect@([^:]+):/gm)].map((match) => match[1]))]).toEqual([effect]);
    expect(lockfile).toContain(`'@rivus/agent-kit@${version}(effect@${effect})'`);
    expect(lockfile).toContain(
      `'@rivus/agent-kit-collab@${version}(@rivus/agent-kit@${version}(effect@${effect}))(effect@${effect})'`
    );
  });
});
