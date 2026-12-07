import React, { useState } from 'react';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function SetPasswordView({ onDone }: { onDone: () => void }) {
  const { setPasswordWithToken } = useAuth();
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError('Thiếu mã xác thực (token) trong đường dẫn.');
      return;
    }
    if (password.length < 8) {
      setError('Mật khẩu phải có ít nhất 8 ký tự.');
      return;
    }
    if (password !== confirm) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await setPasswordWithToken(token, password);
      if (!result.ok) {
        setError(result.error || 'Không thể đặt mật khẩu.');
        return;
      }
      setSuccess(true);
      setTimeout(() => {
        window.history.replaceState({}, '', '/');
        onDone();
      }, 1200);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4 py-10">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-7 space-y-5">
        <div className="space-y-2">
          <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center">
            {success ? <CheckCircle2 className="w-5 h-5 text-emerald-400" /> : <KeyRound className="w-5 h-5" />}
          </div>
          <h1 className="text-xl font-semibold text-slate-900">Đặt mật khẩu tài khoản</h1>
          <p className="text-sm text-slate-600">
            Tạo mật khẩu mới (tối thiểu 8 ký tự) để đăng nhập vào hệ thống An Ninh Ca Trực.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {success ? (
          <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
            Đặt mật khẩu thành công! Đang chuyển vào hệ thống...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="new-password" className="block text-xs font-medium text-slate-700">
                Mật khẩu mới
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Ít nhất 8 ký tự"
                className="w-full min-h-[44px] px-3 py-2.5 text-base border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="confirm-password" className="block text-xs font-medium text-slate-700">
                Nhập lại mật khẩu
              </label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Nhập lại mật khẩu mới"
                className="w-full min-h-[44px] px-3 py-2.5 text-base border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] px-4 py-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-medium transition-all cursor-pointer"
            >
              {submitting ? 'Đang lưu...' : 'Xác nhận mật khẩu'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
