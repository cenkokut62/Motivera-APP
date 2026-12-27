// Dev-only: signed-in screens with sample data, for design review without a session.
// Never bundled in production (see main.tsx).
import { AnnouncementPreview } from "./announcement-preview";
import { RichEditor } from "./rich-editor";
import { ReactFlowProvider } from "@xyflow/react";
import { BackToFlow, EditorLayout } from "./flow-editor/editor-layout";
import { useHistory } from "./flow-editor/history";
import { formatValue } from "./policy-values";
import { FlowCanvasInner } from "./flow-editor/flow-canvas";
import type { FlowDef, RunStep } from "./flow-editor/flow-model";
import { FormDialog } from "./flow-editor/form-editor";
import { NO_LOOKUPS, namesOf } from "./flow-editor/flow-values";
import { NodeForm } from "./flow-editor/node-forms";
import { LegalTextsPage } from "./legal-texts";
import { SwitchDialog } from "./payroll-section";
import { ProfilePage } from "./profile";
import { FEATURE_KEYS, PERMISSIONS, type PermissionKey } from "@motivera/shared";
import {
  Button,
  ConfirmDialog,
  Field,
  Input,
  Page,
  PhoneInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  formatPhone,
  CodeInput,
} from "@motivera/ui";
import { useState } from "react";
import { Outlet, useParams } from "react-router";
import { PanelContext, type PanelState } from "../lib/panel";
import { EmployeeCardView } from "./employee-card";
import { type CardData, allSections } from "./employee-form";
import { type EmployeeRow, EmployeesView } from "./employees";
import { type FlowRow, FlowsView } from "./flow-editor/flows";
import { listFields } from "./employee-list-fields";
import type { Role } from "./card-roles";
import { OrganizationView } from "./org/page";
import type { CustomField, OrgData } from "./organization";
import { type PoliciesData, PoliciesView } from "./policies";
import type { PolicyParameter } from "./policy-values";
import { type RoleRow, RolesView } from "./roles";
import { Overview } from "./overview";
import { PanelFrame } from "./tenant-home";
import { supabase } from "../lib/supabase";

// Sample answers for the payroll RPCs; generated check-valid values, not a real person.
const PAYROLL_SAMPLE: Record<string, unknown> = {
  employee_payroll: {
    enabled: true,
    national_id_masked: "***-***-**46",
    iban_masked: "TR** **** **** **** **** 4821",
    bank_code: "00064",
    salary_valid_from: "2026-01-01",
    salary_pay_type: "monthly",
    salary_count: 2,
  },
  reveal_employee_payroll: [
    {
      id: "s-2",
      valid_from: "2026-01-01",
      pay_type: "monthly",
      currency: "TRY",
      net: 48250,
      gross: 64400,
    },
    {
      id: "s-1",
      valid_from: "2025-03-01",
      pay_type: "monthly",
      currency: "TRY",
      net: 38900,
      gross: 51900,
    },
  ],
  employee_special: {
    enabled: true,
    consent: { source: "paper", version: "2026-12", given_at: "2026-11-03" },
    disability: "present",
    disability_rate: 40,
    blood_group: "A Rh+",
    health_check_date: "2026-06-12",
  },
};
const LIST_SAMPLE: Record<string, unknown[]> = {
  my_requests: ["İzin talebi", "Maaş avansı", "Masraf talebi"].map((flow_name, i) => ({
    id: `req-${i}`,
    flow_name,
    status: i ? "completed" : "running",
    outcome: [null, "approved", "rejected"][i],
    started_at: `2026-12-${22 - i * 5}T09:30:00Z`,
    can_withdraw: i === 0,
  })),
  my_assets: [
    {
      assignment_id: "as-0",
      asset_id: "item-0",
      tag: "ZMT-001",
      name: "Dizüstü bilgisayar",
      category: "Bilgisayar",
      serial_no: "PF3K9A21",
      assigned_at: "2026-11-02T08:00:00Z",
      confirmed_at: null,
      note: null,
    },
  ],
  list_assets: Array.from({ length: 24 }, (_, i) => ({
    id: `item-${i}`,
    tag: `ZMT-${String(i + 1).padStart(3, "0")}`,
    name: ["Dizüstü bilgisayar", "Monitör", "Cep telefonu", "Forklift anahtarı"][i % 4],
    category: ["Bilgisayar", "Bilgisayar", "Telefon", "Depo"][i % 4],
    serial_no: null,
    note: null,
    status: i % 3 ? "in_stock" : "assigned",
    assignment_id: i % 3 ? null : `as-${i}`,
    holder_id: i % 3 ? null : `e-${i}`,
    holder_name: i % 3 ? null : ["Elif Kaya", "Murat Aydın", "Zeynep Şahin"][(i / 3) % 3],
    assigned_at: null,
    confirmed_at: null,
  })),
  my_documents: ["Avans yönetmeliği", "Çalışan el kitabı"].map((title, i) => ({
    id: `doc-${i}`,
    title,
    category: ["Yönetmelik", "El kitabı"][i],
    description: null,
    requires_ack: i === 0,
    valid_until: null,
    version: 2,
    file_path: "",
    file_name: "evrak.pdf",
    updated_at: "2026-12-01T08:00:00Z",
    acked_at: null,
  })),
  list_documents: [
    {
      id: "doc-1",
      title: "Avans yönetmeliği",
      category: "Yönetmelik",
      description: "Avans talebi, onay sırası ve kesinti kuralları",
      requires_ack: true,
      valid_until: null,
      version: 3,
      file_path: "",
      file_name: "Avans yönetmeliği.pdf",
      updated_at: "2026-12-10T08:00:00Z",
      status: "active",
      acked: 31,
      people: 42,
      audience: "all",
      target_ids: [],
      source_path: "ornek/avans.json",
    },
    {
      id: "doc-9",
      title: "Ziyaretçi prosedürü",
      category: "Prosedür",
      description: null,
      requires_ack: false,
      valid_until: null,
      version: 1,
      file_path: "",
      file_name: "ziyaretci.pdf",
      updated_at: "2026-10-01T08:00:00Z",
      status: "archived",
      acked: 0,
      people: 42,
      audience: "all",
      target_ids: [],
      source_path: null,
    },
  ],
  document_versions_of: [
    { version: 1, file_path: "", file_name: "ziyaretci.pdf", note: null, created_at: "2026-10-01" },
  ],
  my_announcements: [
    {
      id: "ann-0",
      title: "Yılbaşı mesai düzeni",
      published_at: "2026-12-22T08:00:00Z",
      require_ack: false,
      ack_auto_remind: false,
      review_date: null,
      kind: "general",
      read_at: null,
      acked_at: null,
    },
  ],
  open_announcement: [
    {
      id: "ann-0",
      title: "Yılbaşı mesai düzeni",
      body: "31 Aralık Perşembe günü mesai 13.00'te biter.",
      published_at: "2026-12-22T08:00:00Z",
      require_ack: false,
      ack_auto_remind: false,
      review_date: null,
      kind: "general",
      read_at: null,
      acked_at: null,
    },
  ],
  system_news: [
    {
      id: "news-1",
      kind: "maintenance",
      title: "27 Aralık Pazar 02.00-04.00 arası bakım",
      body: "Bu saatlerde panele ve mobil uygulamaya giriş yapılamaz. Bekleyen onayların süresi etkilenmez.",
      published_at: "2026-12-24T08:00:00Z",
      important: true,
      seen: false,
    },
    {
      id: "news-2",
      kind: "feature",
      title: "Zimmetleri Excel ile toplu ekleyin",
      body: "Zimmet sayfasındaki Toplu ekle düğmesiyle örnek dosyayı indirin, doldurup yükleyin. Hatalı satırlar eklemeden önce gösterilir.",
      published_at: "2026-12-22T08:00:00Z",
      important: false,
      seen: false,
    },
    {
      id: "news-3",
      kind: "improvement",
      title: "Personel listesinde sütunları siz seçin",
      body: "Seçiminiz tarayıcınızda saklanır.",
      published_at: "2026-12-10T08:00:00Z",
      important: false,
      seen: true,
    },
  ],
  list_announcements: [
    {
      id: "ann-1",
      title: "Ocak ayı iş güvenliği eğitimi",
      status: "draft",
      audience: "all",
      kind: "training",
      require_ack: true,
      ack_auto_remind: false,
      review_date: null,
      created_at: "2026-12-23T08:00:00Z",
      published_at: null,
      recipients: 0,
      read: 0,
      acked: 0,
      publish_at: null,
      last_reminded_at: null,
      auto_remind: false,
    },
  ],
};
const sample = (fn: string) => {
  const result = { data: LIST_SAMPLE[fn] ?? PAYROLL_SAMPLE[fn] ?? null, error: null };
  return Object.assign(Promise.resolve(result), { maybeSingle: () => Promise.resolve(result) });
};
(supabase as unknown as { rpc: typeof sample }).rpc = sample;

const panel: PanelState = {
  slug: "_onizleme",
  tenantId: "00000000-0000-0000-0000-000000000001",
  tenantName: "Kaya Tekstil A.Ş.",
  locked: false,
  // Shows the trial notice in the preview.
  trialEndsAt: new Date(Date.now() + 4 * 86_400_000).toISOString(),
  isOwner: true,
  userId: "u-01",
  email: "elif.kaya@kayatekstil.com.tr",
  fullName: "Elif Kaya",
  permissions: new Set(Object.keys(PERMISSIONS) as PermissionKey[]),
  features: new Set(FEATURE_KEYS),
  revision: 1,
  refresh: () => {},
};

const roles: Role[] = [
  {
    id: "r-ik",
    name: "İK yöneticisi",
    description: "Personel, izin ve avans süreçlerinin tamamı.",
    permissionCount: 14,
    grantable: true,
    panelAccess: true,
  },
  {
    id: "r-bord",
    name: "Bordro uzmanı",
    description: "Avans ve bordro kayıtlarını görür, onaylar.",
    permissionCount: 6,
    grantable: true,
    panelAccess: true,
  },
  {
    id: "r-dep",
    name: "Departman yöneticisi",
    description: "Kendi ekibinin izin ve taleplerini onaylar.",
    permissionCount: 5,
    grantable: true,
    panelAccess: true,
  },
  {
    id: "r-mali",
    name: "Mali işler",
    description: "Avans ödemelerini ve raporları görür.",
    permissionCount: 4,
    grantable: true,
    panelAccess: true,
  },
  {
    id: "r-den",
    name: "Denetçi",
    description: "Yalnızca okuma; kayıtları ve geçmişi görür.",
    permissionCount: 3,
    grantable: true,
    panelAccess: true,
  },
];

const people: [string, string, string[], boolean, string][] = [
  ["Elif Kaya", "elif.kaya", ["r-ik"], true, "2026-03-02"],
  ["Mehmet Yılmaz", "mehmet.yilmaz", ["r-bord", "r-mali"], true, "2026-03-04"],
  ["Ayşe Demir", "ayse.demir", ["r-ik"], true, "2026-03-11"],
  ["Burak Şahin", "burak.sahin", ["r-dep"], true, "2026-04-01"],
  ["Zeynep Çelik", "zeynep.celik", ["r-dep"], true, "2026-04-03"],
  ["Emre Aydın", "emre.aydin", ["r-mali"], true, "2026-04-18"],
  ["Selin Öztürk", "selin.ozturk", ["r-dep", "r-den"], true, "2026-05-07"],
  ["Can Arslan", "can.arslan", ["r-dep"], false, "2026-12-12"],
  ["Gizem Doğan", "gizem.dogan", ["r-bord"], true, "2026-05-21"],
  ["Oğuz Kılıç", "oguz.kilic", [], true, "2026-06-09"],
  ["Deniz Aslan", "deniz.aslan", ["r-den"], false, "2026-12-13"],
  ["Hakan Koç", "hakan.koc", ["r-dep"], true, "2026-07-15"],
  ["Ece Kurt", "ece.kurt", ["r-ik"], true, "2026-08-01"],
  ["Murat Özdemir", "murat.ozdemir", ["r-mali"], true, "2026-08-19"],
  ["Büşra Polat", "busra.polat", ["r-dep"], false, "2026-12-14"],
  ["Tolga Erdoğan", "tolga.erdogan", ["r-dep"], true, "2026-09-02"],
  ["Pınar Güneş", "pinar.gunes", ["r-bord"], true, "2026-09-23"],
  ["Serkan Yıldız", "serkan.yildiz", ["r-dep"], true, "2026-10-06"],
  ["İrem Aksoy", "irem.aksoy", ["r-den"], true, "2026-10-28"],
  ["Kerem Taş", "kerem.tas", ["r-dep", "r-mali"], true, "2026-11-11"],
  ["Nazlı Bulut", "nazli.bulut", ["r-ik"], false, "2026-12-10"],
  ["Uğur Çetin", "ugur.cetin", ["r-dep"], true, "2026-11-25"],
];

export function PreviewLayout() {
  return (
    <PanelContext.Provider value={panel}>
      <PanelFrame panel={panel} onSignOut={() => {}}>
        <Outlet />
      </PanelFrame>
    </PanelContext.Provider>
  );
}

export function PreviewComponents() {
  const [phone, setPhone] = useState("+905321234567");
  const [phone2, setPhone2] = useState("");
  const [code, setCode] = useState("");
  const [dialog, setDialog] = useState<"on" | "off" | "delete" | null>(null);
  return (
    <Page title="Bileşenler" description="Form alanları ve düğmeler." width="narrow">
      <div className="grid gap-5 rounded-card border border-border p-6 sm:grid-cols-2">
        <Field
          label="Cep telefonu"
          hint={phone ? `Kayıt: ${phone} · Gösterim: ${formatPhone(phone)}` : "Eksik numara"}
        >
          {(p) => <PhoneInput {...p} value={phone} onChange={setPhone} />}
        </Field>
        <Field label="Yalnızca Türkiye" hint={phone2 || "Boş / eksik"}>
          {(p) => <PhoneInput {...p} value={phone2} onChange={setPhone2} countries={["TR"]} />}
        </Field>
        <Field
          label="Doğrulama kodu"
          hint={code ? `Değer: ${code}` : "Altı hane"}
          className="sm:col-span-2"
        >
          {(p) => <CodeInput id={p.id} value={code} onChange={setCode} />}
        </Field>
        <Field label="Ad soyad" error="Ad soyad en az 2 karakter olmalı.">
          {(p) => <Input {...p} defaultValue="A" />}
        </Field>
        <Field label="Departman">
          {(p) => (
            <Select defaultValue="uretim">
              <SelectTrigger id={p.id}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="uretim">Üretim</SelectItem>
                <SelectItem value="satis">Satış ve pazarlama</SelectItem>
                <SelectItem value="muhasebe">Muhasebe</SelectItem>
                <SelectItem value="ik">İnsan kaynakları</SelectItem>
              </SelectContent>
            </Select>
          )}
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button>Kaydet</Button>
        <Button variant="secondary">Vazgeç</Button>
        <Button variant="ghost">Ayrıntılar</Button>
        <Button variant="danger">Sil</Button>
        <Button disabled>Devre dışı</Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setDialog("on")}>
          Onay: bilgileri aç
        </Button>
        <Button variant="secondary" onClick={() => setDialog("off")}>
          Onay: bilgileri kapat
        </Button>
        <Button variant="secondary" onClick={() => setDialog("delete")}>
          Onay: silme
        </Button>
      </div>
      <SwitchDialog
        on={dialog === "on"}
        open={dialog === "on" || dialog === "off"}
        onClose={() => setDialog(null)}
        tenantId=""
        onSaved={() => undefined}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="“Saha aracı kullanır” alanı silinsin mi?"
        points={[
          "Alan bütün personel kartlarından kaldırılır.",
          "Kartlara girilmiş değerler de silinir.",
          "Bu işlem geri alınamaz.",
        ]}
        acknowledge="Değerlerin silineceğini anladım"
        confirmLabel="Alanı sil"
        onConfirm={() => setDialog(null)}
      />
    </Page>
  );
}

const pick = (...prefixes: string[]) =>
  new Set(
    (Object.keys(PERMISSIONS) as PermissionKey[]).filter((k) =>
      prefixes.some((p) => k.startsWith(p)),
    ),
  );

const roleRows: RoleRow[] = roles.map((r, i) => ({
  id: r.id,
  name: r.name,
  description: r.description,
  permissions: [
    pick("panel", "members", "roles"),
    pick("panel", "members.view"),
    pick("panel"),
    pick("panel", "roles.view"),
    pick("members.view", "roles.view"),
  ][i]!,
  members: people.filter(([, , roleIds]) => roleIds.includes(r.id)).length,
}));

export function PreviewRoles() {
  const holders = people.flatMap(([name, userId, roleIds]) =>
    roleIds.map((roleId) => ({
      roleId,
      userId,
      employeeId: userId,
      name,
      title: "",
      scope: "Tüm firma",
    })),
  );
  return <RolesView panel={panel} roles={roleRows} people={holders} />;
}

const o = "o-1";
const UNDER: Record<string, string> = {
  "d-sat": "d-yon",
  "d-ik": "d-yon",
  "pr-0": "d-sat",
  "pr-1": "d-sat",
  "rg-0": "pr-0",
  "rg-1": "pr-0",
  "tm-0": "rg-0",
  "tm-1": "rg-1",
};
const org: OrgData = {
  organizations: [
    { id: o, name: "Kaya Tekstil A.Ş." },
    { id: "o-2", name: "Kaya Lojistik A.Ş." },
  ],
  locations: [
    { id: "l-ist", name: "İstanbul Merkez", organization_id: o },
    { id: "l-brs", name: "Bursa Fabrika", organization_id: o },
  ],
  departments: [
    { id: "d-yon", name: "Yönetim", organization_id: o },
    { id: "d-sat", name: "Satış", organization_id: o, manager_employee_id: "op-2" },
    { id: "d-ik", name: "İnsan Kaynakları", organization_id: o },
    { id: "d-ure", name: "Üretim", organization_id: o },
    { id: "d-dep", name: "Depo", organization_id: "o-2" },
    ...["GarantiBBVA", "Turkcell"].map((name, i) => ({
      id: `pr-${i}`,
      name,
      organization_id: o,
      kind: "project" as const,
    })),
    ...["Marmara", "Ege"].flatMap((name, i) => [
      { id: `rg-${i}`, name, organization_id: o, kind: "region" as const },
      { id: `tm-${i}`, name: "Ekip 1", organization_id: o, kind: "team" as const },
    ]),
  ].map((d) => ({ ...d, parent_department_id: UNDER[d.id] ?? null })),
  teams: [
    { id: "t-kur", name: "Kurumsal Satış", department_id: "d-sat" },
    { id: "t-ihr", name: "İhracat", department_id: "d-sat" },
  ],
  positions: [
    ["p-gm", "Genel Müdür", "d-yon", null, "l-ist", null, 1],
    ["p-sm", "Satış Müdürü", "d-sat", null, "l-ist", "p-gm", 1],
    ["p-ks", "Kurumsal Satış Uzmanı", "d-sat", "t-kur", "l-ist", "p-sm", 4],
    ["p-ss", "Saha Satış Uzmanı", "d-sat", "t-kur", "l-brs", "p-sm", 20],
    ["p-ih", "İhracat Sorumlusu", "d-sat", "t-ihr", "l-brs", "p-sm", null],
    ["p-ik", "İK Müdürü", "d-ik", null, "l-ist", "p-gm", 1],
  ].map(([id, name, department_id, team_id, location_id, parent_position_id, headcount]) => ({
    id: id as string,
    name: name as string,
    department_id: department_id as string,
    team_id: (team_id as string | null) ?? null,
    location_id: (location_id as string | null) ?? null,
    parent_position_id: (parent_position_id as string | null) ?? null,
    headcount: (headcount as number | null) ?? null,
  })),
  salaryBands: [
    { id: "sb-1", name: "B1 Uzman" },
    { id: "sb-2", name: "B2 Kıdemli uzman" },
    { id: "sb-3", name: "B3 Yönetici" },
  ],
  customFields: [
    ["cf-1", "Servis güzergâhı", "select", ["Kadıköy", "Bostancı", "Mecidiyeköy"], false, null],
    ["cf-2", "İş kıyafeti bedeni", "multi", ["S", "M", "L", "XL"], true, null],
    ["cf-3", "Mentor", "person", null, false, null],
    ["cf-4", "Satış hedefi (adet)", "number", null, false, "d-sat"],
    ["cf-5", "Saha aracı kullanır", "boolean", null, false, "d-sat"],
  ].map(([id, label, kind, options, personal, department_id], i) => ({
    id: id as string,
    label: label as string,
    kind: kind as CustomField["kind"],
    options: options as string[] | null,
    personal: personal as boolean,
    organization_id: null,
    department_id: department_id as string | null,
    listable: true,
    position: i,
  })),
  costCenters: [
    { id: "cc-1", name: "770.01 Genel yönetim" },
    { id: "cc-2", name: "760.01 Satış ve pazarlama" },
  ],
  workCalendars: [{ id: "wc-1", name: "Merkez ofis" }],
  probationPeriod: "P2M",
  people: [
    ["Ayşe Yıldırım", "p-gm"],
    ["Mehmet Kaya", "p-sm"],
    ["Zeynep Arslan", "p-sm"],
    ["Elif Demir", "p-ks"],
    ["Onur Çetin", "p-ks"],
    ["Selin Koç", "p-ks"],
    ["Can Öztürk", "p-ih"],
    ["Deniz Aksoy", "p-ik"],
    ["Burak Şahin", "p-ss"],
    ["Hande Güneş", "p-ss"],
    ["Emre Polat", "p-ss"],
    ["Gizem Aydın", "p-ss"],
  ].map(([name, position_id], i) => ({
    id: `op-${i + 1}`,
    name: name!,
    position_id: position_id!,
  })),
  filled: { "p-gm": 1, "p-sm": 2, "p-ks": 3, "p-ih": 1, "p-ik": 1, "p-ss": 4 },
};

export function PreviewOrganization() {
  // ?bos: a firm right after signup, with no structure yet.
  // ?kur: the company is there, the step by step setup is next.
  const query = new URLSearchParams(window.location.search);
  const bare = { ...org, locations: [], departments: [], teams: [], positions: [] };
  const data = query.has("bos")
    ? { ...bare, organizations: [] }
    : query.has("kur")
      ? { ...bare, people: [] }
      : org;
  return <OrganizationView panel={panel} data={data} />;
}

// [no, first, last, position, location, status, manager source]
const staff: [string, string, string, string, string, string, string][] = [
  ["S-001", "Ayşe", "Yıldırım", "p-gm", "l-ist", "active", "top"],
  ["S-002", "Mehmet", "Kaya", "p-sm", "l-ist", "active", "position"],
  ["S-003", "Zeynep", "Arslan", "p-sm", "l-ist", "on_leave", "position"],
  ["S-004", "Elif", "Demir", "p-ks", "l-ist", "active", "ambiguous"],
  ["S-005", "Burak", "Şahin", "p-ss", "l-brs", "active", "ambiguous"],
  ["S-006", "Can", "Öztürk", "p-ih", "l-brs", "leaving", "ambiguous"],
  ["S-007", "Deniz", "Aksoy", "p-ik", "l-ist", "left", "position"],
  ...[
    "Selin Koç",
    "Onur Çetin",
    "Hande Güneş",
    "Emre Polat",
    "Gizem Aydın",
    "Kemal Arslan",
    "Seda Yıldız",
    "Umut Kara",
    "İpek Şen",
    "Barış Özkan",
    "Ece Doğan",
    "Tolga Aksu",
    "Merve Çelik",
    "Sinan Ünal",
    "Büşra Kurt",
    "Okan Eren",
    "Pınar Taş",
    "Cem Bulut",
    "Nazlı Acar",
    "Yusuf Demir",
    "Derya Güler",
    "Alper Şimşek",
    "Melis Uçar",
    "Kaan Erdem",
  ].map((full, i): [string, string, string, string, string, string, string] => {
    const [first, last] = full.split(" ");
    const pos = ["p-ks", "p-ss", "p-ss", "p-ih", "p-ik", "p-sm"][i % 6]!;
    return [
      `S-${String(i + 8).padStart(3, "0")}`,
      first!,
      last!,
      pos,
      i % 3 ? "l-ist" : "l-brs",
      "active",
      "position",
    ];
  }),
];
const employeeRows: EmployeeRow[] = staff.map(([no, first, last, pos, loc, status, source], i) => {
  const p = org.positions.find((x) => x.id === pos)!;
  return {
    id: `e-${i + 1}`,
    name: `${first} ${last}`,
    first_name: first,
    last_name: last,
    employeeNo: no,
    title: p.name,
    department: org.departments.find((d) => d.id === p.department_id)!.name,
    location: org.locations.find((l) => l.id === loc)!.name,
    manager: source === "position" ? "Ayşe Yıldırım" : null,
    managerSource: source as EmployeeRow["managerSource"],
    status,
    panel: i < 2 || i % 9 === 0,
    unnotified: i % 4 === 3,
    probationEnd:
      i % 7 === 2 ? new Date(Date.now() + (i % 20) * 86_400_000).toISOString().slice(0, 10) : null,
    fields: {
      employee_no: no,
      hire_date: `20${18 + (i % 8)}-0${(i % 9) + 1}-15`,
      contract_type: i === 5 ? "fixed_term" : "indefinite",
      work_mode: (["office", "hybrid", "remote", "field"] as const)[i % 4],
      work_email: `${first.toLocaleLowerCase("tr-TR")}@kayatekstil.com.tr`,
      mobile_phone: `+90532${String(1234500 + i)}`,
      children_count: i % 3,
      city: i % 2 ? "Bursa" : "İstanbul",
      "cw.cf-1": ["Kadıköy", "Bostancı", "Mecidiyeköy"][i % 3]!,
      "cp.cf-2": i % 2 ? ["M", "L"] : ["S"],
    },
  };
});

export function PreviewEmployees() {
  return (
    <EmployeesView
      panel={panel}
      rows={employeeRows}
      org={org}
      fields={listFields(true, allSections(org))}
      // Sample sending: one person at a time, so the progress bar can be seen.
      sendNotices={async (ids, done) => {
        for (let i = 1; i <= ids.length; i++) {
          await new Promise((r) => setTimeout(r, 600));
          done(i);
        }
      }}
    />
  );
}

export function PreviewEmployeeCard() {
  const { employeeId } = useParams();
  const data: CardData = {
    payrollOn: !employeeId,
    employee: !employeeId
      ? null
      : {
          id: "e-4",
          avatar_path: null,
          first_name: "Elif",
          last_name: "Demir",
          employee_no: "S-004",
          title: null,
          position_id: "p-ks",
          location_id: null,
          manager_employee_id: null,
          deputy_employee_id: null,
          hire_date: "2023-09-04",
          group_seniority_date: null,
          contract_type: "indefinite",
          contract_end_date: null,
          probation_end_date: "2023-11-04",
          work_mode: "hybrid",
          status: "active",
          leave_date: null,
          leave_reason: null,
          work_email: "elif.demir@kayatekstil.com.tr",
          extension: "2143",
          user_id: "u-04",
          hire_date_verified: false,
          driving_licences: ["B"],
          licence_expiry_date: "2031-05-17",
          osh_training_date: "2026-03-12",
          education_level: "bachelor",
          salary_band_id: "sb-2",
          cost_center_id: "cc-2",
          custom: { "cf-1": "Bostancı", "cf-3": "e-2", "cf-4": 120 } as never,
        },
    personal: {
      mobile_phone: "+905321234567",
      personal_email: null,
      birth_date: "1994-05-17",
      gender: "female",
      nationality: "TR",
      marital_status: "single",
      children_count: 0,
      city: "İstanbul",
      district: "Kadıköy",
      neighborhood: "Caferağa",
      address: null,
      sgk_no: "",
      retired: false,
      custom: { "cf-2": ["M"] } as never,
      military_status: "not_applicable",
      school: "Marmara Üniversitesi",
      school_department: "İşletme",
      emergency_name: "Ayten Demir",
      emergency_relation: "parent",
      emergency_phone: "+905359876543",
    },
    account: {
      has_account: true,
      password_set: true,
      code_expires_at: null,
      notified_at: null,
      notify_error: null,
      sms_status: null,
      login_phone_differs: true,
    },
    overview: {
      leave: { balance: 11.5, used: 8.5, next_accrual_on: "2027-09-04" },
      assets: [
        { name: "Dizüstü bilgisayar", confirmed_at: "2023-09-05", returned_at: null },
        { name: "Şirket telefonu", confirmed_at: null, returned_at: null },
      ],
      runs: [
        {
          id: "r-1",
          kind: "onboarding",
          anchor_on: "2026-12-14",
          status: "open",
          total: 8,
          done: 5,
          overdue: 1,
        },
      ],
      documents: [
        { kind: "Sağlık raporu", title: null, valid_until: "2026-12-10" },
        { kind: "Araç tahsis formu", title: null, valid_until: "2027-01-15" },
      ],
      certificates: [{ name: "Temel ilk yardım", expires_on: "2027-03-02" }],
      reports: ["e-5", "e-6"],
    },
    discipline: [
      {
        id: "dc-1",
        kind: "written_warning",
        issued_on: "2026-11-04",
        ends_on: "2027-11-04",
        has_note: true,
      },
      {
        id: "dc-2",
        kind: "verbal_warning",
        issued_on: "2024-03-18",
        ends_on: "2024-09-18",
        has_note: false,
      },
    ],
    skills: {
      languages: [
        { id: "lg-1", language: "en", level: "B2" },
        { id: "lg-2", language: "de", level: "A2" },
      ],
      certificates: [
        {
          id: "ct-1",
          name: "Satış yönetimi sertifikası",
          issuer: "Boğaziçi Üniversitesi",
          expires_on: null,
        },
        {
          id: "ct-2",
          name: "Temel ilk yardım",
          issuer: "Sağlık Bakanlığı",
          expires_on: "2027-01-20",
        },
      ],
    },
    people: staff.map(([, first, last, , , status], i) => ({
      id: `e-${i + 1}`,
      first_name: first,
      last_name: last,
      status,
    })),
    manager: { manager_employee_id: null, source: "ambiguous" },
    org,
    roles: {
      isOwner: false,
      assigned: ["r-dep"],
      scopes: { "r-dep": { type: "department", id: "d-satis" } },
      units: {
        organization: [],
        location: [
          { id: "l-izmir", name: "İzmir Merkez" },
          { id: "l-manisa", name: "Manisa Şube" },
        ],
        department: [
          { id: "d-satis", name: "Satış" },
          { id: "d-finans", name: "Finans" },
        ],
        team: [{ id: "t-kurumsal", name: "Kurumsal Satış" }],
      },
      options: roles,
    },
  };
  return <EmployeeCardView panel={panel} data={data} />;
}

export function PreviewProfile() {
  return (
    <ProfilePage
      initial={{
        card: {
          id: "e-1",
          first_name: "Ayşe",
          last_name: "Demir",
          employee_no: "KT-0142",
          hire_date: "2021-09-13",
          avatar_path: null,
          position: { name: "İnsan Kaynakları Uzmanı" },
          employee_personal: {
            emergency_name: "Murat Demir",
            emergency_relation: "spouse",
            emergency_phone: "+905324417728",
          },
        },
        languages: [{ id: "lg-1", language: "en", level: "B2" }],
        certificates: [
          {
            id: "ct-1",
            name: "Temel ilk yardım",
            issuer: "Sağlık Bakanlığı",
            expires_on: "2027-01-20",
          },
        ],
      }}
    />
  );
}

export function PreviewLegalTexts() {
  return <LegalTextsPage initial={null} />;
}

type Rule = [
  code: string,
  label: string,
  topic: string,
  sentence: string,
  help: string | null,
  type: PolicyParameter["type"],
  unit: string | null,
  options: string[] | null,
  value: unknown,
  overrides?: PolicyParameter["overrides"],
];

const contractLabels = {
  indefinite: "Belirsiz süreli",
  fixed_term: "Belirli süreli",
  part_time: "Kısmi süreli",
  intern: "Stajyer",
};
const escalation = {
  manager_of_approver: "Onaylayıcının bir üst yöneticisi",
  hr: "İnsan Kaynakları",
  general_manager: "Genel müdür",
};

const policyParams = (version: "v1" | "draft") =>
  (
    [
      [
        "P-01",
        "Kapsamdaki sözleşme türleri",
        "Kimler avans isteyebilir",
        "Avans isteyebilecek sözleşme türleri: {value}.",
        "Personel kartındaki sözleşme türüne bakılır.",
        "multi_choice",
        null,
        Object.keys(contractLabels),
        ["indefinite", "fixed_term"],
      ],
      [
        "P-02",
        "Asgari çalışma süresi",
        "Kimler avans isteyebilir",
        "İşe girişten bu yana en az {value} geçmiş olmalı.",
        "İşe giriş tarihinden bugüne geçen takvim günü sayılır.",
        "number",
        "gün",
        null,
        90,
      ],
      [
        "P-03",
        "Deneme süresi kontrolü",
        "Kimler avans isteyebilir",
        "Deneme süresi bitmemiş çalışan avans isteyemesin: {value}.",
        null,
        "boolean",
        null,
        null,
        true,
      ],
      [
        "P-05",
        "Disiplin kontrolü süresi",
        "Kimler avans isteyebilir",
        "Son {value} içinde disiplin cezası alan çalışan avans isteyemez.",
        null,
        "number",
        "ay",
        null,
        12,
      ],
      [
        "P-06",
        "Azami tutar oranı",
        "Tutar ve sıklık",
        "Tek seferde istenen tutar net maaşın {value} oranını geçemez.",
        "Net maaş, Ücret bölümündeki geçerli maaştır.",
        "number",
        "%",
        null,
        50,
      ],
      [
        "P-09",
        "Asgari tutar",
        "Tutar ve sıklık",
        "Bir avans en az {value} olabilir.",
        null,
        "number",
        "TL",
        null,
        1000,
      ],
      [
        "P-10",
        "Talep penceresi",
        "Tutar ve sıklık",
        "Avans, ayın {value} arasında istenebilir.",
        "Pencere dışında gelen talep bir sonraki ayın ödeme takvimine aktarılır.",
        "range",
        "günleri",
        null,
        { min: 1, max: 20 },
      ],
      [
        "P-11",
        "Otomatik onay eşiği",
        "Onay",
        "Net maaşın {value} oranına kadar olan talepler, şartlar sağlanıyorsa kendiliğinden onaylanır.",
        null,
        "number",
        "%",
        null,
        version === "draft" ? 30 : 25,
      ],
      [
        "P-12",
        "Müdür onay eşiği",
        "Onay",
        "{value} üzerindeki taleplerde yöneticiden sonra departman müdürü de onaylar.",
        null,
        "number",
        "TL",
        null,
        10000,
        [{ organization_id: "o-brs", value: 5000 }],
      ],
      [
        "P-14",
        "Süre dolunca aktarılacak kişi",
        "Onay",
        "Onay süresi dolarsa talep şuna aktarılır: {value}.",
        "Onaylayıcı izindeyse sistemde tanımlı vekili onaylar.",
        "choice",
        null,
        Object.keys(escalation),
        "manager_of_approver",
      ],
      [
        "P-16",
        "Ödeme süresi",
        "Ödeme ve geri ödeme",
        "Onaylanan avans {value} içinde ödenir.",
        "Firmanın çalışma takvimi ve resmi tatiller dikkate alınır.",
        "number",
        "iş günü",
        null,
        5,
      ],
    ] as Rule[]
  ).map(([code, label, topic, sentence, help, type, unit, options, value, overrides = []], i) => ({
    id: `${version}-${code}`,
    code,
    label,
    topic,
    sentence,
    help,
    type,
    unit,
    options,
    option_labels: code === "P-01" ? contractLabels : code === "P-14" ? escalation : null,
    value,
    sort: i,
    overrides,
  }));

const policyBody = `## 1. Amaç
Bu yönetmelik, çalışanların maaş avansı, iş/seyahat avansı ve acil durum avansı taleplerinin hangi şartlarla karşılanacağını belirler.

## 2. Avans türleri
- **Maaş avansı:** Hak edilmiş veya edilecek net ücretten peşin ödeme.
- **Acil durum avansı:** Sağlık, vefat, doğal afet gibi olağanüstü durumlarda verilen avans.`;

const policiesData: PoliciesData = {
  orgs: [
    { id: "o-ist", name: "İstanbul Merkez" },
    { id: "o-brs", name: "Bursa Fabrika" },
  ],
  flows: [],
  roles: [
    { id: "r-ik", name: "İnsan Kaynakları" },
    { id: "r-fin", name: "Finans" },
  ],
  templates: [
    {
      key: "advance",
      name: "Avans Yönetmeliği",
      summary:
        "Maaş, iş/seyahat ve acil durum avansının şartları, limitleri, onay ve geri ödeme kuralları. 26 kural.",
      rules: 26,
      topics: [
        "Kimler avans isteyebilir",
        "Tutar ve sıklık",
        "Onay",
        "Ödeme ve geri ödeme",
        "İş / seyahat avansı",
        "Acil durum avansı",
      ],
    },
  ],
  policies: [
    {
      id: "pol-avans",
      name: "Avans Yönetmeliği",
      template_key: "advance",
      employee_visible: true,
      require_ack: true,
      ack_auto_remind: false,
      review_date: null,
      published: {
        id: "v-1",
        status: "published",
        version: 1,
        body: policyBody,
        published_at: "2026-12-10T09:30:00Z",
        params: policyParams("v1"),
      },
      draft: {
        id: "v-draft",
        status: "draft",
        version: null,
        body: policyBody,
        published_at: null,
        params: policyParams("draft"),
      },
    },
    {
      id: "pol-yemek",
      name: "Yemek Kartı Yönetmeliği",
      template_key: null,
      employee_visible: true,
      require_ack: false,
      ack_auto_remind: false,
      review_date: null,
      draft: {
        id: "v-y",
        status: "draft",
        version: null,
        body: "",
        published_at: null,
        params: [],
      },
    },
  ],
};

/** Invented data: one draft with a changed, a new and a removed rule, and some more policies to search. */
function sampleDraft(): PoliciesData {
  const [avans, yemek] = policiesData.policies;
  const published = { ...avans!.published!, version: 3 };
  const params = published.params.map((p) => ({ ...p, id: `d-${p.id}` }));
  const changed = params.findIndex((p) => p.type === "number");
  const old = params[changed]!;
  params[changed] = { ...old, value: (old.value as number) + 30 };
  const [gone] = params.splice(params.length - 1, 1);
  params.push({
    ...params[0]!,
    id: "d-new",
    code: "P-99",
    label: "Yıllık avans sayısı",
    sentence: "Bir çalışan yılda en fazla {value} avans isteyebilir.",
    help: null,
    type: "number",
    unit: "kez",
    value: 3,
    overrides: [],
  });
  const oldText = formatValue(old, old.value);
  const body = `${published.body}\n\n## 3. Süre\nAvans için en az ${oldText} şartı aranır.`;
  const other = (id: string, name: string, version: number, day: number) => ({
    ...yemek!,
    id,
    name,
    published: {
      ...published,
      id: `v-${id}`,
      version,
      body: "",
      published_at: `2026-11-${day}T09:00:00Z`,
      params: published.params.slice(0, 3),
    },
    draft: undefined,
  });
  return {
    ...policiesData,
    flows: [
      { id: "f1", name: "Maaş avansı", policy_id: avans!.id, codes: [gone!.code] },
      { id: "f2", name: "İş / seyahat avansı", policy_id: avans!.id, codes: [] },
    ],
    policies: [
      { ...avans!, published, draft: { ...avans!.draft!, body, params } },
      yemek!,
      other("p-izin", "Yıllık İzin Yönetmeliği", 3, 12),
      other("p-masraf", "Masraf Yönetmeliği", 2, 18),
      other("p-uzaktan", "Uzaktan Çalışma Yönetmeliği", 1, 24),
    ],
    sample: {
      acks: {
        [avans!.id]: [
          "Ayşe Demir",
          "Mehmet Yıldız",
          "Zeynep Arslan",
          "Can Öztürk",
          "Elif Kaya",
          "Burak Şahin",
          "Selin Aydın",
        ].map((full_name, i) => ({
          employee_id: `e-${i}`,
          full_name,
          acked_at: i < 3 ? `2026-12-1${i + 1}T08:00:00Z` : null,
          department: ["Üretim", "Satış", "Finans"][i % 3]!,
          job: ["Operatör", "Satış uzmanı", "Muhasebe uzmanı"][i % 3]!,
          reminded_at: null,
          has_account: i !== 6,
        })),
      },
      history: {
        [avans!.id]: [3, 2, 1].map((version) => ({
          version,
          published_at: ["2026-09-15", "2026-11-03", "2026-12-10"][version - 1] + "T09:30:00Z",
          publisher: { id: "u-elif", name: "Elif Kaya" },
          changes:
            version === 1
              ? ["İlk yayın"]
              : version === 2
                ? ["Kıdem şartı 180 günden 90 güne indi"]
                : ["Acil durum avansı metne eklendi", "1 yeni kural"],
          body: published.body,
        })),
        "p-izin": [3, 2, 1].map((version) => ({
          version,
          published_at: `2026-${version + 8 < 10 ? "0" : ""}${version + 8}-12T09:00:00Z`,
          publisher: { id: "u-elif", name: "Elif Kaya" },
          changes:
            version === 1
              ? ["İlk yayın"]
              : version === 2
                ? ["Devir süresi 6 aydan 12 aya çıktı", "Metne mazeret izni eklendi"]
                : ["Yarım gün izin kuralı eklendi"],
          body: published.body,
        })),
      },
    },
  };
}

export function PreviewPolicies() {
  const empty = new URLSearchParams(location.search).has("bos");
  const [data] = useState(sampleDraft);
  return (
    <PoliciesView
      panel={panel}
      data={empty ? { ...data, policies: [] } : data}
      onChanged={() => undefined}
    />
  );
}

const months = (values: number[]) =>
  values.map((v, i) => ({ month: new Date(Date.UTC(2026, i, 1)).toISOString().slice(0, 10), v }));

const person = (id: string, name: string, kind?: "birthday" | "hire" | "anniversary") => ({
  id,
  name,
  can_open: true,
  kind: kind!,
});

const trend = (values: number[]) => months(values).map((x) => ({ month: x.month, count: x.v }));

const SAMPLE_HOME = {
  data: {
    me: { approvals: 3, tasks: 2, tasks_overdue: 1, documents: 1, assets: 0 },
    firm: {
      away: [person("p1", "Mehmet Yıldız"), person("p2", "Zeynep Arslan")],
      away_total: 2,
      people: [
        person("p3", "Elif Şahin", "hire"),
        person("p4", "Burak Kılıç", "hire"),
        person("p5", "Can Öztürk", "birthday"),
      ],
      headcount: 64,
      joined: 4,
      requests_waiting: 7,
      checklists_open: 3,
      checklists_overdue: 1,
      checklist_tasks: 24,
      checklist_done: 17,
      assets_out: 41,
      assets_unconfirmed: 2,
      assets_with_leavers: 1,
      documents_expiring: 5,
      documents_required: 180,
      documents_unconfirmed: 23,
      probation_ending: 2,
    },
  },
  charts: {
    headcount: months([48, 49, 51, 52, 52, 55, 57, 58, 60, 61, 62, 64]).map((x) => ({
      month: x.month,
      total: x.v,
    })),
    departments: [
      { name: "Üretim", count: 28 },
      { name: "Satış", count: 14 },
      { name: "Depo ve lojistik", count: 11 },
      { name: "Muhasebe", count: 6 },
      { name: "İnsan kaynakları", count: 5 },
    ],
    departments_total: 64,
    moves: months([2, 1, 3, 1, 0, 4, 2, 1, 3, 1, 2, 4]).map((x, i) => ({
      month: x.month,
      joined: x.v,
      left: i % 4 === 0 ? 1 : 0,
    })),
    requests_monthly: months([9, 12, 8, 15, 11, 14, 10, 16, 13, 18, 12, 6]).map((x, i) => ({
      month: x.month,
      approved: x.v,
      waiting: i === 11 ? 7 : 0,
      rejected: i % 3,
    })),
    leave: months([22, 18, 31, 40, 35, 62, 118, 134, 57, 38, 29, 44]).map((x) => ({
      month: x.month,
      days: x.v,
    })),
    away_days: [2, 2, 3, 0, 0, 4, 5, 3, 2, 1, 0, 0, 2, 3].map((count, i) => ({
      date: new Date(Date.UTC(2026, 11, 28 + i)).toISOString().slice(0, 10),
      count,
    })),
    announcements: [
      { id: "a-1", title: "Yılbaşı çalışma düzeni", at: "2026-12-22", read: 41, total: 64 },
      { id: "a-2", title: "Yeni yemek kartı sağlayıcısı", at: "2026-12-15", read: 60, total: 64 },
    ],
  },
  trends: {
    requests_waiting: trend([3, 5, 2, 6, 4, 8, 5, 9, 6, 11, 8, 7]),
    checklists_open: trend([1, 2, 1, 3, 2, 2, 4, 3, 5, 2, 4, 3]),
    assets_out: trend([22, 24, 25, 27, 28, 31, 33, 34, 36, 38, 39, 41]),
  },
};

/** ?rol=calisan shows what somebody without any firm permission gets. */
const OWN_HOME = {
  data: { me: { ...SAMPLE_HOME.data.me, approvals: 0 }, firm: {} },
  charts: { announcements: SAMPLE_HOME.charts.announcements },
  trends: {},
};

/** ?rol=bos: a firm on its first day. */
const EMPTY_HOME = {
  data: {
    me: { approvals: 0, tasks: 0, tasks_overdue: 0, documents: 0, assets: 0 },
    firm: {
      people: [],
      headcount: 1,
      joined: 1,
      requests_waiting: 0,
      checklists_open: 0,
      checklists_overdue: 0,
      checklist_tasks: 0,
      assets_out: 0,
      documents_required: 0,
      documents_expiring: 0,
      probation_ending: 0,
    },
  },
  charts: {
    headcount: months(Array<number>(12).fill(1)).map((x) => ({ month: x.month, total: x.v })),
    departments: [],
    departments_total: 1,
    away_days: SAMPLE_HOME.charts.away_days.map((d) => ({ ...d, count: 0 })),
    announcements: [],
  },
  trends: {
    requests_waiting: trend(Array<number>(12).fill(0)),
    checklists_open: trend(Array<number>(12).fill(0)),
    assets_out: trend(Array<number>(12).fill(0)),
  },
};

/** ?rol=yonetici: somebody who sees the people of one department and nothing else firm-wide. */
const SCOPED_HOME = {
  data: { me: SAMPLE_HOME.data.me, firm: { people: SAMPLE_HOME.data.firm.people } },
  charts: {
    departments: [{ name: "Satış", count: 14 }],
    departments_total: 14,
    away_days: SAMPLE_HOME.charts.away_days,
    announcements: SAMPLE_HOME.charts.announcements.map(({ id, title, at }) => ({ id, title, at })),
  },
  trends: {},
};

export function PreviewHome() {
  const role = new URLSearchParams(location.search).get("rol");
  const views = { calisan: OWN_HOME, bos: EMPTY_HOME, yonetici: SCOPED_HOME };
  return <Overview initial={views[role as keyof typeof views] ?? SAMPLE_HOME} />;
}

const SAMPLE_FLOW: FlowDef = {
  start: "oku",
  form: {
    fields: [
      { key: "tutar", label: "Tutar", type: "money", required: true, min: { param: "P-09" } },
      {
        key: "tur",
        label: "Avans türü",
        type: "list",
        options: ["Maaş avansı", "Seyahat avansı"],
        required: true,
      },
    ],
    limit_per_hour: 5,
  },
  nodes: {
    oku: { type: "read", source: "employee", fields: { ise_giris: "hire_date" }, next: "kural" },
    kural: {
      type: "rules",
      checks: [
        {
          id: "P-01",
          label: "Asgari tutar",
          ok: { op: "gte", args: [{ var: "input.tutar" }, { param: "P-09" }] },
          exception: true,
        },
      ],
      pass: "onay",
      reject: "ret",
      exception: "onay",
    },
    onay: {
      type: "approval",
      approvers: [{ kind: "manager" }],
      quorum: "any",
      sla: { hours: 48, mode: "business" },
      on_timeout: "escalate",
      approved: "tamam",
      rejected: "ret",
    },
    tamam: { type: "end", outcome: "approved" },
    ret: { type: "end", outcome: "rejected" },
  },
};

export function PreviewFlowEditor() {
  const history = useHistory<FlowDef>(SAMPLE_FLOW);
  const { value: def, set: setDef } = history;
  const [sel, setSel] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [run, setRun] = useState<{ def: FlowDef; path: RunStep[] }>();
  const trail = run?.def === def ? run.path : null;
  const names = namesOf(def, []);
  return (
    <Page
      title="Avans talebi"
      description="Akış düzenleyici önizlemesi"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setFormOpen(true)}>
            Talep formu
          </Button>
          {/* Sample path: the preview has no database to run the flow. */}
          <Button
            variant="secondary"
            onClick={() => {
              setRun({
                def,
                path: [
                  { node: "oku" },
                  { node: "kural", output: { violations: [] } },
                  { node: "onay" },
                  { node: "tamam" },
                ],
              });
              setSel(null);
            }}
          >
            Dene
          </Button>
          <Button>Yayınla</Button>
        </div>
      }
    >
      {formOpen && (
        <FormDialog
          def={def}
          onDef={setDef}
          names={names}
          lookups={NO_LOOKUPS}
          canEdit
          onClose={() => setFormOpen(false)}
        />
      )}
      <EditorLayout
        label="Akış ayarları"
        trail={!!trail}
        onClearTrail={() => setRun(undefined)}
        canvas={
          <ReactFlowProvider>
            <FlowCanvasInner
              def={def}
              onDef={setDef}
              selected={sel}
              onSelect={setSel}
              names={names}
              lookups={NO_LOOKUPS}
              problems={new Set()}
              trail={trail}
              history={history}
            />
          </ReactFlowProvider>
        }
        panel={
          sel && def.nodes[sel] ? (
            <>
              <BackToFlow onClick={() => setSel(null)} />
              <NodeForm def={def} id={sel} onDef={setDef} names={names} lookups={NO_LOOKUPS} />
            </>
          ) : (
            <>
              <h2 className="font-heading text-base font-semibold">Akış yayına hazır</h2>
              <p className="text-sm text-foreground-muted">
                Bir adıma tıklayınca ayarları burada açılır.
              </p>
            </>
          )
        }
      />
    </Page>
  );
}

export function PreviewAnnouncementEditor() {
  const [body, setBody] = useState(
    "## Yeni izin düzeni\n\nCuma günleri **yarım gün** çalışılacak.\n\n- Bölüm müdürleri listeyi paylaşır\n- İzin talepleri [panelden](https://motivera.app) açılır\n\n> Sorularınız için İK ile görüşün.",
  );
  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <RichEditor value={body} onChange={setBody} placeholder="Duyuru metnini yazın." />
      <AnnouncementPreview kind="policy" title="Haftalık çalışma düzeni" body={body} ack />
    </div>
  );
}

// [name, trigger, published version, draft, enabled, open runs, runs in 30 days]
const flowSample: [string, FlowRow["kind"], number | null, boolean, boolean, number, number][] = [
  ["Avans talebi", "form", 3, false, true, 4, 18],
  ["Deneme süresi değerlendirmesi", "date", 1, false, true, 2, 3],
  ["Fazla mesai onayı", "form", 2, true, true, 7, 41],
  ["İşe giriş hazırlığı", "hired", 4, false, true, 1, 5],
  ["İşten ayrılış teslimleri", "status", 2, false, false, 0, 0],
  ["Masraf talebi", "form", 2, false, true, 3, 26],
  ["Yıllık izin talebi", "form", 5, false, true, 9, 64],
  ["Zimmet sayımı", "manual", null, true, true, 0, 0],
];

export function PreviewFlows() {
  // ?bos: a firm with no flow yet.
  const empty = new URLSearchParams(window.location.search).has("bos");
  return (
    <FlowsView
      rows={
        empty
          ? []
          : flowSample.map(([name, kind, published, draft, enabled, open, recent], i) => ({
              id: `f-${i + 1}`,
              name,
              kind,
              published,
              draft,
              enabled,
              open,
              recent,
            }))
      }
      templates={[
        {
          key: "advance",
          name: "Avans talebi",
          summary: "Tutar ve taksit sorulur, yönetmelik şartları kontrol edilir, yönetici onaylar.",
          policy_template_key: "advance",
        },
        {
          key: "leave",
          name: "Yıllık izin talebi",
          summary: "Bakiye kontrol edilir, yönetici onaylar.",
          policy_template_key: "leave",
        },
      ]}
      canEdit
      onAdd={() => {}}
      onHooks={() => {}}
      onRemove={() => {}}
    />
  );
}
