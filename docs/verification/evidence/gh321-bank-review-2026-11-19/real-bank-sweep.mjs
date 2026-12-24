// Sweeps the REAL word bank through the engines' own checkers (exact cut, phone == host); the unit tests use fixture banks.
// node --experimental-strip-types --no-warnings <this file> <repo root> word|script|script-red <shard> <of>
// script-red reverses one Thai pool on the phone side only, so its phone and step counts must be above 0.
const [,, root, kind, shard, of] = process.argv; const S = Number(shard), N = Number(of);
const { BANK_TH } = await import(root + '/src/prize-words/bank-th.ts'); const { BANK_EN } = await import(root + '/src/prize-words/bank-en.ts');
const banks = { th: BANK_TH, en: BANK_EN };
const f = await import(root + '/src/prize-round/fixtures.mjs'), s = await import(root + '/src/prize-round/scripted-fixtures.mjs');
const all = f.halfCutConfigs(); const configs = all.filter((_, i) => i % N === S); const t0 = performance.now(); let r, setups;
if (kind === 'word') { setups = f.feasibleSetups(banks); r = f.sweep({ banks, configs, keys: 1, seedBase: 31 + S, setupsFor: (ci) => setups.filter((_, i) => (i + ci) % 4 === 0) }); }
else { setups = s.feasibleScriptSetups(banks);
  const phoneBanks = structuredClone(banks); if (kind === 'script-red') phoneBanks.th.general = [...phoneBanks.th.general].reverse();
  r = s.scriptSweep({ banks, phoneBanks, configs: kind === 'script-red' ? configs.slice(0, 6) : configs, keys: 1, seedBase: 41 + S, setupsFor: (ci) => (kind === 'script-red' ? setups.filter((x) => x.lang === 'th' && x.pool === 'general') : setups.filter((_, i) => (i + ci) % 6 === 0)) }); }
console.log(kind, `${S}/${N}`, 'setups', setups.length, 'configs', configs.length, 'rounds', r.rounds, 'identities', r.identities, r.byGame ? JSON.stringify(r.byGame) : '', 'bad', JSON.stringify(r.bad), Math.round((performance.now() - t0) / 1000) + 's');
