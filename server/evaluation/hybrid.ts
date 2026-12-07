import type { EvalSample } from './types.ts';
import { rulePredict } from './ruleBased.ts';
import { predictLogistic, type LogisticModelArtifact } from './mlOnly.ts';

export function hybridPredict(
  sample: EvalSample,
  history: EvalSample[],
  model: LogisticModelArtifact
): { label: 0 | 1; score: number; ruleLabel: 0 | 1; mlLabel: 0 | 1; mlScore: number; reason: string } {
  const rule = rulePredict(sample, history);
  const ml = predictLogistic(model, sample, history);
  const label: 0 | 1 = rule.label === 1 || ml.label === 1 ? 1 : 0;
  const reason =
    rule.label === 1 && ml.label === 1
      ? 'rule_or_ml(both)'
      : rule.label === 1
        ? 'rule_or_ml(rule)'
        : ml.label === 1
          ? 'rule_or_ml(ml)'
          : 'rule_or_ml(none)';
  return {
    label,
    score: Math.max(rule.score, ml.score),
    ruleLabel: rule.label,
    mlLabel: ml.label,
    mlScore: ml.score,
    reason,
  };
}
