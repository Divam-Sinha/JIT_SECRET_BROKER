import React, { useEffect, useRef, useState } from "react";
import "./index.css";
// --- Seeded Enterprise Directory (No Public Sign-Up) ---
const COMPANY_USERS = {
  "riya.dev@company.com": {
    email: "riya.dev@company.com",
    name: "Riya Sharma",
    role: "EMPLOYEE",
    team: "Payments Backend",
  },
  "arjun.admin@company.com": {
    email: "arjun.admin@company.com",
    name: "Arjun Verma",
    role: "ADMIN",
    team: "Security & Infra",
  },
};

// --- Mock Helpdesk Ticket Registry (Simulates Jira / Zendesk API) ---
const SUPPORT_TICKETS = {
  "INC-4092": {
    id: "INC-4092",
    status: "OPEN",
    summary: "UPI Rs.1,499 deducted, order ORD-8821 stuck in FAILED",
  },
  "INC-4088": {
    id: "INC-4088",
    status: "OPEN",
    summary: "Staging checkout discount miscalculation on cart API",
  },
  "INC-4075": {
    id: "INC-4075",
    status: "OPEN",
    summary: "Verify read-only reporting rows on staging_app",
  },
  "INC-1001": {
    id: "INC-1001",
    status: "CLOSED",
    summary: "Resolved login timeout from last month (closed ticket)",
  },
};

const TARGET_DATABASES = [
  { id: "staging_app", label: "staging_app (Staging)", env: "STAGING" },
  { id: "prod_payments", label: "prod_payments (Production)", env: "PRODUCTION" },
];

const TTL_OPTIONS = [
  { label: "30 seconds (Fast Demo)", seconds: 30 },
  { label: "15 minutes (Standard)", seconds: 900 },
  { label: "30 minutes (Extended - Sensitive)", seconds: 1800 },
];

// --- Real SHA-256 Helper for Tamper-Evident Audit Chain ---
async function computeSha256(message) {
  if (typeof window !== "undefined" && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(message);
    const digest = await window.crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < message.length; i += 1) {
    hash ^= message.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(64, "0");
}

function generateTempCredentials(email) {
  const handle = email.split("@")[0].replace(/[^a-z0-9]/gi, "").slice(0, 6);
  const suffix = Math.random().toString(36).slice(2, 6);
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
  let password = "";
  for (let i = 0; i < 16; i += 1) {
    password += chars[Math.floor(Math.random() * chars.length)];
  }
  return {
    pgUsername: `jit_${handle}_${suffix}`,
    pgPassword: password,
  };
}

// --- Risk-Based Policy Engine ---
// Replace with backend POST /api/v1/leases evaluation when wiring Node.js
function evaluatePolicy({ targetDb, scope, ttlSeconds, ticketId }) {
  const cleanTicket = ticketId.trim().toUpperCase();
  const ticket = SUPPORT_TICKETS[cleanTicket];

  if (!cleanTicket || !ticket) {
    return {
      decision: "AUTO_DENY",
      risk: "INVALID",
      reason: `Ticket "${cleanTicket || "EMPTY"}" not found in helpdesk registry.`,
    };
  }

  if (ticket.status !== "OPEN") {
    return {
      decision: "AUTO_DENY",
      risk: "INVALID",
      reason: `Ticket ${cleanTicket} is CLOSED. Access requires an active open ticket.`,
    };
  }

  if (ttlSeconds > 3600) {
    return {
      decision: "AUTO_DENY",
      risk: "POLICY_VIOLATION",
      reason: "Requested duration exceeds hard 60-minute ceiling.",
    };
  }

  const isGeneric =
    targetDb === "staging_app" && scope === "READ_ONLY" && ttlSeconds <= 900;

  if (isGeneric) {
    return {
      decision: "AUTO_APPROVE",
      risk: "GENERIC",
      reason: "Valid open ticket + staging read-only + within 15m limit.",
    };
  }

  const triggers = [];
  if (targetDb === "prod_payments") triggers.push("production database");
  if (scope === "READ_WRITE") triggers.push("write permission");
  if (ttlSeconds > 900) triggers.push("TTL over 15 mins");

  return {
    decision: "NEEDS_ADMIN",
    risk: "SENSITIVE",
    reason: `Redirected to Admin queue (${triggers.join(", ")}).`,
  };
}

function formatRemaining(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function App() {
  // Auth state
  const [currentUser, setCurrentUser] = useState(null);
  const [loginEmail, setLoginEmail] = useState("riya.dev@company.com");
  const [loginError, setLoginError] = useState("");

  // Navigation tab
  const [activeTab, setActiveTab] = useState("workspace"); // "workspace" | "audit"

  // Request form state (Employee)
  const [targetDb, setTargetDb] = useState("staging_app");
  const [scope, setScope] = useState("READ_ONLY");
  const [ttlSeconds, setTtlSeconds] = useState(30);
  const [ticketId, setTicketId] = useState("INC-4088");
  const [banner, setBanner] = useState(null);

  // Leases & Live SQL test state
  const [leases, setLeases] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [sqlLogs, setSqlLogs] = useState({}); // { [leaseId]: Array<{ cmd, ok, output }> }

  // Tamper-evident Audit Log state
  const [auditLogs, setAuditLogs] = useState([]);
  const [verifyResult, setVerifyResult] = useState(null);

  const auditQueueRef = useRef(Promise.resolve());
  const lastHashRef = useRef("0".repeat(64));
  const nextSeqRef = useRef(1);
  const expiringIdsRef = useRef(new Set());

  // Append an event to the SHA-256 hash chain sequentially
  const appendAudit = (eventType, actor, leaseId, detail) => {
    auditQueueRef.current = auditQueueRef.current.then(async () => {
      const seq = nextSeqRef.current;
      nextSeqRef.current += 1;
      const timestamp = new Date().toISOString();
      const prevHash = lastHashRef.current;
      const payload = `${seq}|${prevHash}|${eventType}|${actor}|${leaseId}|${detail}|${timestamp}`;
      const currHash = await computeSha256(payload);
      lastHashRef.current = currHash;

      setAuditLogs((prev) => [
        {
          seq,
          eventType,
          actor,
          leaseId,
          detail,
          timestamp,
          prevHash,
          currHash,
        },
        ...prev,
      ]);
      setVerifyResult(null);
    });
    return auditQueueRef.current;
  };

  // 1-second ticker for live TTL countdowns
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Auto-revocation worker (simulates Redis ZSET expiry worker + pg_terminate_backend)
  useEffect(() => {
    const expiredLeases = leases.filter(
      (lease) =>
        lease.status === "ACTIVE" &&
        lease.expiresAt <= now &&
        !expiringIdsRef.current.has(lease.id)
    );

    if (expiredLeases.length === 0) return;

    expiredLeases.forEach((lease) => {
      expiringIdsRef.current.add(lease.id);

      setLeases((prev) =>
        prev.map((item) =>
          item.id === lease.id
            ? {
                ...item,
                status: "EXPIRED",
                pgPassword: null, // Wipe secret from memory
                revokedAt: new Date().toISOString(),
              }
            : item
        )
      );

      setSqlLogs((prev) => ({
        ...prev,
        [lease.id]: [
          ...(prev[lease.id] || []),
          {
            cmd: "[BROKER WORKER] TTL expired -> pg_terminate_backend() & DROP ROLE",
            ok: false,
            output: `FATAL: terminating connection for "${lease.pgUsername}" due to lease expiry.`,
          },
        ],
      }));

      appendAudit(
        "LEASE_AUTO_EXPIRED",
        "worker:redis-ttl",
        lease.id,
        `Dropped role ${lease.pgUsername} on ${lease.targetDb} (ticket ${lease.ticketId})`
      );
    });
  }, [now, leases]);

  // --- Handlers ---
  const handleLogin = (e) => {
    e.preventDefault();
    const user = COMPANY_USERS[loginEmail.trim().toLowerCase()];
    if (!user) {
      setLoginError(
        "Access denied. Only admin-provisioned @company.com accounts can sign in."
      );
      return;
    }
    setLoginError("");
    setCurrentUser(user);
    setBanner(null);
  };

  const quickSwitchRole = () => {
    const nextEmail =
      currentUser.role === "EMPLOYEE"
        ? "arjun.admin@company.com"
        : "riya.dev@company.com";
    setCurrentUser(COMPANY_USERS[nextEmail]);
    setBanner(null);
  };

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    const cleanTicket = ticketId.trim().toUpperCase();
    const policy = evaluatePolicy({
      targetDb,
      scope,
      ttlSeconds,
      ticketId: cleanTicket,
    });
    const leaseId = `lease_${Math.random().toString(36).slice(2, 8)}`;

    await appendAudit(
      "LEASE_REQUESTED",
      currentUser.email,
      leaseId,
      `Target=${targetDb}, Scope=${scope}, TTL=${ttlSeconds}s, Ticket=${cleanTicket || "NONE"}`
    );

    // 1. Invalid / Out-of-policy -> Auto-Deny
    if (policy.decision === "AUTO_DENY") {
      await appendAudit("POLICY_AUTO_DENIED", "policy-engine", leaseId, policy.reason);
      setBanner({ type: "error", text: `Denied: ${policy.reason}` });
      return;
    }

    // 2. Generic (Low Risk) -> Auto-Approve & Mint immediately
    if (policy.decision === "AUTO_APPROVE") {
      const creds = generateTempCredentials(currentUser.email);
      const expiresAt = Date.now() + ttlSeconds * 1000;

      const newLease = {
        id: leaseId,
        requesterEmail: currentUser.email,
        requesterName: currentUser.name,
        targetDb,
        scope,
        ttlSeconds,
        ticketId: cleanTicket,
        ticketSummary: SUPPORT_TICKETS[cleanTicket].summary,
        risk: "GENERIC",
        status: "ACTIVE",
        approvedBy: "policy-engine (Auto)",
        pgUsername: creds.pgUsername,
        pgPassword: creds.pgPassword,
        secretDismissed: false,
        createdAt: new Date().toISOString(),
        expiresAt,
      };

      setLeases((prev) => [newLease, ...prev]);
      await appendAudit(
        "CREDENTIAL_MINTED",
        "policy-engine",
        leaseId,
        `Auto-approved generic request. Minted ${creds.pgUsername} (${scope}) on ${targetDb}`
      );
      setBanner({
        type: "success",
        text: `Generic request auto-approved! Temporary role ${creds.pgUsername} is live.`,
      });
      return;
    }

    // 3. Sensitive (High Risk) -> Redirect to Admin Approval Queue
    const pendingLease = {
      id: leaseId,
      requesterEmail: currentUser.email,
      requesterName: currentUser.name,
      targetDb,
      scope,
      ttlSeconds,
      ticketId: cleanTicket,
      ticketSummary: SUPPORT_TICKETS[cleanTicket].summary,
      risk: "SENSITIVE",
      policyReason: policy.reason,
      status: "PENDING",
      approvedBy: null,
      pgUsername: null,
      pgPassword: null,
      secretDismissed: false,
      createdAt: new Date().toISOString(),
      expiresAt: null,
    };

    setLeases((prev) => [pendingLease, ...prev]);
    await appendAudit("ROUTED_TO_ADMIN", "policy-engine", leaseId, policy.reason);
    setBanner({
      type: "warning",
      text: `Sensitive request locked in PENDING state. Switch to Admin view to review ticket ${cleanTicket}.`,
    });
  };

  const handleAdminApprove = async (lease) => {
    const creds = generateTempCredentials(lease.requesterEmail);
    const expiresAt = Date.now() + lease.ttlSeconds * 1000;

    setLeases((prev) =>
      prev.map((item) =>
        item.id === lease.id
          ? {
              ...item,
              status: "ACTIVE",
              approvedBy: currentUser.email,
              pgUsername: creds.pgUsername,
              pgPassword: creds.pgPassword,
              expiresAt,
            }
          : item
      )
    );

    await appendAudit(
      "ADMIN_APPROVED_AND_MINTED",
      currentUser.email,
      lease.id,
      `Approved ticket ${lease.ticketId}. Minted ${creds.pgUsername} (${lease.scope}) on ${lease.targetDb}`
    );

    setBanner({
      type: "success",
      text: `Approved ${lease.id}. Temporary login ${creds.pgUsername} delivered to ${lease.requesterName}.`,
    });
  };

  const handleAdminDeny = async (lease) => {
    setLeases((prev) =>
      prev.map((item) =>
        item.id === lease.id
          ? { ...item, status: "DENIED", approvedBy: currentUser.email }
          : item
      )
    );

    await appendAudit(
      "ADMIN_DENIED",
      currentUser.email,
      lease.id,
      `Rejected sensitive request for ${lease.targetDb} (ticket ${lease.ticketId})`
    );
  };

  const handleRevoke = async (lease, reasonLabel = "Emergency Kill Switch") => {
    expiringIdsRef.current.add(lease.id);

    setLeases((prev) =>
      prev.map((item) =>
        item.id === lease.id
          ? {
              ...item,
              status: "REVOKED",
              pgPassword: null,
              revokedAt: new Date().toISOString(),
            }
          : item
      )
    );

    setSqlLogs((prev) => ({
      ...prev,
      [lease.id]: [
        ...(prev[lease.id] || []),
        {
          cmd: `[KILL SWITCH by ${currentUser.email}] pg_terminate_backend() & DROP ROLE`,
          ok: false,
          output: `FATAL: terminating connection for "${lease.pgUsername}" due to administrator command.`,
        },
      ],
    }));

    await appendAudit(
      "LEASE_REVOKED",
      currentUser.email,
      lease.id,
      `${reasonLabel}: killed active session and dropped ${lease.pgUsername}`
    );
  };

  const dismissOneTimePassword = (leaseId) => {
    setLeases((prev) =>
      prev.map((item) =>
        item.id === leaseId
          ? { ...item, pgPassword: null, secretDismissed: true }
          : item
      )
    );
  };

  // Simulated SQL execution to demonstrate least-privilege enforcement
  const runSimulatedQuery = (lease, queryType) => {
    const cmd =
      queryType === "SELECT"
        ? `SELECT order_id, status, amount FROM orders LIMIT 2;`
        : `DELETE FROM orders WHERE order_id = 'ORD-8821';`;

    if (lease.status !== "ACTIVE") {
      setSqlLogs((prev) => ({
        ...prev,
        [lease.id]: [
          ...(prev[lease.id] || []),
          {
            cmd,
            ok: false,
            output: `ERROR: role "${lease.pgUsername}" does not exist (connection terminated).`,
          },
        ],
      }));
      return;
    }

    if (queryType === "SELECT") {
      setSqlLogs((prev) => ({
        ...prev,
        [lease.id]: [
          ...(prev[lease.id] || []),
          {
            cmd,
            ok: true,
            output: `ORD-8821 | FAILED | Rs.1499.00\nORD-8824 | FAILED | Rs.799.00 (2 rows)`,
          },
        ],
      }));
      return;
    }

    if (lease.scope === "READ_ONLY") {
      setSqlLogs((prev) => ({
        ...prev,
        [lease.id]: [
          ...(prev[lease.id] || []),
          {
            cmd,
            ok: false,
            output: `ERROR: permission denied for table orders (role ${lease.pgUsername} is READ_ONLY).`,
          },
        ],
      }));
    } else {
      setSqlLogs((prev) => ({
        ...prev,
        [lease.id]: [
          ...(prev[lease.id] || []),
          {
            cmd,
            ok: true,
            output: `DELETE 1 (allowed under temporary READ_WRITE lease).`,
          },
        ],
      }));
    }
  };

  // Tamper-evidence actions
  const simulateAuditTamper = () => {
    if (auditLogs.length === 0) return;
    const targetIndex = Math.min(1, auditLogs.length - 1);
    setAuditLogs((prev) =>
      prev.map((row, idx) =>
        idx === targetIndex
          ? { ...row, detail: `${row.detail} [TAMPERED_BY_ATTACKER]` }
          : row
      )
    );
    setVerifyResult(null);
  };

  const verifyAuditChain = async () => {
    const ordered = [...auditLogs].reverse();
    let expectedPrev = "0".repeat(64);

    for (const row of ordered) {
      const payload = `${row.seq}|${row.prevHash}|${row.eventType}|${row.actor}|${row.leaseId}|${row.detail}|${row.timestamp}`;
      const recomputed = await computeSha256(payload);

      if (row.prevHash !== expectedPrev || recomputed !== row.currHash) {
        setVerifyResult({
          valid: false,
          brokenSeq: row.seq,
          message: `Tampering detected at Audit Sequence #${row.seq}! Recomputed SHA-256 does not match stored hash.`,
        });
        return;
      }
      expectedPrev = row.currHash;
    }

    setVerifyResult({
      valid: true,
      brokenSeq: null,
      message: `Verified ${ordered.length} chained entries. All SHA-256 links are intact.`,
    });
  };

  const livePolicyPreview = evaluatePolicy({
    targetDb,
    scope,
    ttlSeconds,
    ticketId,
  });

  const pendingLeases = leases.filter((l) => l.status === "PENDING");
  const activeLeases = leases.filter((l) => l.status === "ACTIVE");

  // --- SCREEN 1: COMPANY EMAIL SIGN-IN (NO PUBLIC SIGNUP) ---
  if (!currentUser) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="mb-6">
            <span className="inline-block text-xs font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
              Zero Standing Privileges
            </span>
            <h1 className="text-2xl font-bold mt-3">JIT Secret Broker</h1>
            <p className="text-sm text-slate-400 mt-1">
              Sign in with your corporate email to request or approve temporary
              database access.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Company Email (SSO / Admin-Provisioned)
              </label>
              <input
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3.5 py-2.5 text-sm focus:outline-none focus:border-emerald-500"
              />
            </div>

            {loginError && (
              <p className="text-xs text-rose-400 bg-rose-950/50 border border-rose-800 rounded-lg p-2.5">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2.5 rounded-lg text-sm transition"
            >
              Sign In via Company SSO
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-800">
            <p className="text-xs text-slate-400 mb-2.5">
              No public sign-up allowed. Quick-fill a seeded demo account:
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setLoginEmail("riya.dev@company.com")}
                className="text-left p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs transition"
              >
                <div className="font-semibold text-sky-400">Employee</div>
                <div className="text-slate-400 truncate">riya.dev@company.com</div>
              </button>
              <button
                type="button"
                onClick={() => setLoginEmail("arjun.admin@company.com")}
                className="text-left p-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs transition"
              >
                <div className="font-semibold text-amber-400">Security Admin</div>
                <div className="text-slate-400 truncate">arjun.admin@company.com</div>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- SCREEN 2: MAIN BROKER CONTROL PLANE ---
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center font-bold text-emerald-400 text-sm">
              JIT
            </div>
            <div>
              <div className="font-semibold text-sm leading-tight">
                JIT Secret Broker
              </div>
              <div className="text-xs text-slate-400">
                Master DB keys encrypted at rest — never shared
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab("workspace")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                activeTab === "workspace"
                  ? "bg-slate-800 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {currentUser.role === "ADMIN" ? "Admin Console" : "Request Portal"}
              {currentUser.role === "ADMIN" && pendingLeases.length > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 font-bold text-[10px]">
                  {pendingLeases.length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab("audit")}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                activeTab === "audit"
                  ? "bg-slate-800 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Audit Chain ({auditLogs.length})
            </button>

            <div className="h-5 w-px bg-slate-800 mx-1" />

            <span
              className={`text-xs px-2.5 py-1 rounded-full font-medium border ${
                currentUser.role === "ADMIN"
                  ? "bg-amber-500/10 text-amber-300 border-amber-500/30"
                  : "bg-sky-500/10 text-sky-300 border-sky-500/30"
              }`}
            >
              {currentUser.name} ({currentUser.role})
            </span>

            <button
              onClick={quickSwitchRole}
              className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
            >
              Switch to {currentUser.role === "EMPLOYEE" ? "Admin" : "Employee"}
            </button>

            <button
              onClick={() => setCurrentUser(null)}
              className="text-xs px-2.5 py-1.5 rounded-lg text-slate-400 hover:text-rose-400 transition"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        {banner && (
          <div
            className={`rounded-xl px-4 py-3 text-sm border flex items-center justify-between ${
              banner.type === "success"
                ? "bg-emerald-950/60 border-emerald-700 text-emerald-200"
                : banner.type === "warning"
                ? "bg-amber-950/60 border-amber-700 text-amber-200"
                : "bg-rose-950/60 border-rose-700 text-rose-200"
            }`}
          >
            <span>{banner.text}</span>
            <button
              onClick={() => setBanner(null)}
              className="text-xs opacity-70 hover:opacity-100 ml-4"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: EMPLOYEE OR ADMIN WORKSPACE */}
        {activeTab === "workspace" && currentUser.role === "EMPLOYEE" && (
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Left Column: Request Access Form */}
            <section className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 h-fit">
              <h2 className="text-base font-semibold">Request Temporary DB Access</h2>
              <p className="text-xs text-slate-400 mt-1">
                Generic requests auto-approve. Sensitive requests route to an admin.
              </p>

              <form onSubmit={handleSubmitRequest} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Support / Incident Ticket Number
                  </label>
                  <input
                    type="text"
                    value={ticketId}
                    onChange={(e) => setTicketId(e.target.value)}
                    placeholder="e.g. INC-4092"
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm uppercase focus:outline-none focus:border-emerald-500"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {Object.values(SUPPORT_TICKETS).map((t) => (
                      <button
                        type="button"
                        key={t.id}
                        onClick={() => setTicketId(t.id)}
                        className={`text-[11px] px-2 py-0.5 rounded border transition ${
                          t.status === "OPEN"
                            ? "border-slate-700 bg-slate-950 text-slate-300 hover:border-emerald-500"
                            : "border-rose-900/70 bg-rose-950/30 text-rose-300 hover:border-rose-500"
                        }`}
                      >
                        {t.id} ({t.status})
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    Target Database
                  </label>
                  <select
                    value={targetDb}
                    onChange={(e) => setTargetDb(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
                  >
                    {TARGET_DATABASES.map((db) => (
                      <option key={db.id} value={db.id}>
                        {db.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      Permission Scope
                    </label>
                    <select
                      value={scope}
                      onChange={(e) => setScope(e.target.value)}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
                    >
                      <option value="READ_ONLY">READ_ONLY (SELECT)</option>
                      <option value="READ_WRITE">READ_WRITE (DML)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      Lease Duration (TTL)
                    </label>
                    <select
                      value={ttlSeconds}
                      onChange={(e) => setTtlSeconds(Number(e.target.value))}
                      className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm"
                    >
                      {TTL_OPTIONS.map((opt) => (
                        <option key={opt.seconds} value={opt.seconds}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Live Policy Engine Preview */}
                <div
                  className={`rounded-xl p-3 border text-xs ${
                    livePolicyPreview.decision === "AUTO_APPROVE"
                      ? "bg-emerald-950/40 border-emerald-800 text-emerald-300"
                      : livePolicyPreview.decision === "NEEDS_ADMIN"
                      ? "bg-amber-950/40 border-amber-800 text-amber-300"
                      : "bg-rose-950/40 border-rose-800 text-rose-300"
                  }`}
                >
                  <div className="font-semibold uppercase tracking-wide text-[11px]">
                    Policy Classification: {livePolicyPreview.risk}
                  </div>
                  <p className="mt-1 opacity-90">{livePolicyPreview.reason}</p>
                </div>

                <button
                  type="submit"
                  className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2.5 rounded-lg text-sm transition"
                >
                  Submit Access Request
                </button>
              </form>
            </section>

            {/* Right Column: Employee Leases & SQL Sandbox */}
            <section className="lg:col-span-7 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Your Temporary DB Leases</h2>
                <span className="text-xs text-slate-400">
                  {activeLeases.length} active
                </span>
              </div>

              {leases.length === 0 ? (
                <div className="bg-slate-900 border border-dashed border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-400">
                  No leases yet. Submit a ticket on the left to test Generic
                  auto-approval or Sensitive admin routing.
                </div>
              ) : (
                leases.map((lease) => {
                  const remainingMs = lease.expiresAt ? lease.expiresAt - now : 0;
                  const pct = lease.expiresAt
                    ? Math.max(
                        0,
                        Math.min(100, (remainingMs / (lease.ttlSeconds * 1000)) * 100)
                      )
                    : 0;

                  return (
                    <div
                      key={lease.id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-semibold">
                              {lease.targetDb}
                            </span>
                            <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                              {lease.scope}
                            </span>
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                                lease.status === "ACTIVE"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : lease.status === "PENDING"
                                  ? "bg-amber-500/20 text-amber-300"
                                  : "bg-slate-800 text-slate-400"
                              }`}
                            >
                              {lease.status}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-1">
                            Ticket <span className="text-slate-200">{lease.ticketId}</span>:{" "}
                            {lease.ticketSummary}
                          </p>
                        </div>

                        {lease.status === "ACTIVE" && (
                          <div className="text-right">
                            <div className="font-mono text-lg font-bold text-emerald-400">
                              {formatRemaining(remainingMs)}
                            </div>
                            <button
                              onClick={() => handleRevoke(lease, "Developer finished early")}
                              className="text-[11px] text-rose-400 hover:underline"
                            >
                              End Session Early
                            </button>
                          </div>
                        )}
                      </div>

                      {lease.status === "ACTIVE" && (
                        <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                          <div
                            className="bg-emerald-500 h-full transition-all duration-1000"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}

                      {lease.status === "PENDING" && (
                        <div className="text-xs bg-amber-950/40 border border-amber-800/70 rounded-xl p-3 text-amber-200">
                          Waiting for Security Admin approval. Click{" "}
                          <strong>Switch to Admin</strong> in the top bar to approve
                          this ticket.
                        </div>
                      )}

                      {/* One-Time Disposable Credential Box */}
                      {lease.status === "ACTIVE" && (
                        <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-400 font-medium">
                              Ephemeral PostgreSQL Credential (Shown Once)
                            </span>
                            {!lease.secretDismissed && (
                              <button
                                onClick={() => dismissOneTimePassword(lease.id)}
                                className="text-sky-400 hover:underline"
                              >
                                Hide & Wipe Password
                              </button>
                            )}
                          </div>
                          <div className="font-mono text-xs grid sm:grid-cols-2 gap-2">
                            <div className="bg-slate-900 px-2.5 py-1.5 rounded">
                              user:{" "}
                              <span className="text-emerald-300">
                                {lease.pgUsername}
                              </span>
                            </div>
                            <div className="bg-slate-900 px-2.5 py-1.5 rounded">
                              pass:{" "}
                              <span className="text-amber-300">
                                {lease.pgPassword || "•••••••• (wiped after view)"}
                              </span>
                            </div>
                          </div>

                          {/* Simulated DB Query Buttons */}
                          <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-2">
                            <button
                              onClick={() => runSimulatedQuery(lease, "SELECT")}
                              className="text-xs px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-500/30 hover:bg-sky-500/30"
                            >
                              Run SELECT Query
                            </button>
                            <button
                              onClick={() => runSimulatedQuery(lease, "DELETE")}
                              className="text-xs px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/30 hover:bg-rose-500/30"
                            >
                              Try DELETE Query
                            </button>
                          </div>
                        </div>
                      )}

                      {/* SQL Execution Output Console */}
                      {sqlLogs[lease.id]?.length > 0 && (
                        <div className="bg-black/70 border border-slate-800 rounded-xl p-3 font-mono text-[11px] space-y-2">
                          {sqlLogs[lease.id].map((entry, i) => (
                            <div key={i}>
                              <div className="text-slate-400">&gt; {entry.cmd}</div>
                              <pre
                                className={`whitespace-pre-wrap mt-0.5 ${
                                  entry.ok ? "text-emerald-400" : "text-rose-400"
                                }`}
                              >
                                {entry.output}
                              </pre>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </section>
          </div>
        )}

        {/* TAB 1 (ADMIN VIEW): APPROVAL QUEUE & KILL SWITCH */}
        {activeTab === "workspace" && currentUser.role === "ADMIN" && (
          <div className="grid lg:grid-cols-2 gap-6">
            {/* Pending Sensitive Approvals */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold">
                  Pending Sensitive Approvals ({pendingLeases.length})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Verify the ticket number before unlocking temporary production access.
                </p>
              </div>

              {pendingLeases.length === 0 ? (
                <div className="text-sm text-slate-400 bg-slate-950 border border-dashed border-slate-800 rounded-xl p-6 text-center">
                  Approval queue is empty. Switch to Employee and request{" "}
                  <code className="text-amber-300">prod_payments</code> with ticket{" "}
                  <code className="text-amber-300">INC-4092</code>.
                </div>
              ) : (
                pendingLeases.map((lease) => (
                  <div
                    key={lease.id}
                    className="bg-slate-950 border border-amber-500/30 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="text-sm font-semibold">
                          {lease.requesterName}{" "}
                          <span className="text-xs text-slate-400 font-normal">
                            ({lease.requesterEmail})
                          </span>
                        </div>
                        <div className="text-xs text-amber-300 mt-1">
                          {lease.targetDb} • {lease.scope} • {lease.ttlSeconds}s TTL
                        </div>
                      </div>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                        {lease.ticketId}
                      </span>
                    </div>

                    <p className="text-xs text-slate-300 bg-slate-900 p-2.5 rounded-lg">
                      <strong>Ticket Details:</strong> {lease.ticketSummary}
                    </p>

                    <div className="flex gap-2">
                      <button
                        onClick={() => handleAdminApprove(lease)}
                        className="flex-1 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold py-2 rounded-lg text-xs transition"
                      >
                        Approve & Mint Temp Password
                      </button>
                      <button
                        onClick={() => handleAdminDeny(lease)}
                        className="px-4 bg-slate-800 hover:bg-rose-900/60 text-rose-300 font-semibold py-2 rounded-lg text-xs transition"
                      >
                        Deny
                      </button>
                    </div>
                  </div>
                ))
              )}
            </section>

            {/* Live Active Sessions + Emergency Kill Switch */}
            <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="text-base font-semibold">
                  Active Database Sessions ({activeLeases.length})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Terminate any compromised session instantly via{" "}
                  <code>pg_terminate_backend()</code>.
                </p>
              </div>

              {activeLeases.length === 0 ? (
                <div className="text-sm text-slate-400 bg-slate-950 border border-dashed border-slate-800 rounded-xl p-6 text-center">
                  No active database sessions right now.
                </div>
              ) : (
                activeLeases.map((lease) => (
                  <div
                    key={lease.id}
                    className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-mono text-sm text-emerald-300">
                        {lease.pgUsername}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {lease.requesterEmail} • {lease.targetDb} ({lease.scope})
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Ticket {lease.ticketId} • Expires in{" "}
                        <span className="text-slate-200 font-mono">
                          {formatRemaining(lease.expiresAt - now)}
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={() => handleRevoke(lease, "Admin Emergency Kill Switch")}
                      className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs shrink-0 transition"
                    >
                      Kill Switch
                    </button>
                  </div>
                ))
              )}
            </section>
          </div>
        )}

        {/* TAB 2: TAMPER-EVIDENT HASH-CHAINED AUDIT LOG */}
        {activeTab === "audit" && (
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">
                  Tamper-Evident Audit Chain (SHA-256)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Every request, approval, and revocation is cryptographically linked to
                  the previous row.
                </p>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={simulateAuditTamper}
                  disabled={auditLogs.length === 0}
                  className="text-xs px-3 py-2 rounded-lg bg-rose-950/70 border border-rose-800 text-rose-300 hover:bg-rose-900/60 disabled:opacity-40"
                >
                  Simulate DB Tamper
                </button>
                <button
                  onClick={verifyAuditChain}
                  disabled={auditLogs.length === 0}
                  className="text-xs px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold disabled:opacity-40"
                >
                  Verify Hash Chain
                </button>
              </div>
            </div>

            {verifyResult && (
              <div
                className={`rounded-xl p-3 text-xs border font-medium ${
                  verifyResult.valid
                    ? "bg-emerald-950/50 border-emerald-700 text-emerald-300"
                    : "bg-rose-950/60 border-rose-700 text-rose-300"
                }`}
              >
                {verifyResult.message}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Seq</th>
                    <th className="py-2 pr-3">Event</th>
                    <th className="py-2 pr-3">Actor</th>
                    <th className="py-2 pr-3">Details</th>
                    <th className="py-2">SHA-256 Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500">
                        No audit entries yet. Submit a lease request to populate the
                        chain.
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((row) => (
                      <tr
                        key={row.seq}
                        className={
                          verifyResult?.brokenSeq === row.seq
                            ? "bg-rose-950/50 text-rose-200"
                            : ""
                        }
                      >
                        <td className="py-2.5 pr-3 font-mono">#{row.seq}</td>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-sky-300">
                          {row.eventType}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-300">{row.actor}</td>
                        <td className="py-2.5 pr-3 text-slate-300">{row.detail}</td>
                        <td className="py-2.5 font-mono text-slate-400">
                          {row.currHash.slice(0, 14)}...
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}