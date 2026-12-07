import type { Evaluation, MetricThreshold } from '../types/clinical.ts';
import { formatShortTime } from '../utils/formatters.ts';

interface VitalTrendChartProps {
  metricKey: string;
  threshold?: MetricThreshold;
  evaluations: Evaluation[];
}

export function VitalTrendChart({
  metricKey,
  threshold,
  evaluations,
}: VitalTrendChartProps) {
  const recent = evaluations.slice(-10);
  const points = recent
    .map((ev) => ({
      readingId: ev.reading_id,
      time: formatShortTime(ev.timestamp),
      value: ev.metrics[metricKey],
      finding: ev.rule_result.findings.find((f) => f.metric_name === metricKey),
    }))
    .filter((p) => typeof p.value === 'number' && Number.isFinite(p.value));

  if (points.length === 0) {
    return (
      <div className="flex h-52 items-center justify-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 text-sm text-slate-500">
        Chưa có dữ liệu biểu đồ cho chỉ số này.
      </div>
    );
  }

  const latest = points[points.length - 1];
  const projectedNext = latest.finding?.projected_next ?? null;

  const allVals = points.map((p) => p.value);
  if (projectedNext !== null) allVals.push(projectedNext);
  if (threshold?.min !== undefined) allVals.push(threshold.min);
  if (threshold?.max !== undefined) allVals.push(threshold.max);
  if (threshold?.critical_min !== undefined) allVals.push(threshold.critical_min);
  if (threshold?.critical_max !== undefined) allVals.push(threshold.critical_max);

  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const pad = Math.max((rawMax - rawMin) * 0.14, 2);
  const yMin = rawMin - pad;
  const yMax = rawMax + pad;

  const width = 680;
  const height = 220;
  const marginLeft = 46;
  const marginRight = 24;
  const marginTop = 18;
  const marginBottom = 34;
  const plotW = width - marginLeft - marginRight;
  const plotH = height - marginTop - marginBottom;

  const totalSlots = projectedNext !== null ? points.length + 1 : points.length;
  const xForIndex = (idx: number) => {
    if (totalSlots <= 1) return marginLeft + plotW / 2;
    return marginLeft + (idx / (totalSlots - 1)) * plotW;
  };
  const yForValue = (val: number) => {
    if (yMax === yMin) return marginTop + plotH / 2;
    return marginTop + ((yMax - val) / (yMax - yMin)) * plotH;
  };

  const pathD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xForIndex(i).toFixed(1)} ${yForValue(p.value).toFixed(1)}`)
    .join(' ');

  const renderThresholdLine = (val: number | undefined, label: string, color: string) => {
    if (val === undefined) return null;
    const y = yForValue(val);
    return (
      <g key={label}>
        <line
          x1={marginLeft}
          y1={y}
          x2={width - marginRight}
          y2={y}
          stroke={color}
          strokeWidth={1}
          strokeDasharray="4 4"
        />
        <text
          x={width - marginRight - 4}
          y={y - 4}
          textAnchor="end"
          fontSize="10"
          fill={color}
          fontFamily="IBM Plex Mono, monospace"
        >
          {label}: {val}
        </text>
      </g>
    );
  };

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full min-w-[520px] h-56 select-none"
        role="img"
        aria-label={`Biểu đồ xu hướng ${threshold?.label ?? metricKey}`}
      >
        {/* Safe normal zone shading if both min & max exist */}
        {threshold?.min !== undefined && threshold?.max !== undefined && (
          <rect
            x={marginLeft}
            y={yForValue(threshold.max)}
            width={plotW}
            height={Math.max(0, yForValue(threshold.min) - yForValue(threshold.max))}
            fill="#0F766E"
            fillOpacity={0.05}
          />
        )}

        {/* Horizontal grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const v = yMin + (yMax - yMin) * (1 - t);
          const y = marginTop + plotH * t;
          return (
            <g key={t}>
              <line
                x1={marginLeft}
                y1={y}
                x2={width - marginRight}
                y2={y}
                stroke="#E2E8F0"
                strokeWidth={1}
              />
              <text
                x={marginLeft - 8}
                y={y + 3}
                textAnchor="end"
                fontSize="10"
                fill="#64748B"
                fontFamily="IBM Plex Mono, monospace"
              >
                {v.toFixed(metricKey === 'temperature_c' ? 1 : 0)}
              </text>
            </g>
          );
        })}

        {/* Threshold reference lines */}
        {renderThresholdLine(threshold?.critical_max, 'Nguy kịch cao', '#DC2626')}
        {renderThresholdLine(threshold?.max, 'Ngưỡng trên', '#D97706')}
        {renderThresholdLine(threshold?.min, 'Ngưỡng dưới', '#D97706')}
        {renderThresholdLine(threshold?.critical_min, 'Nguy kịch thấp', '#DC2626')}

        {/* Primary measured series */}
        <path d={pathD} fill="none" stroke="#0F766E" strokeWidth={2.2} strokeLinejoin="round" />

        {/* Projected next point dashed connector */}
        {projectedNext !== null && (
          <g>
            <line
              x1={xForIndex(points.length - 1)}
              y1={yForValue(latest.value)}
              x2={xForIndex(points.length)}
              y2={yForValue(projectedNext)}
              stroke="#D97706"
              strokeWidth={1.8}
              strokeDasharray="3 3"
            />
            <circle
              cx={xForIndex(points.length)}
              cy={yForValue(projectedNext)}
              r={4.5}
              fill="#FFFFFF"
              stroke="#D97706"
              strokeWidth={2}
            />
            <text
              x={xForIndex(points.length)}
              y={yForValue(projectedNext) - 9}
              textAnchor="middle"
              fontSize="10"
              fill="#B45309"
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={600}
            >
              Dự báo {projectedNext}
            </text>
            <text
              x={xForIndex(points.length)}
              y={height - 10}
              textAnchor="middle"
              fontSize="10"
              fill="#B45309"
              fontFamily="IBM Plex Mono, monospace"
            >
              Tiếp theo
            </text>
          </g>
        )}

        {/* Measured data points */}
        {points.map((p, i) => {
          const st = p.finding?.status;
          const dotColor =
            st === 'CRITICAL' ? '#DC2626' : st === 'WARNING' ? '#D97706' : '#0F766E';
          return (
            <g key={`${p.readingId}-${i}`}>
              <circle
                cx={xForIndex(i)}
                cy={yForValue(p.value)}
                r={4.5}
                fill="#FFFFFF"
                stroke={dotColor}
                strokeWidth={2.2}
              />
              <text
                x={xForIndex(i)}
                y={yForValue(p.value) - 9}
                textAnchor="middle"
                fontSize="10"
                fill="#0F172A"
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={500}
              >
                {p.value}
              </text>
              <text
                x={xForIndex(i)}
                y={height - 10}
                textAnchor="middle"
                fontSize="10"
                fill="#64748B"
                fontFamily="IBM Plex Mono, monospace"
              >
                {p.readingId}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
