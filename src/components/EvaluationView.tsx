import { useEffect, useState } from 'react';
import { AlertTriangle, BarChart3, Play, RefreshCw } from 'lucide-react';
import type { EvaluationRunResult } from '../types/clinical.ts';

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function MetricBadge({ label, value }: { label: string; value: number }) {
  return (
    <div className="border border-slate-200 rounded-md p-3 bg-slate-50/60">
      <div className="text-[11px] text-slate-500 uppercase tracking-wide">{label}</div>
      <div className="mt-1 text-lg font-semibold text-slate-900 font-mono-tabular">{pct(value)}</div>
    </div>
  );
}

export function EvaluationView() {
  const [result, setResult] = useState<EvaluationRunResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/evaluation/results');
      if (res.status === 404) {
        setResult(null);
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tải kết quả đánh giá.');
      setResult(data.result as EvaluationRunResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải kết quả đánh giá.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/evaluation/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seed: 20260407, train_ratio: 0.7, sequences_per_scenario: 6 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Chạy đánh giá thất bại.');
      setResult(data.result as EvaluationRunResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi chạy đánh giá.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="border border-slate-200 rounded-lg bg-white p-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-teal-700" />
              <h2 className="text-lg font-semibold text-slate-900">So sánh Rule-based vs ML-only vs Hybrid</h2>
            </div>
            <p className="text-sm text-slate-600 max-w-3xl">
              Đánh giá trên dataset giả lập có nhãn (kịch bản) với cùng tập chỉ số: nhịp tim, huyết áp, nhiệt độ, SpO₂.
              Hybrid dùng công thức <span className="font-medium text-slate-800">Safety-OR</span>: <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">abnormal = rule_abnormal OR ml_abnormal</code>.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading || running}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Tải lại
            </button>
            <button
              type="button"
              onClick={() => void run()}
              disabled={running}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? 'Đang chạy đánh giá...' : 'Chạy đánh giá'}
            </button>
          </div>
        </div>
        {error && (
          <div className="mt-4 border border-red-200 bg-red-50 text-red-700 text-sm rounded-md px-3 py-2 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {loading ? (
        <div className="h-40 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : !result ? (
        <div className="border border-slate-200 bg-white rounded-lg p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-800">Chưa có kết quả đánh giá.</p>
          <p className="text-sm text-slate-500">Bấm “Chạy đánh giá” để sinh dataset giả lập, train ML-only và so sánh 3 hướng.</p>
        </div>
      ) : (
        <>
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="border border-slate-200 rounded-lg bg-white p-4">
              <div className="text-[11px] text-slate-500 uppercase tracking-wide">Tổng mẫu (test/train)</div>
              <div className="mt-1 text-xl font-semibold text-slate-900 font-mono-tabular">{result.dataset_meta.total_samples}</div>
              <div className="text-xs text-slate-500 mt-1">Train {result.dataset_meta.split.train_samples} / Test {result.dataset_meta.split.test_samples}</div>
            </div>
            <div className="border border-slate-200 rounded-lg bg-white p-4">
              <div className="text-[11px] text-slate-500 uppercase tracking-wide">Nhãn bất thường (1)</div>
              <div className="mt-1 text-xl font-semibold text-amber-700 font-mono-tabular">{result.dataset_meta.positive_samples}</div>
              <div className="text-xs text-slate-500 mt-1">Tỷ lệ {pct(result.dataset_meta.positive_samples / Math.max(1, result.dataset_meta.total_samples))}</div>
            </div>
            <div className="border border-slate-200 rounded-lg bg-white p-4">
              <div className="text-[11px] text-slate-500 uppercase tracking-wide">Nhãn bình thường (0)</div>
              <div className="mt-1 text-xl font-semibold text-teal-700 font-mono-tabular">{result.dataset_meta.negative_samples}</div>
              <div className="text-xs text-slate-500 mt-1">Tỷ lệ {pct(result.dataset_meta.negative_samples / Math.max(1, result.dataset_meta.total_samples))}</div>
            </div>
            <div className="border border-slate-200 rounded-lg bg-white p-4">
              <div className="text-[11px] text-slate-500 uppercase tracking-wide">Seed / Split</div>
              <div className="mt-1 text-xl font-semibold text-slate-900 font-mono-tabular">{result.dataset_meta.seed}</div>
              <div className="text-xs text-slate-500 mt-1">Train ratio {result.dataset_meta.split.train_ratio} (theo sequence)</div>
            </div>
          </section>

          <section className="border border-slate-200 rounded-lg bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Bảng so sánh kết quả (test set)</h3>
              <p className="text-xs text-slate-500 mt-1">Positive class = bất thường (label=1). Cùng một tập test cho cả 3 hướng.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Phương pháp</th>
                    <th className="text-right px-4 py-3 font-medium">Precision</th>
                    <th className="text-right px-4 py-3 font-medium">Recall</th>
                    <th className="text-right px-4 py-3 font-medium">F1-score</th>
                    <th className="text-right px-4 py-3 font-medium">TP</th>
                    <th className="text-right px-4 py-3 font-medium">FP</th>
                    <th className="text-right px-4 py-3 font-medium">TN</th>
                    <th className="text-right px-4 py-3 font-medium">FN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.comparison_table.map((row) => (
                    <tr key={row.method} className="hover:bg-slate-50/50">
                      <td className="px-4 py-3 font-medium text-slate-900">{row.method}</td>
                      <td className="px-4 py-3 text-right font-mono-tabular">{row.precision.toFixed(4)}</td>
                      <td className="px-4 py-3 text-right font-mono-tabular">{row.recall.toFixed(4)}</td>
                      <td className="px-4 py-3 text-right font-mono-tabular font-semibold text-teal-800">{row.f1.toFixed(4)}</td>
                      <td className="px-4 py-3 text-right font-mono-tabular text-slate-600">{row.tp}</td>
                      <td className="px-4 py-3 text-right font-mono-tabular text-slate-600">{row.fp}</td>
                      <td className="px-4 py-3 text-right font-mono-tabular text-slate-600">{row.tn}</td>
                      <td className="px-4 py-3 text-right font-mono-tabular text-slate-600">{row.fn}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            {result.methods.map((m) => (
              <div key={m.method} className="border border-slate-200 rounded-lg bg-white p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{m.display_name}</h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">{m.description}</p>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <MetricBadge label="Precision" value={m.metrics.precision} />
                  <MetricBadge label="Recall" value={m.metrics.recall} />
                  <MetricBadge label="F1" value={m.metrics.f1} />
                </div>
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-600 uppercase tracking-wide">Confusion matrix</div>
                  <div className="grid grid-cols-2 gap-px bg-slate-200 text-sm">
                    <div className="bg-white p-3"><div className="text-[11px] text-slate-500">TP</div><div className="font-mono-tabular font-semibold text-slate-900">{m.metrics.confusion.tp}</div></div>
                    <div className="bg-white p-3"><div className="text-[11px] text-slate-500">FP</div><div className="font-mono-tabular font-semibold text-slate-900">{m.metrics.confusion.fp}</div></div>
                    <div className="bg-white p-3"><div className="text-[11px] text-slate-500">FN</div><div className="font-mono-tabular font-semibold text-slate-900">{m.metrics.confusion.fn}</div></div>
                    <div className="bg-white p-3"><div className="text-[11px] text-slate-500">TN</div><div className="font-mono-tabular font-semibold text-slate-900">{m.metrics.confusion.tn}</div></div>
                  </div>
                </div>
                <ul className="text-xs text-slate-600 space-y-1 list-disc pl-4">
                  {m.notes.map((note, i) => <li key={i}>{note}</li>)}
                  {typeof m.threshold === 'number' && <li>Decision threshold: {m.threshold}</li>}
                </ul>
              </div>
            ))}
          </section>

          <section className="border border-slate-200 rounded-lg bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Thiết lập đánh giá</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              <div>
                <div className="text-xs text-slate-500 mb-1">Kịch bản dataset</div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-700">
                  {Object.entries(result.dataset_meta.scenarios).map(([k, v]) => (
                    <span key={k} className="font-mono-tabular">{k}: {v}</span>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 mb-1">ML config</div>
                <div className="text-xs text-slate-700 space-y-1">
                  <div>Model: {result.config.ml.model}, lr={result.config.ml.learning_rate}, epochs={result.config.ml.epochs}, L2={result.config.ml.l2}</div>
                  <div>Features: {result.config.ml.features.join(', ')}</div>
                </div>
              </div>
            </div>
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-md px-3 py-2">
              {result.disclaimer}
            </p>
          </section>
        </>
      )}
    </div>
  );
}
