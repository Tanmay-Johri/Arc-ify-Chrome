// node tests/run.mjs            -> your installed Chrome, headless, throwaway profile
// BROWSER=/path/to/chrome node tests/run.mjs
const suites = ['spaces', 'pins', 'hard', 'undo', 'undo2', 'restart', 'arc', 'tidy', 'edge'].filter(s => !process.argv[2] || process.argv[2] === s);
let failed = 0;
await Promise.all(suites.map(async name => {
  const lines = []; let ok = 0;
  const check = async (what, fn) => {
    try { await fn(); ok++; } catch (e) { failed++; lines.push(`  FAIL ${what}\n       ${String(e.message).split('\n').slice(0, 12).join('\n       ')}`); }
  };
  try { await (await import(`./${name}.e2e.mjs`)).default(check); } catch (e) { failed++; lines.push(`  STOPPED ${e.stack}`); }
  console.log(`${name}: ${ok} passed${lines.length ? `\n${lines.join('\n')}` : ''}`);
}));
process.exit(failed ? 1 : 0);
