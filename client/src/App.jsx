import { useEffect, useState } from "react";
import { getDashboard } from "./api";
import AccessibilityPanel from "./components/AccessibilityPanel";
import Navbar from "./components/Navbar";
import DispatcherView from "./views/DispatcherView";
import DriverView from "./views/DriverView";
import LoginView from "./views/LoginView";
import SafetyView from "./views/SafetyView";
import {
  INSFORGE_AUTH_MESSAGE_KEY,
  insforgeEnabled,
  resetInsForgeDemoRole,
  restoreInsForgeSession,
  signOutInsForge,
  startInsForgeOAuth
} from "./lib/insforge";

const roleLabels = {
  dispatcher: "Dispatcher",
  driver: "Driver",
  safety: "Safety"
};

const workflowStateKey = "fleetpulse.workflowState";

function readWorkflowState() {
  try {
    return JSON.parse(window.sessionStorage.getItem(workflowStateKey) || "{}");
  } catch {
    return {};
  }
}

function clearWorkflowState() {
  window.sessionStorage.removeItem(workflowStateKey);
}

function isInvalidInsForgeKeyError(error) {
  return (
    error?.detail?.status === "invalid_api_key" ||
    error?.status === "invalid_api_key" ||
    error?.code === "invalid_api_key" ||
    /invalid api key/i.test(error?.message || "")
  );
}

export default function App() {
  const savedWorkflow = readWorkflowState();
  const [loggedInRole, setLoggedInRole] = useState(null);
  const [currentView, setCurrentView] = useState("dispatcher");
  const [phase, setPhase] = useState(savedWorkflow.phase || "new");
  const [assignedDriverId, setAssignedDriverId] = useState(savedWorkflow.assignedDriverId || null);
  const [recommendation, setRecommendation] = useState(savedWorkflow.recommendation || null);
  const [selectedTrip, setSelectedTrip] = useState(savedWorkflow.selectedTrip || null);
  const [localDrivers, setLocalDrivers] = useState([]);
  const [uploadedDocs, setUploadedDocs] = useState(savedWorkflow.uploadedDocs || {});
  const [billingStatus, setBillingStatus] = useState(savedWorkflow.billingStatus || "not_started");
  const [textSize, setTextSize] = useState("normal");
  const [highContrast, setHighContrast] = useState(false);
  const [colorBlind, setColorBlind] = useState(false);
  const [baseDashboard, setBaseDashboard] = useState({
    drivers: [],
    trips: [],
    selectedTrip: null,
    recommendations: [],
    dispatcherAlerts: [],
    safetyAlerts: [],
    docs: []
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [authStatus, setAuthStatus] = useState("");
  const dashboard = {
    ...baseDashboard,
    drivers: [...baseDashboard.drivers, ...localDrivers]
  };

  async function refresh() {
    try {
      setError("");
      const data = await getDashboard();
      setBaseDashboard({
        ...data,
        selectedTrip: selectedTrip || data.selectedTrip
      });
      setRecommendation((current) => current);
    } catch (err) {
      setError(err.message || "Failed to load NavPro data");
    } finally {
      setLoading(false);
    }
  }

  function handleLogin(role) {
    setLoggedInRole(role);
    setCurrentView(role);
  }

  async function handleInsForgeLogin(role) {
    if (!insforgeEnabled) {
      handleLogin(role);
      return;
    }

    try {
      setAuthStatus("Redirecting to InsForge OAuth...");
      await startInsForgeOAuth(role);
    } catch (err) {
      if (isInvalidInsForgeKeyError(err)) {
        setAuthStatus("InsForge API key is invalid, using demo role login for now.");
        handleLogin(role);
        return;
      }

      setAuthStatus(err.message || "InsForge OAuth failed");
    }
  }

  function handleRoleTransition(nextView) {
    if (nextView === loggedInRole) {
      setCurrentView(nextView);
    }
  }

  async function handleLogout() {
    await signOutInsForge();
    setLoggedInRole(null);
    setCurrentView("dispatcher");
    setAuthStatus("");
  }

  async function handleResetDemoRole() {
    try {
      await resetInsForgeDemoRole();
      clearWorkflowState();
      setPhase("new");
      setAssignedDriverId(null);
      setRecommendation(null);
      setSelectedTrip(null);
      setUploadedDocs({});
      setBillingStatus("not_started");
      setLoggedInRole(null);
      setCurrentView("dispatcher");
      setAuthStatus("Demo role reset. Choose a role and authenticate again.");
    } catch (err) {
      setAuthStatus(err.message || "Could not reset demo role");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    async function restoreSession() {
      try {
        const storedMessage = window.localStorage.getItem(INSFORGE_AUTH_MESSAGE_KEY);
        if (storedMessage) {
          setAuthStatus(storedMessage);
          window.localStorage.removeItem(INSFORGE_AUTH_MESSAGE_KEY);
        }

        const restored = await restoreInsForgeSession();
        if (restored?.role && roleLabels[restored.role]) {
          setLoggedInRole(restored.role);
          setCurrentView(restored.role);
          setAuthStatus("InsForge OAuth session restored");
        }
      } catch (err) {
        setAuthStatus(
          isInvalidInsForgeKeyError(err)
            ? "InsForge API key is invalid, using demo role login for now."
            : err.message || "InsForge OAuth restore failed"
        );
      }
    }

    restoreSession();
  }, []);

  useEffect(() => {
    const intervalId = window.setInterval(refresh, 30000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    document.documentElement.style.fontSize =
      textSize === "xlarge" ? "20px" : textSize === "large" ? "18px" : "16px";
  }, [textSize]);

  useEffect(() => {
    window.sessionStorage.setItem(
      workflowStateKey,
      JSON.stringify({
        phase,
        assignedDriverId,
        recommendation,
        selectedTrip,
        uploadedDocs,
        billingStatus
      })
    );
  }, [phase, assignedDriverId, recommendation, selectedTrip, uploadedDocs, billingStatus]);

  const accessibilityClass = [
    highContrast ? "access-high-contrast" : "",
    colorBlind ? "access-colorblind" : ""
  ]
    .filter(Boolean)
    .join(" ");
  const accessibilityPanel = (
    <AccessibilityPanel
      textSize={textSize}
      setTextSize={setTextSize}
      highContrast={highContrast}
      setHighContrast={setHighContrast}
      colorBlind={colorBlind}
      setColorBlind={setColorBlind}
    />
  );
  if (!loggedInRole) {
    return (
      <div className={`relative ${accessibilityClass}`}>
        <div className="absolute right-4 top-4 z-[70]">
          {accessibilityPanel}
        </div>
        <LoginView
          onLogin={handleInsForgeLogin}
          authEnabled={insforgeEnabled}
          authStatus={authStatus}
          onResetDemoRole={handleResetDemoRole}
        />
      </div>
    );
  }

  return (
    <div className={`min-h-screen bg-slate-50 text-slate-900 ${accessibilityClass}`}>
      <Navbar
        userRole={roleLabels[loggedInRole]}
        onLogout={handleLogout}
        accessibilitySlot={accessibilityPanel}
        theme="light"
      />

      <main className="max-w-7xl mx-auto px-6 py-6">
        {loading ? (
          <p className="text-slate-400">Loading NavPro data...</p>
        ) : error ? (
          <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-red-200">
            {error}
          </div>
        ) : (
          <>
            {currentView === "dispatcher" && (
              <DispatcherView
                dashboard={dashboard}
                phase={phase}
                setPhase={setPhase}
                recommendation={recommendation}
                setRecommendation={setRecommendation}
                selectedTrip={selectedTrip}
                setSelectedTrip={setSelectedTrip}
                assignedDriverId={assignedDriverId}
                setAssignedDriverId={setAssignedDriverId}
                uploadedDocs={uploadedDocs}
                setUploadedDocs={setUploadedDocs}
                billingStatus={billingStatus}
                setBillingStatus={setBillingStatus}
                setCurrentView={handleRoleTransition}
              />
            )}
            {currentView === "driver" && (
              <DriverView
                dashboard={dashboard}
                phase={phase}
                setPhase={setPhase}
                selectedTrip={selectedTrip}
                assignedDriverId={assignedDriverId}
                userRole={loggedInRole}
                uploadedDocs={uploadedDocs}
                setUploadedDocs={setUploadedDocs}
                billingStatus={billingStatus}
                setBillingStatus={setBillingStatus}
                setCurrentView={handleRoleTransition}
              />
            )}
            {currentView === "safety" && (
              <SafetyView
                dashboard={dashboard}
                phase={phase}
                setPhase={setPhase}
                selectedTrip={selectedTrip}
                assignedDriverId={assignedDriverId}
                setCurrentView={handleRoleTransition}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
