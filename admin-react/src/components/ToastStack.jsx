export function ToastStack({ toasts }) {
  if (!toasts.length) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div className={`shell-toast shell-toast-${["success", "error"].includes(toast.tone) ? toast.tone : "info"}`} key={toast.id}>
          {toast.message}
        </div>
      ))}
    </div>
  );
}
