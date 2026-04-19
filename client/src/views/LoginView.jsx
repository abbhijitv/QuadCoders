const roles = [
  {
    id: "dispatcher",
    title: "Dispatcher",
    focus: "Smart dispatch, driver assignment, customer exceptions, and invoice readiness",
    metrics: ["2 min triage", "HOS-aware ranking", "Billing queue"]
  },
  {
    id: "driver",
    title: "Driver",
    focus: "Load handoff, truck-safe route, safety alerts, and BOL/POD capture",
    metrics: ["Route ready", "Docs upload", "HOS context"]
  },
  {
    id: "safety",
    title: "Safety",
    focus: "Fatigue, HOS, ETA drift, route deviation, and compliance action plans",
    metrics: ["Risk scan", "Alert audit", "Compliance status"]
  }
];

export default function LoginView({
  onLogin,
  authEnabled = false,
  authStatus = "",
  onResetDemoRole
}) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto flex min-h-screen w-full max-w-3xl items-center px-6 py-10">
        <section className="w-full">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">FleetPulse AI</p>
              <h2 className="mt-3 text-3xl font-semibold text-slate-900">Choose your role</h2>
              <p className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-700">
                {authEnabled
                  ? "InsForge OAuth enabled. Choose a role to authenticate."
                  : "Demo role login active. Add InsForge env vars to enable OAuth."}
              </p>
              {authStatus ? (
                <p className="mt-2 text-xs text-slate-500" aria-live="polite">
                  {authStatus}
                </p>
              ) : null}
              {authEnabled ? (
                <button
                  type="button"
                  onClick={onResetDemoRole}
                  className="mt-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Reset Role
                </button>
              ) : null}
            </div>

            <div className="mt-6 space-y-4">
              {roles.map((role) => (
              <button
                key={role.id}
                onClick={() => onLogin(role.id)}
                className="w-full rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-indigo-300 hover:bg-slate-50"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-lg font-semibold text-slate-900">
                      {role.title} Login
                    </p>
                  </div>
                  <span className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white">
                    {authEnabled ? "OAuth" : "Enter"}
                  </span>
                </div>
                <p className="mt-3 text-sm text-slate-500">{role.focus}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {role.metrics.map((metric) => (
                    <span key={metric} className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">
                      {metric}
                    </span>
                  ))}
                </div>
              </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
