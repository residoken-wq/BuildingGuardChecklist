import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isQuota: false };
  }

  static getDerivedStateFromError(error: Error): State {
    const raw = error?.message || 'Đã xảy ra lỗi không mong muốn.';
    const isQuota = raw.toLowerCase().includes('quota exceeded');
    return {
      hasError: true,
      message: raw,
      isQuota,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-red-50 text-red-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="text-base font-semibold text-slate-900">
                {this.state.isQuota
                  ? 'Đã đạt giới hạn truy cập dữ liệu trong ngày'
                  : 'Hệ thống gặp sự cố khi tải dữ liệu'}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {this.state.isQuota
                  ? 'Hạn mức Firestore miễn phí trong ngày đã hết và sẽ tự động làm mới vào ngày hôm sau (00:00 giờ Thái Bình Dương).'
                  : 'Đã xảy ra lỗi quyền truy cập hoặc kết nối dữ liệu. Vui lòng tải lại trang hoặc đăng nhập lại.'}
              </p>
            </div>
          </div>

          <pre className="text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-600 overflow-x-auto max-h-36">
            {this.state.message}
          </pre>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Tải lại ứng dụng
            </button>
          </div>
        </div>
      </div>
    );
  }
}
