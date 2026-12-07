import { runEvaluation } from '../../server/evaluation/runner.ts';

const result = runEvaluation({ seed: 20260407, trainRatio: 0.7, sequencesPerScenario: 6, regenerateDataset: true });
console.log(JSON.stringify({
  run_id: result.run_id,
  samples: result.dataset_meta.total_samples,
  train: result.dataset_meta.split.train_samples,
  test: result.dataset_meta.split.test_samples,
  comparison: result.comparison_table,
}, null, 2));
