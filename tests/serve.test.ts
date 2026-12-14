/** The smoke server: the page's report reaches it, the query survives the redirect, a request it does not route is printed. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { test } from 'node:test';

test('smoke server: report printed, query kept on the redirect, unrouted requests printed without their body', async () => {
  const child = spawn(process.execPath, [join(import.meta.dirname, '../scripts/serve.mjs')], { env: { ...process.env, PORT: '0', TOKEN: 'tok', SERVE_EXIT_AFTER: '60' } });
  let out = '';
  child.stdout.setEncoding('utf8').on('data', (d: string) => { out += d; });
  const exited = once(child, 'exit').then(() => { throw new Error(`server stopped: ${out}`); });
  const until = async (re: RegExp) => { while (!re.test(out)) await Promise.race([once(child.stdout, 'data'), exited]); };
  try {
    await until(/index\.html\?auto&send /);
    const base = /^(http:\/\/\S+?\/tok)\/smoke\/index\.html\n/.exec(out)?.[1];
    assert.ok(base, out);

    // what the page posts: `new URL('../report', location.href)` from the page
    const report = new URL('../report', `${base}/smoke/index.html?auto&send`);
    assert.equal(report.href, `${base}/report`);
    const r = await fetch(report, { method: 'POST', body: 'SMOKE_OK {"n":1}' });
    assert.equal(r.status, 200);
    await until(/^report SMOKE_OK \{"n":1\}$/m);

    for (const from of ['/', '/smoke', '/smoke/']) {
      const g: Response = await fetch(`${base}${from}?auto&send`, { redirect: 'manual' });
      assert.equal(g.status, 302);
      assert.equal(g.headers.get('location'), '/tok/smoke/index.html?auto&send');
    }

    await fetch(`${base}/smoke/report`, { method: 'POST', body: 'secret' });
    await until(/^unrouted POST \/tok\/smoke\/report 405$/m);
    await fetch(`${base.replace('/tok', '/other')}/report`, { method: 'POST', body: 'secret' });
    await until(/^unrouted POST \/other\/report 404$/m);
    assert.doesNotMatch(out, /secret/);
  } finally {
    exited.catch(() => {});
    child.kill();
  }
});
