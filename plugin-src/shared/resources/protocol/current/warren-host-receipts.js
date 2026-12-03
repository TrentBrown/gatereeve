// Narrow, pure post-reap replay of a deterministic file-existence receipt.
// No arbitrary project executable, shell, network, untracked path or secret
// can enter this host runner. Other uncovered receipts remain blockers.
export const HOST_RECEIPT_PATH='/usr/bin:/bin';
export function safeWarrenFileReceipt(check,candidate){
  const args=check?.args,repo=candidate.repositories?.find(row=>row.alias===check?.repository);
  if(check?.command!=='test'||!Array.isArray(args)||args.length!==2||args[0]!=='-f'||typeof args[1]!=='string'
    ||!args[1].split('/').every(part=>/^[A-Za-z0-9._-]+$/u.test(part)&&part!=='.'&&part!=='..'&&!part.startsWith('-'))
    ||typeof check.purpose!=='string'||!check.purpose.trim()||!repo?.files?.some(file=>file.path===args[1]&&['100644','100755'].includes(file.mode)))return null;
  return {repository:check.repository,purpose:check.purpose,command:'test',args:[...args],timeoutMs:10000};
}
