"use client";
import { useState } from "react";
import { BRAND } from "@/lib/brand";

export default function BackupPage() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState("");
  const [deleteError, setDeleteError] = useState("");

  const download = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/admin/backup", { cache: "no-store" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || "Failed");
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${BRAND.slug}-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      setMsg("Backup downloaded. Keep it somewhere safe (Google Drive / pen drive).");
    } catch (e: any) { setMsg(e.message || "Failed"); }
    setBusy(false);
  };

  const deleteByDate = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteMsg("");
    setDeleteError("");
    if (!startDate || !endDate) {
      setDeleteError("Please select both From Date and To Date.");
      return;
    }
    if (confirmText.trim().toUpperCase() !== "DELETE") {
      setDeleteError('Type "DELETE" in the confirmation box to proceed.');
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch("/api/admin/delete-by-date", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startDate, endDate, confirm: "DELETE_BY_DATE" }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Failed to delete past data");
      }
      setDeleteMsg(json.message || "Past data deleted successfully.");
      setConfirmText("");
    } catch (err: any) {
      setDeleteError(err?.message || "Failed to delete past data");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-2xl mx-auto space-y-6">
      <div className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4 shadow-xs">
        <h1 className="text-2xl font-bold text-gray-900">Data Backup</h1>
        <p className="text-sm text-gray-600">
          Every night at 2:00 AM the system saves a full copy (orders, menu, inventory, invoice numbers) to a private Supabase Storage bucket
          called <b>backups</b> and keeps the last 30 days. You can also download a copy yourself any time.
        </p>
        <button onClick={download} disabled={busy} className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-3 font-bold text-white disabled:opacity-50 transition">
          {busy ? "Preparing…" : "⬇ Download full backup now"}
        </button>
        {msg && <p className="text-sm text-gray-700">{msg}</p>}
      </div>

      <form onSubmit={deleteByDate} className="bg-white border border-red-200 rounded-2xl p-6 space-y-4 shadow-xs">
        <div>
          <h2 className="text-lg font-bold text-red-700">Delete Past Data by Date (Owner Only)</h2>
          <p className="text-xs text-gray-600 mt-1">
            Permanently deletes settled/past orders, daily expenses, and day-close reports within the selected business date range. Active running tables and invoice counters are never touched.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-xs font-bold text-gray-700">
            From Date
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-red-500"
              required
            />
          </label>
          <label className="block text-xs font-bold text-gray-700">
            To Date
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-red-500"
              required
            />
          </label>
        </div>

        <label className="block text-xs font-bold text-gray-700">
          Type <span className="font-mono text-red-700">DELETE</span> to confirm
          <input
            type="text"
            placeholder="DELETE"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2.5 text-sm font-mono focus:outline-none focus:border-red-500"
            required
          />
        </label>

        {deleteError && <p className="text-xs font-semibold text-red-600">{deleteError}</p>}
        {deleteMsg && <p className="text-xs font-semibold text-emerald-700">{deleteMsg}</p>}

        <button
          type="submit"
          disabled={deleting}
          className="rounded-xl bg-red-600 hover:bg-red-700 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50 transition"
        >
          {deleting ? "Deleting..." : "Delete Data for Selected Dates"}
        </button>
      </form>
    </div>
  );
}
