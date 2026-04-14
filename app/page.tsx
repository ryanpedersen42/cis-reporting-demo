"use client";

import { useMemo, useState } from "react";
import { listFrameworkTagsForWorkspace, listWorkspaces } from "../lib/drata-client";
import { buildPublicApiReport } from "../lib/drata-public-report";
import type { BuildReportResult, Workspace } from "../lib/types";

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

function scoreColor(score: number): string {
  if (score >= 80) return "#d4f5d4"; // green
  if (score >= 41) return "#fff9c4"; // yellow
  return "#ffe0b2";                  // orange
}

function scoreFg(score: number): string {
  if (score >= 80) return "#2e7d32";
  if (score >= 41) return "#7c6200";
  return "#bf4e00";
}

export default function Page() {
  const [baseUrl, setBaseUrl] = useState("https://public-api.drata.com");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState<number | "">("");

  const [frameworkTags, setFrameworkTags] = useState<string[]>([]);
  const [frameworkTag, setFrameworkTag] = useState("");

  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [report, setReport] = useState<BuildReportResult | null>(null);

  const canRun = useMemo(
    () => apiKey.trim() && workspaceId !== "" && frameworkTag.trim(),
    [apiKey, workspaceId, frameworkTag]
  );

  async function connectSession() {
    const cleaned = baseUrl.trim().replace(/\/$/, "");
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

  async function onLoadFrameworkTags() {
    setErr(null);
    setReport(null);
    if (!apiKey.trim()) return setErr("Enter an API key first.");
    if (workspaceId === "") return setErr("Select a workspace first.");
    setLoading(true);
    try {
      await connectSession();
      const tags = await listFrameworkTagsForWorkspace(Number(workspaceId));
      setFrameworkTags(tags);
      if (tags.length === 1) setFrameworkTag(tags[0]);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }

  async function onRunReport() {
    setErr(null);
    setReport(null);
    if (!canRun) return setErr("API key, workspace, and framework tag are required.");
    setLoading(true);
    try {
      await connectSession();
      const r = await buildPublicApiReport({
        workspaceId: Number(workspaceId),
        frameworkTag: frameworkTag.trim(),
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
      passing_control_count: r.passingControlCount,
      attached_policy_count: r.attachedPolicyCount,
      passing_policy_count: r.passingPolicyCount,
      attached_test_count: r.attachedTestCount,
      passing_test_count: r.passingTestCount,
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
      is_control_passing: c.isControlPassing,
      attached_policy_count: c.attachedPolicyCount,
      passing_policy_count: c.passingPolicyCount,
      attached_test_count: c.attachedTestCount,
      passing_test_count: c.passingTestCount,
      policy_bucket_score: c.policyBucketScore == null ? "" : c.policyBucketScore,
      test_bucket_score: c.testBucketScore == null ? "" : c.testBucketScore,
      control_score: c.controlScore,
    }));
    downloadTextFile("controls.csv", toCsv(rows));
  }

  return (
    <div style={{ padding: 24, display: "grid", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "420px 1fr", gap: 12, alignItems: "start" }}>
        {/* ── Left panel: controls ── */}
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
                    style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid #e6e6e6", background: "#fff", cursor: "pointer" }}
                  >
                    {showKey ? "Hide" : "Show"}
                  </button>
                </div>
              </label>

              <button
                disabled={loading}
                onClick={onLoadWorkspaces}
                style={{ padding: 10, borderRadius: 10, border: "1px solid #111", background: "#111", color: "#fff", cursor: "pointer" }}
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

              <button
                disabled={loading || workspaceId === ""}
                onClick={onLoadFrameworkTags}
                style={{ padding: 10, borderRadius: 10, border: "1px solid #111", background: "#fff", color: "#111", cursor: "pointer" }}
              >
                Load framework tags
              </button>

              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 12, color: "#666" }}>Framework Tag</span>
                <select
                  value={frameworkTag}
                  onChange={(e) => setFrameworkTag(e.target.value)}
                  style={{ padding: 10, borderRadius: 10, border: "1px solid #e6e6e6" }}
                >
                  <option value="">Select…</option>
                  {frameworkTags.map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </select>
              </label>

              <button
                disabled={loading || !canRun}
                onClick={onRunReport}
                style={{ padding: 10, borderRadius: 10, border: "1px solid #111", background: "#111", color: "#fff", cursor: "pointer" }}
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

          {/* Score legend */}
          <section style={{ border: "1px solid #e6e6e6", borderRadius: 12, padding: 12, background: "#fff" }}>
            <h4 style={{ margin: "0 0 8px", fontSize: 13 }}>Score Legend</h4>
            <div style={{ display: "grid", gap: 6 }}>
              {[
                { label: "≥ 80 — Good", bg: "#d4f5d4", fg: "#2e7d32" },
                { label: "41–79 — Needs work", bg: "#fff9c4", fg: "#7c6200" },
                { label: "≤ 40 — At risk", bg: "#ffe0b2", fg: "#bf4e00" },
              ].map(({ label, bg, fg }) => (
                <div
                  key={label}
                  style={{ background: bg, color: fg, borderRadius: 6, padding: "4px 10px", fontSize: 12, fontWeight: 600 }}
                >
                  {label}
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* ── Right panel: report table ── */}
        <div style={{ border: "1px solid #e6e6e6", borderRadius: 12, padding: 12, background: "#fff" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <h3 style={{ margin: 0 }}>Requirement Report</h3>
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
            <div style={{ marginTop: 12, color: "#666" }}>
              Load workspaces, choose a workspace, load framework tags, then run the report.
            </div>
          ) : (
            <div style={{ marginTop: 12, overflow: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {[
                      "Requirement",
                      "Score",
                      "# Controls",
                      "# Passing Controls",
                      "Policies Passing / Total",
                      "Tests Passing / Total",
                    ].map((h) => (
                      <th key={h} style={{ textAlign: "left", borderBottom: "1px solid #eee", padding: "8px 6px", fontSize: 13 }}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.requirementRows.map((r) => {
                    const bg = scoreColor(r.requirementScore);
                    const fg = scoreFg(r.requirementScore);
                    const cell = { padding: "8px 6px", borderBottom: "1px solid #f3f3f3" };
                    return (
                      <tr key={r.requirementId} style={{ background: bg }}>
                        <td style={cell}>{r.requirementName}</td>
                        <td style={{ ...cell, fontWeight: 700, color: fg }}>
                          {r.requirementScore.toFixed(1)}
                        </td>
                        <td style={cell}>{r.controlCount}</td>
                        <td style={cell}>{r.passingControlCount}</td>
                        <td style={cell}>
                          {r.passingPolicyCount} / {r.attachedPolicyCount}
                        </td>
                        <td style={cell}>
                          {r.passingTestCount} / {r.attachedTestCount}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}