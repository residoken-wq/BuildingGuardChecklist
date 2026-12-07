import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ClipboardCheck,
  Download,
  FileText,
  LogOut,
  Mail,
  RefreshCw,
  Timer,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { GuardChecklistView } from './components/GuardChecklistView';
import { SetPasswordView } from './components/SetPasswordView';

const AdminDashboardView = lazy(() =>
  import('./components/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView })),
);
const ExportCenterView = lazy(() =>
  import('./components/ExportCenterView').then((m) => ({ default: m.ExportCenterView })),
);
const ShiftSettingsView = lazy(() =>
  import('./components/ShiftSettingsView').then((m) => ({ default: m.ShiftSettingsView })),
);
const RecipientsAdminView = lazy(() =>
  import('./components/RecipientsAdminView').then((m) => ({ default: m.RecipientsAdminView })),
);
import {
  applyShiftSettings,
  DEFAULT_EXPORT_CONFIG,
  ORIGINAL_CHECKLIST_PDF_URL,
  SHIFT_TYPES,
  type ShiftSettings,
} from './constants/checklist';
import { useAuth } from './context/AuthContext';
import {
  getExportConfig,
  getShiftConfig,
  listExportHistory,
  listGuardRoster,
  listReportRecipients,
  listShiftReportsForRole,
} from './services/api';
import type {
  ExportConfig,
  ExportHistoryRecord,
  GuardRosterEntry,
  ReportRecipient,
  ShiftReport,
  ShiftType,
} from './types';

type NavTab = 'checklist' | 'dashboard' | 'export' | 'shifts' | 'recipients';

export default function App() {
  const { user, authReady, role, profile, recipientAccess, logout } = useAuth();
  const [isSetPasswordRoute, setIsSetPasswordRoute] = useState(
    () => typeof window !== 'undefined' && window.location.pathname === '/set-password',
  );

  const defaultTab: NavTab = useMemo(() => {
    if (role === 'admin' || role === 'recipient') return 'dashboard';
    return 'checklist';
  }, [role]);

  const [activeTab, setActiveTab] = useState<NavTab>(defaultTab);
  const [reports, setReports] = useState<ShiftReport[]>([]);
  const [recipients, setRecipients] = useState<ReportRecipient[]>([]);
  const [roster, setRoster] = useState<GuardRosterEntry[]>([]);
  const [exportConfig, setExportConfig] = useState<ExportConfig>(DEFAULT_EXPORT_CONFIG);
  const [exportHistory, setExportHistory] = useState<ExportHistoryRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  // Bumped whenever admin shift settings are (re)applied, so views re-render with them.
  const [shiftConfigVersion, setShiftConfigVersion] = useState(0);

  const lastShiftConfig = useRef('');
  const applyShiftConfig = useCallback((config: Record<ShiftType, ShiftSettings>) => {
    // Data reloads after every draft save; only re-render views when the settings really changed.
    const json = JSON.stringify(config);
    if (json === lastShiftConfig.current) return;
    lastShiftConfig.current = json;
    for (const t of SHIFT_TYPES) {
      if (config[t]) applyShiftSettings(t, config[t]);
    }
    setShiftConfigVersion((v) => v + 1);
  }, []);

  // Sync default landing tab when role resolves after sign-in (role starts as 'guard' before login)
  useEffect(() => {
    if (role === 'admin') {
      setActiveTab('dashboard');
    } else if (role === 'recipient' && (activeTab === 'recipients' || activeTab === 'shifts' || activeTab === 'checklist')) {
      setActiveTab('dashboard');
    } else if (role === 'guard' && activeTab !== 'checklist') {
      setActiveTab('checklist');
    }
  }, [role]);

  const loadAllData = useCallback(async () => {
    if (!authReady || !user) return;
    setLoadingData(true);
    try {
      // Shift settings first: the checklist, deadlines and report rendering depend on them.
      await getShiftConfig()
        .then(applyShiftConfig)
        .catch((err) => console.error('Không tải được cấu hình ca trực:', err));
      const [loadedReports, loadedConfig] = await Promise.all([
        listShiftReportsForRole(role, user.uid, recipientAccess?.scope),
        getExportConfig().catch(() => DEFAULT_EXPORT_CONFIG),
      ]);
      setReports(loadedReports);
      setExportConfig(loadedConfig);

      if (role === 'admin') {
        const [loadedRecipients, loadedRoster, loadedHistory] = await Promise.all([
          listReportRecipients(),
          listGuardRoster(),
          listExportHistory().catch(() => []),
        ]);
        setRecipients(loadedRecipients);
        setRoster(loadedRoster);
        setExportHistory(loadedHistory);
      } else if (role === 'recipient') {
        const loadedHistory = await listExportHistory().catch(() => []);
        setExportHistory(loadedHistory);
        setRecipients(recipientAccess ? [recipientAccess] : []);
        setRoster([]);
      } else {
        setRecipients([]);
        setRoster([]);
        setExportHistory([]);
      }
    } finally {
      setLoadingData(false);
    }
  }, [authReady, user, role, recipientAccess, applyShiftConfig]);

  useEffect(() => {
    if (authReady && user) {
      loadAllData();
    }
  }, [authReady, user, loadAllData]);

  if (isSetPasswordRoute) {
    return <SetPasswordView onDone={() => setIsSetPasswordRoute(false)} />;
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600 font-medium">Đang kiểm tra phiên đăng nhập...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const navItems: Array<{ id: NavTab; label: string; shortLabel: string; icon: typeof ClipboardCheck }> =
    role === 'admin'
      ? [
          { id: 'dashboard', label: 'Dashboard tổng hợp', shortLabel: 'Tổng hợp', icon: BarChart3 },
          { id: 'checklist', label: 'Checklist ca trực', shortLabel: 'Checklist', icon: ClipboardCheck },
          { id: 'export', label: 'Xuất PDF & Hình ảnh', shortLabel: 'Xuất file', icon: Download },
          { id: 'shifts', label: 'Ca trực & hạng mục', shortLabel: 'Ca trực', icon: Timer },
          { id: 'recipients', label: 'Tài khoản & email báo cáo', shortLabel: 'Phân quyền', icon: Mail },
        ]
      : role === 'recipient'
        ? [
            { id: 'dashboard', label: 'Dashboard tổng hợp', shortLabel: 'Tổng hợp', icon: BarChart3 },
            { id: 'export', label: 'Xuất PDF & Hình ảnh', shortLabel: 'Xuất file', icon: Download },
          ]
        : [{ id: 'checklist', label: 'Checklist ca trực', shortLabel: 'Checklist', icon: ClipboardCheck }];

  const currentTabMeta = navItems.find((n) => n.id === activeTab) || navItems[0];
  const displayName = profile?.displayName || user.displayName || user.email?.split('@')[0] || 'Người dùng';
  const roleLabel =
    role === 'admin'
      ? 'Quản trị viên'
      : role === 'recipient'
        ? `Người nhận báo cáo · ${recipientAccess?.scope === 'issues_only' ? 'Chỉ sự cố' : 'Toàn bộ'}`
        : 'Bảo vệ trực ca';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="h-14 px-5 border-b border-slate-200 flex items-center">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            An Ninh Ca Trực
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[42px] px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <div className="pt-4 mt-4 border-t border-slate-100">
            <a
              href={ORIGINAL_CHECKLIST_PDF_URL}
              target="_blank"
              rel="noreferrer"
              className="w-full min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center gap-3 transition-colors"
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span className="truncate">Biểu mẫu PDF gốc</span>
            </a>
          </div>
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-semibold text-slate-900 truncate">{displayName}</p>
            <p className="text-[11px] text-slate-500 truncate">{roleLabel}</p>
            <p className="text-[11px] font-mono text-slate-400 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Đăng xuất
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Contextual Header */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="lg:hidden font-bold tracking-tight text-slate-900 whitespace-nowrap">
              An Ninh Ca Trực
            </span>
            <span className="hidden lg:inline text-slate-400 whitespace-nowrap">
              {exportConfig.buildingName}
            </span>
            <span className="text-slate-300" aria-hidden="true">
              /
            </span>
            <span className="font-semibold text-slate-900 truncate">
              {currentTabMeta.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingData}
              onClick={loadAllData}
              className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Làm mới</span>
            </button>

            <button
              type="button"
              onClick={logout}
              aria-label="Đăng xuất"
              className="lg:hidden min-h-[44px] min-w-[44px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Active View Canvas */}
        <main
          className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 ${
            navItems.length > 1 ? 'pb-24 lg:pb-6' : ''
          }`}
        >
          <Suspense
            fallback={
              <div className="py-12 text-center text-sm text-slate-500">Đang tải giao diện...</div>
            }
          >
            {activeTab === 'checklist' && (
              <GuardChecklistView
                key={shiftConfigVersion}
                reports={reports}
                exportConfig={exportConfig}
                onReportsChanged={loadAllData}
              />
            )}

            {activeTab === 'dashboard' && (role === 'admin' || role === 'recipient') && (
              <AdminDashboardView
                reports={reports}
                recipients={recipients}
                exportConfig={exportConfig}
                isAdmin={role === 'admin'}
                currentUserName={displayName}
                loading={loadingData}
                onReportsChanged={loadAllData}
              />
            )}

            {activeTab === 'export' && (role === 'admin' || role === 'recipient') && (
              <ExportCenterView
                reports={reports}
                recipients={recipients}
                exportConfig={exportConfig}
                exportHistory={exportHistory}
                isAdmin={role === 'admin'}
                currentUserName={displayName}
                onConfigSaved={setExportConfig}
                onHistoryChanged={loadAllData}
              />
            )}

            {activeTab === 'shifts' && role === 'admin' && <ShiftSettingsView onSaved={applyShiftConfig} />}

            {activeTab === 'recipients' && role === 'admin' && (
              <RecipientsAdminView
                recipients={recipients}
                roster={roster}
                onRefresh={loadAllData}
              />
            )}
          </Suspense>
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation (compact, safe-area aware, only when >1 tab) */}
      {navItems.length > 1 && (
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 min-h-[56px] pb-[env(safe-area-inset-bottom)] bg-white/95 backdrop-blur-md border-t border-slate-200 flex items-center justify-around px-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-slate-900 font-semibold' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="truncate max-w-[76px]">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
