#!/usr/bin/env node
// Checks every recipe's default prompt against the prompt linter, so a recipe
// cannot ship with a default that its own rules would flag.
//
//   node --experimental-strip-types scripts/check-prompts.mjs
//
// Needs Node 22.6 or newer.

import { RECIPES } from '../ui/src/promptdata.ts';
import { checkPrompt } from '../ui/src/promptcheck.ts';
import { assemble } from '../ui/src/promptassemble.ts';

let failed = 0;
for (const r of RECIPES) {
  const values = Object.fromEntries(r.slots.map((s) => [s.id, s.value]));
  const text = assemble(r, values);
  const flagged = checkPrompt(r, text).filter((c) => c.level !== 'ok');
  if (flagged.length) {
    failed++;
    console.log('FAIL  ' + r.id);
    for (const c of flagged) console.log('        ' + c.level + ': ' + c.text);
  } else {
    console.log('ok    ' + r.id + '  (' + text.length + ' chars)');
  }
}

if (failed) {
  console.error(failed + ' of ' + RECIPES.length + ' recipes have a default prompt that fails their own checks.');
  process.exit(1);
}
console.log('All ' + RECIPES.length + ' default prompts pass their own checks.');
