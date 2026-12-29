"use client";

import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

type Lead = {
  id: number;
  leadId: string;
  name: string;
  referenceName: string | null;
  mobile: string | null;
  whatsapp: string | null;
  email: string | null;
  location: string | null;
  qualification: string | null;
  source: string | null;
  status: string;
  priority: string;
  nextFollowUpAt: string | null;
  nextAction: string | null;
  expectedAdmissionDate: string | null;
  notes: string | null;
  createdAt: string;
  followUpCount: number;
  lastFollowUpAt: string | null;
};

type StaffMember = {
  id: number;
  name: string;
  employeeId: string;
};

type FollowUp = {
  id: number;
  followUpAt: string;
  result: string | null;
  notes: string | null;
  createdBy: number | null;
  createdAt: string;
  doneBy: string | null;
};

type FollowUpMethod = "CALL" | "WHATSAPP" | "SMS" | "EMAIL" | "IN_PERSON" | "OTHER";

const STATUS_OPTIONS = [
  "ALL",
  "NEW",
  "CONTACTED",
  "FOLLOW_UP",
  "INTERESTED",
  "CONVERTED",
  "LOST",
];

const METHOD_OPTIONS: { value: FollowUpMethod; label: string }[] = [
  { value: "CALL", label: "Phone call" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "SMS", label: "SMS / Text" },
  { value: "EMAIL", label: "Email" },
  { value: "IN_PERSON", label: "In person" },
  { value: "OTHER", label: "Other" },
];

function methodLabel(method: string | null) {
  return METHOD_OPTIONS.find((option) => option.value === method)?.label || method || "Follow-up";
}

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

function statusClass(status: string) {
  switch (status) {
    case "CONVERTED":
      return "bg-green-100 text-green-700";
    case "LOST":
      return "bg-red-100 text-red-700";
    case "FOLLOW_UP":
    case "INTERESTED":
      return "bg-yellow-100 text-yellow-700";
    default:
      return "bg-blue-100 text-blue-700";
  }
}

export default function LeadsPage() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");

  const [expandedLeadId, setExpandedLeadId] = useState<number | null>(null);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [staffOptions, setStaffOptions] = useState<StaffMember[]>([]);
  const [loadingFollowUps, setLoadingFollowUps] = useState(false);
  const [savingFollowUp, setSavingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState("");
  const [method, setMethod] = useState<FollowUpMethod>("CALL");
  const [doneById, setDoneById] = useState("");
  const [followUpNotes, setFollowUpNotes] = useState("");

  const loadLeads = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const params = new URLSearchParams();
      if (status !== "ALL") params.set("status", status);

      const response = await fetch("/api/admin/leads?" + params.toString(), {
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error("Failed to load leads");
      }

      const data = await response.json();
      setLeads(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error(err);
      setError("Unable to load leads.");
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  const filteredLeads = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return leads;

    return leads.filter((lead) =>
      [
        lead.leadId,
        lead.name,
        lead.referenceName,
        lead.mobile,
        lead.email,
        lead.location,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query)),
    );
  }, [leads, search]);

  async function refreshFollowUpData(leadId: number) {
    const response = await fetch("/api/admin/leads/" + leadId + "/follow-ups", {
      cache: "no-store",
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Unable to load follow-ups.");
    }

    const rows = Array.isArray(data.followUps) ? data.followUps : [];
    const members = Array.isArray(data.staff) ? data.staff : [];
    setFollowUps(rows);
    setStaffOptions(members);
    setDoneById((current) => current || (members[0] ? String(members[0].id) : ""));
  }

  async function toggleFollowUps(leadId: number) {
    if (expandedLeadId === leadId) {
      setExpandedLeadId(null);
      setFollowUpError("");
      return;
    }

    setExpandedLeadId(leadId);
    setLoadingFollowUps(true);
    setFollowUpError("");

    try {
      await refreshFollowUpData(leadId);
    } catch (err) {
      setFollowUpError(err instanceof Error ? err.message : "Unable to load follow-ups.");
    } finally {
      setLoadingFollowUps(false);
    }
  }

  async function addFollowUp(event: FormEvent<HTMLFormElement>, leadId: number) {
    event.preventDefault();
    if (!doneById) {
      setFollowUpError("Select the staff member who completed this follow-up.");
      return;
    }

    setSavingFollowUp(true);
    setFollowUpError("");

    try {
      const response = await fetch("/api/admin/leads/" + leadId + "/follow-ups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          method,
          doneById: Number(doneById),
          notes: followUpNotes,
        }),
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to save this follow-up.");
      }

      setFollowUpNotes("");
      await Promise.all([refreshFollowUpData(leadId), loadLeads()]);
    } catch (err) {
      setFollowUpError(err instanceof Error ? err.message : "Unable to save this follow-up.");
    } finally {
      setSavingFollowUp(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-blue-600">
            Admissions
          </p>
          <h1 className="mt-1 text-3xl font-bold text-slate-900">
            Leads & Enquiries
          </h1>
          <p className="mt-2 text-slate-500">
            Track every enquiry from first contact to admission.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadLeads()}
          className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Refresh
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search lead ID, name, reference, mobile, email..."
            className="flex-1 rounded-lg border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-blue-500"
          />

          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-blue-500"
          >
            {STATUS_OPTIONS.map((item) => (
              <option key={item} value={item}>
                {item === "ALL" ? "All Statuses" : item.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading leads...</div>
        ) : filteredLeads.length === 0 ? (
          <div className="p-10 text-center">
            <p className="font-semibold text-slate-800">No leads found.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="px-5 py-4 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Lead</th>
                  <th className="px-5 py-4 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Contact</th>
                  <th className="px-5 py-4 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Source</th>
                  <th className="px-5 py-4 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Status</th>
                  <th className="px-5 py-4 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">Follow-ups</th>
                </tr>
              </thead>

              <tbody>
                {filteredLeads.map((lead) => (
                  <Fragment key={lead.id}>
                    <tr className="border-b border-slate-100 last:border-0">
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900">{lead.name}</p>
                        <p className="mt-1 text-xs text-slate-400">{lead.leadId}</p>
                        {lead.referenceName && (
                          <p className="mt-1 text-xs text-slate-500">
                            Reference: {lead.referenceName}
                          </p>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        <p className="text-sm text-slate-700">{lead.mobile || "—"}</p>
                        {lead.email && <p className="mt-1 text-xs text-slate-400">{lead.email}</p>}
                      </td>

                      <td className="px-5 py-4 text-sm text-slate-600">{lead.source || "—"}</td>

                      <td className="px-5 py-4">
                        <span className={"inline-flex rounded-full px-3 py-1 text-xs font-semibold " + statusClass(lead.status)}>
                          {lead.status.replace("_", " ")}
                        </span>
                      </td>

                      <td className="px-5 py-4">
                        <p className="text-xs text-slate-500">
                          Next: {lead.nextFollowUpAt ? new Date(lead.nextFollowUpAt).toLocaleDateString("en-IN") : "Not scheduled"}
                        </p>
                        {lead.nextAction && <p className="mt-1 text-xs text-slate-400">{lead.nextAction}</p>}
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                            {lead.followUpCount || 0} logged
                          </span>
                          <button
                            type="button"
                            onClick={() => void toggleFollowUps(lead.id)}
                            className="text-xs font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-900"
                          >
                            {expandedLeadId === lead.id ? "Close" : "View / log"}
                          </button>
                        </div>
                        {lead.lastFollowUpAt && (
                          <p className="mt-1 text-[11px] text-slate-400">
                            Last activity: {new Date(lead.lastFollowUpAt).toLocaleDateString("en-IN")}
                          </p>
                        )}
                      </td>
                    </tr>

                    {expandedLeadId === lead.id && (
                      <tr key={String(lead.id) + "-follow-ups"} className="border-b border-slate-200 bg-slate-50">
                        <td colSpan={5} className="px-5 py-5">
                          <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
                            <section>
                              <div className="mb-4 flex items-center justify-between gap-3">
                                <div>
                                  <h2 className="font-semibold text-slate-900">Follow-up history</h2>
                                  <p className="mt-1 text-xs text-slate-500">
                                    {lead.followUpCount || 0} follow-ups recorded for {lead.name}.
                                  </p>
                                </div>
                              </div>

                              {loadingFollowUps ? (
                                <p className="py-6 text-sm text-slate-500">Loading history...</p>
                              ) : followUps.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
                                  No follow-ups recorded yet.
                                </div>
                              ) : (
                                <div className="space-y-3">
                                  {followUps.map((item) => (
                                    <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-sm font-semibold text-slate-800">
                                          {methodLabel(item.result)}
                                        </p>
                                        <p className="text-xs text-slate-400">{formatDateTime(item.followUpAt)}</p>
                                      </div>
                                      <p className="mt-1 text-xs text-slate-500">
                                        Done by {item.doneBy || "Staff not recorded"}
                                      </p>
                                      {item.notes && <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.notes}</p>}
                                    </article>
                                  ))}
                                </div>
                              )}
                            </section>

                            <section className="rounded-xl border border-slate-200 bg-white p-4">
                              <h2 className="font-semibold text-slate-900">Log a follow-up</h2>
                              <p className="mt-1 text-xs leading-5 text-slate-500">
                                Record how the student was contacted and who handled it.
                              </p>

                              <form onSubmit={(event) => void addFollowUp(event, lead.id)} className="mt-4 space-y-3">
                                <label className="block">
                                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">Contact method</span>
                                  <select
                                    value={method}
                                    onChange={(event) => setMethod(event.target.value as FollowUpMethod)}
                                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500"
                                  >
                                    {METHOD_OPTIONS.map((option) => (
                                      <option key={option.value} value={option.value}>{option.label}</option>
                                    ))}
                                  </select>
                                </label>

                                <label className="block">
                                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">Done by</span>
                                  <select
                                    required
                                    value={doneById}
                                    onChange={(event) => setDoneById(event.target.value)}
                                    disabled={staffOptions.length === 0}
                                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-blue-500 disabled:bg-slate-100"
                                  >
                                    <option value="">Select staff member</option>
                                    {staffOptions.map((member) => (
                                      <option key={member.id} value={member.id}>
                                        {member.name} ({member.employeeId})
                                      </option>
                                    ))}
                                  </select>
                                </label>

                                <label className="block">
                                  <span className="mb-1.5 block text-xs font-semibold text-slate-600">Notes (optional)</span>
                                  <textarea
                                    rows={3}
                                    maxLength={2000}
                                    value={followUpNotes}
                                    onChange={(event) => setFollowUpNotes(event.target.value)}
                                    placeholder="Reached the student, shared course details, asked to call again..."
                                    className="w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-blue-500"
                                  />
                                </label>

                                {staffOptions.length === 0 && (
                                  <p className="text-xs text-amber-700">
                                    Add an active staff member before recording a follow-up.
                                  </p>
                                )}

                                {followUpError && (
                                  <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                                    {followUpError}
                                  </p>
                                )}

                                <button
                                  type="submit"
                                  disabled={savingFollowUp || loadingFollowUps || staffOptions.length === 0}
                                  className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {savingFollowUp ? "Saving..." : "Save follow-up"}
                                </button>
                              </form>
                            </section>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-sm text-slate-500">Showing {filteredLeads.length} leads.</p>
    </div>
  );
}
