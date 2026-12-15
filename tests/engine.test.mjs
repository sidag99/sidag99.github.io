import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resumeAnswer, requestModel,
  CODE_QUESTIONS, makeShopData, makeShopTools, runCodeQuestion, rawPayload,
  swCheck, swTime, SW_STEPS
} from '../js/engine.mjs';
import { SW_DAYS, SW_TASKS } from '../js/safewindow-data.mjs';

test('request model obeys lane capacity and completion-time arithmetic', () => {
  for (let count = 1; count <= 12; count++) {
    for (const latency of [20, 120, 300]) {
      const sequential = requestModel(count, latency), parallel = requestModel(count, latency, 'parallel'), batch = requestModel(count, latency, 'batch');
      assert.equal(sequential.total, count * (latency + 40));
      assert.equal(parallel.total, Math.ceil(count / 3) * (latency + 40));
      assert.equal(batch.total, latency + count * 40);
      for (let t = 0; t < parallel.total; t += 10) assert.ok(parallel.requests.filter(r => r.start <= t && r.start + r.duration > t).length <= 3);
    }
  }
});

test('code mode scripts answer from toy data in far fewer bytes than the raw tables', async () => {
  const data = makeShopData(2000), tools = makeShopTools(data);
  const first = await runCodeQuestion(CODE_QUESTIONS[0], tools);
  assert.equal(first.status, 'delayed');
  const second = await runCodeQuestion(CODE_QUESTIONS[1], tools);
  assert.equal(second.of, 2000);
  const third = await runCodeQuestion(CODE_QUESTIONS[2], tools);
  assert.equal(third.length, 3);
  for (const q of CODE_QUESTIONS) {
    const raw = rawPayload(q, data).reduce((s, p) => s + p.length, 0);
    const answer = JSON.stringify(await runCodeQuestion(q, tools)).length;
    // lookups save a little; questions that need every row save a lot
    assert.ok(q.lookup ? raw > answer && raw < answer * 50 : raw > answer * 1000);
  }
});

test('assistant stays grounded and treats unknown content as unsupported', () => {
  assert.match(resumeAnswer('AI experience'), /Azure/);
  assert.match(resumeAnswer('Tell me about agentic AI'), /Code Mode/);
  assert.match(resumeAnswer('Does he do hackathons?'), /Smart India.*Black Forest/s);
  assert.match(resumeAnswer('Education'), /Darmstadt/);
  assert.match(resumeAnswer('Is he looking for a Werkstudent role?'), /Werkstudent/);
  assert.match(resumeAnswer('Is he available as a working student?'), /Werkstudent/);
  assert.match(resumeAnswer('What is his salary?'), /don’t have a verified answer/);
  assert.match(resumeAnswer('<script>alert(1)</script>'), /don’t have a verified answer/);
});

test('assistant understands German questions and answers in German', () => {
  assert.match(resumeAnswer('Welche Berufserfahrung hat er?', 'de'), /Navarambh/);
  assert.match(resumeAnswer('Sucht er eine Werkstudentenstelle?', 'de'), /20 Stunden/);
  assert.match(resumeAnswer('Was hat er studiert?', 'de'), /Master in Informatik/);
  assert.match(resumeAnswer('Welche Fähigkeiten hat er?', 'de'), /Kern-Stack/);
  assert.match(resumeAnswer('KI & Agenten', 'de'), /Code Mode/);
  assert.match(resumeAnswer('Hallo', 'de'), /Lebenslauf-Assistent/);
  assert.match(resumeAnswer('Wie hoch ist sein Gehalt?', 'de'), /keine verlässliche Antwort/);
  assert.match(resumeAnswer('Education', 'de'), /Technischen Universität/);
});

test('SafeWindow check gives GO, DELAY and NO-GO on recorded forecasts', () => {
  const day = id => SW_DAYS.find(d => d.id === id), task = name => SW_TASKS.find(t => t.name === name);
  assert.equal(SW_DAYS.length, 6);
  for (const d of SW_DAYS) for (const t of SW_TASKS) for (const k of t.rules.map(r => r[0])) assert.equal(d[k].length, SW_STEPS);
  assert.equal(swTime(0), '08:00'); assert.equal(swTime(53), '16:50');

  const go = swCheck(day('s5a1'), task('Blade replacement'), 0);
  assert.equal(go.verdict, 'GO'); assert.deepEqual(go.window, { start: 0, end: 30 }); assert.deepEqual(go.failed, []);

  // Humid morning: inspection waits until 10:20, when humidity drops under 95 %.
  const delay = swCheck(day('s6a2'), task('Tower/nacelle inspection'), 0);
  assert.equal(delay.verdict, 'DELAY'); assert.deepEqual(delay.window, { start: 14, end: 26 });
  assert.deepEqual(delay.failed.map(f => f.variable), ['r_100m']);

  // Rain, blade ice and humidity all day: no window fits.
  const nogo = swCheck(day('s6a1'), task('Tower/nacelle inspection'), 0);
  assert.equal(nogo.verdict, 'NO-GO'); assert.equal(nogo.window, null);
  assert.deepEqual(nogo.failed.map(f => f.variable).sort(), ['ia_bld1', 'r_100m', 'tp_mmh']);
});

test('SafeWindow check fails safe on late starts and missing values', () => {
  const t = SW_TASKS.find(x => x.name === 'Tower/nacelle inspection');
  const d = SW_DAYS.find(x => x.id === 's5a1');
  const late = swCheck(d, t, SW_STEPS - 6); // 16:00 start, 2 h task runs past 17:00
  assert.notEqual(late.verdict, 'GO');
  assert.ok(late.failed.some(f => f.variable === '__outside_hours__'));
  const holey = { ...d, ws_100m: d.ws_100m.map((v, i) => (i === 3 ? null : v)) };
  const r = swCheck(holey, t, 0);
  assert.equal(r.ok[3], false);
  assert.notEqual(r.verdict, 'GO');
});
