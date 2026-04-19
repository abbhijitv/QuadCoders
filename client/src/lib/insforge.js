import { createClient } from "@insforge/sdk";

export const INSFORGE_ROLE_KEY = "fleetpulse.insforge.pendingRole";
export const INSFORGE_ROLE_RESET_KEY = "fleetpulse.insforge.resetNextRole";
export const INSFORGE_AUTH_MESSAGE_KEY = "fleetpulse.insforge.authMessage";

const baseUrl = import.meta.env.VITE_INSFORGE_BASE_URL;
const anonKey = import.meta.env.VITE_INSFORGE_ANON_KEY;

export const insforgeEnabled = Boolean(baseUrl && anonKey);

export const insforge = insforgeEnabled
  ? createClient({
      baseUrl,
      anonKey
    })
  : null;

export async function startInsForgeOAuth(role) {
  if (!insforge) return { skipped: true };

  window.localStorage.setItem(INSFORGE_ROLE_KEY, role);
  const provider = import.meta.env.VITE_INSFORGE_OAUTH_PROVIDER || "google";
  const { error } = await insforge.auth.signInWithOAuth({
    provider,
    redirectTo: `${window.location.origin}${window.location.pathname}`
  });

  if (error) throw error;
  return { skipped: false };
}

export async function restoreInsForgeSession() {
  if (!insforge) return null;

  const current = await insforge.auth.getCurrentUser();
  if (current.error || !current.data?.user) return null;

  const pendingRole = window.localStorage.getItem(INSFORGE_ROLE_KEY);
  const resetNextRole = window.localStorage.getItem(INSFORGE_ROLE_RESET_KEY) === "true";
  const profileRole = current.data.user?.profile?.role;
  const role = profileRole || pendingRole;

  if (pendingRole && resetNextRole) {
    await insforge.auth.setProfile({
      name: current.data.user?.profile?.name || roleName(pendingRole),
      role: pendingRole,
      workspace: roleName(pendingRole)
    });
    window.localStorage.removeItem(INSFORGE_ROLE_KEY);
    window.localStorage.removeItem(INSFORGE_ROLE_RESET_KEY);
    return {
      role: pendingRole,
      user: current.data.user
    };
  }

  if (pendingRole && profileRole && pendingRole !== profileRole) {
    window.localStorage.removeItem(INSFORGE_ROLE_KEY);
    window.localStorage.setItem(
      INSFORGE_AUTH_MESSAGE_KEY,
      "Wrong user for this role. Please try again with the correct account."
    );
    await insforge.auth.signOut();
    const error = new Error("Wrong user for this role. Please try again with the correct account.");
    error.code = "ROLE_MISMATCH";
    throw error;
  }

  if (pendingRole && !profileRole) {
    await insforge.auth.setProfile({
      name: current.data.user?.profile?.name || roleName(pendingRole),
      role: pendingRole,
      workspace: roleName(pendingRole)
    });
    window.localStorage.removeItem(INSFORGE_ROLE_KEY);
  }

  return {
    role,
    user: current.data.user
  };
}

export async function resetInsForgeDemoRole() {
  window.localStorage.setItem(INSFORGE_ROLE_RESET_KEY, "true");
  window.localStorage.setItem(
    INSFORGE_AUTH_MESSAGE_KEY,
    "Demo role reset. Choose a role and authenticate again."
  );
  window.localStorage.removeItem(INSFORGE_ROLE_KEY);
  if (!insforge) return;

  const current = await insforge.auth.getCurrentUser();
  if (current.error || !current.data?.user) {
    return;
  }

  await insforge.auth.setProfile({
    name: current.data.user?.profile?.name || "FleetPulse User",
    role: null,
    workspace: "FleetPulse"
  });
  await insforge.auth.signOut();
}

export async function signOutInsForge() {
  if (!insforge) return;
  await insforge.auth.signOut();
}

function roleName(role) {
  if (role === "dispatcher") return "Dispatcher";
  if (role === "driver") return "Driver";
  if (role === "safety") return "Safety";
  return "FleetPulse User";
}
