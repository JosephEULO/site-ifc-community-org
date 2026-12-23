/** The route checks themselves, apart from what runs them, so they can run against any copy of the real Worker. */
export function routeTests({ test, assert, world, signIn }) {
  const B = '/m/support-guide';
  let admin; let member; let moderator;

  test('closed for everyone until the switch row exists, then for all but the Super Admin, on or off', async () => {
    const { w } = world();
    [admin, member, moderator] = [await signIn(w, 'super_admin'), await signIn(w, 'member', 'studio'), await signIn(w, 'moderator')];
    assert.equal((await w.call(`${B}/answers`, { token: admin })).status, 404);
    await w.db.prepare("insert into community_modules (id, enabled) values ('support_guide', 0)").run();
    const as = async (token) => (await w.call(`${B}/ask`, { method: 'POST', token, body: { question: 'Is it free to join?' } })).status;
    assert.equal(await as(admin), 200); assert.equal(await as(member), 404); assert.equal(await as(undefined), 404); assert.equal(await as(moderator), 403);
    await w.db.prepare("update community_modules set enabled = 1 where id = 'support_guide'").run();
    assert.equal(await as(admin), 200); assert.equal(await as(member), 403); assert.equal(await as(undefined), 401); assert.equal(await as(moderator), 403);
    for (const path of ['/answers', '/log']) assert.equal((await w.call(B + path, { token: member })).status, 403, path);
    assert.equal((await w.call(`${B}/answers/1`, { method: 'POST', token: moderator, body: { status: 'approved' } })).status, 403);
    assert.equal((await w.call(`${B}/log/1`, { method: 'POST', token: member, body: { handled: true } })).status, 403);
  });

  test('answers from the saved answer when the AI doesn’t reply, and logs the question and the whole answer', async () => {
    const { w, sayWithAi } = world(); sayWithAi(null);
    const { body } = await w.call(`${B}/ask`, { method: 'POST', token: admin, body: { question: 'How do I delete my account?' } });
    assert.equal(body.wordsBy, 'answer'); assert.equal(body.draft, true); assert.match(body.text, /Did that do it\?$/);
    const { body: log } = await w.call(`${B}/log`, { token: admin });
    const e = log.entries.find((x) => x.id === body.id);
    assert.equal(e.question, 'How do I delete my account?'); assert.equal(e.answer, body.text); assert.equal(e.guide, 'support'); assert.equal(e.usedAnswerIds.length, 1);
  });

  test('the AI words an answer; it is Cloudflare’s, and it is sent the question and the answers only', async () => {
    const { w, sent, sayWithAi } = world(); sayWithAi('Yes. Joining the collective is free.'); sent.length = 0;
    const { body } = await w.call(`${B}/ask`, { method: 'POST', token: admin, body: { question: 'Is it free to join?' } });
    assert.equal(body.wordsBy, 'ai'); assert.equal(body.text, 'Yes. Joining the collective is free.');
    assert.equal(sent.length, 1); assert.equal(new URL(sent[0].url).host, 'api.cloudflare.com'); assert.doesNotMatch(sent[0].body, /example\.test/);
    sent.length = 0;
    const urgent = await w.call(`${B}/ask`, { method: 'POST', token: admin, body: { question: 'I don’t want to live any more' } });
    assert.equal(urgent.body.reason, 'distress'); assert.equal(sent.length, 0);
    sayWithAi(null);
  });

  test('the log puts what waits for a person first, urgent ones at the very top, until it is marked done', async () => {
    const { w } = world();
    const ask = async (question) => (await w.call(`${B}/ask`, { method: 'POST', token: admin, body: { question } })).body;
    const none = await ask('What camera should I buy?'); assert.equal(none.action, 'unanswered');
    const fine = await ask('Who started the collective?'); assert.equal(fine.action, 'answered');
    let { body: log } = await w.call(`${B}/log`, { token: admin });
    assert.equal(log.entries[0].reason, 'distress'); assert.equal(log.entries[1].id, none.id); assert.equal(log.waiting, 2);
    await w.call(`${B}/log/${log.entries[0].id}`, { method: 'POST', token: admin, body: { handled: true } });
    await w.call(`${B}/log/${fine.id}`, { method: 'POST', token: admin, body: { helped: false } });
    ({ body: log } = await w.call(`${B}/log?waiting=1`, { token: admin }));
    assert.deepEqual(log.entries.map((e) => e.id), [fine.id, none.id]);
    assert.equal((await w.call(`${B}/log/${fine.id}`, { method: 'POST', token: admin, body: {} })).status, 400);
    assert.equal((await w.call(`${B}/log/999999`, { method: 'POST', token: admin, body: { helped: true } })).status, 404);
  });

  test('answers start as drafts; the Super Admin approves, changes, adds and retires them, each in the audit log', async () => {
    const { w } = world();
    const { body: { answers } } = await w.call(`${B}/answers`, { token: admin });
    assert.ok(answers.length >= 25 && answers.every((a) => a.status === 'draft'));
    const a = answers.find((x) => x.slug === 'who-started-it');
    assert.equal((await w.call(`${B}/answers/${a.id}`, { method: 'POST', token: admin, body: { status: 'approved' } })).body.status, 'approved');
    assert.equal((await w.call(`${B}/ask`, { method: 'POST', token: admin, body: { question: 'Who started the collective?' } })).body.draft, false);
    await w.call(`${B}/answers/${a.id}`, { method: 'POST', token: admin, body: { status: 'retired' } });
    assert.equal((await w.call(`${B}/ask`, { method: 'POST', token: admin, body: { question: 'Who started the collective?' } })).body.source?.label === a.sourceLabel, false);
    const bad = await w.call(`${B}/answers`, { method: 'POST', token: admin, body: { question: 'Hi', answer: '', sourceUrl: 'http://x' } });
    assert.equal(bad.status, 400); assert.equal(bad.body.errors.length, 4);
    const own = await w.call(`${B}/answers`, { method: 'POST', token: admin, body: { question: 'Which camera should I buy?', answer: 'Shoot with what you got.', sourceLabel: 'Home page', sourceUrl: 'https://www.theindiefilmcollective.org/#lab' } });
    assert.equal(own.status, 200); assert.equal(own.body.status, 'draft');
    assert.equal((await w.call(`${B}/ask`, { method: 'POST', token: admin, body: { question: 'What camera should I buy?' } })).body.text, 'Shoot with what you got.');
    const { n } = await w.db.prepare("select count(*) as n from audit_log where target_kind = 'support_guide'").first();
    assert.equal(n, 3);
  });

  test('an empty or very long question is refused', async () => {
    const { w } = world();
    for (const question of ['', '   ', 'x'.repeat(601), 7]) assert.equal((await w.call(`${B}/ask`, { method: 'POST', token: admin, body: { question } })).status, 400);
  });
}
