"use client";

import { useMemo, useState } from "react";
import { listWorkspaces } from "../lib/drata-client";
import { buildCisReport } from "../lib/drata-cis-report";
import type { BuildReportResult, Workspace, Weights100 } from "../lib/types";

function sumWeights(w: Weights100) {
  return w.policy + w.implemented + w.automated + w.reported;
}

function downloadTextFile(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function toCsv(rows: Record<string, any>[]) {
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]);
  const escape = (v: any) => {
    const s = String(v ?? "");
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [headers.join(","), ...rows.map((r) => headers.map((h) => escape(r[h])).join(","))];
  return lines.join("\n");
}

export default function Page() {
  const [baseUrl, setBaseUrl] = useState("https://public-api.drata.com");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState<number | "">("");

  const [cisFrameworkTag, setCisFrameworkTag] = useState("CIS8");

  const [weights, setWeights] = useState<Weights100>({
    policy: 25,
    implemented: 35,
    automated: 20,
    reported: 20,
  });

  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [report, setReport] = useState<BuildReportResult | null>(null);

  const weightSum = useMemo(() => sumWeights(weights), [weights]);

  async function connectSession() {
    const cleaned = baseUrl
      .trim()
      .replace(/\/public(\/v\d+)?\/?$/i, "")
      .replace(/\/$/, "");

    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseUrl: cleaned, apiKey: apiKey.trim() }),
    });

    if (!res.ok) throw new Error(`Connect failed: ${await res.text()}`);
  }

  async function onLoadWorkspaces() {
    setErr(null);
    setReport(null);

    if (!apiKey.trim()) return setErr("Enter an API key first.");

    setLoading(true);
    try {
      await connectSession();
      const ws = await listWorkspaces();
      setWorkspaces(ws);
      if (ws.length === 1) setWorkspaceId(ws[0].id);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }

  async function onRunReport() {
    setErr(null);
    setReport(null);

    if (!apiKey.trim()) return setErr("Enter an API key first.");
    if (workspaceId === "") return setErr("Select a workspace first.");
    if (!cisFrameworkTag.trim()) return setErr("Enter a Framework Tag (e.g., CIS8).");
    if (Math.abs(weightSum - 100) > 0.01)
      return setErr(`Weights must sum to 100. Current sum: ${weightSum.toFixed(2)}`);

    setLoading(true);
    try {
      await connectSession();
      const r = await buildCisReport({
        workspaceId,
        cisFrameworkTag: cisFrameworkTag.trim(),
        weights,
      });
      setReport(r);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }

  function exportRequirementsCsv() {
    if (!report) return;
    const rows = report.requirementRows.map((r) => ({
      requirement_id: r.requirementId,
      requirement_name: r.requirementName,
      framework_tag: r.frameworkTag,
      requirement_score: r.requirementScore,
      control_count: r.controlCount,

      ready_controls_count: r.readyControlsCount,
      not_ready_controls_count: r.notReadyControlsCount,

      // ✅ informational monitor metrics
      associated_monitor_count: r.associatedMonitorCount,
      passing_monitor_count: r.passingMonitorCount,

      // existing rollups
      passing_monitor_control_count: r.passingControlCount,
      active_policy_control_count: r.activePolicyControlCount,
    }));
    downloadTextFile("requirements.csv", toCsv(rows));
  }

  function exportControlsCsv() {
    if (!report) return;
    const rows = report.scoredControls.map((c) => ({
      control_id: c.id,
      control_code: c.code,
      control_name: c.name,
      requirement_ids: c.requirementIds.join("|"),
      control_score: c.controlScore,

      is_ready: c.isReady,
      has_active_policy: c.hasActivePolicy,
      has_passing_monitor: c.hasPassedTest,

      // ✅ per-control monitor metrics
      associated_monitor_count: c.monitorCount,
      passing_monitor_count: c.passingMonitorCount,

      control_automated_value: c.controlAutomatedValue,
      policy_defined_value: c.policyDefinedValue,
      implementation_status_value: c.implementationStatusValue
    }));
    downloadTextFile("controls.csv", toCsv(rows));
  }

  return (
    <div style={{ padding: 24, display: "grid", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "420px 1fr", gap: 12, alignItems: "start" }}>
        {/* Left */}
        <div style={{ display: "grid", gap: 12 }}>
          <section style={{ border: "1px solid #e6e6e6", borderRadius: 12, padding: 12, background: "#fff" }}>
            <h3 style={{ margin: "0 0 12px" }}>Connect</h3>
            <div style={{ display: "grid", gap: 10 }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#666" }}>Base URL</span>
                <input
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://public-api.drata.com"
                  style={{ padding: 10, borderRadius: 10, border: "1px solid #e6e6e6" }}
                />
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#666" }}>API Key (Bearer)</span>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    type={showKey ? "text" : "password"}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="Paste token…"
                    style={{ padding: 10, borderRadius: 10, border: "1px solid #e6e6e6", flex: 1 }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    style={{
                      padding: "8px 10px",
                      borderRadius: 10,
                      border: "1px solid #e6e6e6",
                      background: "#fff",
                      cursor: "pointer",
                    }}
                  >
                    {showKey ? "Hide" : "Show"}
                  </button>
                </div>
              </label>

              <button
                disabled={loading}
                onClick={onLoadWorkspaces}
                style={{
                  padding: 10,
                  borderRadius: 10,
                  border: "1px solid #111",
                  background: "#111",
                  color: "#fff",
                  cursor: "pointer",
                }}
              >
                Load workspaces
              </button>

              <div style={{ fontSize: 12, color: "#666" }}>
                Workspaces loaded: <b>{workspaces.length}</b>
              </div>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#666" }}>Workspace</span>
                <select
                  value={workspaceId}
                  onChange={(e) => setWorkspaceId(e.target.value ? Number(e.target.value) : "")}
                  style={{ padding: 10, borderRadius: 10, border: "1px solid #e6e6e6" }}
                >
                  <option value="">Select…</option>
                  {workspaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.id})
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#666" }}>Framework Tag</span>
                <input
                  value={cisFrameworkTag}
                  onChange={(e) => setCisFrameworkTag(e.target.value)}
                  placeholder="CIS8"
                  style={{ padding: 10, borderRadius: 10, border: "1px solid #e6e6e6" }}
                />
              </label>
            </div>
          </section>

          <section style={{ border: "1px solid #e6e6e6", borderRadius: 12, padding: 12, background: "#fff" }}>
            <h3 style={{ margin: "0 0 12px" }}>Weights (must sum to 100)</h3>

            <div style={{ display: "grid", gap: 10 }}>
              {([
                ["policy", "Policy (ACTIVE linked)"],
                ["implemented", "Implementation Status"],
                ["automated", "Automated (Monitor PASS)"],
                ["reported", "Reported (Monitor PASS)"],
              ] as const).map(([k, label]) => (
                <label key={k} style={{ display: "grid", gap: 6 }}>
                  <span style={{ fontSize: 12, color: "#666" }}>{label}</span>
                  <input
                    type="number"
                    value={weights[k]}
                    onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })}
                    style={{ padding: 10, borderRadius: 10, border: "1px solid #e6e6e6" }}
                  />
                </label>
              ))}

              <div style={{ fontSize: 12, color: Math.abs(weightSum - 100) < 0.01 ? "#2b7" : "#c33" }}>
                Sum: <b>{weightSum.toFixed(2)}</b>
              </div>

              <button
                disabled={loading}
                onClick={onRunReport}
                style={{
                  padding: 10,
                  borderRadius: 10,
                  border: "1px solid #111",
                  background: "#111",
                  color: "#fff",
                  cursor: "pointer",
                }}
              >
                Run report
              </button>
            </div>
          </section>

          {err && (
            <section style={{ border: "1px solid #ffd2d2", borderRadius: 12, padding: 12, background: "#fff5f5" }}>
              <b style={{ color: "#c33" }}>Error</b>
              <div style={{ color: "#c33", whiteSpace: "pre-wrap", marginTop: 8 }}>{err}</div>
            </section>
          )}
        </div>

        {/* Right */}
        <div style={{ border: "1px solid #e6e6e6", borderRadius: 12, padding: 12, background: "#fff" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <h3 style={{ margin: 0 }}>Requirement Scoring</h3>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                disabled={!report}
                onClick={exportRequirementsCsv}
                style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #e6e6e6", background: "#fff" }}
              >
                Export requirements CSV
              </button>
              <button
                disabled={!report}
                onClick={exportControlsCsv}
                style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #e6e6e6", background: "#fff" }}
              >
                Export controls CSV
              </button>
            </div>
          </div>

          {!report ? (
            <div style={{ marginTop: 12, color: "#666" }}>Load workspaces, select a workspace, then run the report.</div>
          ) : (
            <div style={{ marginTop: 12, overflow: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {[
                      "Requirement (Name + Code)",
                      "Score",
                      "# Controls",
                      "# Ready",
                      "# Not Ready",
                      "Associated Monitors",
                      "PASS Monitors",
                      "# PASS Controls",
                      "# Active Policy Controls",
                    ].map((h) => (
                      <th key={h} style={{ textAlign: "left", borderBottom: "1px solid #eee", padding: "8px 6px" }}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.requirementRows.map((r) => (
                    <tr key={r.requirementId}>
                      <td style={{ padding: "8px 6px", borderBottom: "1px solid #f3f3f3" }}>
                        {r.requirementName}
                      </td>
                      <td style={{ padding: "8px 6px", borderBottom: "1px solid #f3f3f3" }}>
                        <b>{r.requirementScore.toFixed(2)}</b>
                      </td>
                      <td style={{ padding: "8px 6px", borderBottom: "1px solid #f3f3f3" }}>{r.controlCount}</td>
                      <td style={{ padding: "8px 6px", borderBottom: "1px solid #f3f3f3" }}>{r.readyControlsCount}</td>
                      <td style={{ padding: "8px 6px", borderBottom: "1px solid #f3f3f3" }}>{r.notReadyControlsCount}</td>
                      <td style={{ padding: "8px 6px", borderBottom: "1px solid #f3f3f3" }}>{r.associatedMonitorCount}</td>
                      <td style={{ padding: "8px 6px", borderBottom: "1px solid #f3f3f3" }}>{r.passingMonitorCount}</td>
                      <td style={{ padding: "8px 6px", borderBottom: "1px solid #f3f3f3" }}>{r.passingControlCount}</td>
                      <td style={{ padding: "8px 6px", borderBottom: "1px solid #f3f3f3" }}>{r.activePolicyControlCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div style={{ marginTop: 10, fontSize: 12, color: "#666" }}>
                Notes: “Associated Monitors” counts all monitoring tests linked to controls in the requirement (informational).
                “PASS Monitors” counts only those with <b>checkResultStatus = PASS</b>.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}