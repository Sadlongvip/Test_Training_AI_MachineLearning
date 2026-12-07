import { loadOrGenerateDataset, DATASET_PATH } from '../../server/evaluation/runner.ts';

const ds = loadOrGenerateDataset({ seed: 20260407, trainRatio: 0.7, sequencesPerScenario: 6, regenerateDataset: true });
console.log(`Dataset generated: ${DATASET_PATH}`);
console.log(`Samples=${ds.meta.total_samples} positive=${ds.meta.positive_samples} negative=${ds.meta.negative_samples}`);
