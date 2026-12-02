// StackRails policies and findings in the sidebar, with "Fix with Claude" on each finding.
// Data comes from stackrails.py beside this file, over the StackRails MCP server, signed in as Claude.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, appHome, theme, checking, window, run, notify, spaces } from "herdr";

const SEV = ["block", "warn", "inform"];
const PY = window()?.platform === "windows" ? "python" : "python3";
const SEV_LABEL = { block: "Block", warn: "Warn", inform: "Inform" };

function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
}
const pretty = (n) => (n || "").replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
const openUrl = (u) => u && exec(...{ windows: ["explorer", [u]], macos: ["open", [u]] }[window()?.platform] ?? ["xdg-open", [u]]).catch(() => {});
// The space folder's repo and the repos nested one level inside it, named by their origin remote.
const REPOS = "import os,sys,json,subprocess as s\nb=sys.argv[1];out=[]\nds=[b]+[os.path.join(b,n) for n in sorted(os.listdir(b)) if n not in('node_modules','.git') and os.path.isdir(os.path.join(b,n))]\nfor d in ds:\n  if not os.path.exists(os.path.join(d,'.git')): continue\n  try: u=s.run(['git','-C',d,'remote','get-url','origin'],capture_output=True,text=True,timeout=10).stdout.strip()\n  except Exception: u=''\n  out.append((u.rstrip('/').split('/')[-1].split(':')[-1] if u else os.path.basename(d)).removesuffix('.git'))\nprint(json.dumps(sorted(set(out))))";
const hay = (...xs) => xs.filter(Boolean).join(" ").toLowerCase();

export default class StackRails extends View {
  init(_props, cx) {
    this.data = null;
    this.busy = false;
    this.view = localStorage.getItem("view") || "findings";
    this.open = new Set(["sev-block", "sev-warn"]);
    this.policyFilter = null;
    this.scope = localStorage.getItem("scope") || "repo";
    this.repos = [];
    this.q = "";
    this.search = InputState.new({ placeholder: "Search policies, findings, files…" });
    this.search.on("change", (_e, cx) => { this.q = this.search.value().trim().toLowerCase(); cx.notify(); });
    if (checking()) return;
    this.watchSpace(cx);
    cx.timer.every(1500, (cx) => this.watchSpace(cx));
    this.load(cx);
    cx.timer.every(30000, (cx) => {
      if (window()?.visible === false) return;
      if (!this.data || Date.now() - (this.data.fetched_at || 0) > 300000) this.load(cx); else cx.notify();
    });
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.notify();
    const script = `${appHome()}/mods/stackrails/stackrails.py`.replace(/\//g, PY === "python" ? "\\" : "/");
    cx.spawn(async (cx) => {
      try {
        const r = await exec(PY, ["-I", script], { timeout: 180000 });
        const d = JSON.parse(r.stdout);
        if (d.error && this.data && !this.data.error) this.data.stale = d; else this.data = d;
      } catch (e) { this.data = { error: "Could not load", hint: String(e) }; }
      this.busy = false;
      cx.notify();
    });
  }

  watchSpace(cx) {
    const sp = spaces().find((s) => s.active);
    if (!sp || sp.folder === this.folder) return;
    this.folder = sp.folder;
    this.spaceName = sp.name;
    this.repos = [];
    cx.spawn(async (cx) => {
      const folder = sp.folder;
      try {
        const r = await exec(PY, ["-I", "-c", REPOS, folder], { timeout: 30000 });
        if (folder === this.folder) this.repos = JSON.parse(r.stdout || "[]");
      } catch { if (folder === this.folder) this.repos = []; }
      cx.notify();
    });
  }

  // A finding belongs to a repo when its component, resource or any file path names that repo.
  inRepo(f) {
    if (this.scope !== "repo") return true;
    const names = this.repos.map((r) => r.toLowerCase());
    const files = [f.file, ...(f.causedByFiles || [])].filter(Boolean).map((p) => p.toLowerCase());
    return names.some((n) => (f.component || "").toLowerCase() === n || (f.resource || "").toLowerCase() === n || files.some((p) => p.startsWith(`${n}/`)));
  }

  matches(f) { return !this.q || hay(f.policy, f.evidence, f.component, f.resource, f.file, (f.owners || []).join(" ")).includes(this.q); }

  visible(d) { return d.findings.filter((f) => this.inRepo(f) && this.matches(f)); }

  toggle(cx, key) { this.open.has(key) ? this.open.delete(key) : this.open.add(key); cx.notify(); }

  sevColor(t, s) { return { block: t.blocked, warn: "#cca700", inform: t.accent }[s] ?? t.dim; }

  btn(t, id, label, fn, primary = false) {
    return h_flex().id(id).h(24).px(9).rounded(4).items_center().cursor_pointer().text_size(11.5).font_medium()
      .bg(primary ? t.accent : t.raised).text_color(primary ? "#ffffff" : t.foreground)
      .hover((s) => s.bg(primary ? "#026ec1" : t.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); })
      .child(div().child(label));
  }

  fix(f) {
    const where = [f.component && `Component: ${f.component}.`, f.file && `File: ${f.file}${f.lineStart ? `:${f.lineStart}` : ""}.`].filter(Boolean).join(" ");
    const task = `Fix StackRails finding ${f.id} (policy ${f.policy}, severity ${f.severity}). Evidence: ${f.evidence} ${where} ` +
      `Start with the StackRails rules tool, action=why, entityId=${f.id}, limit=1, detail=brief. Make the fix, then check it with rules action=finish before you report.`;
    run("tab.new", { name: `Fix · ${f.policy}`.slice(0, 40), argv: ["claude"], task });
    notify({ title: "Claude is on it", body: pretty(f.policy), level: "info", timeout: 3000 });
  }

  head(t, key, color, title, count, extra) {
    const open = this.open.has(key);
    return h_flex().id(key).h(26).px(8).gap(6).flex_none().items_center().cursor_pointer().rounded(4)
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.toggle(cx, key))
      .child(svg(`mods/stackrails/chevron-${open ? "down" : "right"}.svg`).size(10).text_color(t.dim))
      .child(div().w(3).h(12).rounded(2).bg(color))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_semibold().text_color(t.foreground).child(title))
      .when(Boolean(extra), (el) => el.child(extra))
      .child(div().px(6).h(16).rounded(8).bg(color + "26").text_size(10).font_semibold().text_color(color).flex().items_center().child(String(count)));
  }

  policyRow(t, p) {
    const key = `p-${p.entity_id}`, open = this.open.has(key);
    const state = !p.enabled ? "off" : p.last_result?.state ?? "not run";
    const dot = !p.enabled ? t.dim : state === "fail" ? t.blocked : state === "pass" ? t.done : t.input;
    return v_flex().flex_none()
      .child(h_flex().id(key).h(26).pl(26).pr(8).gap(7).items_center().cursor_pointer().rounded(4)
        .bg(open ? t.selected : t.chrome).hover((s) => s.bg(open ? t.selected : t.hover)).on_click((_e, cx) => this.toggle(cx, key))
        .child(div().size(7).rounded(4).flex_none().bg(dot))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(p.enabled ? t.foreground : t.dim).child(pretty(p.name)))
        .when(p.openViolations > 0, (el) => el.child(div().text_size(10.5).font_semibold().text_color(this.sevColor(t, p.severity)).child(String(p.openViolations)))))
      .when(open, (el) => el.child(v_flex().ml(26).mr(8).mb(6).p(10).gap(6).rounded(5).bg(t.surface).border(1).border_color(t.border).text_size(11.5)
        .when(Boolean(p.description), (el) => el.child(div().text_color(t.foreground).child(p.description)))
        .child(div().text_color(t.muted).child([`Pack ${p.pack || "–"}`, p.enabled ? "On" : "Off", state === "fail" ? "Failing" : state === "pass" ? "Passing" : null,
          p.evaluated_components ? `${p.evaluated_components} components checked` : null, p.last_evaluated_at ? `evaluated ${ago(Date.parse(p.last_evaluated_at))}` : null].filter(Boolean).join("  ·  ")))
        .child(h_flex().gap(6).pt(2)
          .when(p.openViolations > 0, (el) => el.child(this.btn(t, `pf-${p.entity_id}`, `Show ${p.openViolations} findings`, (cx) => {
            this.policyFilter = p.entity_id; this.view = "findings"; this.open.add(`fg-${p.entity_id}`); cx.notify();
          }, true)))
          .child(this.btn(t, `po-${p.entity_id}`, "Open in portal", () => openUrl(p.portal_url))))));
  }

  findingRow(t, f) {
    const key = `f-${f.id}`, open = this.open.has(key);
    const where = f.component || f.resource || "";
    return v_flex().flex_none()
      .child(v_flex().id(key).pl(26).pr(8).py(4).gap(1).cursor_pointer().rounded(4)
        .bg(open ? t.selected : t.chrome).hover((s) => s.bg(open ? t.selected : t.hover)).on_click((_e, cx) => this.toggle(cx, key))
        .child(div().truncate().text_size(12).text_color(t.foreground).child(where || pretty(f.policy)))
        .child(div().truncate().text_size(11).text_color(t.dim).child(f.evidence || "")))
      .when(open, (el) => el.child(v_flex().ml(26).mr(8).mb(6).p(10).gap(6).rounded(5).bg(t.surface).border(1).border_color(t.border).text_size(11.5)
        .child(div().text_color(t.foreground).child(f.evidence || "No evidence recorded"))
        .child(div().text_color(t.muted).child([f.resourceType, f.owners?.length ? `Owners ${f.owners.join(", ")}` : "No owner",
          f.detectedAt ? `detected ${ago(Date.parse(f.detectedAt))}` : null, f.status].filter(Boolean).join("  ·  ")))
        .when(Boolean(f.file), (el) => el.child(div().truncate().text_color(t.accent).child(`${f.file}${f.lineStart ? `:${f.lineStart}` : ""}`)))
        .child(h_flex().gap(6).pt(2)
          .child(this.btn(t, `fx-${f.id}`, "✦ Fix with Claude", () => this.fix(f), true))
          .child(this.btn(t, `fo-${f.id}`, "Open in portal", () => openUrl(f.portal_url)))
          .child(this.btn(t, `fc-${f.id}`, "Copy id", (cx) => { cx.write_to_clipboard(f.id); notify({ title: "Copied", level: "info", timeout: 1500 }); })))));
  }

  policies(t, d) {
    const out = [];
    const scoped = this.scope === "repo" ? new Map() : null;
    if (scoped) for (const f of d.findings.filter((f) => this.inRepo(f))) scoped.set(f.policyEntityId, (scoped.get(f.policyEntityId) || 0) + 1);
    const pol = d.policies
      .filter((p) => !scoped || scoped.has(p.entity_id))
      .filter((p) => !this.q || hay(p.name, p.description, p.pack).includes(this.q))
      .map((p) => (scoped ? { ...p, openViolations: scoped.get(p.entity_id) } : p));
    if (!pol.length) out.push(this.empty(t, "policies"));
    for (const s of SEV) {
      const list = pol.filter((p) => p.severity === s).sort((a, b) => (b.openViolations || 0) - (a.openViolations || 0) || Number(b.enabled) - Number(a.enabled));
      if (!list.length) continue;
      const failing = list.filter((p) => p.enabled && p.last_result?.state === "fail").length;
      out.push(this.head(t, `sev-${s}`, this.sevColor(t, s), `${SEV_LABEL[s].toUpperCase()} POLICIES`, list.length,
        failing ? div().text_size(10.5).text_color(t.dim).child(`${failing} failing`) : null));
      if (this.open.has(`sev-${s}`)) out.push(...list.map((p) => this.policyRow(t, p)));
    }
    return out;
  }

  findings(t, d) {
    const groups = new Map();
    for (const f of this.visible(d)) {
      if (this.policyFilter && f.policyEntityId !== this.policyFilter) continue;
      if (!groups.has(f.policyEntityId)) groups.set(f.policyEntityId, { policy: f.policy, severity: f.severity, items: [] });
      groups.get(f.policyEntityId).items.push(f);
    }
    const sorted = [...groups.entries()].sort(([, a], [, b]) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity) || b.items.length - a.items.length);
    const out = [];
    if (this.policyFilter) out.push(h_flex().mx(8).mb(4).h(24).px(8).gap(6).items_center().rounded(4).bg(t.accent + "1f").text_size(11).text_color(t.accent)
      .child(div().flex_1().truncate().child(`Policy: ${pretty(sorted[0]?.[1].policy || "")}`))
      .child(div().id("clear-filter").cursor_pointer().child("✕").on_click((_e, cx) => { this.policyFilter = null; cx.notify(); })));
    for (const [id, g] of sorted) {
      out.push(this.head(t, `fg-${id}`, this.sevColor(t, g.severity), pretty(g.policy), g.items.length, null));
      if (this.open.has(`fg-${id}`)) out.push(...g.items.slice(0, 60).map((f) => this.findingRow(t, f)),
        ...(g.items.length > 60 ? [div().pl(26).py(2).text_size(10.5).text_color(t.dim).child(`+${g.items.length - 60} more in the portal`)] : []));
    }
    if (!out.length) out.push(this.empty(t, "findings"));
    return out;
  }

  tab(t, id, label, n) {
    const on = this.view === id;
    return h_flex().id(`v-${id}`).flex_1().h(24).gap(5).rounded(4).items_center().justify_center().cursor_pointer().text_size(11.5).font_medium()
      .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { this.view = id; localStorage.setItem("view", id); cx.notify(); })
      .child(div().child(label)).child(div().text_color(t.dim).child(String(n)));
  }

  render() {
    const t = theme();
    const d = this.data;
    const head = h_flex().h(36).px(12).pt(4).flex_none().items_center().gap(6)
      .child(svg("mods/stackrails/rails.svg").size(13).text_color(t.accent))
      .child(div().text_size(11.5).font_semibold().text_color(t.muted).child("STACKRAILS"))
      .when(Boolean(d?.org), (el) => el.child(div().px(6).h(16).rounded(8).bg(t.raised).text_size(10).text_color(t.muted).flex().items_center().child(`${d.org}${d.environment && d.environment !== "production" ? ` · ${d.environment}` : ""}`)))
      .child(div().flex_1())
      .when(Boolean(d?.fetched_at), (el) => el.child(div().text_size(10.5).text_color(t.dim).child(this.busy ? "loading…" : ago(d.fetched_at))))
      .child(div().id("sr-refresh").px(6).h(22).rounded(5).flex().items_center().text_size(12.5).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Load again").on_click((_e, cx) => this.load(cx)).child("↻"));
    const root = v_flex().size_full().min_h(0).bg(t.chrome).text_size(12.5).child(head);
    if (!d) return root.child(div().px(14).py(10).text_size(12).text_color(t.dim).child("Loading policies and findings…"));
    if (d.error) return root.child(v_flex().px(14).py(10).gap(6).text_size(12)
      .child(div().text_color(t.foreground).child(d.error)).child(div().text_color(t.dim).child(d.hint || "")));
    const inScope = d.findings.filter((f) => this.inRepo(f));
    const failing = this.scope === "repo" ? new Set(inScope.map((f) => f.policyEntityId)).size : d.policies.filter((p) => p.enabled && p.last_result?.state === "fail").length;
    const blocks = inScope.filter((f) => f.severity === "block").length;
    const open = this.scope === "repo" ? inScope.length : d.findings_total ?? d.findings.length;
    const summary = h_flex().mx(10).mb(8).gap(6).flex_none()
      .children([[blocks, "block findings", t.blocked], [open, "open findings", "#cca700"], [failing, "policies failing", t.accent]].map(([n, l, c], i) =>
        v_flex().id(`sum-${i}`).flex_1().px(8).py(6).rounded(5).bg(t.surface).border(1).border_color(t.border)
          .child(div().text_size(16).font_semibold().text_color(c).child(String(n))).child(div().text_size(10).text_color(t.dim).child(l))));
    const scopeBtn = (id, label, tip) => h_flex().id(`sc-${id}`).flex_1().min_w(0).h(22).px(6).rounded(4).items_center().justify_center().cursor_pointer().text_size(11)
      .bg(this.scope === id ? t.selected : t.chrome).text_color(this.scope === id ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground)).tooltip(tip)
      .on_click((_e, cx) => { this.scope = id; localStorage.setItem("scope", id); cx.notify(); })
      .child(div().truncate().child(label));
    const scopeRow = h_flex().mx(10).mb(6).p(2).gap(2).flex_none().rounded(5).border(1).border_color(t.border)
      .child(scopeBtn("repo", `This space · ${this.repos.length ? this.repos.join(", ") : this.spaceName || "…"}`, `Findings in ${this.repos.join(", ") || "this space's repos"}`))
      .child(h_flex().flex_none().w(88).child(scopeBtn("org", `Whole ${d.org || "org"}`, "Every finding in the org")));
    const searchBox = div().mx(10).mb(6).px(8).py(2).flex_none().rounded(4).border(1).border_color(t.input).bg(t.background).child(Input.new(this.search));
    const shown = this.visible(d);
    const polCount = this.scope === "repo" ? failing : d.policies.length;
    return root.child(scopeRow).child(summary)
      .when(Boolean(d.stale), (el) => el.child(div().mx(10).mb(6).text_size(10.5).text_color("#cca700").child(`${d.stale.error}: showing the last load`)))
      .child(searchBox)
      .child(h_flex().mx(10).mb(6).p(2).gap(2).flex_none().rounded(5).bg(t.chrome).border(1).border_color(t.border)
        .child(this.tab(t, "findings", "Findings", shown.length)).child(this.tab(t, "policies", "Policies", polCount)))
      .child(v_flex().id("sr-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(2).pb(8).gap(1)
        .children(this.view === "policies" ? this.policies(t, d) : this.findings(t, d)));
  }

  empty(t, what) {
    const repoMiss = this.scope === "repo" && !this.q;
    return v_flex().mx(10).my(6).p(10).gap(6).rounded(5).bg(t.surface).border(1).border_color(t.border).text_size(11.5)
      .child(div().text_color(t.foreground).child(this.q ? `Nothing matches "${this.q}".` : repoMiss ? `No ${what} for ${this.repos.join(", ") || "this space"} in ${this.data?.org || "this org"}.` : `No open ${what}.`))
      .when(repoMiss, (el) => el.child(div().text_color(t.dim).child(`StackRails matches findings to this space's repos by name. ${this.data?.org || "This org"} may not have indexed them.`))
        .child(h_flex().pt(2).child(this.btn(t, "go-org", `Show the whole ${this.data?.org || "org"}`, (cx) => { this.scope = "org"; localStorage.setItem("scope", "org"); cx.notify(); }, true))));
  }
}
