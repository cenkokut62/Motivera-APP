import {
  AvatarStack,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  OverviewSkeleton,
  Page,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  Alert,
  cn,
  toast,
} from "@motivera/ui";
import {
  Check,
  ChevronDown,
  Download,
  Ellipsis,
  FileText,
  Layers,
  List,
  MapPin,
  PencilLine,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "@motivera/ui/icons";
import { t } from "@motivera/ui/i18n";
import {
  Briefcase,
  Building2,
  ChartColumn,
  Maximize2,
  Network,
  Play,
  Redo2,
  Undo2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { type PanelState, usePanel } from "../../lib/panel";
import { supabase } from "../../lib/supabase";
import { CardListsDialog } from "../card-lists";
import { type NameEdit, NameDialog, type Removal, RemoveDialog } from "../org-dialogs";
import { OrgImportDialog } from "../org-import-dialog";
import { type OrgData, loadOrg } from "../organization";
import { Chart, ListView } from "./chart";
import { diff, toState } from "./data";
import { download, print } from "./export";
import {
  KIND,
  LADDER,
  type State,
  type Unit,
  above,
  anchorOf,
  below,
  byId,
  chainOf,
  childrenOf,
  freeName,
  fullName,
  managerOf,
  nameOf,
  newId,
  seatIn,
  supports,
  titleFor,
  todos,
  unit,
} from "./model";
import { Panel, PersonPanel } from "./panel";
import { Setup } from "./setup";
import { Choice, Ctx, PersonPick, Text, chip } from "./ui";
import { DraftBar, Locations, Staffing } from "./views";

/** Saves finished in this tab: a load that started before the latest one holds old rows. */
let saves = 0;

/** /:slug/organizasyon — the firm's units, who manages them and who works where (doc §4). */
export function OrganizationPage() {
  const panel = usePanel();
  const [data, setData] = useState<OrgData | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const at = saves;
    loadOrg(panel.tenantId, panel.permissions.has("employees.view")).then(
      (d) => {
        // Every save ends in a refresh, so a newer load follows the one dropped here.
        if (cancelled || at !== saves) return;
        setData(d);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows on every structure change in the tenant
  }, [panel.tenantId, panel.revision, panel.permissions]);

  return <OrganizationView panel={panel} data={data} failed={failed} />;
}

/** The screen itself; the dev preview renders it with sample data. */
export function OrganizationView({
  panel,
  data,
  failed,
}: {
  panel: PanelState;
  data: OrgData | undefined;
  failed?: boolean;
}) {
  const [orgId, setOrg] = useState<string | null>(null);
  const [naming, setNaming] = useState<NameEdit | null>(null);
  if (failed)
    return (
      <Page width="wide" title={t("Organizasyon yapısı")}>
        <Alert>{t("Organizasyon yapısı yüklenemedi. Sayfayı yenileyin.")}</Alert>
      </Page>
    );
  if (!data)
    return (
      <Page width="wide" title={t("Organizasyon yapısı")}>
        <OverviewSkeleton />
      </Page>
    );
  const org = data.organizations.find((o) => o.id === orgId) ?? data.organizations[0];
  const dialog = (
    <NameDialog
      edit={naming}
      company={org?.name}
      tenantId={panel.tenantId}
      onClose={() => setNaming(null)}
      onSaved={async (kind, id) => {
        const created = !naming?.id;
        setNaming(null);
        if (kind === "organization") {
          setOrg(id);
          // A company made on this screen has no older approval path to keep.
          if (created) {
            const { error } = await supabase.rpc("apply_org_changes", {
              p_tenant_id: panel.tenantId,
              p_changes: { orgs: [{ id, head_approval: true }] },
            });
            if (error)
              toast.error(t("Şirket eklendi ama onay ayarı kaydedilemedi. Yapıdan açabilirsiniz."));
          }
        }
        panel.refresh();
      }}
    />
  );
  if (!org)
    return (
      <Page width="wide" title={t("Organizasyon yapısı")}>
        <EmptyState
          illustration="people"
          title={t("Önce şirketinizi ekleyin")}
          action={
            panel.permissions.has("org.edit") ? (
              <Button onClick={() => setNaming({ kind: "organization", name: panel.tenantName })}>
                <Plus />
                {t("Şirket ekle")}
              </Button>
            ) : undefined
          }
        />
        {dialog}
      </Page>
    );
  return (
    <>
      <Screen
        key={org.id}
        panel={panel}
        data={data}
        orgId={org.id}
        pickOrg={setOrg}
        setNaming={setNaming}
      />
      {dialog}
    </>
  );
}

interface History {
  past: State[];
  now: State;
  next: State[];
}

/** Every change is saved as the difference between two states, so undo and drafts save the same way. */
function useOrgState(panel: PanelState, data: OrgData, orgId: string) {
  const [hist, setHist] = useState<History>(() => ({
    past: [],
    now: toState(data, orgId),
    next: [],
  }));
  const [draft, setDraft] = useState<History | null>(null);
  const [seen, setSeen] = useState(data);
  const queue = useRef(Promise.resolve());
  const waiting = useRef(0);
  const stale = useRef(false);

  // New data from the database: keep the undo history when it only confirms what we saved.
  // Data that arrives while a save is waiting is already old; the last save asks again.
  if (seen !== data && !draft && waiting.current > 0) setSeen(data);
  else if (seen !== data && !draft) {
    setSeen(data);
    const server = toState(data, orgId);
    let same: boolean;
    try {
      same = !stale.current && !Object.keys(diff(hist.now, server).changes).length;
    } catch {
      same = false;
    }
    stale.current = false;
    setHist(same ? { ...hist, now: server } : { past: [], now: server, next: [] });
  }

  const save = (changes: Record<string, unknown[]>): Promise<boolean> => {
    if (!Object.keys(changes).length) return Promise.resolve(true);
    waiting.current += 1;
    const done = queue.current.then(async () => {
      // Whatever was built on a failed step is dropped with it.
      if (stale.current) {
        waiting.current -= 1;
        panel.refresh();
        return false;
      }
      const { error } = await supabase.rpc("apply_org_changes", {
        p_tenant_id: panel.tenantId,
        p_changes: changes,
      });
      waiting.current -= 1;
      saves += 1;
      if (error) {
        stale.current = true;
        toast.error(
          // Raised by our own triggers with a sentence for the user.
          error.code === "P0001"
            ? error.message
            : error.code === "23514"
              ? t("Adlar en çok 100 karakter olabilir; kadro 1 ile 10000 arasında tam sayı olmalı.")
              : error.code === "23505"
                ? t("Aynı üst birimde bu adda bir kayıt var.")
                : error.code === "23503"
                  ? t(
                      "Silinemedi: bu kayıt başka yerlerde kullanılıyor (ör. işten ayrılan personel).",
                    )
                  : t("Kaydedilemedi. Yetkiniz olmayabilir ya da kayıt değişmiş olabilir."),
        );
      }
      panel.refresh();
      return !error;
    });
    queue.current = done.then(() => undefined);
    return done;
  };

  const after = (saved: Promise<boolean>, message?: string) =>
    void saved.then((ok) => ok && message && toast.success(message));

  /** Saves the step from `from` to `to`, unless a draft is open; returns what `to` became. */
  const commit = (from: State, to: State, message?: string): State | null => {
    try {
      const step = diff(from, to);
      const keys = Object.keys(step.changes);
      const may = panel.permissions;
      // A position made only to seat somebody is left to the database to allow or refuse.
      if (
        (keys.includes("people") && !may.has("employees.edit")) ||
        (keys.some((k) => k !== "people" && k !== "add_roles") && !may.has("org.edit"))
      ) {
        toast.error(t("Bu değişiklik için yetkiniz yok."));
        return null;
      }
      if (!draft) after(save(step.changes), message);
      else if (message) toast.success(message);
      return step.state;
    } catch (e) {
      toast.error((e as Error).message);
      return null;
    }
  };

  const undo = () => {
    const previous = hist.past[hist.past.length - 1];
    const state = previous && commit(hist.now, previous);
    if (state)
      setHist({ past: hist.past.slice(0, -1), now: state, next: [hist.now, ...hist.next] });
  };
  const redo = () => {
    const following = hist.next[0];
    const state = following && commit(hist.now, following);
    if (state) setHist({ past: [...hist.past, hist.now], now: state, next: hist.next.slice(1) });
  };
  const set = (to: State, message?: string) => {
    const state = commit(hist.now, to, message);
    if (state) setHist({ past: [...hist.past.slice(-30), hist.now], now: state, next: [] });
  };

  return {
    s: hist.now,
    set,
    undo,
    redo,
    canUndo: !!hist.past.length && hist.now !== draft?.now,
    canRedo: !!hist.next.length,
    draft,
    startDraft: () => setDraft(hist),
    applyDraft: () => {
      if (!draft) return;
      try {
        after(save(diff(draft.now, hist.now).changes), t("Taslak uygulandı"));
        setDraft(null);
      } catch (e) {
        toast.error((e as Error).message);
      }
    },
    cancelDraft: () => {
      if (draft) setHist(draft);
      setDraft(null);
    },
  };
}

const unfold = (folds: Record<string, boolean>, id?: string) =>
  Object.fromEntries(Object.entries(folds).filter(([k]) => k !== id));

function Screen({
  panel,
  data,
  orgId,
  pickOrg,
  setNaming,
}: {
  panel: PanelState;
  data: OrgData;
  orgId: string;
  pickOrg: (id: string) => void;
  setNaming: (edit: NameEdit) => void;
}) {
  const navigate = useNavigate();
  const org = useOrgState(panel, data, orgId);
  const { s, set, draft } = org;
  const company = s.companies.find((c) => c.id === orgId)!;
  const seesStaff = panel.permissions.has("employees.view");
  // Without the staff list a change could strand people the viewer cannot see.
  const canEdit = panel.permissions.has("org.edit") && seesStaff;
  const canMove = panel.permissions.has("employees.edit") && seesStaff;

  const [setup, setSetup] = useState<number | null>(() => (canEdit && !s.units.length ? 0 : null));
  const [tab, setTab] = useState("build");
  const [mode, setMode] = useState("chart");
  const [selected, setSelected] = useState<string | null>(null);
  const [personId, setPerson] = useState<string | null>(null);
  const [trying, setTrying] = useState<string | null>(null);
  const [showRoles, setShowRoles] = useState(true);
  const [scope, setScope] = useState("");
  const [ladder, setLadder] = useState(false);
  const [location, setLocation] = useState("");
  const [full, setFull] = useState(false);
  const [query, setQuery] = useState("");
  const [allTodos, setAllTodos] = useState(false);
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const [moving, setMoving] = useState<{
    base: State;
    person: string;
    unit: string;
    role: string | null;
  } | null>(null);
  const [removing, setRemoving] = useState<Removal | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [listsOpen, setListsOpen] = useState(false);
  const [switching, setSwitching] = useState(false);

  /** `at` is the tree that holds `id`: a unit just added is not in `s` yet. */
  const select = (id: string | null, at = s) => {
    setSelected(id);
    setPerson(null);
    setTrying(null);
    if (!id) return;
    setTab("build");
    const up = above(at, id).map((u) => u.id);
    const target = byId(at, id);
    const project = above(at, id).find((u) => u.kind === "project");
    setFolds((f) => ({
      ...unfold(f, project?.id),
      ...Object.fromEntries(up.filter((x) => x !== project?.id).map((x) => [x, false])),
    }));
    if (project) setScope(project.id);
    else if (scope) {
      const inside = [scope, ...below(at, scope), ...above(at, scope).map((u) => u.id)];
      if (!target || !(inside.includes(target.id) || supports(target, scope))) setScope("");
    }
    setTimeout(() => {
      const narrow = window.innerWidth < 1024;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById(narrow ? "org-side" : `unit-${id}`)?.scrollIntoView({
        block: narrow ? "start" : "nearest",
        behavior: calm ? "auto" : "smooth",
      });
    }, 80);
  };
  const move = (id: string, parent: string | null) => {
    if (id === parent || (parent && below(s, id).includes(parent))) return;
    set(
      { ...s, units: s.units.map((u) => (u.id === id ? { ...u, parent } : u)) },
      company.headApproval
        ? t("{name} taşındı; onay yolu da buna göre değişti", { name: byId(s, id)?.name ?? "" })
        : t("{name} taşındı", { name: byId(s, id)?.name ?? "" }),
    );
  };
  const seat = (base: State, who: string, at: string, r: string | null) =>
    set(seatIn(base, who, at, r), `${nameOf(base, who)}: ${fullName(base, byId(base, at)!)}`);
  const place = (who: string, at: string, r: string | null, base: State = s) => {
    const p = base.people.find((x) => x.id === who)!;
    if (!canMove || (p.unit === at && p.role === r)) return;
    if (p.unit && p.unit !== at) setMoving({ base, person: who, unit: at, role: r });
    else seat(base, who, at, r);
  };

  const marks = new Map<string, number>();
  const tried = s.people.find((p) => p.id === trying);
  const triedChain = tried ? chainOf(s, tried) : [];
  triedChain.forEach((step, i) => {
    const u = s.units.find((x) => x.head === step.who.id) ?? byId(s, step.who.unit);
    if (u && !marks.has(u.id)) marks.set(u.id, i + 1);
  });

  // What the switch would change, before the firm turns it on.
  const switched = {
    ...s,
    companies: s.companies.map((c) => (c.id === orgId ? { ...c, headApproval: true } : c)),
  };
  const changed =
    canEdit && !company.headApproval && s.units.some((u) => u.head)
      ? s.people.filter((p) => p.unit && managerOf(s, p)?.id !== managerOf(switched, p)?.id)
      : [];

  const list = canEdit ? todos(s, orgId) : [];
  const q = query.trim().toLocaleLowerCase("tr");
  const match = (text: string) => text.toLocaleLowerCase("tr").includes(q);
  const hits = q
    ? [
        ...s.people
          .filter((p) => match(p.name))
          .map((p) => ({
            key: p.id,
            title: p.name,
            detail: t("Kişi"),
            run: () => (setTab("build"), setPerson(p.id)),
          })),
        ...s.units
          .filter((u) => match(u.name))
          .map((u) => ({
            key: u.id,
            title: fullName(s, u),
            detail: KIND[u.kind].label,
            run: () => select(u.id),
          })),
        ...s.roles
          .filter((r) => match(r.name))
          .map((r) => ({
            key: r.id,
            title: `${r.name} (${byId(s, r.unit)?.name})`,
            detail: t("Görev"),
            run: () => select(r.unit),
          })),
      ].slice(0, 7)
    : [];

  const projects = s.units.filter((u) => u.kind === "project");
  // With many projects the chart starts with their names only.
  const isFolded = (u: Unit) =>
    folds[u.id] ??
    (u.kind === "project" &&
      !scope &&
      (projects.length > 3 || childrenOf(s, u.id).some((c) => c.kind === "region")));
  const inScope = scope
    ? new Set([scope, ...below(s, scope), ...above(s, scope).map((u) => u.id)])
    : null;
  const shown = (u: Unit) => !inScope || inScope.has(u.id) || supports(u, scope);
  const chosen = byId(s, selected);
  const side = setup !== null || personId || chosen;
  const addPeople = () => navigate("../personel/yeni", { relative: "path" });

  return (
    <Ctx.Provider
      value={{
        s,
        set,
        company,
        selected,
        select,
        showPerson: (id) => (setPerson(id), setTrying(null)),
        move,
        place,
        marks,
        showRoles,
        location,
        isFolded,
        fold: (u) => setFolds((f) => ({ ...f, [u.id]: !isFolded(u) })),
        scope,
        shown,
        canEdit,
        canMove,
        seesStaff,
        addStaff: addPeople,
        openCard: (id) => navigate(`../personel/${id}`, { relative: "path" }),
        openImport: () => setImportOpen(true),
      }}
    >
      <Page
        width="wide"
        title={t("Organizasyon yapısı")}
        description={t("Kim kimi yönetiyor? Onu kurun; onay yolu kendiliğinden oluşur.")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <Button
                variant="secondary"
                disabled={!!draft}
                onClick={() => (
                  org.startDraft(),
                  toast(t("Taslaktasınız: uygulayana kadar hiçbir şey değişmez"))
                )}
              >
                <PencilLine />
                <span className="sm:hidden">{t("Taslak")}</span>
                <span className="max-sm:hidden">{t("Taslakta dene")}</span>
              </Button>
            )}
            {seesStaff && (
              <PersonPick
                label={t("Kimin talebi?")}
                onPick={(id) => (
                  setTab("build"),
                  setSetup(null),
                  setSelected(null),
                  setScope(
                    above(s, s.people.find((p) => p.id === id)?.unit ?? null).find(
                      (u) => u.kind === "project",
                    )?.id ?? "",
                  ),
                  setFolds({}),
                  setPerson(id),
                  setTrying(id)
                )}
              >
                <Button variant="secondary" disabled={s.people.length < 2}>
                  <Play />
                  {t("Talebi dene")}
                </Button>
              </PersonPick>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" aria-label={t("Diğer")}>
                  <Ellipsis className="sm:hidden" />
                  <span className="max-sm:hidden">{t("Diğer")}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canEdit && (
                  <>
                    <DropdownMenuItem
                      onSelect={() => (
                        setSetup(0),
                        setSelected(null),
                        setPerson(null),
                        setTab("build")
                      )}
                    >
                      <Network />
                      {t("Adım adım kurulum")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => {
                        const u = unit(
                          newId(),
                          orgId,
                          "project",
                          freeName(s, orgId, anchorOf(s, orgId), KIND.project.blank),
                          anchorOf(s, orgId),
                          null,
                          { title: titleFor(s, "project", "") },
                        );
                        const next = { ...s, units: [...s.units, u] };
                        set(next);
                        select(u.id, next);
                      }}
                    >
                      <Briefcase />
                      {t("Proje ekle")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => (setTab("build"), setLadder(true))}>
                      <Layers />
                      {t("Kademeler ve unvanlar")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                      <Upload />
                      {t("Excel'den aktar")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setListsOpen(true)}>
                      <List />
                      {t("Maaş bandı ve masraf merkezleri")}
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuItem onSelect={() => void download(s)}>
                  <Download />
                  {t("Excel olarak indir")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => print(s, company.name)}>
                  <FileText />
                  {t("Şemayı PDF indir")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      >
        {!seesStaff && (
          <Alert>
            {t(
              "Personeli görme yetkiniz olmadığı için kişiler gösterilmiyor ve yapı değiştirilemiyor.",
            )}
          </Alert>
        )}
        <div className="flex flex-wrap items-center gap-2 border-b border-border py-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" className="max-w-64">
                <Building2 />
                <span className="truncate">{company.name}</span>
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              {s.companies.map((c) => (
                <DropdownMenuItem key={c.id} disabled={!!draft} onSelect={() => pickOrg(c.id)}>
                  <Building2 />
                  <span className="flex-1">{c.name}</span>
                  {c.id === orgId && <Check />}
                </DropdownMenuItem>
              ))}
              {canEdit && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() =>
                      setNaming({ kind: "organization", id: orgId, name: company.name })
                    }
                  >
                    <PencilLine />
                    {t("Adını değiştir")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setNaming({ kind: "organization", name: "" })}>
                    <Plus />
                    {t("Ayrı bir tüzel şirket ekle")}
                  </DropdownMenuItem>
                  {s.companies.length > 1 && (
                    <DropdownMenuItem
                      onSelect={() =>
                        setRemoving({ kind: "organization", id: orgId, name: company.name })
                      }
                    >
                      <Trash2 />
                      {t("Bu şirketi sil")}
                    </DropdownMenuItem>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="w-fit max-w-full overflow-x-auto">
              <TabsTrigger value="build" icon={<Network />}>
                {t("Yapı")}
              </TabsTrigger>
              {seesStaff && (
                <TabsTrigger value="staff" icon={<ChartColumn />}>
                  {t("Kadro")}
                </TabsTrigger>
              )}
              <TabsTrigger value="locations" icon={<MapPin />}>
                {t("Lokasyonlar")}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="relative min-w-40 flex-1">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
            />
            <Input
              type="search"
              aria-label={t("Kişi, birim veya görev ara")}
              placeholder={t("Kişi, birim veya görev ara")}
              className="pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {q && (
              <ul className="absolute top-full right-0 left-0 z-30 mt-1 rounded-card border border-border bg-surface p-1 shadow-lg">
                {hits.map((h) => (
                  <li key={h.key}>
                    <button
                      type="button"
                      className="flex w-full justify-between gap-3 rounded-control px-3 py-2 text-left text-sm hover:bg-surface-muted"
                      onClick={() => (h.run(), setQuery(""))}
                    >
                      {h.title}
                      <span className="text-foreground-muted">{h.detail}</span>
                    </button>
                  </li>
                ))}
                {!hits.length && (
                  <li className="px-3 py-2 text-sm text-foreground-muted">{t("Sonuç yok")}</li>
                )}
              </ul>
            )}
          </div>
          {canEdit && (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("Geri al")}
                disabled={!org.canUndo}
                onClick={org.undo}
              >
                <Undo2 />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("Yinele")}
                disabled={!org.canRedo}
                onClick={org.redo}
              >
                <Redo2 />
              </Button>
            </>
          )}
        </div>

        {draft && (
          <DraftBar
            base={draft.now}
            apply={org.applyDraft}
            cancel={() => (org.cancelDraft(), select(null))}
          />
        )}

        {changed.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-b border-border py-2 text-sm">
            <span className="min-w-52 flex-1">
              {t(
                "Onaylar henüz birim yöneticisine göre ilerlemiyor. Açarsanız {n} kişinin onaylayıcısı değişir.",
                {
                  n: changed.length,
                },
              )}
            </span>
            <AvatarStack people={changed} max={5} size={22} />
            <Button variant="secondary" size="sm" onClick={() => setSwitching(true)}>
              {t("Birim yöneticisi onaylasın")}
            </Button>
          </div>
        )}

        {setup === null && list.length > 0 && tab === "build" && (
          <div className="border-b border-border py-2">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="size-2 rounded-full bg-warning" />
              <span className="font-semibold">{t("Sıradaki adım")}</span>
              <span className="min-w-52 flex-1">{list[0]!.text}</span>
              {list[0]!.unit ? (
                <Button size="sm" onClick={() => select(list[0]!.unit)}>
                  {t("Çöz")}
                </Button>
              ) : (
                <>
                  <Button size="sm" onClick={addPeople}>
                    {t("Personel ekle")}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
                    {t("Excel'den aktar")}
                  </Button>
                </>
              )}
              {list.length > 1 && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={allTodos}
                  onClick={() => setAllTodos(!allTodos)}
                >
                  {t("{n} adım daha", { n: list.length - 1 })}
                  <ChevronDown />
                </Button>
              )}
            </div>
            {allTodos && (
              <ul className="mt-2">
                {list.slice(1).map((x) => (
                  <li
                    key={x.key}
                    className="flex items-center justify-between gap-3 border-t border-border py-1.5 text-sm"
                  >
                    {x.text}
                    <Button variant="ghost" size="sm" onClick={() => select(x.unit)}>
                      {t("Çöz")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div
          className={cn(
            "mt-4 grid content-start gap-6",
            side && tab === "build" && "lg:grid-cols-[minmax(0,1fr)_23rem]",
            full && "fixed inset-0 z-40 m-0 overflow-auto bg-surface p-6",
          )}
        >
          <div className="min-w-0">
            {tab === "build" && (
              <>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label={t("Görünüm")}
                    className="flex rounded-full border border-border p-0.5"
                  >
                    {(
                      [
                        ["chart", t("Şema"), Network],
                        ["list", t("Liste"), List],
                      ] as const
                    )
                      .filter(([id]) => canEdit || id === "chart")
                      .map(([id, label, Icon]) => (
                        <Button
                          key={id}
                          variant={mode === id ? "secondary" : "ghost"}
                          size="sm"
                          aria-pressed={mode === id}
                          onClick={() => setMode(id)}
                        >
                          <Icon />
                          {label}
                        </Button>
                      ))}
                  </div>
                  {mode === "chart" && (
                    <>
                      <label className="flex items-center gap-2 text-sm">
                        <Switch checked={showRoles} onCheckedChange={setShowRoles} />
                        {t("Görevleri göster")}
                      </label>
                      <div className="flex flex-1 items-center gap-2">
                        <Choice
                          label={t("Lokasyon")}
                          value={location}
                          options={[
                            { value: "", label: t("Tüm lokasyonlar") },
                            ...s.locations
                              .filter((l) => l.org === orgId)
                              .map((l) => ({ value: l.id, label: l.name })),
                          ]}
                          onPick={setLocation}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          className="ml-auto"
                          aria-label={full ? t("Tam ekranı kapat") : t("Tam ekran")}
                          onClick={() => setFull(!full)}
                        >
                          {full ? <X /> : <Maximize2 />}
                          {!side && (full ? t("Kapat") : t("Tam ekran"))}
                        </Button>
                      </div>
                    </>
                  )}
                </div>
                {ladder && (
                  <div className="mb-4 flex flex-wrap items-end gap-3 border-y border-border py-3">
                    {LADDER.filter((k) => k !== "project" || projects.length > 0).map((k, i) => (
                      <label key={k} className="flex flex-col gap-1 text-xs font-medium">
                        {i + 1}. {t("{kind} yöneticisinin unvanı", { kind: KIND[k].label })}
                        <Text
                          label={t("{kind} yöneticisinin unvanı", { kind: KIND[k].label })}
                          value={titleFor(s, k, "")}
                          onSave={(title) =>
                            title &&
                            set(
                              {
                                ...s,
                                ladder: { ...s.ladder, [k]: title },
                                units: s.units.map((u) =>
                                  u.kind === k && u.title === titleFor(s, k, u.name)
                                    ? { ...u, title }
                                    : u,
                                ),
                              },
                              t("Unvan bu kademedeki birimlere işlendi"),
                            )
                          }
                        />
                      </label>
                    ))}
                    <label className="flex h-9 items-center gap-2 text-sm">
                      <Switch
                        checked={company.headApproval}
                        onCheckedChange={(on) =>
                          on
                            ? setSwitching(true)
                            : set(
                                {
                                  ...s,
                                  companies: s.companies.map((c) =>
                                    c.id === orgId ? { ...c, headApproval: false } : c,
                                  ),
                                },
                                t("Onaylar artık birim yöneticisine göre ilerlemiyor"),
                              )
                        }
                      />
                      {t("Birim yöneticisi onaylasın")}
                    </label>
                    <Button variant="ghost" size="sm" onClick={() => setLadder(false)}>
                      <X />
                      {t("Kapat")}
                    </Button>
                  </div>
                )}
                {mode === "chart" && projects.length > 0 && (
                  <div
                    role="group"
                    aria-label={t("Proje seç")}
                    className="mb-4 flex flex-wrap justify-center gap-1.5"
                  >
                    {[{ id: "", name: t("Tüm yapı") }, ...projects].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={scope === p.id}
                        className={chip(scope === p.id)}
                        onClick={() => (setScope(p.id), setFolds((f) => unfold(f, p.id)))}
                      >
                        {p.id && <Briefcase className="size-3.5" />}
                        {p.name}
                      </button>
                    ))}
                  </div>
                )}
                {tried && (
                  <p className="mb-3 text-center text-sm">
                    <b>{t("{name} talep açarsa:", { name: tried.name })}</b>{" "}
                    {triedChain.map((x, i) => `${i + 1}. ${x.who.name}`).join(", ") ||
                      t("onaylayacak yönetici yok")}
                  </p>
                )}
                {mode === "chart" ? <Chart /> : <ListView />}
              </>
            )}
            {tab === "staff" && <Staffing />}
            {tab === "locations" && (
              <fieldset disabled={!canEdit} className="min-w-0">
                <Locations />
              </fieldset>
            )}
          </div>
          {side && tab === "build" && (
            <aside
              id="org-side"
              className="flex min-w-0 scroll-mt-20 flex-col gap-5 border-border max-lg:order-first max-lg:border-b max-lg:pb-4 lg:sticky lg:top-2 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:border-l lg:pr-1 lg:pl-6"
            >
              <Button
                variant="ghost"
                size="sm"
                className={cn("-mb-3 self-end", !chosen && !personId && setup !== null && "hidden")}
                onClick={() => select(null)}
              >
                <X />
                {setup === null ? t("Kapat") : t("Kuruluma dön")}
              </Button>
              {personId ? (
                <PersonPanel key={personId} id={personId} />
              ) : chosen ? (
                <Panel key={chosen.id} u={chosen} />
              ) : (
                <Setup
                  step={setup!}
                  setStep={setSetup}
                  done={() => (setSetup(null), toast.success(t("Yapınız hazır")))}
                />
              )}
            </aside>
          )}
        </div>

        <ConfirmDialog
          open={moving !== null}
          onOpenChange={(o) => !o && setMoving(null)}
          title={
            moving
              ? t("{name}, {unit} birimine taşınsın mı?", {
                  name: nameOf(moving.base, moving.person),
                  unit: fullName(moving.base, byId(moving.base, moving.unit)!),
                })
              : ""
          }
          points={[
            t("Bir kişinin tek asıl yeri olur; eski yerinden çıkar."),
            ...(company.headApproval ? [t("Talepleri yeni yöneticisine gider.")] : []),
          ]}
          confirmLabel={t("Taşı")}
          onConfirm={() => (
            moving && seat(moving.base, moving.person, moving.unit, moving.role),
            setMoving(null)
          )}
        />
        <ConfirmDialog
          open={switching}
          onOpenChange={setSwitching}
          title={t("Onaylar birim yöneticisine göre ilerlesin mi?")}
          points={[
            t("{n} kişinin onaylayıcısı değişir.", { n: changed.length }),
            t(
              "Pozisyonlar arası eski bağlantılar artık dikkate alınmaz; kişiye yazılan doğrudan yönetici geçerli kalır.",
            ),
          ]}
          confirmLabel={t("Aç")}
          onConfirm={() => (
            set(switched, t("Onaylar artık birim yöneticisine gidiyor")),
            setSwitching(false)
          )}
        />
        <RemoveDialog
          target={removing}
          company={company.name}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setRemoving(null);
            panel.refresh();
          }}
        />
        <CardListsDialog
          open={listsOpen}
          data={data}
          tenantId={panel.tenantId}
          onClose={() => setListsOpen(false)}
          onSaved={panel.refresh}
        />
        {canEdit && (
          <OrgImportDialog
            open={importOpen}
            onClose={() => setImportOpen(false)}
            panel={panel}
            data={data}
          />
        )}
      </Page>
    </Ctx.Provider>
  );
}
