"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Activity, ArrowLeft, ArrowRight, BookOpen, Brain, CheckCircle2, Clock3, Compass, FileText, HelpCircle, Home, Lightbulb, Plus, Search, Settings, ShieldAlert, Sparkles, Target, Wallet } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fmt, type Lang } from "@/lib/i18n";
import { todayKey } from "@/lib/planDates";
import {
  CATEGORIES,
  PRIORITIES,
  STAGE_STATUSES,
  STATUSES,
  attentionReasons,
  createProblem,
  deleteProblem,
  loadProblems,
  matchesFilters,
  progressPercent,
  setStageStatus,
  sortProblems,
  stage1Ready,
  stageStatusOf,
  summarise,
  updateProblem,
  validateProblem,
  type AttentionReason,
  type Category,
  type Problem,
  type ProblemFilters,
  type ProblemInput,
  type ProblemKey,
  type ProblemStatus,
  type Priority,
  type StageStatus,
} from "@/lib/problemSolver";
import { PROBLEM_STRINGS } from "@/lib/problemSolverStrings";

type Props = {
  lang: Lang;
  sb: SupabaseClient;
  userId: string;
  isDark: boolean;
  onBack: () => void;
  onOpenCalculator: () => void;
  onOpenJournal: () => void;
  onOpenVault: () => void;
  onOpenProgress: () => void;
  onOpenSettings: () => void;
};

type Mode = "list" | "form" | "detail";

const EMPTY_FILTERS: ProblemFilters = { search: "", category: "all", status: "all", priority: "all", sort: "updated" };

const emptyInput = (): ProblemInput => ({
  title: "",
  description: "",
  category: null,
  category_other: "",
  priority: "medium",
  status: "draft",
  desired_outcome: "",
  started_on: "",
  frequency: "",
  affected: "",
  already_tried: "",
});

export default function ProblemSolver({ lang, sb, userId, isDark, onBack, onOpenCalculator, onOpenJournal, onOpenVault, onOpenProgress, onOpenSettings }: Props) {
  const t = PROBLEM_STRINGS[lang];
  const surface = isDark ? "bg-slate-900/80 border-slate-800" : "bg-white border-slate-200";
  const field = isDark
    ? "bg-slate-950 border-slate-800 text-slate-100 focus:outline-none focus:border-indigo-500"
    : "bg-slate-50 border-slate-300 text-slate-900 focus:outline-none focus:border-indigo-500";
  const muted = isDark ? "text-slate-400" : "text-slate-600";

  const [items, setItems] = useState<Problem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("list");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [filters, setFilters] = useState<ProblemFilters>(EMPTY_FILTERS);

  // Form state
  const [input, setInput] = useState<ProblemInput>(emptyInput());
  const [formError, setFormError] = useState<ProblemKey | "saveError" | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteStep, setDeleteStep] = useState(false);
  const [stageError, setStageError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const today = todayKey();
  const nowMs = Date.now();
  const selected = useMemo(() => items.find((p) => p.id === selectedId) ?? null, [items, selectedId]);

  async function reload() {
    setLoading(true);
    const r = await loadProblems(sb, userId);
    setItems(r.data);
    setLoadError(r.error);
    setLoading(false);
  }

  useEffect(() => {
    reload();
    // Loads once when the screen opens. Later changes reload explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const summary = useMemo(() => summarise(items), [items]);
  const attention = useMemo(
    () => items.map((p) => ({ p, reasons: attentionReasons(p, nowMs) })).filter((x) => x.reasons.length > 0),
    // Recalculated when the list changes. The clock is read once per load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items],
  );
  const visible = useMemo(
    () => sortProblems(items.filter((p) => matchesFilters(p, filters)), filters.sort),
    [items, filters],
  );

  const titleOf = (p: Problem) => p.title?.trim() || t.untitled;
  const categoryLabel = (p: Problem) => {
    if (!p.category) return t.notSet;
    const base = t.categories[p.category];
    return p.category === "other" && p.category_other ? `${base} · ${p.category_other}` : base;
  };
  const reasonText = (r: AttentionReason) => (r === "stage1Incomplete" ? t.reasonStage1 : r === "staleDraft" ? t.reasonStale : t.reasonNoOutcome);
  const stageName = (n: number) => t.stageNames[n - 1] ?? String(n);

  function openForm(p: Problem | null) {
    setFormError(null);
    setNotice(null);
    setDeleteStep(false);
    setEditing(!!p);
    setInput(
      p
        ? {
            title: p.title ?? "",
            description: p.description ?? "",
            category: p.category,
            category_other: p.category_other ?? "",
            priority: p.priority,
            status: p.status,
            desired_outcome: p.desired_outcome ?? "",
            started_on: p.started_on ?? "",
            frequency: p.frequency ?? "",
            affected: p.affected ?? "",
            already_tried: p.already_tried ?? "",
          }
        : emptyInput(),
    );
    setMode("form");
  }

  function openDetail(p: Problem) {
    setSelectedId(p.id);
    setDeleteStep(false);
    setNotice(null);
    setStageError(null);
    setMode("detail");
  }

  // "Save as draft" and "Save and start working" set the status. An edit keeps the status the user chose.
  async function save(status: ProblemStatus | null) {
    const next: ProblemInput = { ...input, status: status ?? input.status };
    const problem = validateProblem(next);
    if (problem) {
      setFormError(problem);
      return;
    }
    setSaving(true);
    setFormError(null);
    const result = editing && selected ? await updateProblem(sb, selected.id, next) : await createProblem(sb, userId, next);
    setSaving(false);
    if (result.error) {
      setFormError("saveError");
      return;
    }
    setNotice(t.saved);
    await reload();
    setSelectedId(null);
    setMode("list");
  }

  async function changeStage1(status: StageStatus) {
    if (!selected) return;
    setStageError(null);
    const r = await setStageStatus(sb, selected, 1, status);
    if (r.error) {
      setStageError(t.saveError);
      return;
    }
    await reload();
  }

  async function confirmDelete() {
    if (!selected) return;
    setSaving(true);
    const r = await deleteProblem(sb, selected.id);
    setSaving(false);
    if (r.error) {
      setStageError(t.saveError);
      return;
    }
    setSelectedId(null);
    setDeleteStep(false);
    await reload();
    setMode("list");
  }

  const errorText = formError ? (formError === "saveError" ? t.saveError : t[formError]) : null;

  return (
    <div className="flex min-h-[calc(100vh-73px)] w-full bg-[#f5f7fc] text-slate-900">
      <aside className="hidden w-[248px] shrink-0 flex-col bg-[#111b39] px-4 py-5 text-white lg:flex">
        <div className="flex items-center gap-3 border-b border-white/10 px-2 pb-6">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 shadow-lg shadow-indigo-950/40"><Brain size={22}/></span>
          <div><p className="text-sm font-bold tracking-wide">DECISION LOOP</p><p className="mt-0.5 text-[10px] uppercase tracking-[0.18em] text-blue-200/70">Problem Solver</p></div>
        </div>
        <div className="mt-6 flex-1 space-y-1">
          <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Workspace</p>
          <button type="button" onClick={onBack} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs text-slate-300 transition hover:bg-white/10"><Home size={16}/> Home</button>
          <button type="button" aria-current="page" className="flex w-full items-center gap-3 rounded-xl border border-indigo-400/20 bg-indigo-500/20 px-3 py-2.5 text-left text-xs font-semibold text-white"><Target size={16} className="text-cyan-200"/> Problem Solver</button>
          <button type="button" onClick={onOpenCalculator} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs text-slate-300 transition hover:bg-white/10"><Activity size={16}/> Decision Calculator</button>
          <button type="button" onClick={onOpenJournal} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs text-slate-300 transition hover:bg-white/10"><FileText size={16}/> Assumption Journal</button>
          <button type="button" onClick={onOpenVault} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs text-slate-300 transition hover:bg-white/10"><Wallet size={16}/> Decision Vault</button>
          <button type="button" onClick={onOpenProgress} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs text-slate-300 transition hover:bg-white/10"><Compass size={16}/> My Progress</button>
        </div>
        <div className="space-y-1 border-t border-white/10 pt-4">
          <button type="button" onClick={onOpenSettings} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs text-slate-300 hover:bg-white/10"><Settings size={16}/> Settings</button>
          <button type="button" onClick={()=>setHelpOpen(v=>!v)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs text-slate-300 hover:bg-white/10"><HelpCircle size={16}/> Help & Support</button>
          {helpOpen && <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-[11px] leading-5 text-blue-100/80">Start by describing one problem clearly. Add context and the outcome you want, then save your investigation. Only the first stage is active in this release.</div>}
          <div className="mt-4 overflow-hidden rounded-2xl border border-indigo-300/15 bg-gradient-to-br from-indigo-500/20 via-violet-500/15 to-cyan-400/10 p-3">
            <p className="text-xs font-semibold text-white">Make progress with clarity</p><p className="mt-1 text-[10px] leading-4 text-blue-100/70">A structured approach helps turn uncertainty into a practical next step.</p>
          </div>
        </div>
      </aside>
      <div className="min-w-0 flex-1 space-y-6 px-4 py-5 pb-24 sm:px-6 lg:px-8 lg:pb-8">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3 lg:hidden">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-xs font-medium text-slate-600"><ArrowLeft size={15}/> Decision Loop</button>
        <button type="button" onClick={onOpenSettings} aria-label="Settings" className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600"><Settings size={16}/></button>
      </div>
      {mode !== "list" && (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
            <div className="space-y-1 min-w-0">
              <button type="button" onClick={() => setMode("list")} className="text-xs text-slate-400 hover:text-slate-200">
                ← {t.back}
              </button>
              <h2 className="text-2xl font-bold break-words">{t.title}</h2>
              <p className={`text-xs ${muted}`}>{t.subtitle}</p>
            </div>
          </div>
          {notice && <p className="text-xs text-emerald-300">{notice}</p>}
          {loadError && <p className="text-xs text-rose-300">{loadError}</p>}
        </>
      )}

      {/* Form: create or edit */}
      {mode === "form" && (
        <section className={`p-5 rounded-2xl border space-y-4 ${surface}`}>
          <label className={`block text-xs space-y-1 ${muted}`}>
            {t.fTitle}
            <input
              type="text"
              value={input.title}
              onChange={(e) => setInput({ ...input, title: e.target.value })}
              placeholder={t.phTitle}
              className={`w-full ${field} border rounded-xl p-2.5 text-sm`}
            />
          </label>

          <label className={`block text-xs space-y-1 ${muted}`}>
            {t.fDescription}
            <textarea
              value={input.description}
              onChange={(e) => setInput({ ...input, description: e.target.value })}
              placeholder={t.phDescription}
              rows={4}
              className={`w-full ${field} border rounded-xl p-2.5 text-sm`}
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className={`block text-xs space-y-1 ${muted}`}>
              {t.fCategory}
              <select
                value={input.category ?? ""}
                onChange={(e) => setInput({ ...input, category: (e.target.value || null) as Category | null })}
                className={`w-full ${field} border rounded-xl p-2.5 text-sm`}
              >
                <option value="">{t.notSet}</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t.categories[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className={`block text-xs space-y-1 ${muted}`}>
              {t.fPriority}
              <select
                value={input.priority}
                onChange={(e) => setInput({ ...input, priority: e.target.value as Priority })}
                className={`w-full ${field} border rounded-xl p-2.5 text-sm`}
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {t.priorities[p]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {input.category === "other" && (
            <label className={`block text-xs space-y-1 ${muted}`}>
              {t.fCategoryOther}
              <input
                type="text"
                value={input.category_other}
                onChange={(e) => setInput({ ...input, category_other: e.target.value })}
                placeholder={t.phCategoryOther}
                className={`w-full ${field} border rounded-xl p-2.5 text-sm`}
              />
            </label>
          )}

          <label className={`block text-xs space-y-1 ${muted}`}>
            {t.fOutcome}
            <textarea
              value={input.desired_outcome}
              onChange={(e) => setInput({ ...input, desired_outcome: e.target.value })}
              placeholder={t.phOutcome}
              rows={2}
              className={`w-full ${field} border rounded-xl p-2.5 text-sm`}
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className={`block text-xs space-y-1 ${muted}`}>
              {t.fStarted}
              <input type="date" value={input.started_on} onChange={(e) => setInput({ ...input, started_on: e.target.value })} className={`w-full ${field} border rounded-xl p-2.5 text-sm`} />
            </label>
            <label className={`block text-xs space-y-1 ${muted}`}>
              {t.fFrequency}
              <input type="text" value={input.frequency} onChange={(e) => setInput({ ...input, frequency: e.target.value })} placeholder={t.phFrequency} className={`w-full ${field} border rounded-xl p-2.5 text-sm`} />
            </label>
            <label className={`block text-xs space-y-1 ${muted}`}>
              {t.fAffected}
              <input type="text" value={input.affected} onChange={(e) => setInput({ ...input, affected: e.target.value })} placeholder={t.phAffected} className={`w-full ${field} border rounded-xl p-2.5 text-sm`} />
            </label>
            <label className={`block text-xs space-y-1 ${muted}`}>
              {t.fTried}
              <input type="text" value={input.already_tried} onChange={(e) => setInput({ ...input, already_tried: e.target.value })} placeholder={t.phTried} className={`w-full ${field} border rounded-xl p-2.5 text-sm`} />
            </label>
          </div>

          {editing && (
            <label className={`block text-xs space-y-1 ${muted}`}>
              {t.fStatus}
              <select value={input.status} onChange={(e) => setInput({ ...input, status: e.target.value as ProblemStatus })} className={`w-full ${field} border rounded-xl p-2.5 text-sm`}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t.statuses[s]}
                  </option>
                ))}
              </select>
            </label>
          )}

          {errorText && <p className="text-xs text-rose-300">{errorText}</p>}

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setMode(editing && selected ? "detail" : "list")} className="text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl px-4 py-2">
              {t.cancel}
            </button>
            {editing ? (
              <button type="button" onClick={() => save(null)} disabled={saving} className="text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 rounded-xl px-4 py-2">
                {t.saveChanges}
              </button>
            ) : (
              <>
                <button type="button" onClick={() => save("draft")} disabled={saving} className="text-xs text-indigo-200 bg-indigo-950/60 hover:bg-indigo-900 border border-indigo-800 disabled:opacity-60 rounded-xl px-4 py-2">
                  {t.saveDraft}
                </button>
                <button type="button" onClick={() => save("in_progress")} disabled={saving} className="text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 rounded-xl px-4 py-2">
                  {t.saveWork}
                </button>
              </>
            )}
          </div>
        </section>
      )}

      {/* Detail */}
      {mode === "detail" && selected && (
        <section className={`p-5 rounded-2xl border space-y-5 ${surface}`}>
          <div className="space-y-2">
            <p className="text-lg font-semibold break-words">{titleOf(selected)}</p>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <Pill>{categoryLabel(selected)}</Pill>
              <Pill>{t.priorities[selected.priority]}</Pill>
              <Pill>{t.statuses[selected.status]}</Pill>
              <Pill>{t.progress}: {progressPercent(selected)}%</Pill>
            </div>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <Field label={t.fDescription} value={selected.description || t.notSet} />
            <Field label={t.fOutcome} value={selected.desired_outcome || t.notSet} />
            <Field label={t.fStarted} value={selected.started_on || t.notSet} />
            <Field label={t.fFrequency} value={selected.frequency || t.notSet} />
            <Field label={t.fAffected} value={selected.affected || t.notSet} />
            <Field label={t.fTried} value={selected.already_tried || t.notSet} />
            <Field label={t.created} value={selected.created_at.slice(0, 10)} />
            <Field label={t.updated} value={selected.updated_at.slice(0, 10)} />
          </dl>

          {/* Eight stages. Only stage 1 is active in Round 1. */}
          <div className="space-y-3 border-t border-slate-800 pt-4">
            <h4 className="text-sm font-bold text-indigo-400">{t.stagesHeading}</h4>
            <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {t.stageNames.map((name, i) => {
                const n = i + 1;
                const status = stageStatusOf(selected, n);
                if (n === 1) {
                  return (
                    <li key={n}>
                      <div className={`p-3 rounded-xl border text-xs space-y-1 ${isDark ? "border-indigo-700 bg-indigo-950/30" : "border-indigo-300 bg-indigo-50"}`}>
                        <p className="font-semibold">
                          1. {name}: {t.stageStatuses[status]}
                        </p>
                        <p className={muted}>{stage1Ready(selected) ? t.stage1Ready : t.stage1NotReady}</p>
                      </div>
                    </li>
                  );
                }
                return (
                  <li key={n} aria-disabled="true" className={`p-3 rounded-xl border text-xs space-y-1 opacity-60 ${isDark ? "border-slate-800" : "border-slate-200"}`}>
                    <p className="font-semibold">
                      {n}. {name}
                    </p>
                    <p className={muted}>{t.stageLater}</p>
                  </li>
                );
              })}
            </ol>

            <label className={`block text-xs space-y-1 ${muted}`}>
              {t.stageStatusLabel}: 1. {t.stageNames[0]}
              <select
                value={stageStatusOf(selected, 1)}
                onChange={(e) => changeStage1(e.target.value as StageStatus)}
                className={`w-full sm:w-72 ${field} border rounded-xl p-2.5 text-sm`}
              >
                {STAGE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t.stageStatuses[s]}
                  </option>
                ))}
              </select>
            </label>
            {stageError && <p className="text-xs text-rose-300">{stageError}</p>}
            <p className={`text-[11px] ${muted}`}>{t.guideHint}</p>
          </div>

          {deleteStep ? (
            <div className="p-3 rounded-xl border border-rose-800 bg-rose-950/40 space-y-2 text-xs">
              <p className="font-bold text-rose-200">{t.deleteTitle}</p>
              <p className="text-rose-200">{t.deleteText}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" onClick={() => setDeleteStep(false)} className="text-xs text-slate-300 bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5">
                  {t.cancel}
                </button>
                <button type="button" onClick={confirmDelete} disabled={saving} className="text-xs font-semibold text-white bg-rose-700 hover:bg-rose-600 rounded-xl px-3 py-1.5">
                  {t.deleteConfirm}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setDeleteStep(true)} className="text-xs text-rose-300 bg-rose-950/60 hover:bg-rose-900 border border-rose-800 rounded-xl px-4 py-2">
                {t.remove}
              </button>
              <button type="button" onClick={() => openForm(selected)} className="text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-xl px-4 py-2">
                {t.edit}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Responsive Problem Solver dashboard. All counts and records below derive from loaded user data. */}
      {mode === "list" && (
        <div className="space-y-6">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-600">Decision Loop / Workspace</p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{t.title}</h2>
              <p className="mt-1 max-w-2xl text-sm text-slate-500">{t.subtitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => openForm(null)} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500">
                <Plus size={16} /> {t.start}
              </button>
            </div>
          </header>

          {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{notice}</p>}
          {loadError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-800">{loadError}</p>}

          <section className="relative isolate overflow-hidden rounded-[26px] bg-gradient-to-br from-[#101b3b] via-[#172b59] to-[#293b78] px-6 py-7 text-white shadow-lg sm:px-8 sm:py-9">
            <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full border border-cyan-200/15 bg-cyan-300/10 blur-2xl" />
            <div aria-hidden="true" className="pointer-events-none absolute right-12 top-8 h-40 w-40 rounded-full border border-indigo-200/20" />
            <div className="relative max-w-2xl">
              <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-cyan-100"><Sparkles size={13}/> Structured problem solving</p>
              <h3 className="max-w-xl text-2xl font-bold leading-tight sm:text-3xl">Turn complex problems into clear next steps.</h3>
              <p className="mt-3 max-w-xl text-sm leading-6 text-blue-100/90">Work through a structured investigation, keep your evidence and decisions together, and track what you have actually completed.</p>
              <button type="button" onClick={() => openForm(null)} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[#172b59] transition hover:bg-blue-50">Start an investigation <ArrowRight size={16}/></button>
            </div>
            <div className="relative mt-6 flex items-center gap-2 border-t border-white/15 pt-4 text-xs text-blue-100/80 sm:absolute sm:bottom-7 sm:right-8 sm:mt-0 sm:border-0 sm:pt-0">
              <Brain size={17} className="text-cyan-200"/> <span>Evidence-led. Deliberate. Action-oriented.</span>
            </div>
          </section>

          <section aria-label="Investigation statistics" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              { label: t.cardTotal, value: summary.total, icon: Target, tone: "text-indigo-600 bg-indigo-50" },
              { label: t.cardInProgress, value: summary.inProgress, icon: Activity, tone: "text-sky-700 bg-sky-50" },
              { label: t.cardDrafts, value: summary.drafts, icon: Clock3, tone: "text-amber-700 bg-amber-50" },
              { label: t.cardResolved, value: summary.resolved, icon: CheckCircle2, tone: "text-emerald-700 bg-emerald-50" },
            ].map(({label,value,icon:Icon,tone}) => (
              <div key={label} className="flex min-h-[104px] items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon size={19}/></span>
                <div className="min-w-0"><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{loading ? "—" : value}</p></div>
              </div>
            ))}
          </section>

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(280px,0.85fr)]">
            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h3 className="text-base font-bold text-slate-900">{t.myProblems}</h3><p className="mt-1 text-xs text-slate-500">Your saved investigations and their current progress.</p></div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{loading ? "…" : visible.length}</span>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <label className="relative block sm:col-span-2"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input type="search" value={filters.search} onChange={(e)=>setFilters({...filters,search:e.target.value})} placeholder={t.search} aria-label={t.search} className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"/></label>
                <select value={filters.category} onChange={(e)=>setFilters({...filters,category:e.target.value as Category|"all"})} aria-label={t.allCategories} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700"><option value="all">{t.allCategories}</option>{CATEGORIES.map(c=><option key={c} value={c}>{t.categories[c]}</option>)}</select>
                <select value={filters.status} onChange={(e)=>setFilters({...filters,status:e.target.value as ProblemStatus|"all"})} aria-label={t.allStatuses} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700"><option value="all">{t.allStatuses}</option>{STATUSES.map(s=><option key={s} value={s}>{t.statuses[s]}</option>)}</select>
                <select value={filters.priority} onChange={(e)=>setFilters({...filters,priority:e.target.value as Priority|"all"})} aria-label={t.allPriorities} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700"><option value="all">{t.allPriorities}</option>{(["low","medium","high"] as Priority[]).map(v=><option key={v} value={v}>{t.priorities[v]}</option>)}</select>
                <select value={filters.sort} onChange={(e)=>setFilters({...filters,sort:e.target.value as "updated"|"priority"})} aria-label={t.sortUpdated} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-700"><option value="updated">{t.sortUpdated}</option><option value="priority">{t.sortPriority}</option></select>
              </div>
              <div className="mt-4 divide-y divide-slate-100">
                {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading your investigations…</p> : items.length===0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-9 text-center">
                    <Target className="mx-auto text-indigo-500" size={27}/><h4 className="mt-3 text-sm font-semibold text-slate-900">{t.emptyTitle}</h4><p className="mx-auto mt-2 max-w-md text-xs leading-5 text-slate-500">{t.emptyText}</p><button type="button" onClick={()=>openForm(null)} className="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500">{t.emptyStart}</button>
                  </div>
                ) : visible.length===0 ? <p className="py-8 text-center text-sm text-slate-500">{t.attentionNone}</p> : visible.map(p=>(
                  <button key={p.id} type="button" onClick={()=>openDetail(p)} className="group flex w-full items-center gap-3 py-4 text-left first:pt-2 last:pb-2">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Target size={18}/></span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900 group-hover:text-indigo-700">{titleOf(p)}</span><span className="mt-1 block truncate text-xs text-slate-500">{categoryLabel(p)} · {t.statuses[p.status]}</span><span className="mt-2 flex items-center gap-2"><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-indigo-500" style={{width:`${progressPercent(p)}%`}}/></span><span className="text-[11px] tabular-nums text-slate-500">{progressPercent(p)}%</span></span></span>
                    <ArrowRight size={16} className="shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-indigo-600"/>
                  </button>
                ))}
              </div>
            </section>

            <div className="space-y-5">
              <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                <div className="flex items-center gap-2"><ShieldAlert size={17} className="text-amber-700"/><h3 className="text-sm font-bold text-slate-900">{t.attentionTitle}</h3></div>
                {attention.length===0 ? <p className="mt-2 text-xs leading-5 text-slate-600">{t.attentionNone}</p> : <ul className="mt-3 space-y-2">{attention.slice(0,4).map(({p,reasons})=><li key={p.id}><button type="button" onClick={()=>openDetail(p)} className="w-full rounded-xl border border-amber-200 bg-white p-3 text-left hover:border-amber-400"><span className="block truncate text-xs font-semibold text-slate-900">{titleOf(p)}</span>{reasons.map(r=><span key={r} className="mt-1 block text-[11px] leading-4 text-slate-500">{reasonText(r)}</span>)}</button></li>)}</ul>}
              </section>

              <section className="overflow-hidden rounded-2xl bg-[#121d3c] p-4 text-white shadow-sm">
                <div className="flex items-center gap-2"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-cyan-200"><Brain size={19}/></span><div><h3 className="text-sm font-bold">Loop Assistant</h3><p className="text-[11px] text-blue-200">Context-aware assistance</p></div></div>
                <p className="mt-3 text-xs leading-5 text-blue-100/80">Loop Assistant is not connected to this workspace yet. Your investigation data will not be sent to an unconfigured assistant.</p>
                <span className="mt-3 inline-flex rounded-full border border-white/15 px-2.5 py-1 text-[10px] font-medium text-blue-100/70">Not yet available</span>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2"><BookOpen size={17} className="text-indigo-600"/><h3 className="text-sm font-bold text-slate-900">Getting started</h3></div>
                <div className="mt-3 space-y-3">
                  <div className="flex gap-3"><span className="text-indigo-600"><Target size={16}/></span><div><p className="text-xs font-semibold text-slate-800">Describe the problem</p><p className="mt-0.5 text-[11px] leading-4 text-slate-500">Write what is happening in clear, specific terms.</p></div></div>
                  <div className="flex gap-3"><span className="text-indigo-600"><Lightbulb size={16}/></span><div><p className="text-xs font-semibold text-slate-800">Capture what you know</p><p className="mt-0.5 text-[11px] leading-4 text-slate-500">Record relevant context and the outcome you want.</p></div></div>
                  <div className="flex gap-3"><span className="text-indigo-600"><CheckCircle2 size={16}/></span><div><p className="text-xs font-semibold text-slate-800">Review before progressing</p><p className="mt-0.5 text-[11px] leading-4 text-slate-500">Complete the active stage before moving forward.</p></div></div>
                </div>
              </section>
            </div>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-bold text-slate-900">{t.stagesHeading}</h3><p className="mt-1 text-xs text-slate-500">{t.guideHint}</p></div><span className="text-[11px] font-medium text-slate-400">8-stage framework</span></div>
            <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
              {t.stageNames.map((name,i)=><li key={name} className={`rounded-xl border px-3 py-3 ${i===0?"border-indigo-200 bg-indigo-50":"border-slate-200 bg-slate-50"}`}><span className={`text-[10px] font-bold ${i===0?"text-indigo-600":"text-slate-400"}`}>0{i+1}</span><p className="mt-1 text-xs font-semibold text-slate-800">{name}</p><p className="mt-1 text-[10px] text-slate-500">{i===0?"Active":"Later stage"}</p></li>)}
            </ol>
          </section>
        </div>
      )}
      </div>
      <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 items-end border-t border-slate-200 bg-white/95 px-2 pt-2 pb-2 shadow-lg backdrop-blur lg:hidden">
        <button type="button" onClick={onBack} className="flex flex-col items-center gap-1 py-1.5 text-[10px] font-medium text-slate-500"><Home size={18}/>Home</button>
        <button type="button" onClick={onOpenProgress} className="flex flex-col items-center gap-1 py-1.5 text-[10px] font-medium text-slate-500"><Compass size={18}/>Progress</button>
        <button type="button" disabled aria-label="Loop Assistant not yet available" title="Loop Assistant is not yet available" className="relative -mt-5 flex flex-col items-center gap-1 py-1.5 text-[10px] font-semibold text-slate-400"><span className="flex h-12 w-12 items-center justify-center rounded-2xl border-4 border-white bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg"><Sparkles size={20}/></span>Loop</button>
        <button type="button" onClick={onOpenVault} className="flex flex-col items-center gap-1 py-1.5 text-[10px] font-medium text-slate-500"><Wallet size={18}/>Vault</button>
        <button type="button" onClick={onOpenSettings} className="flex flex-col items-center gap-1 py-1.5 text-[10px] font-medium text-slate-500"><Settings size={18}/>Settings</button>
      </nav>
    </div>
  );
}

function Card({ label, value, surface }: { label: string; value: number; surface: string }) {
  return (
    <div className={`p-4 rounded-2xl border ${surface}`}>
      <p className="text-xs text-slate-400">{label}</p>
      <p className="text-2xl font-bold">{value}</p>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-slate-400">{label}</dt>
      <dd className="break-words">{value}</dd>
    </div>
  );
}

function Pill({ children }: { children: React.ReactNode }) {
  return <span className="px-2.5 py-1 rounded-full border border-slate-700 text-slate-300 bg-slate-800/60">{children}</span>;
}
