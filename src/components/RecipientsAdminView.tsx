import React, { useEffect, useState } from 'react';
import { History, Mail, Pencil, Plus, RefreshCw, Send, Shield, Trash2, UserCheck, Users } from 'lucide-react';
import { ActivityLogModal } from './ActivityLogModal';
import { useAuth } from '../context/AuthContext';
import {
  deleteGuardRoster,
  deleteReportRecipient,
  listEmailLogs,
  resendUserInvite,
  sendTestEmail,
  updateUserAccount,
  upsertGuardRoster,
  upsertReportRecipient,
  type EmailLogEntry,
} from '../services/api';
import type {
  AssignedShift,
  ExportFormat,
  GuardRosterEntry,
  RecipientFrequency,
  RecipientScope,
  ReportRecipient,
  UserRole,
} from '../types';
import {
  labelAssignedShift,
  labelExportFormat,
  labelRecipientFrequency,
  labelRecipientScope,
} from '../utils/format';

interface RecipientsAdminViewProps {
  recipients: ReportRecipient[];
  roster: GuardRosterEntry[];
  onRefresh: () => Promise<void>;
}

export function RecipientsAdminView({ recipients, roster, onRefresh }: RecipientsAdminViewProps) {
  const [activeTab, setActiveTab] = useState<'recipients' | 'guards'>('recipients');

  // Recipient form
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [department, setDepartment] = useState('');
  const [scope, setScope] = useState<RecipientScope>('all');
  const [frequency, setFrequency] = useState<RecipientFrequency>('daily');
  const [preferredFormat, setPreferredFormat] = useState<ExportFormat>('pdf');
  const [savingRecipient, setSavingRecipient] = useState(false);

  // Account form (create or edit)
  const { user, clientIp } = useAuth();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [accEmail, setAccEmail] = useState('');
  const [accName, setAccName] = useState('');
  const [accRole, setAccRole] = useState<UserRole>('guard');
  const [accShift, setAccShift] = useState<AssignedShift>('morning');
  const [accIps, setAccIps] = useState('');
  const [accActive, setAccActive] = useState(true);
  const [accPhone, setAccPhone] = useState('');
  const [accPassword, setAccPassword] = useState('');

  // SMTP test & logs
  const [emailLogs, setEmailLogs] = useState<EmailLogEntry[]>([]);
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [smtpNotice, setSmtpNotice] = useState<string | null>(null);

  const loadLogs = async () => {
    try {
      const logs = await listEmailLogs();
      setEmailLogs(logs);
    } catch {
      // Ignore if not admin
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const handleTestSmtp = async () => {
    setTestingSmtp(true);
    setSmtpNotice(null);
    try {
      const res = await sendTestEmail();
      if (res.ok) {
        setSmtpNotice('Đã gửi email thử thành công tới tài khoản quản trị.');
      } else if (res.skipped) {
        setSmtpNotice('SMTP chưa cấu hình (SMTP_HOST trống hoặc mặc định).');
      } else {
        setSmtpNotice(`Gửi email thử thất bại: ${res.error || 'Lỗi không xác định'}`);
      }
      await loadLogs();
    } catch (err) {
      setSmtpNotice(err instanceof Error ? err.message : 'Lỗi gửi email thử.');
    } finally {
      setTestingSmtp(false);
    }
  };
  const [savingGuard, setSavingGuard] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [historyUser, setHistoryUser] = useState<{ id: string; label: string } | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleAddRecipient = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || !fullName.trim()) {
      setNotice({ type: 'err', text: 'Vui lòng nhập đầy đủ họ tên và địa chỉ email hợp lệ.' });
      return;
    }

    setSavingRecipient(true);
    setNotice(null);
    try {
      await upsertReportRecipient({
        email: cleanEmail,
        fullName: fullName.trim(),
        department: department.trim() || 'Ban Quản lý',
        scope,
        frequency,
        preferredFormat,
        active: true,
      });
      await onRefresh();
      setEmail('');
      setFullName('');
      setDepartment('');
      setNotice({
        type: 'ok',
        text: `Đã cấp quyền nhận báo cáo cho ${cleanEmail}.`,
      });
    } catch {
      setNotice({ type: 'err', text: 'Không thể lưu người nhận báo cáo.' });
    } finally {
      setSavingRecipient(false);
    }
  };

  const handleToggleRecipientActive = async (rec: ReportRecipient) => {
    try {
      await upsertReportRecipient({
        email: rec.email,
        fullName: rec.fullName,
        department: rec.department,
        scope: rec.scope,
        frequency: rec.frequency,
        preferredFormat: rec.preferredFormat,
        active: !rec.active,
        isUpdate: true,
      });
      await onRefresh();
    } catch {
      setNotice({ type: 'err', text: 'Không thể cập nhật trạng thái.' });
    }
  };

  const handleDeleteRecipient = async (recipientId: string) => {
    try {
      await deleteReportRecipient(recipientId);
      setConfirmDeleteId(null);
      await onRefresh();
      setNotice({ type: 'ok', text: 'Đã xóa email khỏi danh sách nhận báo cáo.' });
    } catch {
      setNotice({ type: 'err', text: 'Không thể xóa email.' });
    }
  };

  const resetAccountForm = () => {
    setEditingId(null);
    setAccEmail('');
    setAccName('');
    setAccRole('guard');
    setAccShift('morning');
    setAccIps('');
    setAccActive(true);
    setAccPhone('');
    setAccPassword('');
  };

  const handleEditAccount = (g: GuardRosterEntry) => {
    setEditingId(g.rosterId);
    setAccEmail(g.email);
    setAccName(g.fullName);
    setAccRole(g.role ?? 'guard');
    setAccShift(g.assignedShift);
    setAccIps(g.allowedIps ?? '');
    setAccActive(g.active);
    setAccPhone(g.phone ?? '');
    setAccPassword('');
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = accEmail.trim().toLowerCase();
    const cleanPhone = accPhone.trim();
    if (!accName.trim() || (!editingId && !cleanEmail && !cleanPhone)) {
      setNotice({ type: 'err', text: 'Vui lòng nhập họ tên và ít nhất email hoặc số điện thoại.' });
      return;
    }
    if (cleanEmail && !cleanEmail.includes('@')) {
      setNotice({ type: 'err', text: 'Email không hợp lệ.' });
      return;
    }
    if (!editingId && !cleanEmail && accPassword.length < 8) {
      setNotice({ type: 'err', text: 'Tài khoản chỉ có số điện thoại cần mật khẩu ban đầu (tối thiểu 8 ký tự).' });
      return;
    }
    const who = cleanEmail || cleanPhone;

    setSavingGuard(true);
    setNotice(null);
    try {
      if (editingId) {
        await updateUserAccount(editingId, {
          fullName: accName.trim(),
          role: accRole,
          assignedShift: accShift,
          active: accActive,
          allowedIps: accIps,
          phone: cleanPhone,
          ...(accPassword ? { password: accPassword } : {}),
        });
        setNotice({
          type: 'ok',
          text: accPassword
            ? `Đã cập nhật tài khoản ${who} và đặt mật khẩu mới.`
            : `Đã cập nhật tài khoản ${who}.`,
        });
      } else {
        const created = await upsertGuardRoster({
          email: cleanEmail,
          fullName: accName.trim(),
          role: accRole,
          assignedShift: accShift,
          active: true,
          allowedIps: accIps,
          phone: cleanPhone,
          ...(accPassword ? { password: accPassword } : {}),
        });
        setNotice({
          type: 'ok',
          text: created.inviteLink
            ? `Đã tạo ${labelRole(accRole).toLowerCase()} ${who} và gửi email mời đặt mật khẩu.`
            : accPassword
              ? `Đã tạo ${labelRole(accRole).toLowerCase()} ${who}. Báo cho người dùng đăng nhập bằng ${cleanPhone ? 'số điện thoại' : 'email'} và mật khẩu vừa đặt.`
              : `Email ${cleanEmail} đã có tài khoản — đã cập nhật thông tin.`,
        });
      }
      resetAccountForm();
      await onRefresh();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không thể lưu tài khoản.' });
    } finally {
      setSavingGuard(false);
    }
  };

  const handleResendInvite = async (g: GuardRosterEntry) => {
    setNotice(null);
    try {
      const res = await resendUserInvite(g.rosterId);
      if (res.emailed) {
        setNotice({ type: 'ok', text: `Đã gửi lại email mời tới ${g.email}.` });
      } else {
        // SMTP not configured: show the link so the admin can send it via Zalo.
        setNotice({ type: 'ok', text: `SMTP chưa cấu hình. Gửi link này cho ${g.email}: ${res.inviteLink}` });
      }
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không thể gửi lại email mời.' });
    }
  };

  const handleDeleteGuard = async (rosterId: string) => {
    try {
      await deleteGuardRoster(rosterId);
      setConfirmDeleteId(null);
      if (editingId === rosterId) resetAccountForm();
      await onRefresh();
      setNotice({ type: 'ok', text: 'Đã xóa tài khoản.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Không thể xóa tài khoản.' });
    }
  };

  return (
    <div className="space-y-6 pb-20 lg:pb-10">
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setActiveTab('recipients');
              setNotice(null);
            }}
            className={`min-h-[38px] px-4 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'recipients'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            Email nhận báo cáo ({recipients.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('guards');
              setNotice(null);
            }}
            className={`min-h-[38px] px-4 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'guards'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Tài khoản & phân ca ({roster.length})
          </button>
        </div>

        <p className="text-xs text-slate-500">
          Phân quyền và giới hạn IP được kiểm tra trên máy chủ ở mọi lần truy cập.
        </p>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs font-medium ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {notice.text}
        </div>
      )}

      {activeTab === 'recipients' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Add Recipient Form */}
          <form
            onSubmit={handleAddRecipient}
            className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900">
                Thêm email được quyền nhận báo cáo
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Người trong danh sách này được phép xem báo cáo tổng hợp trên app (nếu đăng nhập) và tự động có mặt khi chuyển tiếp báo cáo qua Email.
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div className="space-y-1">
                <label htmlFor="rec-email" className="block font-medium text-slate-700">
                  Địa chỉ Email *
                </label>
                <input
                  id="rec-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="truongbp.ha@congty.vn"
                  className="w-full min-h-[40px] px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="rec-name" className="block font-medium text-slate-700">
                  Họ và tên *
                </label>
                <input
                  id="rec-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nguyễn Thị Lan"
                  className="w-full min-h-[40px] px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="rec-dept" className="block font-medium text-slate-700">
                  Chức vụ / Phòng ban
                </label>
                <input
                  id="rec-dept"
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="Trưởng BP H&A / Ban Quản lý"
                  className="w-full min-h-[40px] px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="rec-scope" className="block font-medium text-slate-700">
                  Phạm vi phân quyền xem
                </label>
                <select
                  id="rec-scope"
                  value={scope}
                  onChange={(e) => setScope(e.target.value as RecipientScope)}
                  className="w-full min-h-[40px] px-3 py-2 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="all">Tất cả báo cáo ca ngày & ca tối</option>
                  <option value="issues_only">Chỉ báo cáo có phát sinh bất thường</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="rec-freq" className="block font-medium text-slate-700">
                    Tần suất nhận
                  </label>
                  <select
                    id="rec-freq"
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as RecipientFrequency)}
                    className="w-full min-h-[40px] px-2.5 py-2 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="daily">Hàng ngày</option>
                    <option value="weekly">Hàng tuần</option>
                    <option value="monthly">Hàng tháng</option>
                    <option value="instant_issue">Ngay khi có sự cố</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="rec-fmt" className="block font-medium text-slate-700">
                    Định dạng file
                  </label>
                  <select
                    id="rec-fmt"
                    value={preferredFormat}
                    onChange={(e) => setPreferredFormat(e.target.value as ExportFormat)}
                    className="w-full min-h-[40px] px-2.5 py-2 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="pdf">PDF</option>
                    <option value="image">Hình ảnh PNG</option>
                    <option value="both">PDF + PNG</option>
                  </select>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingRecipient}
              className="w-full min-h-[44px] px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              {savingRecipient ? 'Đang lưu...' : 'Thêm người nhận báo cáo'}
            </button>
          </form>

          {/* Recipients Table */}
          <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-slate-500" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Danh sách email được phân quyền nhận báo cáo
                </h3>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {recipients.filter((r) => r.active).length} đang hoạt động
              </span>
            </div>

            {recipients.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <p className="text-sm font-medium text-slate-900">Chưa có email người nhận nào</p>
                <p className="text-xs text-slate-500">
                  Thêm email Trưởng BP H&A hoặc Ban Quản lý ở khung bên trái để phân quyền nhận báo cáo.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-3 px-4 font-semibold">Người nhận</th>
                      <th className="py-3 px-4 font-semibold">Phạm vi quyền</th>
                      <th className="py-3 px-4 font-semibold">Tần suất · File</th>
                      <th className="py-3 px-4 font-semibold">Trạng thái</th>
                      <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recipients.map((r) => (
                      <tr key={r.recipientId} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{r.fullName}</p>
                          <p className="text-slate-500 font-mono text-[11px]">
                            {r.email}
                            {r.department ? ` · ${r.department}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                          {labelRecipientScope(r.scope)}
                        </td>
                        <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                          {labelRecipientFrequency(r.frequency)} · {labelExportFormat(r.preferredFormat)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleToggleRecipientActive(r)}
                            className={`text-xs font-medium hover:underline cursor-pointer ${
                              r.active ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {r.active ? 'Đang nhận' : 'Tạm ngưng'}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {confirmDeleteId === r.recipientId ? (
                            <span className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleDeleteRecipient(r.recipientId)}
                                className="text-red-700 font-semibold hover:underline cursor-pointer"
                              >
                                Xác nhận xóa
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-slate-500 hover:text-slate-900 cursor-pointer"
                              >
                                Hủy
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(r.recipientId)}
                              className="inline-flex items-center gap-1 text-red-700 hover:underline cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Xóa
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Accounts tab: guards, admins, recipients + per-user IP allowlist */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveAccount}
            className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-900">
                {editingId ? 'Sửa tài khoản' : 'Thêm tài khoản'}
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                {editingId
                  ? 'Email không đổi được. Để trống danh sách IP nếu cho phép truy cập từ mọi nơi.'
                  : 'Cần email hoặc số điện thoại. Có email + để trống mật khẩu: hệ thống gửi email mời. Chỉ có số điện thoại: đặt mật khẩu ban đầu rồi báo cho bảo vệ.'}
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div className="space-y-1">
                <label htmlFor="acc-email" className="block font-medium text-slate-700">
                  Email {editingId ? '' : '(không bắt buộc nếu có SĐT)'}
                </label>
                <input
                  id="acc-email"
                  type="email"
                  disabled={Boolean(editingId)}
                  value={accEmail}
                  onChange={(e) => setAccEmail(e.target.value)}
                  placeholder="baove01@example.com"
                  className="w-full min-h-[40px] px-3 py-2 text-base sm:text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:text-slate-500"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="acc-name" className="block font-medium text-slate-700">
                  Họ và tên *
                </label>
                <input
                  id="acc-name"
                  type="text"
                  required
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="Bảo vệ Test 01"
                  className="w-full min-h-[40px] px-3 py-2 text-base sm:text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="acc-phone" className="block font-medium text-slate-700">
                    Số điện thoại
                  </label>
                  <input
                    id="acc-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    value={accPhone}
                    onChange={(e) => setAccPhone(e.target.value)}
                    placeholder="0912345678"
                    className="w-full min-h-[40px] px-3 py-2 text-base sm:text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="acc-password" className="block font-medium text-slate-700">
                    {editingId ? 'Đặt mật khẩu mới' : 'Mật khẩu ban đầu'}
                  </label>
                  <input
                    id="acc-password"
                    type="password"
                    autoComplete="new-password"
                    value={accPassword}
                    onChange={(e) => setAccPassword(e.target.value)}
                    placeholder={editingId ? 'Để trống = giữ nguyên' : 'Tối thiểu 8 ký tự'}
                    className="w-full min-h-[40px] px-3 py-2 text-base sm:text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <p className="-mt-1 text-[11px] text-slate-500 leading-relaxed">
                Bảo vệ đăng nhập bằng số điện thoại + mật khẩu (không cần OTP). Quên mật khẩu: quản trị viên đặt mật khẩu mới ở đây.
              </p>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="acc-role" className="block font-medium text-slate-700">
                    Vai trò
                  </label>
                  <select
                    id="acc-role"
                    value={accRole}
                    disabled={editingId === user?.uid}
                    onChange={(e) => setAccRole(e.target.value as UserRole)}
                    className="w-full min-h-[40px] px-2.5 py-2 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:text-slate-500"
                  >
                    <option value="guard">Bảo vệ</option>
                    <option value="admin">Quản trị viên</option>
                    <option value="recipient">Người nhận báo cáo</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="acc-shift" className="block font-medium text-slate-700">
                    Ca trực
                  </label>
                  <select
                    id="acc-shift"
                    value={accShift}
                    disabled={accRole !== 'guard'}
                    onChange={(e) => setAccShift(e.target.value as AssignedShift)}
                    className="w-full min-h-[40px] px-2.5 py-2 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:text-slate-400"
                  >
                    <option value="morning">Ca ngày (A)</option>
                    <option value="evening">Ca tối (B)</option>
                    <option value="both">Cả hai ca</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="acc-ips" className="block font-medium text-slate-700">
                    IP được phép truy cập
                  </label>
                  {clientIp && (
                    <button
                      type="button"
                      onClick={() =>
                        setAccIps((v) => (v.split(/[\s,;]+/).includes(clientIp) ? v : [v.trim(), clientIp].filter(Boolean).join(', ')))
                      }
                      className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      + Thêm IP của tôi
                    </button>
                  )}
                </div>
                <textarea
                  id="acc-ips"
                  rows={3}
                  value={accIps}
                  onChange={(e) => setAccIps(e.target.value)}
                  placeholder="Để trống = mọi IP. Ví dụ: 113.161.10.20, 192.168.1.0/24"
                  className="w-full px-3 py-2 text-base sm:text-sm font-mono text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  IP lẻ hoặc dải CIDR, cách nhau bằng dấu phẩy / xuống dòng.
                  {clientIp ? ` IP hiện tại của bạn: ${clientIp}.` : ''}
                </p>
              </div>

              {editingId && (
                <label className="flex items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    checked={accActive}
                    disabled={editingId === user?.uid}
                    onChange={(e) => setAccActive(e.target.checked)}
                  />
                  Tài khoản đang hoạt động
                </label>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={savingGuard}
                className="flex-1 min-h-[44px] px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <UserCheck className="w-4 h-4" />
                {savingGuard ? 'Đang lưu...' : editingId ? 'Lưu thay đổi' : accPassword || !accEmail.trim() ? 'Tạo tài khoản' : 'Thêm & gửi email mời'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetAccountForm}
                  className="min-h-[44px] px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Hủy
                </button>
              )}
            </div>
          </form>

          <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Danh sách tài khoản</h3>
              <span className="text-xs font-mono text-slate-500">
                {roster.filter((g) => g.role === 'admin').length} quản trị · {roster.length} tài khoản
              </span>
            </div>

            {roster.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">Chưa có tài khoản nào.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-3 px-4 font-semibold">Tài khoản</th>
                      <th className="py-3 px-4 font-semibold">Vai trò · Ca</th>
                      <th className="py-3 px-4 font-semibold">IP được phép</th>
                      <th className="py-3 px-4 font-semibold">Đăng nhập gần nhất</th>
                      <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {roster.map((g) => (
                      <tr key={g.rosterId} className={`hover:bg-slate-50 ${g.active ? '' : 'opacity-60'}`}>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">
                            {g.fullName}
                            {g.rosterId === user?.uid && <span className="ml-1.5 text-[11px] font-normal text-slate-500">(bạn)</span>}
                          </p>
                          {g.email && <p className="text-slate-500 font-mono text-[11px]">{g.email}</p>}
                          {g.phone && <p className="text-slate-500 font-mono text-[11px]">☎ {g.phone}</p>}
                          {!g.active && <p className="text-[11px] text-red-700">Đã khóa</p>}
                          {g.active && g.hasPassword === false && (
                            <p className="text-[11px] text-amber-700">Chưa kích hoạt (chưa đặt mật khẩu)</p>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              g.role === 'admin'
                                ? 'bg-slate-900 text-white'
                                : g.role === 'recipient'
                                  ? 'bg-blue-50 text-blue-800'
                                  : 'bg-emerald-50 text-emerald-800'
                            }`}
                          >
                            {labelRole(g.role)}
                          </span>
                          {(g.role ?? 'guard') === 'guard' && (
                            <p className="mt-1 text-slate-600">{labelAssignedShift(g.assignedShift)}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-700 max-w-[200px] break-words">
                          {g.allowedIps ? g.allowedIps : <span className="font-sans text-slate-400">Mọi IP</span>}
                        </td>
                        <td className="py-3 px-4 text-[11px] text-slate-500 whitespace-nowrap">
                          {g.lastLoginAt ? (
                            <>
                              {new Date(g.lastLoginAt).toLocaleString('vi-VN')}
                              <br />
                              <span className="font-mono">{g.lastLoginIp}</span>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {confirmDeleteId === g.rosterId ? (
                            <span className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleDeleteGuard(g.rosterId)}
                                className="text-red-700 font-semibold hover:underline cursor-pointer"
                              >
                                Xác nhận xóa
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-slate-500 hover:text-slate-900 cursor-pointer"
                              >
                                Hủy
                              </button>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => handleEditAccount(g)}
                                className="inline-flex items-center gap-1 text-slate-700 hover:underline cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                Sửa
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setHistoryUser({ id: g.rosterId, label: g.fullName || g.email || g.phone || '' })
                                }
                                className="inline-flex items-center gap-1 text-slate-700 hover:underline cursor-pointer"
                              >
                                <History className="w-3.5 h-3.5" />
                                Lịch sử
                              </button>
                              {g.hasPassword === false && g.email && (
                                <button
                                  type="button"
                                  onClick={() => handleResendInvite(g)}
                                  className="inline-flex items-center gap-1 text-blue-700 hover:underline cursor-pointer"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  Gửi lại mời
                                </button>
                              )}
                              {g.rosterId !== user?.uid && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(g.rosterId)}
                                  className="inline-flex items-center gap-1 text-red-700 hover:underline cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Xóa
                                </button>
                              )}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SMTP Test & Email Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Cấu hình SMTP & Nhật ký gửi email</h3>
            <p className="text-xs text-slate-500">Hiển thị 20 lần gửi email gần nhất từ máy chủ.</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadLogs}
              className="min-h-[40px] px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Làm mới
            </button>
            <button
              type="button"
              disabled={testingSmtp}
              onClick={handleTestSmtp}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              {testingSmtp ? 'Đang gửi thử...' : 'Gửi email thử'}
            </button>
          </div>
        </div>

        {smtpNotice && (
          <div className="mx-6 mt-4 px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800">
            {smtpNotice}
          </div>
        )}

        {emailLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Chưa có nhật ký gửi email nào.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4 font-semibold">Thời gian</th>
                  <th className="py-2.5 px-4 font-semibold">Người nhận</th>
                  <th className="py-2.5 px-4 font-semibold">Tiêu đề</th>
                  <th className="py-2.5 px-4 font-semibold">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {emailLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString('vi-VN')}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700">{log.to_email}</td>
                    <td className="py-2.5 px-4 text-slate-700 max-w-xs truncate">{log.subject}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          log.status === 'sent'
                            ? 'text-emerald-700'
                            : log.status === 'skipped'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                        title={log.error || undefined}
                      >
                        {log.status === 'sent'
                          ? 'Đã gửi'
                          : log.status === 'skipped'
                            ? 'Bỏ qua'
                            : 'Lỗi'}
                      </span>
                      {log.error && (
                        <span className="ml-1.5 text-[11px] text-slate-400">({log.error})</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {historyUser && (
        <ActivityLogModal
          userId={historyUser.id}
          userLabel={historyUser.label}
          onClose={() => setHistoryUser(null)}
        />
      )}
    </div>
  );
}

function labelRole(role: UserRole | undefined): string {
  if (role === 'admin') return 'Quản trị viên';
  if (role === 'recipient') return 'Người nhận báo cáo';
  return 'Bảo vệ';
}
