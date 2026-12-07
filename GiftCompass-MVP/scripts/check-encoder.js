'use strict';
/** Recomputes the Phase 2 Sentence-BERT probes with the Node encoder (prints MATCH or DIFFERENT). */
const { runAll } = require('./evaluate');
(async () => {
  const emb = require('../src/nlp/embeddings');
  if (!(await emb.load())) { console.log('Encoder unavailable:', emb.state.error); process.exit(1); }
  const R = await require('./evaluate').encoderOnly();
  console.log(JSON.stringify(R, null, 1));
  console.log(R.matchesPhase2 ? 'MATCH (within 0.002 of the Phase 2 report)' : 'DIFFERENT from the Phase 2 values');
  process.exit(R.matchesPhase2 ? 0 : 2);
})();
void runAll;
