import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Cpu,
  Menu,
  Pause,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  ClinicalState,
  ExaminationRecord,
  InputReading,
  Patient,
  PrescriptionMedication,
  PrescriptionStatus,
  SeverityLevel,
  VisitType,
} from './types/clinical.ts';
import {
  severityLabel,
  severityTextColor,
  sexLabel,
} from './utils/formatters.ts';
import { VitalsOverviewTab } from './components/VitalsOverviewTab.tsx';
import { ExamHistoryTab } from './components/ExamHistoryTab.tsx';
import { PrescriptionsTab } from './components/PrescriptionsTab.tsx';
import { PatientProfileTab } from './components/PatientProfileTab.tsx';
import { AlertQueueView } from './components/AlertQueueView.tsx';
import { IoTSimulatorView } from './components/IoTSimulatorView.tsx';
import { EvaluationView } from './components/EvaluationView.tsx';
import { NewPatientModal } from './components/NewPatientModal.tsx';

type MainView = 'patients' | 'alerts' | 'simulator' | 'evaluation';
type PatientTab = 'vitals' | 'exams' | 'prescriptions' | 'profile';

export default function App() {
  const [state, setState] = useState<ClinicalState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [mainView, setMainView] = useState<MainView>('patients');
  const [selectedPatientId, setSelectedPatientId] = useState<string>('P001');
  const [patientTab, setPatientTab] = useState<PatientTab>('vitals');

  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'CRITICAL' | 'WARNING'>('ALL');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showNewPatientModal, setShowNewPatientModal] = useState(false);

  const [highlightedRxId, setHighlightedRxId] = useState<string | null>(null);
  const [prefilledExam, setPrefilledExam] = useState<ExaminationRecord | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [simRunning, setSimRunning] = useState(true);
  const [simTotal, setSimTotal] = useState(0);
  const [simBusy, setSimBusy] = useState(false);

  const fetchSimulation = useCallback(async () => {
    try {
      const res = await fetch('/api/simulation');
      if (!res.ok) return;
      const data = (await res.json()) as { running: boolean; total_generated: number };
      setSimRunning(data.running);
      setSimTotal(data.total_generated);
    } catch {
      // ignore transient network errors during background poll
    }
  }, []);

  const fetchState = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/state');
      if (!res.ok) {
        throw new Error(`Lá»—i mÃ¡y chá»§ (${res.status})`);
      }
      const data = (await res.json()) as ClinicalState;
      setState(data);
      setSelectedPatientId((prev) =>
        data.patients.some((p) => p.patient_id === prev)
          ? prev
          : data.patients[0]?.patient_id ?? ''
      );
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'KhÃ´ng thá»ƒ káº¿t ná»‘i mÃ¡y chá»§ quáº£n lÃ½ bá»‡nh nhÃ¢n.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchState();
    fetchSimulation();
  }, [fetchState, fetchSimulation]);

  useEffect(() => {
    if (!simRunning) return;
    const timer = window.setInterval(() => {
      fetchState(true);
      fetchSimulation();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [simRunning, fetchState, fetchSimulation]);

  const handleToggleSimulation = async () => {
    setSimBusy(true);
    try {
      const endpoint = simRunning ? '/api/simulation/stop' : '/api/simulation/start';
      const res = await fetch(endpoint, { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as { running: boolean; total_generated: number };
        setSimRunning(data.running);
        setSimTotal(data.total_generated);
      }
    } finally {
      setSimBusy(false);
    }
  };

  const handleSimulateAbnormal = async () => {
    setSimBusy(true);
    try {
      const res = await fetch('/api/simulation/abnormal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patient_id: selectedPatientId || undefined }),
      });
      if (res.ok) {
        await Promise.all([fetchState(true), fetchSimulation()]);
      }
    } finally {
      setSimBusy(false);
    }
  };

  const handleSimulateNormal = async () => {
    setSimBusy(true);
    try {
      const res = await fetch('/api/simulation/normal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patient_id: selectedPatientId || undefined }),
      });
      if (res.ok) {
        await Promise.all([fetchState(true), fetchSimulation()]);
      }
    } finally {
      setSimBusy(false);
    }
  };

  const handleRefresh = () => {
    setRefreshing(true);
    fetchState(true);
    fetchSimulation();
  };

  const getLatestSeverity = useCallback(
    (patientId: string): { severity: SeverityLevel; riskScore: number } => {
      const evals = state?.evaluations[patientId] ?? [];
      if (evals.length === 0) return { severity: 'NORMAL', riskScore: 0 };
      const last = evals[evals.length - 1];
      return {
        severity: last.health_check.overall_severity,
        riskScore: last.local_risk.risk_score,
      };
    },
    [state]
  );

  const openAlertsCount = useMemo(
    () => (state?.alerts ?? []).filter((a) => a.status !== 'RESOLVED').length,
    [state]
  );

  const filteredPatients = useMemo(() => {
    if (!state) return [];
    return state.patients.filter((p) => {
      const { severity } = getLatestSeverity(p.patient_id);
      if (severityFilter === 'CRITICAL' && severity !== 'CRITICAL') return false;
      if (severityFilter === 'WARNING' && severity !== 'WARNING' && severity !== 'CRITICAL') {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        p.full_name.toLowerCase().includes(q) ||
        p.patient_id.toLowerCase().includes(q) ||
        (p.room ?? '').toLowerCase().includes(q)
      );
    });
  }, [state, searchQuery, severityFilter, getLatestSeverity]);

  const selectedPatient = useMemo(
    () => state?.patients.find((p) => p.patient_id === selectedPatientId) ?? null,
    [state, selectedPatientId]
  );

  // API Mutations
  const handleToggleGemini = async () => {
    if (!state) return;
    const res = await fetch('/api/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ use_gemini: !state.config.use_gemini }),
    });
    if (res.ok) {
      await fetchState(true);
    }
  };

  const handleCreatePatient = async (
    input: Omit<Patient, 'patient_id'> & { patient_id?: string }
  ) => {
    const res = await fetch('/api/patients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Táº¡o bá»‡nh nhÃ¢n tháº¥t báº¡i.');
    await fetchState(true);
    setSelectedPatientId(data.patient.patient_id);
    setMainView('patients');
    setPatientTab('vitals');
  };

  const handleUpdatePatient = async (patientId: string, patch: Partial<Patient>) => {
    const res = await fetch(`/api/patients/${encodeURIComponent(patientId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Cáº­p nháº­t bá»‡nh nhÃ¢n tháº¥t báº¡i.');
    await fetchState(true);
  };

  const handleCreateExamination = async (payload: {
    visit_date: string;
    visit_type: VisitType;
    department: string;
    doctor_name: string;
    chief_complaint: string;
    clinical_findings: string;
    diagnosis: string;
    icd10_code: string;
    vital_snapshot?: Record<string, number>;
    treatment_plan: string;
    follow_up_date?: string | null;
  }) => {
    if (!selectedPatient) return;
    const res = await fetch(
      `/api/patients/${encodeURIComponent(selectedPatient.patient_id)}/examinations`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'LÆ°u phiáº¿u khÃ¡m tháº¥t báº¡i.');
    await fetchState(true);
  };

  const handleCreatePrescription = async (payload: {
    exam_id?: string | null;
    prescribed_by: string;
    department: string;
    diagnosis: string;
    valid_until?: string | null;
    clinical_notes: string;
    medications: Omit<PrescriptionMedication, 'med_id'>[];
  }) => {
    if (!selectedPatient) return;
    const res = await fetch(
      `/api/patients/${encodeURIComponent(selectedPatient.patient_id)}/prescriptions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'KÃª Ä‘Æ¡n thuá»‘c tháº¥t báº¡i.');
    setHighlightedRxId(data.prescription.rx_id);
    await fetchState(true);
  };

  const handleUpdatePrescription = async (
    rxId: string,
    patch: {
      status?: PrescriptionStatus;
      diagnosis?: string;
      clinical_notes?: string;
      valid_until?: string | null;
      medications?: PrescriptionMedication[];
      revised_by?: string;
      revision_summary?: string;
    }
  ) => {
    const res = await fetch(`/api/prescriptions/${encodeURIComponent(rxId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Cáº­p nháº­t Ä‘Æ¡n thuá»‘c tháº¥t báº¡i.');
    setHighlightedRxId(rxId);
    await fetchState(true);
  };

  const handleDispensePrescription = async (rxId: string, actor?: string) => {
    const res = await fetch(`/api/prescriptions/${encodeURIComponent(rxId)}/dispense`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'XÃ¡c nháº­n cáº¥p phÃ¡t tháº¥t báº¡i.');
    await fetchState(true);
  };

  const handleAckAlert = async (alertId: string, actor?: string) => {
    const res = await fetch(`/api/alerts/${encodeURIComponent(alertId)}/ack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor }),
    });
    if (res.ok) await fetchState(true);
  };

  const handleResolveAlert = async (alertId: string, note?: string) => {
    const res = await fetch(`/api/alerts/${encodeURIComponent(alertId)}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    });
    if (res.ok) await fetchState(true);
  };

  const handleSubmitReading = async (reading: InputReading) => {
    const res = await fetch('/api/readings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reading),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gá»­i lÆ°á»£t Ä‘o tháº¥t báº¡i.');
    await fetchState(true);
    return data;
  };

  const handleReplay = async (source: 'json' | 'csv') => {
    const res = await fetch('/api/replay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Replay tháº¥t báº¡i.');
    await fetchState(true);
    return data;
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-72 shrink-0">
      {/* Brand Header */}
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          VitalCare
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900"
          aria-label="ÄÃ³ng menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="p-3 space-y-1 border-b border-slate-200">
        <button
          type="button"
          onClick={() => {
            setMainView('patients');
            setMobileMenuOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
            mainView === 'patients'
              ? 'bg-teal-50 text-teal-900'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Users className="w-4 h-4 shrink-0" />
            Há»“ sÆ¡ bá»‡nh nhÃ¢n
          </span>
          <span className="font-mono-tabular text-xs text-slate-500">
            {state?.patients.length ?? 0}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setMainView('alerts');
            setMobileMenuOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
            mainView === 'alerts'
              ? 'bg-teal-50 text-teal-900'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Bell className="w-4 h-4 shrink-0" />
            HÃ ng Ä‘á»£i cáº£nh bÃ¡o
          </span>
          <span
            className={`font-mono-tabular text-xs font-semibold ${
              openAlertsCount > 0 ? 'text-red-700' : 'text-slate-500'
            }`}
          >
            {openAlertsCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setMainView('simulator');
            setMobileMenuOpen(false);
          }}
          className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
            mainView === 'simulator'
              ? 'bg-teal-50 text-teal-900'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <span className="inline-flex items-center gap-2.5">
            <Cpu className="w-4 h-4 shrink-0" />
            MÃ´ phá»ng IoT & AI
          </span>
        </button>
      </nav>

      {/* Patient Roster Search & Filter */}
      <div className="p-3 space-y-2.5 border-b border-slate-200">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="TÃ¬m tÃªn, mÃ£ BN, phÃ²ng..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-teal-600"
          />
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              { id: 'ALL', label: 'Táº¥t cáº£' },
              { id: 'CRITICAL', label: 'Nguy ká»‹ch' },
              { id: 'WARNING', label: 'Cáº£nh bÃ¡o' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSeverityFilter(f.id)}
              className={`py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                severityFilter === f.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Patient Roster List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
        {filteredPatients.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            KhÃ´ng tÃ¬m tháº¥y bá»‡nh nhÃ¢n phÃ¹ há»£p.
          </div>
        ) : (
          filteredPatients.map((p) => {
            const { severity, riskScore } = getLatestSeverity(p.patient_id);
            const isSelected = mainView === 'patients' && selectedPatientId === p.patient_id;
            return (
              <button
                key={p.patient_id}
                type="button"
                onClick={() => {
                  setSelectedPatientId(p.patient_id);
                  setMainView('patients');
                  setMobileMenuOpen(false);
                }}
                className={`w-full text-left px-4 py-3 transition-colors ${
                  isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 truncate">
                    {p.full_name}
                  </span>
                  <span className={`text-[11px] font-semibold shrink-0 ${severityTextColor(severity)}`}>
                    {severityLabel(severity)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="truncate font-mono-tabular">
                    {p.patient_id} Â· {p.room ?? 'Ngoáº¡i trÃº'}
                  </span>
                  <span className="font-mono-tabular shrink-0">{riskScore}/100</span>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* AI Pipeline Config Footer */}
      {state && (
        <div className="p-3.5 border-t border-slate-200 bg-slate-50/70 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-700">Gemini Lá»›p 3</span>
            <button
              type="button"
              onClick={handleToggleGemini}
              className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
                state.config.use_gemini
                  ? 'border-teal-600 bg-teal-700 text-white'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {state.config.use_gemini ? 'Äang báº­t' : 'ÄÃ£ táº¯t'}
            </button>
          </div>
          <div className="text-[11px] text-slate-500 font-mono-tabular truncate">
            {state.config.model} Â· {state.config.gemini_available ? 'API sáºµn sÃ ng' : 'Local AI Fallback'}
          </div>
        </div>
      )}
    </div>
  );

    const breadcrumbTitle =
    mainView === 'alerts'
      ? 'Hàng đợi cảnh báo sinh tồn'
      : mainView === 'simulator'
        ? 'Mô phỏng dữ liệu IoT & Kiểm thử AI'
        : mainView === 'evaluation'
          ? 'Đánh giá Rule-based vs ML-only vs Hybrid'
          : selectedPatient
            ? `${selectedPatient.full_name} (${selectedPatient.patient_id})`
            : 'Hồ sơ bệnh nhân';
const patientEvaluations = selectedPatient
    ? state?.evaluations[selectedPatient.patient_id] ?? []
    : [];
  const patientExams = selectedPatient
    ? state?.examinations[selectedPatient.patient_id] ?? []
    : [];
  const patientPrescriptions = selectedPatient
    ? state?.prescriptions[selectedPatient.patient_id] ?? []
    : [];
  const latestEvaluation =
    patientEvaluations.length > 0 ? patientEvaluations[patientEvaluations.length - 1] : null;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-50 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, primary action on right */}
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md"
              aria-label="Má»Ÿ danh sÃ¡ch bá»‡nh nhÃ¢n"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                {mainView === 'patients' ? 'Quáº£n lÃ½ bá»‡nh nhÃ¢n' : 'GiÃ¡m sÃ¡t lÃ¢m sÃ ng'}
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate">{breadcrumbTitle}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            <button
              type="button"
              onClick={handleToggleSimulation}
              disabled={simBusy}
              title="Báº­t/táº¯t tá»± Ä‘á»™ng sinh dá»¯ liá»‡u sinh tá»“n trÃªn server"
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 ${
                simRunning
                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                  : 'text-slate-600 bg-slate-50 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  simRunning ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                }`}
              />
              {simRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">
                {simRunning ? `Tá»± Ä‘á»™ng (${simTotal})` : 'ÄÃ£ táº¡m dá»«ng'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleSimulateNormal}
              disabled={simBusy}
              title="ÄÆ°a cÃ¡c chá»‰ sá»‘ sinh tá»“n cá»§a bá»‡nh nhÃ¢n vá» ngÆ°á»¡ng bÃ¬nh thÆ°á»ng"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Giáº£ láº­p bÃ¬nh thÆ°á»ng</span>
            </button>
            <button
              type="button"
              onClick={handleSimulateAbnormal}
              disabled={simBusy}
              title="BÆ¡m ngay 1 lÆ°á»£t Ä‘o báº¥t thÆ°á»ng qua Lá»›p 1 â†’ Lá»›p 2 â†’ Lá»›p 3"
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Giáº£ láº­p báº¥t thÆ°á»ng</span>
            </button>
            <button
              type="button"
              onClick={handleRefresh}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">LÃ m má»›i</span>
            </button>
            <button
              type="button"
              onClick={() => setShowNewPatientModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Tiáº¿p nháº­n bá»‡nh nhÃ¢n
            </button>
          </div>
        </header>

        {/* Viewport Body */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1360px] w-full mx-auto space-y-6">
          {loading ? (
            <div className="space-y-4">
              <div className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse"
                  />
                ))}
              </div>
              <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
            </div>
          ) : loadError ? (
            <div className="border border-red-200 bg-white rounded-lg p-8 text-center space-y-3">
              <p className="text-sm font-medium text-red-700">{loadError}</p>
              <button
                type="button"
                onClick={() => fetchState()}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md"
              >
                Thá»­ káº¿t ná»‘i láº¡i
              </button>
            </div>
          ) : mainView === 'alerts' && state ? (
            <AlertQueueView
              alerts={state.alerts}
              patients={state.patients}
              onAckAlert={handleAckAlert}
              onResolveAlert={handleResolveAlert}
              onSelectPatient={(id) => {
                setSelectedPatientId(id);
                setMainView('patients');
                setPatientTab('vitals');
              }}
            />
          ) : mainView === 'simulator' && state ? (
            <IoTSimulatorView
              patients={state.patients}
              defaultPatientId={selectedPatientId}
              onSubmitReading={handleSubmitReading}
              onReplay={handleReplay}
            />
          ) : mainView === 'evaluation' ? (
            <EvaluationView />
          ) : selectedPatient ? (
            <>
              {/* Patient Clinical Identity Header */}
              <section className="border border-slate-200 rounded-lg bg-white p-5 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <h2 className="text-xl font-bold text-slate-900">
                        {selectedPatient.full_name}
                      </h2>
                      <span className="text-xs font-mono-tabular text-slate-500">
                        {selectedPatient.patient_id} Â· {selectedPatient.age} tuá»•i Â·{' '}
                        {sexLabel(selectedPatient.sex)}
                        {selectedPatient.blood_type ? ` Â· NhÃ³m mÃ¡u ${selectedPatient.blood_type}` : ''}
                        {selectedPatient.room ? ` Â· ${selectedPatient.room}` : ''}
                      </span>
                    </div>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {selectedPatient.medical_notes || 'ChÆ°a ghi nháº­n tiá»n sá»­ bá»‡nh lÃ½ Ä‘áº·c biá»‡t.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setMainView('simulator');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Activity className="w-3.5 h-3.5 text-teal-700" />
                      Ghi nháº­n sinh tá»“n
                    </button>
                    <button
                      type="button"
                      onClick={() => setPatientTab('prescriptions')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      ÄÆ¡n thuá»‘c trá»±c tuyáº¿n
                    </button>
                  </div>
                </div>

                {/* Caregiver & Allergies Line (Zero-pill unboxed metadata) */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {selectedPatient.insurance_code && (
                      <span className="font-mono-tabular">
                        BHYT: {selectedPatient.insurance_code}
                      </span>
                    )}
                    {selectedPatient.allergies && selectedPatient.allergies.length > 0 ? (
                      <span className="font-medium text-red-700">
                        Dá»‹ á»©ng: {selectedPatient.allergies.join(', ')}
                      </span>
                    ) : (
                      <span>ChÆ°a ghi nháº­n dá»‹ á»©ng thuá»‘c</span>
                    )}
                  </div>

                  {selectedPatient.caregiver && (
                    <div className="inline-flex items-center gap-1.5 text-slate-600">
                      <Phone className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span>
                        NgÆ°á»i chÄƒm sÃ³c: <strong className="font-medium text-slate-800">{selectedPatient.caregiver.name}</strong> ({selectedPatient.caregiver.relationship}) Â·{' '}
                        <span className="font-mono-tabular">{selectedPatient.caregiver.phone}</span>
                      </span>
                    </div>
                  )}
                </div>
              </section>

              {/* 4-Tab Clinical Workspace Switcher */}
              <div className="border-b border-slate-200 flex items-center gap-6 overflow-x-auto no-print">
                {(
                  [
                    {
                      id: 'vitals',
                      label: `Tá»•ng quan & Sinh tá»“n (${patientEvaluations.length})`,
                    },
                    {
                      id: 'exams',
                      label: `Lá»‹ch sá»­ khÃ¡m bá»‡nh (${patientExams.length})`,
                    },
                    {
                      id: 'prescriptions',
                      label: `ÄÆ¡n thuá»‘c trá»±c tuyáº¿n (${patientPrescriptions.length})`,
                    },
                    {
                      id: 'profile',
                      label: 'NgÆ°á»¡ng cÃ¡ nhÃ¢n & Há»“ sÆ¡',
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPatientTab(tab.id)}
                    className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      patientTab === tab.id
                        ? 'border-teal-700 text-teal-800'
                        : 'border-transparent text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Active Tab Panel */}
              {patientTab === 'vitals' && (
                <VitalsOverviewTab
                  patient={selectedPatient}
                  evaluations={patientEvaluations}
                  onOpenNewReading={() => setMainView('simulator')}
                />
              )}

              {patientTab === 'exams' && (
                <ExamHistoryTab
                  patient={selectedPatient}
                  examinations={patientExams}
                  latestEvaluation={latestEvaluation}
                  onCreateExamination={handleCreateExamination}
                  onJumpToPrescription={(rxId) => {
                    setHighlightedRxId(rxId);
                    setPatientTab('prescriptions');
                  }}
                  onCreatePrescriptionFromExam={(exam) => {
                    setPrefilledExam(exam);
                    setPatientTab('prescriptions');
                  }}
                />
              )}

              {patientTab === 'prescriptions' && (
                <PrescriptionsTab
                  patient={selectedPatient}
                  prescriptions={patientPrescriptions}
                  highlightedRxId={highlightedRxId}
                  prefilledExam={prefilledExam}
                  onClearPrefilledExam={() => setPrefilledExam(null)}
                  onCreatePrescription={handleCreatePrescription}
                  onUpdatePrescription={handleUpdatePrescription}
                  onDispensePrescription={handleDispensePrescription}
                />
              )}

              {patientTab === 'profile' && (
                <PatientProfileTab
                  patient={selectedPatient}
                  onUpdatePatient={handleUpdatePatient}
                />
              )}
            </>
          ) : null}
        </main>
      </div>

      {showNewPatientModal && (
        <NewPatientModal
          onClose={() => setShowNewPatientModal(false)}
          onCreate={handleCreatePatient}
        />
      )}
    </div>
  );
}




