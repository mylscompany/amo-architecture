import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkTarget, readSkillName } from '../scripts/install-skill.mjs';

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('readSkillName takes the name from SKILL.md', () => {
  assert.equal(readSkillName(skillRoot), 'amo-architecture');
});

test('checkTarget refuses targets that would wipe the wrong folder', () => {
  const home = path.resolve('/home/user');
  const name = 'amo-architecture';
  assert.match(checkTarget(path.join(home, '.claude', 'skills'), skillRoot, name), /last segment/);
  assert.match(checkTarget(path.join(skillRoot, name), skillRoot, name), /overlaps/);
  assert.equal(checkTarget(path.join(home, '.claude', 'skills', name), skillRoot, name), null);
});
