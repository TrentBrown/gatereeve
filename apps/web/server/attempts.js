async function pendingHealth(core, pin, row, results) {
  const candidate = await core.store.json(pin).catch(() => null);
  for (const { alias } of candidate?.repositories || []) {
    results.set(row.trace + '-health-' + alias, {
      ...row,
      gate: 'code-health',
      parent: row.trace,
      repo: alias,
    });
  }
}

export async function pendingChecks(core, state, events, results, starts) {
  for (const event of events) {
    if (event.type !== 'JOB_STARTED') continue;
    const attempt = event.payload.jobId;
    const job = state.jobs[attempt];
    if (!job || job.finished || job.abandoned) continue;
    const gates = job.gates.filter((g) => g !== 'review');
    if (!gates.length) continue;
    const input = await core.store.json(job.input).catch(() => null);
    const pin = input?.candidate || job.candidate || starts.get(attempt);
    if (!pin?.hash) continue;
    for (const gate of gates) {
      const row = {
        candidate: pin.hash,
        gate,
        outcome: 'Pending',
        summary: 'Awaiting a recorded result',
        order: event.sequence,
        trace: event.hash,
        attempt,
        at: event.recordedAt,
      };
      results.set(row.trace + '-' + gate, row);
      if (gate === 'verification' && state.optionalGates.includes('code-health'))
        await pendingHealth(core, pin, row, results);
    }
  }
}
