// keepFor, without a database: a fake clock and a counted loader.
//   deno test tests/keep.test.ts

import { assertEquals } from 'jsr:@std/assert@1';
import { keepFor } from '../supabase/functions/speak/keep.ts';

function loader<T>(answers: T[]) {
  const calls = { n: 0 };
  return { calls, load: () => Promise.resolve(answers[Math.min(calls.n++, answers.length - 1)]) };
}

// Fault: the key and settings were fetched afresh on every tap, about 1.2 s of the wait before
// each word. Within the minute a second tap must not look them up again; after it, it must.
Deno.test('an answer is kept for its minute and then looked up again', async () => {
  let t = 0;
  const { calls, load } = loader(['a', 'b']);
  const get = keepFor(60_000, load, () => true, () => t);
  assertEquals(await get(), 'a');
  t = 59_000;
  assertEquals(await get(), 'a');
  assertEquals(calls.n, 1, 'looked up again within the minute');
  t = 60_000;
  assertEquals(await get(), 'b');
  assertEquals(calls.n, 2, 'kept past its minute: a key changed in the console would never arrive');
});

// Fault: a refusal kept for a minute. The administrator adds the missing key and readers go
// on being refused, with nothing to say why.
Deno.test('a refusal or a failure is not kept', async () => {
  const { calls, load } = loader([{ error: 'no key' }, { key: 'k' }]);
  const get = keepFor(60_000, load, (v: any) => !('error' in v), () => 0);
  assertEquals(await get(), { error: 'no key' });
  await Promise.resolve();
  assertEquals(await get(), { key: 'k' });
  assertEquals(calls.n, 2);

  let n = 0;
  const flaky = keepFor(60_000, () => (n++ ? Promise.resolve('ok') : Promise.reject(new Error('down'))), () => true, () => 0);
  await flaky().catch(() => {});
  await Promise.resolve();
  assertEquals(await flaky(), 'ok', 'a failed lookup was kept');
});

// Fault: forget() not forgetting, so the console's voice test would check a minute-old key.
Deno.test('forget makes the next one look up afresh, and taps together share one lookup', async () => {
  const { calls, load } = loader(['a', 'b']);
  const get = keepFor(60_000, load, () => true, () => 0);
  await Promise.all([get(), get(), get()]);
  assertEquals(calls.n, 1, 'three taps at once made three lookups');
  get.forget();
  assertEquals(await get(), 'b');
});
