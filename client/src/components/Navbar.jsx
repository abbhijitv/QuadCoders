export default function Navbar({
  userRole,
  onLogout,
  accessibilitySlot = null,
  theme = "dark"
}) {
  const light = theme === "light";
  return (
    <div
      className={`flex flex-col gap-4 px-6 py-4 border-b md:flex-row md:items-center md:justify-between ${
        light ? "border-slate-200 bg-white shadow-sm" : "border-slate-800 bg-slate-900"
      }`}
    >
      <div>
        <h1 className={light ? "text-2xl font-bold text-slate-900" : "text-2xl font-bold text-white"}>FleetPulse AI</h1>
        {!userRole ? (
          <p className={light ? "text-slate-500 text-sm" : "text-slate-400 text-sm"}>AI layer on top of NavPro</p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-start gap-2">
        <span
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${
            light ? "bg-indigo-600 text-white" : "bg-cyan-500 text-slate-950"
          }`}
        >
          {userRole}
        </span>
        <button
          onClick={onLogout}
          className={`rounded-lg border px-4 py-2 text-sm font-semibold ${
            light
              ? "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              : "border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800"
          }`}
        >
          Logout
        </button>
        {accessibilitySlot}
      </div>
    </div>
  );
}
