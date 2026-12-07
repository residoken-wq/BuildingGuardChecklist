import React, { useState } from 'react';
import { ArrowLeft, Clock, FileText, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { ORIGINAL_CHECKLIST_PDF_URL, SHIFT_DEFINITIONS } from '../constants/checklist';
import { useAuth } from '../context/AuthContext';

export function AuthGate() {
  const { login, requestPasswordReset, authError } = useAuth();
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    try {
      await login(email.trim(), password);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    setForgotError(null);
    setForgotMessage(null);
    try {
      const msg = await requestPasswordReset(email.trim());
      setForgotMessage(msg);
    } catch (err) {
      setForgotError(err instanceof Error ? err.message : 'Có lỗi xảy ra.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            An Ninh Ca Trực
          </span>
          <a
            href={ORIGINAL_CHECKLIST_PDF_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-4 h-4" />
            Biểu mẫu PDF gốc
          </a>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-medium text-blue-700 tracking-wide">
                Hệ thống kiểm tra an ninh tòa nhà · 2 ca trực mỗi ngày
              </p>
              <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
                Checklist kiểm tra của Bảo vệ & Tổng hợp báo cáo ca trực
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                Ghi nhận thời gian hoàn thành từng hạng mục, đính kèm ảnh hiện trường khi có bất thường, tổng hợp theo ngày/tuần/tháng và xuất báo cáo PDF hoặc hình ảnh cho Ban Quản lý.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-900">Ca Ngày · Phần A</span>
                  <span className="font-mono tabular-nums">Hạn 08:00</span>
                </div>
                <p className="text-sm font-medium text-slate-900">
                  {SHIFT_DEFINITIONS.morning.fullTitle}
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {SHIFT_DEFINITIONS.morning.scheduleRule} · 8 hạng mục kiểm tra sân thượng đến tầng hầm B1.
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-900">Ca Tối · Phần B</span>
                  <span className="font-mono tabular-nums">Hạn 23:00</span>
                </div>
                <p className="text-sm font-medium text-slate-900">
                  {SHIFT_DEFINITIONS.evening.fullTitle}
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {SHIFT_DEFINITIONS.evening.scheduleRule} · 8 hạng mục tắt điện, khóa phòng, niêm phong & hầm B1.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-center order-first lg:order-none">
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-7 space-y-5">
              <div className="space-y-2">
                <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center">
                  {mode === 'login' ? (
                    <ShieldCheck className="w-5 h-5" />
                  ) : (
                    <KeyRound className="w-5 h-5" />
                  )}
                </div>
                <h2 className="text-xl font-semibold text-slate-900">
                  {mode === 'login' ? 'Đăng nhập hệ thống' : 'Quên mật khẩu'}
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {mode === 'login'
                    ? 'Bảo vệ đăng nhập bằng số điện thoại, quản lý đăng nhập bằng email, với mật khẩu do Quản trị viên cấp.'
                    : 'Nhập email tài khoản để nhận liên kết đặt lại mật khẩu. Tài khoản đăng nhập bằng số điện thoại: liên hệ quản trị viên để được đặt lại mật khẩu.'}
                </p>
              </div>

              {mode === 'login' ? (
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  {authError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                      {authError}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="login-email" className="block text-xs font-medium text-slate-700">
                      Email hoặc số điện thoại
                    </label>
                    <input
                      id="login-email"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="0912345678 hoặc ten@example.com"
                      className="w-full min-h-[44px] px-3 py-2.5 text-base border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Mật khẩu
                    </label>
                    <input
                      id="login-password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full min-h-[44px] px-3 py-2.5 text-base border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[48px] px-4 py-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-medium transition-all cursor-pointer"
                  >
                    {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
                  </button>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setForgotMessage(null);
                        setForgotError(null);
                      }}
                      className="min-h-[44px] px-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Quên mật khẩu?
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleForgotSubmit} className="space-y-4">
                  {forgotError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                      {forgotError}
                    </div>
                  )}
                  {forgotMessage && (
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                      {forgotMessage}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-700">
                      Email tài khoản
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="baove@example.com"
                      className="w-full min-h-[44px] px-3 py-2.5 text-base border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[48px] px-4 py-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <Mail className="w-4 h-4" />
                    {submitting ? 'Đang gửi...' : 'Gửi liên kết đặt lại mật khẩu'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Quay lại đăng nhập
                  </button>
                </form>
              )}

              <div className="pt-4 border-t border-slate-100 space-y-2 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Hệ thống tự nhận diện ca trực hiện tại theo khung giờ trực.</span>
                </div>
                <p>
                  Báo cáo sau khi hoàn thành có thể xuất ra file PDF hoặc hình ảnh PNG để gửi cho Ban Quản lý.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
