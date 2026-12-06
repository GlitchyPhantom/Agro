import React from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("ErrorBoundary caught error:", error, errorInfo);
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0a0f0d] flex items-center justify-center p-6 text-white">
          <div className="max-w-md w-full glass-card p-8 rounded-2xl border border-red-500/20 text-center">
            <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center mx-auto mb-4 text-red-400">
              <AlertCircle className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-bold font-[Outfit] text-white mb-2">
              Display Refresh Needed
            </h2>
            <p className="text-gray-400 text-sm mb-6 leading-relaxed">
              A translation or layout update occurred. Click reload to refresh the view safely.
            </p>
            <button
              onClick={this.handleReload}
              className="btn-primary w-full py-3 px-6 text-sm flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" /> Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

