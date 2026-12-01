"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { Check, CirclePlus, Copy, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";

type Criterion = "DEPARTMENT" | "DESIGNATION" | "EMPLOYEE_TYPE" | "ROLE";
type TemplateEligibilityRule = { criterion: Criterion | "EMPLOYEE"; value: string };
type BandInput = { value: number; label: string; description?: string };
type KpiInput = {
  name: string;
  code: string;
  description: string;
  evaluationCriteria: string;
  weight: number;
  isRequired: boolean;
};
type SectionInput = { name: string; code: string; description: string; kpis: KpiInput[] };
type EligibilityRule = { criterion: Criterion; value: string };
type TemplateForm = {
  name: string;
  code: string;
  description: string;
  ratingScaleId: string;
  sections: SectionInput[];
  eligibility: EligibilityRule[];
};
type RatingScale = {
  id: number;
  name: string;
  code: string;
  bands: Array<{ rating_value: number | string; label: string; description: string | null }>;
  _count: { templates: number };
};
type Template = {
  id: number;
  name: string;
  code: string;
  version: number;
  description: string | null;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  rating_scale_id: number;
  ratingScale: RatingScale;
  sections: Array<{
    id: number;
    name: string;
    code: string;
    description: string | null;
    kpis: Array<{
      id: number;
      name: string;
      code: string;
      description: string | null;
      evaluation_criteria: string | null;
      weight: number | string;
      is_required: boolean;
    }>;
  }>;
  eligibility: TemplateEligibilityRule[];
  _count: { cycles: number; appraisals: number };
};
type Options = {
  departments: Array<{ id: number; name: string }>;
  designations: string[];
  employeeTypes: string[];
  roles: string[];
};

const defaultBands: BandInput[] = [
  { value: 5, label: "Outstanding" },
  { value: 4, label: "Exceeds Expectations" },
  { value: 3, label: "Meets Expectations" },
  { value: 2, label: "Needs Improvement" },
  { value: 1, label: "Unsatisfactory" },
];

const emptyKpi = (): KpiInput => ({
  name: "",
  code: "",
  description: "",
  evaluationCriteria: "",
  weight: 0,
  isRequired: true,
});
const emptySection = (): SectionInput => ({
  name: "",
  code: "",
  description: "",
  kpis: [emptyKpi()],
});
const emptyForm = (): TemplateForm => ({
  name: "",
  code: "",
  description: "",
  ratingScaleId: "",
  sections: [emptySection()],
  eligibility: [],
});

function messageFrom(data: { error?: string; message?: string }) {
  return data.error || data.message || "The appraisal template request failed.";
}

function toggleRule(
  rules: EligibilityRule[],
  criterion: Criterion,
  value: string
): EligibilityRule[] {
  return rules.some((rule) => rule.criterion === criterion && rule.value === value)
    ? rules.filter((rule) => !(rule.criterion === criterion && rule.value === value))
    : [...rules, { criterion, value }];
}

export default function AppraisalTemplatesClient() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [scales, setScales] = useState<RatingScale[]>([]);
  const [options, setOptions] = useState<Options | null>(null);
  const [form, setForm] = useState<TemplateForm>(emptyForm());
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [scaleName, setScaleName] = useState("Standard 5-point scale");
  const [scaleCode, setScaleCode] = useState("STANDARD-5");
  const [bands, setBands] = useState<BandInput[]>(defaultBands);

  const loadData = useCallback(async () => {
    try {
      const responses = await Promise.all([
        fetch("/api/appraisals/templates"),
        fetch("/api/appraisals/rating-scales"),
        fetch("/api/appraisals/template-options"),
      ]);
      const results = await Promise.all(responses.map((response) => response.json()));
      const failedIndex = responses.findIndex((response, index) => !response.ok || !results[index].success);
      if (failedIndex !== -1) throw new Error(messageFrom(results[failedIndex]));
      setTemplates(results[0].data);
      setScales(results[1].data);
      setOptions(results[2].data);
    } catch (error) {
      console.error("Failed to load appraisal template management data:", error);
      toast.error(error instanceof Error ? error.message : "Unable to load appraisal templates.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadData);
  }, [loadData]);

  const totalWeight = useMemo(
    () => form.sections.flatMap((section) => section.kpis).reduce((sum, kpi) => sum + Number(kpi.weight || 0), 0),
    [form.sections]
  );
  const selectedScale = scales.find((scale) => String(scale.id) === form.ratingScaleId);

  const reset = () => {
    setEditingId(null);
    setForm(emptyForm());
  };

  const edit = (template: Template) => {
    setEditingId(template.id);
    setForm({
      name: template.name,
      code: template.code,
      description: template.description || "",
      ratingScaleId: String(template.rating_scale_id),
      sections: template.sections.map((section) => ({
        name: section.name,
        code: section.code,
        description: section.description || "",
        kpis: section.kpis.map((kpi) => ({
          name: kpi.name,
          code: kpi.code,
          description: kpi.description || "",
          evaluationCriteria: kpi.evaluation_criteria || "",
          weight: Number(kpi.weight),
          isRequired: kpi.is_required,
        })),
      })),
      eligibility: template.eligibility
        .filter((rule) => rule.criterion !== "EMPLOYEE")
        .map((rule) => ({ criterion: rule.criterion as Criterion, value: rule.value })),
    });
    document.getElementById("template-editor")?.scrollIntoView({ behavior: "smooth" });
  };

  const updateForm = (update: Partial<TemplateForm>) =>
    setForm((current) => ({ ...current, ...update }));

  const updateSection = (sectionIndex: number, update: Partial<SectionInput>) =>
    setForm((current) => ({
      ...current,
      sections: current.sections.map((section, index) =>
        index === sectionIndex ? { ...section, ...update } : section
      ),
    }));

  const updateKpi = (sectionIndex: number, kpiIndex: number, update: Partial<KpiInput>) =>
    setForm((current) => ({
      ...current,
      sections: current.sections.map((section, index) =>
        index !== sectionIndex
          ? section
          : {
              ...section,
              kpis: section.kpis.map((kpi, index) =>
                index === kpiIndex ? { ...kpi, ...update } : kpi
              ),
            }
      ),
    }));

  const save = async () => {
    if (!form.name.trim() || !form.code.trim() || !form.ratingScaleId) {
      toast.error("Enter a template name and code, and select a rating scale.");
      return null;
    }
    if (form.sections.some((section) => !section.name.trim() || !section.code.trim() || !section.kpis.length)) {
      toast.error("Every section needs a name, code, and at least one KPI.");
      return null;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/appraisals/templates", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingId ? { templateId: editingId } : {}),
          ...form,
          ratingScaleId: Number(form.ratingScaleId),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(messageFrom(result));
      setEditingId(result.data.id);
      await loadData();
      toast.success(editingId ? "Template version saved as a draft." : "Template draft created.");
      return result.data.id as number;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save the template.");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const activate = async () => {
    const templateId = await save();
    if (!templateId) return;
    setSaving(true);
    try {
      const response = await fetch("/api/appraisals/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "activate", templateId }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(messageFrom(result));
      toast.success("Template activated and available for appraisal cycles.");
      reset();
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to activate the template.");
    } finally {
      setSaving(false);
    }
  };

  const createScale = async () => {
    setSaving(true);
    try {
      const response = await fetch("/api/appraisals/rating-scales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: scaleName, code: scaleCode, bands }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(messageFrom(result));
      await loadData();
      setForm((current) => ({ ...current, ratingScaleId: String(result.data.id) }));
      toast.success("Rating scale created.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to create the rating scale.");
    } finally {
      setSaving(false);
    }
  };

  const criterionOptions: Array<{ criterion: Criterion; label: string; values: Array<{ value: string; label: string }> }> = [
    { criterion: "DEPARTMENT", label: "Departments", values: (options?.departments || []).map((item) => ({ value: String(item.id), label: item.name })) },
    { criterion: "DESIGNATION", label: "Designations", values: (options?.designations || []).map((value) => ({ value, label: value })) },
    { criterion: "EMPLOYEE_TYPE", label: "Employee types", values: (options?.employeeTypes || []).map((value) => ({ value, label: value.replace("_", " ") })) },
    { criterion: "ROLE", label: "Roles", values: (options?.roles || []).map((value) => ({ value, label: value })) },
  ];

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">Performance</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Appraisal Templates & KPIs</h1>
            <p className="mt-1 text-sm text-slate-600">Build reusable scorecards, rating scales, and employee-category applicability.</p>
          </div>
          <button type="button" onClick={() => { setLoading(true); void loadData(); }} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </header>

        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-semibold text-slate-900">Rating scale configuration</h2>
            <p className="mt-1 text-xs text-slate-500">The suggested 5-point scale is prefilled. Custom labels are saved as an immutable scale for templates.</p>
          </div>
          <div className="grid gap-5 p-5 lg:grid-cols-[1fr_1.2fr]">
            <div className="space-y-3">
              <label className="block text-sm font-medium text-slate-700">Existing scales
                <select value={form.ratingScaleId} onChange={(event) => updateForm({ ratingScaleId: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal">
                  <option value="">Select a rating scale</option>
                  {scales.map((scale) => <option key={scale.id} value={scale.id}>{scale.name} · {scale.code}</option>)}
                </select>
              </label>
              {selectedScale && (
                <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                  {selectedScale.bands.map((band) => <div key={String(band.rating_value)}>{Number(band.rating_value)} – {band.label}</div>)}
                </div>
              )}
            </div>
            <div className="space-y-3 rounded-lg border border-slate-200 p-4">
              <h3 className="text-sm font-semibold text-slate-800">Create a scale or configure labels</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <input value={scaleName} onChange={(event) => setScaleName(event.target.value)} aria-label="Rating scale name" placeholder="Scale name" className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
                <input value={scaleCode} onChange={(event) => setScaleCode(event.target.value)} aria-label="Rating scale code" placeholder="Unique scale code" className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div className="space-y-2">
                {bands.map((band, index) => (
                  <div key={index} className="grid grid-cols-[90px_1fr_auto] gap-2">
                    <input type="number" step="0.01" value={band.value} onChange={(event) => setBands((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, value: Number(event.target.value) } : item))} aria-label={`Rating value ${index + 1}`} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
                    <input value={band.label} onChange={(event) => setBands((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, label: event.target.value } : item))} aria-label={`Rating label ${index + 1}`} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
                    <button type="button" onClick={() => setBands((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label="Remove rating band" className="rounded p-2 text-rose-600 hover:bg-rose-50"><Trash2 size={15} /></button>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setBands((current) => [...current, { value: 0, label: "" }])} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700"><Plus size={14} /> Add rating</button>
                <button type="button" onClick={() => void createScale()} disabled={saving || !bands.length} className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"><Check size={14} /> Save rating scale</button>
              </div>
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div><h2 className="font-semibold text-slate-900">Templates</h2><p className="mt-1 text-xs text-slate-500">Referenced templates remain unchanged; edits create a new draft version.</p></div>
            <button type="button" onClick={reset} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white"><CirclePlus size={15} /> New template</button>
          </div>
          {loading ? <div className="p-8 text-center text-sm text-slate-500">Loading templates...</div> : templates.length === 0 ? <div className="p-8 text-center text-sm text-slate-500">No appraisal templates created yet.</div> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-5 py-3">Template</th><th className="px-5 py-3">Rating scale</th><th className="px-5 py-3">Sections / KPIs</th><th className="px-5 py-3">Status</th><th className="px-5 py-3 text-right">Actions</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {templates.map((template) => (
                    <tr key={template.id} className="hover:bg-slate-50">
                      <td className="px-5 py-4"><div className="font-medium text-slate-900">{template.name} <span className="text-slate-500">v{template.version}</span></div><div className="text-xs text-slate-500">{template.code}</div></td>
                      <td className="px-5 py-4 text-slate-600">{template.ratingScale.name}</td>
                      <td className="px-5 py-4 text-slate-600">{template.sections.length} / {template.sections.reduce((sum, section) => sum + section.kpis.length, 0)}</td>
                      <td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${template.status === "ACTIVE" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{template.status}</span><div className="mt-1 text-xs text-slate-500">{template._count.cycles} cycles · {template._count.appraisals} appraisals</div></td>
                      <td className="px-5 py-4 text-right"><button type="button" onClick={() => edit(template)} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"><Pencil size={13} /> {template.status === "DRAFT" ? "Edit draft" : "New version"}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section id="template-editor" className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-semibold text-slate-900">{editingId ? "Edit template / create version" : "Create template draft"}</h2>
            <p className="mt-1 text-xs text-slate-500">Activation requires every KPI weight to be valid and the total to equal exactly 100%.</p>
          </div>
          <div className="space-y-6 p-5">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <Field label="Template name" value={form.name} onChange={(value) => updateForm({ name: value })} />
              <Field label="Template code" value={form.code} onChange={(value) => updateForm({ code: value })} />
              <label className="block text-sm font-medium text-slate-700">Rating scale
                <select value={form.ratingScaleId} onChange={(event) => updateForm({ ratingScaleId: event.target.value })} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal">
                  <option value="">Select a scale</option>
                  {scales.map((scale) => <option key={scale.id} value={scale.id}>{scale.name} · {scale.code}</option>)}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700 md:col-span-2 lg:col-span-3">Description
                <textarea value={form.description} onChange={(event) => updateForm({ description: event.target.value })} rows={2} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
              </label>
            </div>

            <div className="rounded-lg border border-slate-200 p-4">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div><h3 className="font-semibold text-slate-900">Template applicability</h3><p className="mt-1 text-xs text-slate-500">Rules are combined as alternatives; no rules means the template is generally applicable.</p></div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${Math.round(totalWeight * 100) === 10000 ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>KPI weight total: {totalWeight.toFixed(2)}%</span>
              </div>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                {criterionOptions.map((group) => (
                  <fieldset key={group.criterion} className="max-h-44 space-y-2 overflow-y-auto rounded-md border border-slate-200 p-3">
                    <legend className="px-1 text-xs font-semibold text-slate-700">{group.label}</legend>
                    {group.values.length ? group.values.map((option) => (
                      <label key={option.value} className="flex items-center gap-2 text-xs text-slate-700">
                        <input type="checkbox" checked={form.eligibility.some((rule) => rule.criterion === group.criterion && rule.value === option.value)} onChange={() => updateForm({ eligibility: toggleRule(form.eligibility, group.criterion, option.value) })} />
                        <span>{option.label}</span>
                      </label>
                    )) : <p className="text-xs text-slate-400">No options available.</p>}
                  </fieldset>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-slate-900">Sections and KPIs</h3>
                <button type="button" onClick={() => updateForm({ sections: [...form.sections, emptySection()] })} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700"><Plus size={14} /> Add section</button>
              </div>
              {form.sections.map((section, sectionIndex) => (
                <div key={sectionIndex} className="space-y-4 rounded-lg border border-slate-200 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="font-medium text-slate-800">Section {sectionIndex + 1}</h4>
                    <button type="button" onClick={() => updateForm({ sections: form.sections.filter((_, index) => index !== sectionIndex) })} disabled={form.sections.length === 1} aria-label="Remove section" className="rounded p-2 text-rose-600 hover:bg-rose-50 disabled:opacity-40"><Trash2 size={15} /></button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Section name" value={section.name} onChange={(value) => updateSection(sectionIndex, { name: value })} />
                    <Field label="Section code" value={section.code} onChange={(value) => updateSection(sectionIndex, { code: value })} />
                    <Field label="Section description" value={section.description} onChange={(value) => updateSection(sectionIndex, { description: value })} />
                  </div>
                  <div className="space-y-3">
                    {section.kpis.map((kpi, kpiIndex) => (
                      <div key={kpiIndex} className="space-y-3 rounded-md bg-slate-50 p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase text-slate-600">KPI {kpiIndex + 1}</span>
                          <button type="button" onClick={() => updateSection(sectionIndex, { kpis: section.kpis.filter((_, index) => index !== kpiIndex) })} disabled={section.kpis.length === 1} aria-label="Remove KPI" className="rounded p-1.5 text-rose-600 hover:bg-rose-100 disabled:opacity-40"><Trash2 size={14} /></button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <Field label="KPI name" value={kpi.name} onChange={(value) => updateKpi(sectionIndex, kpiIndex, { name: value })} />
                          <Field label="KPI code" value={kpi.code} onChange={(value) => updateKpi(sectionIndex, kpiIndex, { code: value })} />
                          <label className="block text-xs font-medium text-slate-700">Weight (%)
                            <input type="number" min="0.01" max="100" step="0.01" value={kpi.weight} onChange={(event) => updateKpi(sectionIndex, kpiIndex, { weight: Number(event.target.value) })} className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-normal" />
                          </label>
                          <label className="flex items-center gap-2 pt-5 text-xs font-medium text-slate-700">
                            <input type="checkbox" checked={kpi.isRequired} onChange={(event) => updateKpi(sectionIndex, kpiIndex, { isRequired: event.target.checked })} />
                            Mandatory KPI
                          </label>
                          <Field label="KPI description" value={kpi.description} onChange={(value) => updateKpi(sectionIndex, kpiIndex, { description: value })} />
                          <Field label="Evaluation criteria" value={kpi.evaluationCriteria} onChange={(value) => updateKpi(sectionIndex, kpiIndex, { evaluationCriteria: value })} />
                        </div>
                      </div>
                    ))}
                    <button type="button" onClick={() => updateSection(sectionIndex, { kpis: [...section.kpis, emptyKpi()] })} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700"><Plus size={14} /> Add KPI</button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap justify-end gap-3 border-t border-slate-100 pt-4">
              {editingId && <button type="button" onClick={reset} className="rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100">Cancel</button>}
              <button type="button" onClick={() => void save()} disabled={saving || !scales.length} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50"><Copy size={15} /> {saving ? "Saving..." : "Save draft"}</button>
              <button type="button" onClick={() => void activate()} disabled={saving || !scales.length} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"><Check size={16} /> Save and activate</button>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-xs font-medium text-slate-700">{label}
      <input value={value} onChange={(event) => onChange(event.target.value)} className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-normal" />
    </label>
  );
}
