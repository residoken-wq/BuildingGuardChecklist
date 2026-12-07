import { Clock, FileText, ShieldCheck } from 'lucide-react';
import { ORIGINAL_CHECKLIST_PDF_URL, SHIFT_DEFINITIONS } from '../constants/checklist';
import { useAuth } from '../context/AuthContext';

export function AuthGate() {
  const { signInWithGoogle, authError } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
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

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-medium text-blue-700 tracking-wide">
                Hệ thống kiểm tra an ninh tòa nhà · 2 ca trực mỗi ngày
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
                Checklist kiểm tra của Bảo vệ & Tổng hợp báo cáo ca trực
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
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

          <div className="lg:col-span-5 flex flex-col justify-center">
            <div className="bg-white border border-slate-200 rounded-xl p-7 space-y-6">
              <div className="space-y-2">
                <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h2 className="text-xl font-semibold text-slate-900">Đăng nhập hệ thống</h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Sử dụng tài khoản Google đã được phân quyền (Bảo vệ trực ca, Quản trị viên hoặc Người nhận báo cáo).
                </p>
              </div>

              {authError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {authError}
                </div>
              )}

              <button
                type="button"
                onClick={signInWithGoogle}
                className="w-full min-h-[48px] px-4 py-3 rounded-lg bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white text-sm font-medium flex items-center justify-center gap-3 transition-all cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 5.04c1.9 0 3.51.64 4.85 1.91l3.6-3.6C18.23 1.29 15.39 0 12 0 7.31 0 3.25 2.69 1.28 6.61l4.22 3.27C6.5 6.95 9.03 5.04 12 5.04z"
                  />
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.7 2.87c2.16-1.99 3.72-4.93 3.72-8.69z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.5 14.12A7.19 7.19 0 0 1 5.12 12c0-.74.13-1.45.38-2.12L1.28 6.61A11.96 11.96 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4.22-3.27z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.7-2.87c-1.08.72-2.45 1.16-4.23 1.16-2.97 0-5.5-1.91-6.5-4.84l-4.22 3.27C3.25 21.31 7.31 24 12 24z"
                  />
                </svg>
                Đăng nhập bằng Google
              </button>

              <div className="pt-4 border-t border-slate-100 space-y-2 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Hệ thống tự nhận diện ca trực hiện tại theo khung giờ trực.</span>
                </div>
                <p>
                  Báo cáo sau khi hoàn thành có thể xuất ra file PDF hoặc hình ảnh PNG để gửi cho người không cài ứng dụng.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
