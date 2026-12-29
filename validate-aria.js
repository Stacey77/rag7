#!/usr/bin/env node
'use strict';

const fs   = require('fs');
const path = require('path');

const DEFAULT_PATH = '/tmp/claude-0/-home-user-rag7/c607466c-7b3c-5688-a1a8-7d090aca2257/scratchpad/aria.html';
const filePath = process.argv[2] || DEFAULT_PATH;

let html;
try {
  html = fs.readFileSync(filePath, 'utf8');
} catch (e) {
  console.error(`Cannot read ${filePath}: ${e.message}`);
  process.exit(1);
}

const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) {
  console.error(`No <script> block found in ${filePath}`);
  process.exit(1);
}

const script = scriptMatch[1];
const lines  = script.split('\n');
let errors   = 0;

/* 1. Curly / smart quote check */
const CURLY = /[\u2018\u2019\u201c\u201d]/g;
lines.forEach((line, i) => {
  let m;
  CURLY.lastIndex = 0;
  while ((m = CURLY.exec(line)) !== null) {
    const code = line.charCodeAt(m.index).toString(16).toUpperCase();
    console.error(`${filePath}:${i + 1}:${m.index + 1}  curly quote U+${code}: ${line.trim()}`);
    errors++;
  }
});

/* 2. Syntax check */
try {
  new Function(script); // eslint-disable-line no-new-func
} catch (e) {
  console.error(`${filePath}: JS syntax error — ${e.message}`);
  errors++;
}

if (errors === 0) {
  console.log(`\u2713 ARIA script OK  (${filePath})`);
  process.exit(0);
} else {
  console.error(`\u2717 ${errors} issue(s) found`);
  process.exit(1);
}
