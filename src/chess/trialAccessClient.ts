export type TrialRole = 'none' | 'trial' | 'developer';

export interface TrialStatusSnapshot {
  loading: boolean;
  unlocked: boolean;
  role: TrialRole;
  gateEnabled: boolean;
  standaloneDesktop?: boolean;
  expiresAt: number | null;
  label: string | null;
  codeMask: string | null;
}

export interface AdminTrialCodeItem {
  id: string;
  label: string;
  codeMask: string;
  createdAt: number;
  durationHours: number;
  claimed: boolean;
  claimedAt: number | null;
  expiresAt: number | null;
  lastSeenAt: number | null;
  revoked: boolean;
  expired: boolean;
}

// Held strictly in JS runtime memory (never in localStorage or sessionStorage)
// as a cross-origin iframe fallback alongside HttpOnly Partitioned cookies.
let inMemorySessionToken: string | null = null;
let inMemoryDeviceToken: string | null = null;

function buildTrialHeaders(isJsonPost: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ChessAngelTrial',
  };
  if (isJsonPost) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemorySessionToken) {
    headers['Authorization'] = `Bearer ${inMemorySessionToken}`;
  }
  if (inMemoryDeviceToken) {
    headers['X-CA-Device'] = inMemoryDeviceToken;
  }
  return headers;
}

export async function fetchTrialStatus(): Promise<Omit<TrialStatusSnapshot, 'loading'>> {
  const res = await fetch('/api/trial/status', {
    method: 'GET',
    credentials: 'include',
    headers: buildTrialHeaders(false),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Could not verify trial access status.');
  }
  const data = (await res.json()) as {
    unlocked?: boolean;
    role?: TrialRole;
    gateEnabled?: boolean;
    standaloneDesktop?: boolean;
    expiresAt?: number | null;
    label?: string | null;
    codeMask?: string | null;
    deviceToken?: string;
  };
  if (typeof data.deviceToken === 'string' && data.deviceToken.length === 64) {
    inMemoryDeviceToken = data.deviceToken;
  }
  return {
    unlocked: Boolean(data.unlocked),
    role: data.role === 'developer' || data.role === 'trial' ? data.role : 'none',
    gateEnabled: typeof data.gateEnabled === 'boolean' ? data.gateEnabled : true,
    standaloneDesktop: Boolean(data.standaloneDesktop),
    expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : null,
    label: typeof data.label === 'string' ? data.label : null,
    codeMask: typeof data.codeMask === 'string' ? data.codeMask : null,
  };
}

export async function redeemTrialCode(
  code: string,
): Promise<{
  ok: boolean;
  error?: string;
  status?: Omit<TrialStatusSnapshot, 'loading'>;
}> {
  const res = await fetch('/api/trial/redeem', {
    method: 'POST',
    credentials: 'include',
    headers: buildTrialHeaders(true),
    body: JSON.stringify({
      code,
      tzOffsetMin: new Date().getTimezoneOffset(),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    unlocked?: boolean;
    role?: TrialRole;
    gateEnabled?: boolean;
    expiresAt?: number | null;
    label?: string | null;
    codeMask?: string | null;
    sessionToken?: string;
    deviceToken?: string;
  };
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      error: data.error || `Could not activate trial code (HTTP ${res.status}).`,
    };
  }
  if (typeof data.sessionToken === 'string' && data.sessionToken.length === 64) {
    inMemorySessionToken = data.sessionToken;
  }
  if (typeof data.deviceToken === 'string' && data.deviceToken.length === 64) {
    inMemoryDeviceToken = data.deviceToken;
  }
  return {
    ok: true,
    status: {
      unlocked: true,
      role: data.role === 'developer' ? 'developer' : 'trial',
      gateEnabled: typeof data.gateEnabled === 'boolean' ? data.gateEnabled : true,
      expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : null,
      label: typeof data.label === 'string' ? data.label : null,
      codeMask: typeof data.codeMask === 'string' ? data.codeMask : null,
    },
  };
}

export async function submitModalGestureSequence(
  seq: string,
): Promise<Omit<TrialStatusSnapshot, 'loading'> | null> {
  try {
    const res = await fetch('/api/trial/gesture', {
      method: 'POST',
      credentials: 'include',
      headers: buildTrialHeaders(true),
      body: JSON.stringify({
        seq,
        tzOffsetMin: new Date().getTimezoneOffset(),
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      unlocked?: boolean;
      role?: TrialRole;
      gateEnabled?: boolean;
      expiresAt?: number | null;
      sessionToken?: string;
      deviceToken?: string;
    };
    if (!data.ok) return null;
    if (typeof data.sessionToken === 'string' && data.sessionToken.length === 64) {
      inMemorySessionToken = data.sessionToken;
    }
    if (typeof data.deviceToken === 'string' && data.deviceToken.length === 64) {
      inMemoryDeviceToken = data.deviceToken;
    }
    return {
      unlocked: true,
      role: 'developer',
      gateEnabled: typeof data.gateEnabled === 'boolean' ? data.gateEnabled : true,
      expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : null,
      label: null,
      codeMask: null,
    };
  } catch {
    return null;
  }
}

export async function logoutTrialOrDeveloperSession(): Promise<void> {
  try {
    await fetch('/api/trial/logout', {
      method: 'POST',
      credentials: 'include',
      headers: buildTrialHeaders(true),
      body: JSON.stringify({}),
    });
  } finally {
    inMemorySessionToken = null;
  }
}

export async function fetchAdminTrialCodes(): Promise<{
  gateEnabled: boolean;
  codes: AdminTrialCodeItem[];
}> {
  const res = await fetch('/api/trial/admin/codes', {
    method: 'GET',
    credentials: 'include',
    headers: buildTrialHeaders(false),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Failed to load trial codes.');
  }
  const data = (await res.json()) as {
    gateEnabled?: boolean;
    codes?: AdminTrialCodeItem[];
  };
  return {
    gateEnabled: typeof data.gateEnabled === 'boolean' ? data.gateEnabled : true,
    codes: Array.isArray(data.codes) ? data.codes : [],
  };
}

export async function createAdminTrialCode(
  label: string,
  durationHours: number,
): Promise<{ plaintextCode: string; code: AdminTrialCodeItem }> {
  const res = await fetch('/api/trial/admin/create', {
    method: 'POST',
    credentials: 'include',
    headers: buildTrialHeaders(true),
    body: JSON.stringify({ label, durationHours }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    plaintextCode?: string;
    code?: AdminTrialCodeItem;
  };
  if (!res.ok || !data.ok || !data.plaintextCode || !data.code) {
    throw new Error(data.error || 'Could not create trial code.');
  }
  return {
    plaintextCode: data.plaintextCode,
    code: data.code,
  };
}

export async function mutateAdminTrialCode(
  id: string,
  action: 'revoke' | 'reset-device' | 'delete',
): Promise<void> {
  const res = await fetch('/api/trial/admin/revoke', {
    method: 'POST',
    credentials: 'include',
    headers: buildTrialHeaders(true),
    body: JSON.stringify({ id, action }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Action failed.');
  }
}

export async function toggleAdminTrialGate(gateEnabled: boolean): Promise<boolean> {
  const res = await fetch('/api/trial/admin/toggle-gate', {
    method: 'POST',
    credentials: 'include',
    headers: buildTrialHeaders(true),
    body: JSON.stringify({ gateEnabled }),
  });
  if (!res.ok) {
    throw new Error('Could not update gate setting.');
  }
  const data = (await res.json()) as { gateEnabled?: boolean };
  return Boolean(data.gateEnabled);
}

export async function requestDesktopPackageDownloadTicket(devCode: string): Promise<{
  ok: boolean;
  downloadUrl?: string;
  fileName?: string;
  alreadyStandalone?: boolean;
  error?: string;
}> {
  const res = await fetch('/api/download/desktop-package/ticket', {
    method: 'POST',
    credentials: 'include',
    headers: buildTrialHeaders(true),
    body: JSON.stringify({
      devCode,
      tzOffsetMin: new Date().getTimezoneOffset(),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    downloadUrl?: string;
    fileName?: string;
    alreadyStandalone?: boolean;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      alreadyStandalone: Boolean(data.alreadyStandalone),
      error: data.error || 'Could not start desktop package download.',
    };
  }
  return {
    ok: true,
    downloadUrl: data.downloadUrl,
    fileName: data.fileName,
  };
}

export async function requestDesktopAppShutdown(): Promise<boolean> {
  try {
    const res = await fetch('/api/desktop/shutdown', {
      method: 'POST',
      headers: {
        'X-Requested-With': 'ChessAngelDesktop',
        'Content-Type': 'application/json',
      },
      body: '{}',
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}


