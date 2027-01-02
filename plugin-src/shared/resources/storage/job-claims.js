// A claim remains a permanent replay guard, including after abandonment.
// Only current/8 defines this settlement rule. Keep the original conservative
// test when migration or cleanup encounters another database layout.
function openClaims(databaseName) {
  const pending = 'FROM jobs j WHERE j.claimed=1 AND j.body IS NULL';
  if (databaseName !== 'workflow.sqlite.current-8') return pending;
  // Job IDs bind the run and operation. Missing or ambiguous starts cannot
  // prove settlement. Compare journal sequence only within the same run.
  return `${pending} AND NOT EXISTS (
    SELECT 1 FROM (
      SELECT MIN(run_id) AS run_id, MIN(sequence) AS sequence FROM events
      WHERE json_extract(body,'$.type')='JOB_STARTED' AND json_extract(body,'$.payload.jobId')=j.id
      HAVING COUNT(*)=1
    ) s JOIN events a ON a.run_id=s.run_id AND a.sequence>s.sequence
    WHERE json_extract(a.body,'$.type')='JOB_ABANDONED' AND json_extract(a.body,'$.payload.jobId')=j.id
  )`;
}

export function openClaimCount(db, databaseName) {
  return db.prepare(`SELECT COUNT(*) AS n ${openClaims(databaseName)}`).get().n;
}

export function openClaimIds(db, databaseName) {
  return db.prepare(`SELECT j.id ${openClaims(databaseName)}`).all().map(row => row.id);
}
