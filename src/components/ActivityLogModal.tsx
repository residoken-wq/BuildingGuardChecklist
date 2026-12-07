import { useCallback, useEffect, useState } from 'react';
import { History, X } from 'lucide-react';
import { listActivity, type ActivityEntry } from '../services/api';

const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Đăng nhập',
  'auth.login-failed': 'Đăng nhập thất bại',
  'auth.ip-blocked': 'Bị chặn do IP',
  'auth.logout': 'Đăng xuất',
  'auth.accept-invite': 'Kích hoạt tài khoản',
  'auth.reset-password': 'Đặt lại mật khẩu',
  'profile.update': 'Cập nhật hồ sơ',
  'report.start': 'Bắt đầu báo cáo',
  'report.submit': 'Nộp báo cáo',
  'report.followup': 'Cập nhật xử lý sự cố',
  'report.delete': 'Xóa báo cáo',
  'photo.add': 'Tải ảnh sự cố',
  'photo.delete': 'Xóa ảnh sự cố',
  'user.create': 'Tạo tài khoản',
  'user.update': 'Sửa tài khoản',
  'user.invite': 'Gửi lời mời',
  'user.delete': 'Xóa tài khoản',
  'recipient.create': 'Thêm người nhận email',
  'recipient.update': 'Sửa người nhận email',
  'recipient.delete': 'Xóa người nhận email',
  'export-config.update': 'Sửa cấu hình xuất file',
  'shift-config.update': 'Sửa cấu hình ca trực',
  'shift-config.reset': 'Khôi phục ca trực mặc định',
  'email.send-report': 'Gửi báo cáo qua email',
  'email.test': 'Gửi email thử',
};

const WARN_ACTIONS = new Set(['auth.login-failed', 'auth.ip-blocked', 'report.delete', 'user.delete']);

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

interface ActivityLogModalProps {
  userId: string;
  userLabel: string;
  onClose: () => void;
}

export function ActivityLogModal({ userId, userLabel, onClose }: ActivityLogModalProps) {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [retentionDays, setRetentionDays] = useState(180);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (before: number | null) => {
      setLoading(true);
      setError(null);
      try {
        const res = await listActivity({ userId, before, limit: 50 });
        setEntries((prev) => (before ? [...prev, ...res.entries] : res.entries));
        setNextBefore(res.nextBefore);
        setRetentionDays(res.retentionDays);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Không tải được lịch sử.');
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  useEffect(() => {
    load(null);
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Lịch sử hoạt động của ${userLabel}`}
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-2xl max-h-[90vh] rounded-t-2xl sm:rounded-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-slate-500 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 truncate">Lịch sử hoạt động · {userLabel}</h2>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Lưu trong {retentionDays} ngày gần nhất, mới nhất ở trên.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-9 h-9 rounded-md flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {error && <p className="m-5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
          {!error && entries.length === 0 && !loading && (
            <p className="p-8 text-center text-xs text-slate-500">Chưa có hoạt động nào được ghi nhận.</p>
          )}
          <ul className="divide-y divide-slate-100">
            {entries.map((e) => (
              <li key={e.id} className="px-5 py-3 text-xs space-y-0.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className={`font-semibold ${WARN_ACTIONS.has(e.action) ? 'text-red-700' : 'text-slate-900'}`}>
                    {ACTION_LABELS[e.action] || e.action}
                    {/* Report/photo targets are internal ids; their detail line already says date + shift. */}
                    {e.target && !/^(report|photo)\./.test(e.action) && (
                      <span className="font-normal text-slate-600"> · {e.target}</span>
                    )}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500">{formatDateTime(e.createdAt)}</span>
                </div>
                {(e.detail || e.ip) && (
                  <p className="text-slate-500">
                    {e.detail}
                    {e.detail && e.ip ? ' · ' : ''}
                    {e.ip && <span className="font-mono">IP {e.ip}</span>}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {loading && <p className="p-4 text-center text-xs text-slate-500">Đang tải...</p>}
          {nextBefore && !loading && (
            <div className="p-4 text-center">
              <button
                type="button"
                onClick={() => load(nextBefore)}
                className="min-h-[40px] px-4 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50"
              >
                Xem thêm
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
