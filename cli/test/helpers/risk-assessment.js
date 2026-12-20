import { riskPolicy } from '../../../plugin-src/shared/resources/protocol/current/risk-inventory.js';

export const facts = { repository:'app', head:'abc', base:'base', sources:['app.js'], receipts:['pass'], visuals:[], policy:riskPolicy({},[]) };
export const profile = { likelihood:'low', severity:'minor', reach:'isolated', recovery:'easy', detection:'immediate',
  reasons:{reach:'many users', recovery:'repair data', detection:'no alert'} };
export const scenario = (change={}, residual=change) => ({ id:'one', trigger:'save', cause:'empty input resets state',
  consumer:'reader', harm:'layout resets', assumptions:[], evidence:['app.js'],
  immediate:{ inherent:{ ...profile,...change },residual:{ ...profile,...residual } } });
export const report = (change={},f=facts) => ({ version:1,repository:f.repository,head:f.head,policy:f.policy.digest,
  inherent:'low',residual:'low',confidence:'high',verification:'adequate',visible:false,reason:'local only',purpose:'sort',focus:'order',
  protectedEffects:[],clearances:{},decisions:[],expertise:[],dependencies:[],sequencing:[],visuals:[],assumptions:[],scenarios:[],none:'no executable code',...change });
