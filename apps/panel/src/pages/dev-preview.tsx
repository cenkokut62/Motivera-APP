// Dev-only: signed-in screens with sample data, for design review without a session.
// Never bundled in production (see main.tsx).
import { PERMISSIONS, type PermissionKey } from "@motivera/shared";
import {
  Button,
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
} from "@motivera/ui";
import { useState } from "react";
import { Outlet, useParams } from "react-router";
import { PanelContext, type PanelState } from "../lib/panel";
import { EmployeeCardView } from "./employee-card";
import type { CardData } from "./employee-form";
import { type EmployeeRow, EmployeesView } from "./employees";
import { type Member, MembersView, type Role } from "./members";
import { type OrgData, OrganizationView } from "./organization";
import { type RoleRow, RolesView } from "./roles";
import { PanelFrame } from "./tenant-home";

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

const members: Member[] = people.map(([name, local, roleIds, activated, since], i) => ({
  userId: `u-${String(i + 1).padStart(2, "0")}`,
  name,
  email: `${local}@kayatekstil.com.tr`,
  activated,
  isOwner: i === 0,
  roleIds: i === 0 ? [] : roleIds,
  since: `${since}T09:00:00Z`,
}));

export function PreviewLayout() {
  return (
    <PanelContext.Provider value={panel}>
      <PanelFrame panel={panel} onSignOut={() => {}}>
        <Outlet />
      </PanelFrame>
    </PanelContext.Provider>
  );
}

export function PreviewMembers() {
  const [state, setState] = useState<"data" | "loading" | "empty">("data");
  return (
    <>
      <div className="flex gap-1 border-b border-border bg-surface px-4 py-2 text-xs lg:px-10">
        {(["data", "loading", "empty"] as const).map((s) => (
          <Button
            key={s}
            size="sm"
            variant={s === state ? "secondary" : "ghost"}
            onClick={() => setState(s)}
          >
            {s}
          </Button>
        ))}
      </div>
      <MembersView
        panel={panel}
        members={state === "loading" ? undefined : state === "empty" ? [] : members}
        roles={roles}
      />
    </>
  );
}

export function PreviewComponents() {
  const [phone, setPhone] = useState("+905321234567");
  const [phone2, setPhone2] = useState("");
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
  members: members.filter((m) => m.roleIds.includes(r.id)).length,
}));

export function PreviewRoles() {
  return <RolesView panel={panel} roles={roleRows} />;
}

const o = "o-1";
const org: OrgData = {
  organizations: [{ id: o, name: "Kaya Tekstil A.Ş." }],
  locations: [
    { id: "l-ist", name: "İstanbul Merkez", organization_id: o },
    { id: "l-brs", name: "Bursa Fabrika", organization_id: o },
  ],
  departments: [
    { id: "d-yon", name: "Yönetim", organization_id: o },
    { id: "d-sat", name: "Satış", organization_id: o },
    { id: "d-ik", name: "İnsan Kaynakları", organization_id: o },
    { id: "d-ure", name: "Üretim", organization_id: o },
  ],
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
  filled: { "p-gm": 1, "p-sm": 2, "p-ks": 3, "p-ss": 14, "p-ih": 2 },
};

export function PreviewOrganization() {
  return <OrganizationView panel={panel} data={org} />;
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
];
const employeeRows: EmployeeRow[] = staff.map(([no, first, last, pos, loc, status, source], i) => {
  const p = org.positions.find((x) => x.id === pos)!;
  return {
    id: `e-${i + 1}`,
    name: `${first} ${last}`,
    employeeNo: no,
    title: p.name,
    department: org.departments.find((d) => d.id === p.department_id)!.name,
    location: org.locations.find((l) => l.id === loc)!.name,
    manager: source === "position" ? "Ayşe Yıldırım" : null,
    managerSource: source as EmployeeRow["managerSource"],
    status,
  };
});

export function PreviewEmployees() {
  return <EmployeesView panel={panel} rows={employeeRows} />;
}

export function PreviewEmployeeCard() {
  const { employeeId } = useParams();
  const data: CardData = {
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
          user_id: null,
          hire_date_verified: false,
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
      address: null,
    },
    people: staff.map(([, first, last, , , status], i) => ({
      id: `e-${i + 1}`,
      first_name: first,
      last_name: last,
      status,
    })),
    manager: { manager_employee_id: null, source: "ambiguous" },
    org,
    access: { member: false, activated: false, invitation: null },
  };
  return <EmployeeCardView panel={panel} data={data} />;
}
