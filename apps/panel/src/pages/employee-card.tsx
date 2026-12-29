import { dateLocale, t, storedLocale } from "@motivera/ui/i18n";
import { MODULE_ICONS } from "../lib/module-icons";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  CountrySelect,
  Field,
  Input,
  Page,
  PhoneInput,
  SearchSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  cn,
  toast,
  Block,
  blockBodyClass,
} from "@motivera/ui";
import {
  Baby,
  Briefcase,
  HeartPulse,
  LayoutDashboard,
  Pencil,
  Landmark,
  ListPlus,
  Hash,
  Map as MapIcon,
  UserCheck,
  Check,
  X,
} from "lucide-react";
import {
  Activity,
  ArrowLeft,
  Blocks,
  CalendarDays,
  Camera,
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  FileText,
  Gavel,
  GraduationCap,
  House,
  KeyRound,
  Layers,
  LogOut,
  Mail,
  MapPin,
  OctagonAlert,
  Phone,
  Send,
  SquareKanban,
  Tag,
  Trash2,
  UserRound,
  Users,
  UsersRound,
  Wallet,
  Undo2,
} from "@motivera/ui/icons";
import type { AnimatedIcon } from "@motivera/ui";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { type PanelState, usePanel } from "../lib/panel";
import { shrink } from "../lib/photo";
import { supabase } from "../lib/supabase";
import {
  type AccountInfo,
  type CardData,
  type CardGroup,
  cardGroups,
  groupWithError,
  type Ctx,
  type Form,
  type Key,
  NONE,
  STATUS,
  allSections,
  type Spec,
  NEW_STEPS,
  UUID,
  changeField,
  mergeForm,
  periodLabel,
  probationEnd,
  fullName,
  isPersonal,
  isRequired,
  positionOf,
  toForm,
  validate,
  cardPayload,
  customShown,
} from "./employee-form";
import { avatarUrls } from "./employees";
import { loadOrg } from "./organization";
import { ACCOUNT_ERRORS, NOTICE, type Notice, accountPost } from "./account-notice";
import { CardRolesDialog, loadCardRoles, scopeLabel } from "./card-roles";
import { SeatNote } from "./seat-note";
import { SkillsSection } from "./skills-section";
import { DisciplineSection } from "./discipline-section";
import { DocumentsSection } from "./documents-section";
import { AssetsSection, OpenAssetsNotice } from "./assets-section";
import { ChecklistSection, LeaverChecklistNotice } from "./checklists-parts";
import { LeaveSection } from "./leave-section";
import { AbsenceSection } from "./absence-section";
import { AdvanceCardSection } from "./advance-card-section";
import { PayrollSection } from "./payroll-section";
import { HistorySection } from "./history-section";
import { SpecialSection } from "./special-section";
import { serverText, isValidNationalId } from "@motivera/shared";
import { useList } from "../lib/lists";
import { FieldValues, ReviewStep, type StepInfo, StepList } from "./employee-steps";
import { WANTED, EmployeeOverview } from "./employee-overview";
import { CardHeader } from "./employee-header";
import { OffboardDialog, RestoreDialog } from "./offboard";
import { RecordsSection, recordParts } from "./records-section";
import { IdCardDialog } from "./id-card";
import { useChat } from "../lib/chat";
import { draftOf, setDraft } from "./chat-drafts";
import { ContractDialog } from "./contract-dialog";
import { milestones } from "./employee-dates";
import { type Findable, CardNav } from "./employee-nav";
import { ProbationDialog } from "./probation-dialog";

const TAB_ICON: Record<string, AnimatedIcon> = {
  kimlik: CircleUserRound,
  organizasyon: Blocks,
  istihdam: Briefcase,
  iletisim: Phone,
  kisisel: UserRound,
  yasal: Gavel,
  egitim: GraduationCap,
  ek: ListPlus,
  is: Briefcase,
};
/** Icon of a section that differs from its tab's. */
const SECTION_ICON: Record<string, AnimatedIcon> = {
  İletişim: Phone,
  "Acil durum": Phone,
  Organizasyon: Blocks,
  Adres: House,
  Yasal: Gavel,
  "Ek alanlar": ListPlus,
};
const STEP_NOTE: Record<string, string> = {
  kimlik: t("Ad, sicil no ve telefon"),
  is: t("Görevi ve sözleşmesi"),
  kisisel: t("Adres ve yakını, isteğe bağlı"),
  egitim: t("Okul, SGK ve ehliyet, isteğe bağlı"),
};
const SECTION_NOTE: Record<string, string> = {
  Kimlik: t("Listelerde ve onay akışlarında görünen ad ve sicil numarası."),
  Organizasyon: t(
    "Departman ve ekip pozisyondan gelir; yönetici boşsa bağlı pozisyondaki kişidir.",
  ),
  İstihdam: t("Sözleşme ve çalışma bilgileri. İzin hakedişi işe giriş tarihine dayanır."),
  İletişim: t("Cep telefonu personelin mobil uygulamaya giriş numarasıdır."),
  "Kişisel bilgiler": t("Yalnızca kişisel bilgi yetkisi olanlar görür."),
  Adres: t("İl, ilçe ve mahalle resmî listelerden gelir; listede yoksa adını yazabilirsiniz."),
  "Acil durum": t("Yakınının bilgisi üçüncü kişi verisidir; yalnızca acil durumda kullanılır."),
  Yasal: t("SGK, emeklilik, askerlik ve ehliyet. Ehliyet araç zimmeti koşulunda kullanılır."),
  "Eğitim ve İSG": t("Öğrenim durumu ve iş sağlığı ve güvenliği eğitimi."),
  "Ek alanlar": t(
    "Firmanızın tanımladığı alanlar. Personel sayfasındaki Kart alanları'ndan yönetilir.",
  ),
};
const FIELD_ICON: Partial<Record<Key, AnimatedIcon>> = {
  first_name: UserRound,
  last_name: UserRound,
  employee_no: Hash,
  title: Tag,
  position_id: Briefcase,
  location_id: MapPin,
  manager_employee_id: UserCheck,
  deputy_employee_id: UsersRound,
  hire_date: CalendarDays,
  group_seniority_date: CalendarDays,
  contract_type: FileText,
  contract_end_date: CalendarDays,
  probation_end_date: CalendarDays,
  work_mode: Tag,
  status: Activity,
  leave_date: CalendarDays,
  leave_reason: LogOut,
  work_email: Mail,
  personal_email: Mail,
  extension: Phone,
  birth_date: CalendarDays,
  gender: UserRound,
  marital_status: Users,
  children_count: Baby,
  city: MapIcon,
  district: MapIcon,
  neighborhood: MapIcon,
  address: House,
  sgk_no: Hash,
  licence_expiry_date: CalendarDays,
  osh_training_date: CalendarDays,
  education_level: GraduationCap,
  school: GraduationCap,
  school_department: GraduationCap,
  salary_band_id: Layers,
  cost_center_id: Wallet,
  work_calendar_id: CalendarDays,
  emergency_name: UserRound,
};
const OVERVIEW_TAB = "ozet";
const ACCESS_ID = "hesap-yetki";
const PAYROLL_TAB = "ucret";
const SPECIAL_TAB = "saglik";
const DISCIPLINE_TAB = "disiplin";
const DOCUMENTS_TAB = "belgeler";
const ADVANCE_TAB = "avans";
const LEAVE_TAB = "izin";
const ASSETS_TAB = "zimmet";
const CHECKLIST_TAB = "surecler";
const RECORDS_TAB = "kayitlar";
const dateFmt = new Intl.DateTimeFormat(dateLocale(), {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** Leading field icon: decorative, the label names the field. */
function withIcon(key: Key, control: ReactNode) {
  const Icon = FIELD_ICON[key];
  if (!Icon) return control;
  return (
    <div className="relative">
      <Icon
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-foreground-muted"
      />
      {control}
    </div>
  );
}

/** Pick from an official list, or type a name the list does not have. */
function LookupField({
  x,
  p,
  ctx,
  tenantId,
  onChange,
  disabled,
}: {
  x: Spec;
  p: { id: string; "aria-invalid": boolean; "aria-describedby"?: string };
  ctx: Ctx;
  tenantId: string;
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  const lookup = x.lookup!(ctx);
  const waits = "first" in lookup;
  const list = useList(waits || disabled ? undefined : lookup, tenantId);
  const own = !waits && lookup.list === "school";
  return withIcon(
    x.key,
    <SearchSelect
      {...p}
      {...list}
      className="pl-9"
      label={x.label}
      value={ctx.form[x.key] ?? ""}
      onChange={onChange}
      disabled={disabled || (waits && !ctx.form[x.key])}
      placeholder={waits ? lookup.first : own ? t("Okul adını yazın") : t("Seçin")}
      searchPlaceholder={own ? t("Okul adını yazın") : t("{label} ara", { label: x.label })}
      clearLabel={ctx.form[x.key] ? t("Belirtilmedi") : undefined}
      empty={own ? t("Adını yazın; sonraki kartlarda öneri olarak çıkar.") : t("Sonuç yok")}
      custom
      maxLength={x.max}
    />,
  );
}

const PHONE_TAKEN = t("Bu telefon numarası daha önce kaydedilmiş. Numarayı kontrol edin.");

const NO_TAKEN = t("Bu sicil numarası başka bir personelde kayıtlı.");
function saveError(error: { code?: string; message: string }) {
  if (error.code === "23505" && /employees_user_idx|tenant_members_pkey/.test(error.message))
    return t("Bu kişinin bu firmada zaten bir personel kartı var.");
  if (error.code === "23505") return error.message.includes("phone") ? PHONE_TAKEN : NO_TAKEN;
  if (error.code === "23503") return t("Seçilen lokasyon pozisyonun organizasyonunda değil.");
  if (error.code === "P0001" || error.code === "23502") return error.message;
  if (error.code === "42501") return t("Bu işlem için yetkiniz yok.");
  if (error.code === "22023") return serverText(error.message, storedLocale());
  return t("Kaydedilemedi. Bilgileri kontrol edip tekrar deneyin.");
}

async function saveAvatar(
  tenantId: string,
  employeeId: string,
  blob: Blob | null,
  old: string | null,
) {
  let path: string | null = null;
  if (blob) {
    path = `${tenantId}/${employeeId}.${blob.type === "image/webp" ? "webp" : "png"}`;
    const up = await supabase.storage
      .from("avatars")
      .upload(path, blob, { upsert: true, contentType: blob.type });
    if (up.error) throw up.error;
  }
  const { error } = await supabase
    .from("employees")
    .update({ avatar_path: path })
    .eq("id", employeeId);
  if (error) throw error;
  if (old && old !== path) await supabase.storage.from("avatars").remove([old]);
}

/** A tab being opened stays hidden while the old one fades out, and a hidden field refuses focus. */
function focusWhenShown(find: () => HTMLElement | null | undefined, frames = 60) {
  requestAnimationFrame(() => {
    const el = find();
    if (el?.getClientRects().length) el.focus();
    else if (frames > 0) focusWhenShown(find, frames - 1);
  });
}

/** Scrolls to a block once its tab has finished coming in: until then its place keeps moving. */
function focusWhenSettled(id: string, last?: number, same = 0, frames = 120) {
  requestAnimationFrame(() => {
    const el = document.getElementById(id);
    const top = el?.getClientRects().length ? el.getBoundingClientRect().top : undefined;
    const still = top !== undefined && top === last ? same + 1 : 0;
    if (el && (still >= 12 || (frames <= 0 && top !== undefined))) {
      el.scrollIntoView({ block: "start" });
      el.focus({ preventScroll: true });
    } else if (frames > 0) focusWhenSettled(id, top, still, frames - 1);
  });
}

async function loadCard(panel: PanelState, id: string | undefined): Promise<CardData | null> {
  const t = panel.tenantId;
  const [org, people] = await Promise.all([
    loadOrg(t, false),
    supabase
      .from("employees")
      .select("id, first_name, last_name, status")
      .eq("tenant_id", t)
      .order("first_name"),
  ]);
  if (people.error) throw people.error;
  const base = { personal: null, people: people.data ?? [], manager: null, org };
  if (!id) {
    const tenant = panel.permissions.has("employees.payroll.edit")
      ? await supabase.from("tenants").select("payroll_data_enabled").eq("id", t).maybeSingle()
      : { data: null };
    return { ...base, employee: null, payrollOn: tenant.data?.payroll_data_enabled === true };
  }
  if (!UUID.test(id)) return null;
  const [employee, personal, manager] = await Promise.all([
    supabase.from("employees").select("*").eq("id", id).maybeSingle(),
    panel.permissions.has("employees.personal.view")
      ? supabase.from("employee_personal").select("*").eq("employee_id", id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("employee_managers")
      .select("manager_employee_id, source")
      .eq("employee_id", id)
      .maybeSingle(),
  ]);
  const failed = [employee, personal, manager].find((r) => r.error);
  if (failed) throw failed.error;
  if (!employee.data) return null;
  const path = employee.data.avatar_path as string | null;
  const [urls, roles, account] = await Promise.all([
    avatarUrls(path ? [path] : []),
    loadCardRoles(panel, employee.data.user_id as string | null),
    supabase.rpc("employee_account", { p_employee_id: id }).maybeSingle<AccountInfo>(),
  ]);
  if (account.error) throw account.error;
  return {
    ...base,
    employee: employee.data,
    personal: personal.data,
    manager: manager.data,
    avatarUrl: path ? urls.get(path) : undefined,
    roles,
    account: account.data ?? undefined,
  };
}

/** /:slug/personel/:employeeId and /:slug/personel/yeni — the personnel card (doc §6). */
export function EmployeeCardPage() {
  const panel = usePanel();
  const { employeeId } = useParams();
  const [data, setData] = useState<CardData | null | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadCard(panel, employeeId).then(
      (d) => {
        if (cancelled) return;
        setData(d);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows on every personnel or structure change in the tenant
  }, [panel, employeeId]);

  return <EmployeeCardView panel={panel} data={data} failed={failed} />;
}

/** The card itself; the dev preview renders it with sample data. */
export function EmployeeCardView({
  panel,
  data,
  failed,
}: {
  panel: PanelState;
  /** undefined while loading, null when the employee is not there (or not visible). */
  data: CardData | null | undefined;
  failed?: boolean;
}) {
  const navigate = useNavigate();
  const listUrl = `/${panel.slug}/personel`;
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const stepRef = useRef<HTMLDivElement>(null);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [params, setParams] = useSearchParams();
  const [nationalId, setNationalId] = useState("");
  const [nationalIdError, setNationalIdError] = useState<string>();

  const [periodOpen, setPeriodOpen] = useState(false);
  const [idOpen, setIdOpen] = useState(false);
  const { reload: reloadChats } = useChat();
  // Chat is between panel users: the server refuses anyone else, so the button is not offered for them.
  const [chatUsers, setChatUsers] = useState<string[]>([]);
  useEffect(() => {
    if (!panel.features.has("chat")) return;
    void supabase
      .rpc("chat_people", { p_tenant_id: panel.tenantId })
      .then(({ data }) =>
        setChatUsers(((data ?? []) as { user_id: string }[]).map((x) => x.user_id)),
      );
  }, [panel.tenantId, panel.features]);
  const [contractEnds, setContractEnds] = useState<string>();
  const [exitOpen, setExitOpen] = useState(false);
  /** Sections of a saved card opened for editing; the others are read. */
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set());
  /** The field to type in as soon as it is drawn; its tab may open a moment later. */
  const focusKey = useRef<Key | null>(null);
  // The message is at the top of the form, the button at its end.
  useEffect(() => {
    if (alert) formRef.current?.scrollIntoView({ block: "start" });
  }, [alert]);
  // On a phone the tabs are one scrolling row: a tab opened from a link must be in sight.
  const asked = params.get("sekme");
  useEffect(() => {
    const active = formRef.current?.querySelector<HTMLElement>("[role=tab][data-state=active]");
    active?.parentElement?.scrollTo({ left: active.offsetLeft - 16 });
  }, [asked, data, form === null]);
  // What the form was filled from; null: the next load replaces everything (after a save).
  const loaded = useRef<{ id: string | undefined; form: Form } | null>(null);

  useEffect(() => {
    if (!data) return setForm(null);
    const fresh = toForm(data);
    const before = loaded.current;
    const id = data.employee?.id;
    loaded.current = { id, form: fresh };
    // The card is read again when anyone in the firm saves: what is being typed here stays.
    if (before && before.id === id)
      return setForm((now) => (now ? mergeForm(now, before.form, fresh) : fresh));
    setForm(fresh);
    setErrors({});
    setAlert(null);
    setEditing(new Set());
  }, [data]);

  const back = (
    <Button variant="ghost" asChild>
      <Link to={listUrl}>
        <ArrowLeft />
        {t("Personel listesi")}
      </Link>
    </Button>
  );
  if (failed)
    return (
      <Page title={t("Personel kartı")} actions={back}>
        <Alert title={t("Personel kartı yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      </Page>
    );
  if (data === null)
    return (
      <Page title={t("Personel bulunamadı")} actions={back}>
        <Alert tone="info">{t("Bu kayıt yok ya da görme yetkiniz yok.")}</Alert>
      </Page>
    );
  if (!data || !form)
    return (
      <Page title={t("Personel kartı")} actions={back}>
        <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      </Page>
    );

  const can = (k: Parameters<typeof panel.permissions.has>[0]) => panel.permissions.has(k);
  const employee = data.employee;
  const isNew = !employee;
  // Only the owner's card may stay outside the org chart; the database allows no other (2026-12-16).
  const ownerCard = !!employee && !employee.position_id;
  const required = (x: Spec) => isRequired(x, form) && !(ownerCard && x.key === "position_id");
  const ctx: Ctx = { form, data, isNew };
  if (isNew && !can("employees.create"))
    return (
      <Page title={t("Personel ekle")} actions={back}>
        <Alert tone="info">{t("Personel eklemek için yetkiniz yok.")}</Alert>
      </Page>
    );
  const sections = allSections(data.org);
  const specs = sections.flatMap((s) => s.fields);
  const customSpecs = specs.filter((x) => x.custom);
  const visible = (k: Key) => {
    const spec = specs.find((x) => x.key === k);
    if (spec?.show && !spec.show(ctx)) return false;
    return !isPersonal(k) || isNew || can("employees.personal.view");
  };
  const editable = (k: Key) =>
    isNew
      ? true
      : isPersonal(k)
        ? can("employees.personal.edit")
        : can("employees.edit") &&
          ((k !== "leave_date" && k !== "leave_reason") || can("employees.offboard"));
  const groups = cardGroups(visible, sections, isNew ? NEW_STEPS : undefined);
  const current = Math.min(step, groups.length);
  const canSave = isNew || can("employees.edit") || can("employees.personal.edit");
  const name = isNew ? t("Yeni personel") : fullName(form);
  const position = positionOf(ctx);
  const department = data.org.departments.find((d) => d.id === position?.department_id);
  const unverified = !isNew && employee.hire_date_verified === false;
  const left = form.status === "left";
  const panelRole =
    data.roles &&
    (data.roles.isOwner ||
      data.roles.options.some((r) => r.panelAccess && data.roles!.assigned.includes(r.id)));
  const account = accountState(data.account, left, can("members.invite"));
  const ambiguous = !isNew && data.manager?.source === "ambiguous" && !form.manager_employee_id;

  async function sendCode() {
    setSending(true);
    const { status, data: r } = await accountPost<{ notice?: Notice }>(
      `/v1/tenants/${encodeURIComponent(panel.slug)}/employees/${employee!.id}/temp-code`,
    );
    setSending(false);
    if (!r.notice)
      return toast.error(t("Kod gönderilemedi"), {
        description: ACCOUNT_ERRORS[String(status)] ?? t("Tekrar deneyin."),
      });
    const n = NOTICE[r.notice];
    (n.ok ? toast.success : toast.error)(n.title, { description: n.description });
    panel.refresh();
  }

  async function openAccount() {
    setSending(true);
    const { status, data: r } = await accountPost<{ account?: string; notice?: Notice }>(
      `/v1/tenants/${encodeURIComponent(panel.slug)}/employees/${employee!.id}/account`,
    );
    setSending(false);
    if (!r.account)
      return toast.error(t("Hesap açılamadı"), {
        description:
          ACCOUNT_ERRORS[r.error ?? ""] ?? ACCOUNT_ERRORS[String(status)] ?? t("Tekrar deneyin."),
      });
    if (r.account === "linked")
      toast.success(t("Hesap açıldı"), {
        description: t("Kişi mevcut Motivera şifresiyle girer."),
      });
    else {
      const n = NOTICE[r.notice ?? "send_failed"];
      (n.ok ? toast.success : toast.error)(
        n.ok ? t("Hesap açıldı, geçici kod gönderildi") : n.title,
        {
          description: n.description,
        },
      );
    }
    panel.refresh();
  }

  async function updateLoginPhone() {
    setSending(true);
    const { status, data: r } = await accountPost<{ ok?: boolean; error?: string }>(
      `/v1/tenants/${encodeURIComponent(panel.slug)}/employees/${employee!.id}/login-phone`,
    );
    setSending(false);
    if (!r.ok)
      return toast.error(t("Giriş numarası güncellenemedi"), {
        description: ACCOUNT_ERRORS[r.error ?? String(status)] ?? t("Tekrar deneyin."),
      });
    toast.success(t("Giriş numarası güncellendi"), {
      description: t("Kişi mobilde artık karttaki numarayla girer."),
    });
    panel.refresh();
  }

  async function confirmHireDate() {
    const { error } = await supabase
      .from("employees")
      .update({ hire_date_verified: true })
      .eq("id", employee!.id);
    if (error) return toast.error(t("Kaydedilemedi"), { description: t("Tekrar deneyin.") });
    toast.success(t("İşe giriş tarihi doğrulandı"));
    panel.refresh();
  }

  /** Focus the first wrong field once its tab or step is on screen. */
  function focusInvalid() {
    focusWhenShown(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]'));
  }

  /** Shows the errors under their fields and opens the step or tab of the first one. */
  function refuse(found: Partial<Record<Key, string>>) {
    setErrors(found);
    const wrong = groupWithError(groups, found);
    if (isNew) setStep(wrong);
    else openTab(groups[wrong]!.id);
    focusInvalid();
  }

  /** A save the server refused: a value somebody else has is shown under its field. */
  function saveFailed(message: string) {
    setBusy(false);
    if (message === NO_TAKEN) return refuse({ employee_no: message });
    if (message === PHONE_TAKEN) return refuse({ mobile_phone: message });
    setAlert(message);
  }

  function set(k: Key, v: string) {
    setForm((f) => f && changeField(f, k, v, ctx));
    setErrors((e) => ({ ...e, [k]: undefined }));
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    let blob: Blob;
    try {
      blob = await shrink(file);
    } catch {
      return toast.error(t("Bu dosya açılamadı"), { description: t("JPEG, PNG veya WebP seçin.") });
    }
    if (isNew) return setPhoto({ blob, url: URL.createObjectURL(blob) });
    try {
      await saveAvatar(panel.tenantId, employee.id, blob, employee.avatar_path);
      toast.success(t("Fotoğraf güncellendi"));
      panel.refresh();
    } catch {
      toast.error(t("Fotoğraf yüklenemedi"), { description: t("Tekrar deneyin.") });
    }
  }

  async function removePhoto() {
    if (isNew) return setPhoto(null);
    try {
      await saveAvatar(panel.tenantId, employee.id, null, employee.avatar_path);
      toast.success(t("Fotoğraf kaldırıldı"));
      panel.refresh();
    } catch {
      toast.error(t("Fotoğraf kaldırılamadı"), { description: t("Tekrar deneyin.") });
    }
  }

  /** Shows a step of the new form and puts the cursor into it. */
  function goTo(i: number) {
    setStep(i);
    setReached((r) => Math.max(r, i));
    formRef.current?.scrollIntoView({ block: "start" });
    requestAnimationFrame(() =>
      stepRef.current
        ?.querySelector<HTMLElement>("input:not([type=file]), button[role=combobox]")
        ?.focus({ preventScroll: true }),
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const skip = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "skip";
    if (!form) return;
    const all = validate(form, visible, customSpecs);
    if (ownerCard) delete all.position_id;
    const steps = groups;
    // The new form ends with a review step that has no fields.
    const here = isNew ? current : 0;
    // On the new form each step checks only its own fields; the review checks everything.
    const found =
      isNew && here < steps.length
        ? Object.fromEntries(
            Object.entries(all).filter(([k]) => steps[here]!.fields.some((x) => x.key === k)),
          )
        : all;
    const askId = isNew && data!.payrollOn;
    const idError =
      askId && (here === steps.length || steps[here]!.id === "kimlik")
        ? !nationalId
          ? t("T.C. kimlik numarasını yazın")
          : !isValidNationalId(nationalId)
            ? t("Geçerli bir T.C. kimlik numarası yazın")
            : undefined
        : undefined;
    setNationalIdError(idError);
    if (idError && !Object.keys(found).length) {
      setStep(steps.findIndex((g) => g.id === "kimlik"));
      return focusInvalid();
    }
    if (Object.keys(found).length) {
      refuse(found);
      return setAlert(isNew ? null : t("İşaretli alanları kontrol edin."));
    }
    setErrors({});
    // One number, one person: catch a wrong number before an account (and its SMS) goes to it.
    const phoneStep =
      isNew && (here === steps.length || steps[here]!.fields.some((x) => x.key === "mobile_phone"));
    const phoneChanged = !isNew && form.mobile_phone !== toForm(data!).mobile_phone;
    if (visible("mobile_phone") && form.mobile_phone && (phoneStep || phoneChanged)) {
      const { data: taken } = await supabase.rpc("phone_in_use", {
        p_tenant_id: panel.tenantId,
        p_phone: form.mobile_phone,
        p_employee_id: employee?.id ?? null,
        p_email: form.work_email || null,
      });
      if (taken) {
        return refuse({ mobile_phone: PHONE_TAKEN });
      }
    }
    setAlert(null);
    if (isNew && here < steps.length) return goTo(skip ? steps.length : here + 1);
    const initial = toForm(data!);
    const payload = cardPayload(
      // A woman's card from before the rule may still hold a military status: this save removes it.
      form.gender === "female" ? { ...form, military_status: "" } : form,
      data!.org,
      // A field that is hidden is left alone, except the military status of a woman: sent as empty.
      (k) =>
        visible(k)
          ? isNew || form[k] !== initial[k]
          : k === "military_status" && form.gender === "female" && Boolean(initial[k]),
    );
    setBusy(true);
    setAlert(null);
    if (isNew) {
      // The BFF opens the sign-in account with the card (doc §6).
      const { status, data: r } = await accountPost<{
        id?: string;
        account?: "created" | "linked";
        notice?: Notice;
        code?: string;
        message?: string;
      }>(`/v1/tenants/${encodeURIComponent(panel.slug)}/employees`, {
        employee: payload.employee,
        personal: payload.personal,
      });
      if (!r.id) {
        return saveFailed(
          r.error === "save_failed"
            ? saveError({ code: r.code, message: r.message ?? "" })
            : (ACCOUNT_ERRORS[r.error ?? ""] ??
                ACCOUNT_ERRORS[String(status)] ??
                t("Kaydedilemedi. Tekrar deneyin.")),
        );
      }
      const id = r.id;
      if (data!.payrollOn) {
        const { error } = await supabase.rpc("set_employee_payroll", {
          p_employee_id: id,
          p_values: { national_id: nationalId },
        });
        if (error)
          toast.error("T.C. kimlik no kaydedilemedi", { description: t("Kartta tekrar girin.") });
      }
      if (photo)
        await saveAvatar(panel.tenantId, id as string, photo.blob, null).catch(() =>
          toast.error(t("Fotoğraf yüklenemedi"), { description: t("Kartta tekrar deneyin.") }),
        );
      setBusy(false);
      toast.success(t("Personel eklendi"), {
        description:
          r.account === "linked"
            ? t("{name} · Mevcut Motivera hesabına bağlandı, eklendiği bildirildi.", { name })
            : t("{name} · Hesap açıldı.", { name }),
      });
      if (r.notice && r.notice !== "sent")
        toast.error(NOTICE[r.notice].title, { description: NOTICE[r.notice].description });
      panel.refresh();
      return navigate(`${listUrl}/${id as string}`, { replace: true });
    }
    const work = can("employees.edit") ? payload.employee : {};
    const personal = can("employees.personal.edit") ? payload.personal : {};
    for (const [table, fields, key] of [
      ["employees", work, "id"],
      ["employee_personal", personal, "employee_id"],
    ] as const) {
      if (Object.keys(fields).length === 0) continue;
      const { error } = await supabase.from(table).update(fields).eq(key, employee.id);
      if (error) {
        return saveFailed(saveError(error));
      }
    }
    setBusy(false);
    loaded.current = null;
    toast.success(t("Personel kartı kaydedildi"), { description: name });
    panel.refresh();
  }

  const avatarSrc = isNew ? photo?.url : data.avatarUrl;
  const hasPhoto = Boolean(photo || employee?.avatar_path);
  const last = current === groups.length;
  const saved = toForm(data);
  const dirty = !isNew && JSON.stringify(form) !== JSON.stringify(saved);
  const savedPosition = data.org.positions.find((p) => p.id === saved.position_id);
  const place = data.org.locations.find(
    (l) => l.id === (saved.location_id || savedPosition?.location_id),
  )?.name;
  const groupError = (g: CardGroup) => g.fields.some((x) => errors[x.key]);
  const groupDirty = (g: CardGroup) => !isNew && g.fields.some((x) => form[x.key] !== saved[x.key]);
  const showPayroll = !isNew && can("employees.payroll.view");
  const showSpecial = !isNew && can("employees.special.view");
  const showDiscipline = !isNew && can("employees.discipline.view");
  const showDocuments =
    !isNew && (can("employees.documents.view") || can("employees.documents.edit"));
  const showLeave = !isNew && (can("employees.leave.view") || can("employees.leave.edit"));
  const showAssets = !isNew && can("assets.manage");
  const showAdvances =
    !isNew && panel.features.has("advance") && (can("advances.view") || can("advances.manage"));
  const showChecklists = !isNew && can("checklists.manage");
  const showRecords = !isNew && Object.values(recordParts(panel)).some(Boolean);
  const tabIds = [
    OVERVIEW_TAB,
    ...groups.map((g) => g.id),
    ...(showPayroll ? [PAYROLL_TAB] : []),
    ...(showSpecial ? [SPECIAL_TAB] : []),
    ...(showDiscipline ? [DISCIPLINE_TAB] : []),
    ...(showDocuments ? [DOCUMENTS_TAB] : []),
    ...(showAdvances ? [ADVANCE_TAB] : []),
    ...(showLeave ? [LEAVE_TAB] : []),
    ...(showAssets ? [ASSETS_TAB] : []),
    ...(showChecklists ? [CHECKLIST_TAB] : []),
    ...(showRecords ? [RECORDS_TAB] : []),
  ];
  const tab = asked && tabIds.includes(asked) ? asked : tabIds[0]!;
  // What HR does most for a person, one press from the header; each opens the part that does it.
  const quickActions =
    isNew || left
      ? []
      : [
          ...(can("employees.leave.edit")
            ? [{ label: t("İzin"), icon: <CalendarDays />, onClick: () => openTab(LEAVE_TAB) }]
            : []),
          ...(showAssets
            ? [
                {
                  label: t("Zimmet"),
                  icon: <MODULE_ICONS.zimmet />,
                  onClick: () => openTab(ASSETS_TAB),
                },
              ]
            : []),
          ...(showDocuments
            ? [{ label: t("Belge"), icon: <FileText />, onClick: () => openTab(DOCUMENTS_TAB) }]
            : []),
          ...(can("employees.edit")
            ? [
                {
                  label: t("Kimlik kartı"),
                  icon: <CircleUserRound />,
                  onClick: () => setIdOpen(true),
                },
              ]
            : []),
        ];
  const navItems = [
    { id: OVERVIEW_TAB, label: t("Özet"), icon: <LayoutDashboard /> },
    ...groups.map((g) => {
      const Icon = TAB_ICON[g.id] ?? FileText;
      return {
        id: g.id,
        label: g.label,
        icon: <Icon />,
        error: groupError(g),
        changed: groupDirty(g),
        missing:
          isNew || left
            ? 0
            : WANTED.filter(([k, tab]) => tab === g.id && editable(k) && visible(k) && !saved[k])
                .length,
      };
    }),
    showPayroll && { id: PAYROLL_TAB, label: t("Ücret"), icon: <Landmark /> },
    showSpecial && { id: SPECIAL_TAB, label: t("Sağlık"), icon: <HeartPulse /> },
    showDiscipline && { id: DISCIPLINE_TAB, label: t("Disiplin"), icon: <OctagonAlert /> },
    showDocuments && { id: DOCUMENTS_TAB, label: t("Belgeler"), icon: <FileText /> },
    showAdvances && { id: ADVANCE_TAB, label: t("Avans"), icon: <MODULE_ICONS.avanslar /> },
    showLeave && { id: LEAVE_TAB, label: t("İzin"), icon: <CalendarDays /> },
    showAssets && { id: ASSETS_TAB, label: t("Zimmet"), icon: <Tag /> },
    showChecklists && { id: CHECKLIST_TAB, label: t("Süreçler"), icon: <SquareKanban /> },
    showRecords && { id: RECORDS_TAB, label: t("Kayıtlar"), icon: <Layers /> },
  ].filter((x) => !!x);
  // Every field the viewer sees, by its label, and the parts people look for by another name.
  const findable: Findable[] = [
    ...groups.flatMap((g) =>
      g.sections.flatMap((s) =>
        s.fields.map((x) => ({
          label: x.label,
          tab: g.id,
          open: () => (editable(x.key) ? editField(g.id, x.key) : openTab(g.id)),
        })),
      ),
    ),
    ...(
      [
        [PAYROLL_TAB, "IBAN"],
        [PAYROLL_TAB, t("Maaş")],
        [PAYROLL_TAB, t("T.C. kimlik no")],
        [SPECIAL_TAB, t("Kan grubu")],
        [DOCUMENTS_TAB, t("Sözleşme ve belgeler")],
        [ASSETS_TAB, t("Zimmet")],
        [LEAVE_TAB, t("Yıllık izin")],
        [CHECKLIST_TAB, t("İşe giriş ve çıkış görevleri")],
        [RECORDS_TAB, t("Geçmiş kayıtlar")],
      ] as const
    )
      .filter(([tab]) => tabIds.includes(tab))
      .map(([tab, label]) => ({ tab, label, open: () => openTab(tab) })),
  ];
  function openTab(id: string) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("sekme", id);
        return next;
      },
      { replace: true },
    );
  }
  /** Opens a tab with the section of a field ready to type in. */
  function editField(id: string, k: Key) {
    const section = groups
      .find((g) => g.id === id)
      ?.sections.find((s) => s.fields.some((x) => x.key === k));
    if (section) setEditing((e) => new Set(e).add(section.title));
    focusKey.current = k;
    openTab(id);
  }
  const photoLabel = hasPhoto ? t("Fotoğrafı değiştir") : t("Fotoğraf yükle");
  // What the saved card says, not what is being typed. The owner cannot leave before handing over.
  const gone = !isNew && (saved.status === "leaving" || saved.status === "left");
  const mayExit =
    !isNew && can("employees.edit") && can("employees.offboard") && !data.roles?.isOwner;
  const exitAction = mayExit
    ? {
        label: !gone
          ? t("İşten ayır")
          : saved.status === "left"
            ? t("İşe geri al")
            : t("Ayrılıştan vazgeç"),
        icon: gone ? <Undo2 /> : <LogOut />,
        onClick: () => setExitOpen(true),
        disabled: dirty,
      }
    : undefined;
  /** Opens the chat with the person, the request written and left for the viewer to send. */
  async function askMissing(userId: string, labels: string[]) {
    const { data: chat, error } = await supabase.rpc("chat_start", {
      p_tenant_id: panel.tenantId,
      p_users: [userId],
      p_title: null,
    });
    if (error)
      return toast.error(
        error.code === "22023" ? error.message : t("Sohbet açılamadı, yeniden deneyin"),
      );
    // The chat page knows only the loaded list: a new conversation must be in it.
    await reloadChats();
    const text = t("Merhaba, personel kartınızda şu bilgiler eksik: {list}. İletebilir misiniz?", {
      list: labels.join(", "),
    });
    // Something already typed to this person stays.
    const typed = draftOf(chat as string);
    setDraft(chat as string, typed ? `${typed}\n${text}` : text);
    void navigate(`/${panel.slug}/sohbet/${chat as string}`);
  }
  const closeExit = (changed: boolean) => {
    setExitOpen(false);
    if (!changed) return;
    loaded.current = null;
    panel.refresh();
  };
  const photoBlock = (
    <div className="flex items-center gap-4">
      {avatarSrc ? (
        <Avatar name={name} id="new" size={64} src={avatarSrc} />
      ) : (
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          aria-label={t("Fotoğraf seç")}
          className="grid size-16 shrink-0 place-items-center rounded-full border border-dashed border-border-strong text-foreground-muted transition-colors duration-(--duration-micro) hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Camera className="size-5" />
        </button>
      )}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              void pickPhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => fileRef.current?.click()}
          >
            <Camera />
            {photoLabel}
          </Button>
          {hasPhoto && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void removePhoto()}>
              <Trash2 />
              {t("Kaldır")}
            </Button>
          )}
        </div>
        <p className="text-[0.8125rem] text-foreground-muted">
          {t("JPEG, PNG veya WebP. Kare olarak kırpılır.")}
        </p>
      </div>
    </div>
  );

  const period = data.org.probationPeriod;
  const probationHint = (
    <span className="flex flex-wrap items-center gap-x-1.5">
      {period
        ? t("İşe girişten {period} sonrası dolar.", { period: periodLabel(period)! })
        : t("Kendiliğinden dolmaz.")}
      {can("settings.edit") && (
        <button
          type="button"
          onClick={() => setPeriodOpen(true)}
          className="rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("Süreyi değiştir")}
        </button>
      )}
    </span>
  );
  const access = (data.account || data.roles) && (
    <Block
      id={ACCESS_ID}
      tabIndex={-1}
      title={t("Hesap ve yetki")}
      icon={KeyRound}
      className="scroll-mt-32 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      bodyClassName="p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3.5 text-sm">
        {data.account && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-foreground-muted">{t("Hesap")}</span>
            {account.tone ? (
              <Badge tone={account.tone} dot>
                {account.label}
              </Badge>
            ) : (
              <span>{account.label}</span>
            )}
            {account.action && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={
                  { open: openAccount, phone: updateLoginPhone, code: sendCode }[
                    ("run" in account && account.run) || "code"
                  ]
                }
                disabled={sending}
                title={account.note}
              >
                <Send />
                {account.action}
              </Button>
            )}
          </div>
        )}
        {data.roles && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-foreground-muted">{t("Roller")}</span>
            {data.roles.isOwner ? (
              <span>{t("Firma sahibi")}</span>
            ) : data.roles.assigned.length === 0 ? (
              <span>{t("Rol yok")}</span>
            ) : (
              data.roles.options
                .filter((r) => data.roles!.assigned.includes(r.id))
                .map((r) => {
                  const scope = data.roles!.scopes[r.id];
                  return (
                    <Badge key={r.id}>
                      {r.name}
                      {scope && scope.type !== "tenant" && (
                        <span className="text-foreground-muted">
                          {" · "}
                          {scopeLabel(scope, data.roles!.units)}
                        </span>
                      )}
                    </Badge>
                  );
                })
            )}
            <Badge tone={panelRole ? "success" : undefined} dot>
              {panelRole ? t("Panele girer") : t("Yalnızca mobil")}
            </Badge>
            {can("members.edit") && !left && !data.roles.isOwner && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setRolesOpen(true)}>
                <KeyRound />
                {t("Rolleri düzenle")}
              </Button>
            )}
          </div>
        )}
        {data.account && account.note && (
          <p className="text-[0.8125rem] text-foreground-muted">{account.note}</p>
        )}
      </div>
    </Block>
  );
  const stepInfo: StepInfo[] = [
    ...groups.map((g) => ({
      id: g.id,
      label: g.label,
      note: STEP_NOTE[g.id] ?? "",
      error: groupError(g) || (g.id === "kimlik" && Boolean(nationalIdError)),
    })),
    { id: "kontrol", label: t("Kontrol"), note: t("Gözden geçirin ve ekleyin") },
  ];

  /** stacked: at most two fields per row, for a tab that shares its width with other blocks. */
  const groupBody = (g: CardGroup, stacked = false) => (
    <div className="flex flex-col gap-4">
      {g.sections.map((section) => {
        const canEditSection = section.fields.some((x) => editable(x.key));
        // Unsaved or wrong fields stay open, whichever way they got there.
        const open =
          isNew ||
          editing.has(section.title) ||
          section.fields.some((x) => errors[x.key] || form[x.key] !== saved[x.key]);
        return (
          <Block
            key={section.title}
            title={t(section.title)}
            note={SECTION_NOTE[section.title]}
            icon={SECTION_ICON[section.title] ?? TAB_ICON[g.id]}
            action={
              !open &&
              canEditSection && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label={t("{title}: düzenle", { title: t(section.title) })}
                  onClick={() => {
                    focusKey.current = section.fields.find((x) => editable(x.key))!.key;
                    setEditing((e) => new Set(e).add(section.title));
                  }}
                >
                  <Pencil />
                  {t("Düzenle")}
                </Button>
              )
            }
            bodyClassName={blockBodyClass}
          >
            {isNew && section.title === "Kimlik" && photoBlock}
            {section.title === "Organizasyon" && ambiguous && (
              <Alert tone="info" className="py-2">
                <span className="font-semibold text-foreground">{t("Yönetici belirsiz.")}</span>{" "}
                {t(
                  "Bağlı olduğu pozisyonda kimse yok ya da birden çok kişi var. Doğrudan yönetici seçin.",
                )}
              </Alert>
            )}
            {!open ? (
              <FieldValues fields={section.fields} ctx={ctx} />
            ) : (
              <div
                className={cn(
                  "grid gap-x-4 gap-y-5",
                  stacked ? "grid-flow-row-dense sm:grid-cols-2" : "sm:grid-cols-2 xl:grid-cols-3",
                )}
              >
                {isNew && section.title === "Kimlik" && data.payrollOn && (
                  <Field
                    label={t("T.C. kimlik no")}
                    hint={t("Şifreli saklanır, kartta maskeli görünür.")}
                    error={nationalIdError}
                  >
                    {(p) => (
                      <Input
                        {...p}
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={11}
                        value={nationalId}
                        onChange={(e) => {
                          setNationalId(e.target.value.replace(/\D/g, ""));
                          setNationalIdError(undefined);
                        }}
                      />
                    )}
                  </Field>
                )}
                {section.fields.map((x) => (
                  <Field
                    key={x.key}
                    label={required(x) ? x.label : t("{label} (isteğe bağlı)", { label: x.label })}
                    hint={x.key === "probation_end_date" ? probationHint : x.hint}
                    error={errors[x.key]}
                    className={cn(x.wide && "sm:col-span-2")}
                  >
                    {(p) => (
                      <div
                        className="contents"
                        ref={(el) => {
                          if (!el || focusKey.current !== x.key) return;
                          focusKey.current = null;
                          focusWhenShown(
                            () =>
                              // A phone field starts with its country button: the number comes first.
                              el.querySelector<HTMLElement>("input, textarea") ??
                              el.querySelector<HTMLElement>("button"),
                          );
                        }}
                      >
                        {x.kind === "lookup" ? (
                          <LookupField
                            x={x}
                            p={p}
                            ctx={ctx}
                            tenantId={panel.tenantId}
                            onChange={(v) => set(x.key, v)}
                            disabled={!editable(x.key)}
                          />
                        ) : (
                          renderControl(x, p, ctx, set, !editable(x.key))
                        )}
                      </div>
                    )}
                  </Field>
                ))}
              </div>
            )}
          </Block>
        );
      })}
    </div>
  );

  return (
    <Page
      title={name}
      description={t("Zorunlu alanlar işaretsizdir; isteğe bağlı olanlar etiketinde belirtilir.")}
      actions={back}
      header={
        isNew ? undefined : (
          <>
            {idOpen && (
              <IdCardDialog
                tenantId={panel.tenantId}
                tenantName={panel.tenantName}
                onClose={() => setIdOpen(false)}
                // What is saved, not what is being typed.
                person={{
                  firstName: saved.first_name,
                  lastName: saved.last_name,
                  employeeNo: saved.employee_no,
                  hireDate: visible("hire_date") ? saved.hire_date : "",
                  title: saved.title || position?.name || "",
                  department: department?.name ?? "",
                  email: saved.work_email,
                  mobile: visible("mobile_phone") ? saved.mobile_phone : "",
                  extension: saved.extension,
                  photoUrl: data.avatarUrl,
                }}
              />
            )}
            <CardHeader
              // Links lead from card to card: nothing of the last person stays.
              key={employee.id}
              id={employee.id}
              name={name}
              photo={data.avatarUrl}
              hasPhoto={hasPhoto}
              role={[position?.name, department?.name].filter(Boolean).join(" · ")}
              place={place}
              status={STATUS[saved.status]}
              form={saved}
              listUrl={listUrl}
              attention={
                data.account && account.tone && account.tone !== "success"
                  ? {
                      label:
                        "run" in account && account.run === "phone"
                          ? t("Giriş numarası farklı")
                          : t("Hesap: {state}", { state: account.label }),
                      tone: account.tone,
                      onOpen: () => {
                        openTab(OVERVIEW_TAB);
                        focusWhenSettled(ACCESS_ID);
                      },
                    }
                  : undefined
              }
              actions={quickActions}
              exit={exitAction}
              unverified={unverified}
              onPickPhoto={can("employees.edit") ? (file) => void pickPhoto(file) : undefined}
              onRemovePhoto={() => void removePhoto()}
              onConfirmHireDate={can("employees.edit") ? () => void confirmHireDate() : undefined}
            />
          </>
        )
      }
    >
      <form ref={formRef} onSubmit={submit} noValidate className="scroll-mt-20 md:scroll-mt-4">
        <div className="flex min-w-0 flex-col gap-4">
          {alert && <Alert>{alert}</Alert>}
          {isNew && <SeatNote panel={panel} adding={1} />}
          {!isNew && saved.status === "leaving" && saved.leave_date && (
            <Alert tone="info">
              {t("Son çalışma günü {date}. Erişim ertesi gün kendiliğinden kapanır.", {
                date: new Date(`${saved.leave_date}T00:00:00`).toLocaleDateString(dateLocale()),
              })}
            </Alert>
          )}
          {exitOpen && !isNew && !gone && (
            <OffboardDialog
              person={{ id: employee.id, name, hireDate: saved.hire_date }}
              onClose={closeExit}
            />
          )}
          {contractEnds && !isNew && (
            <ContractDialog
              employee={{ id: employee.id, name, endsOn: contractEnds }}
              canChangeType={editable("contract_type")}
              onClose={(changed) => {
                setContractEnds(undefined);
                closeExit(changed);
              }}
            />
          )}
          {exitOpen && !isNew && gone && (
            <RestoreDialog
              person={{ id: employee.id, name }}
              left={saved.status === "left"}
              onClose={closeExit}
            />
          )}
          {showAssets && left && <OpenAssetsNotice employeeId={employee.id} />}
          {showChecklists && left && (
            <LeaverChecklistNotice employeeId={employee.id} onOpen={() => openTab(CHECKLIST_TAB)} />
          )}
          {isNew ? (
            <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
              <StepList steps={stepInfo} current={current} reached={reached} onStep={goTo} />
              <div ref={stepRef} className="flex min-w-0 flex-col gap-4">
                {last ? (
                  <ReviewStep
                    groups={groups}
                    icons={TAB_ICON}
                    ctx={ctx}
                    name={fullName(form)}
                    position={[position?.name, department?.name].filter(Boolean).join(", ")}
                    photo={photo?.url}
                    extra={
                      data.payrollOn
                        ? [["T.C. kimlik no", `${"•".repeat(7)}${nationalId.slice(-4)}`]]
                        : undefined
                    }
                    onEdit={goTo}
                  />
                ) : (
                  groupBody(groups[current]!, true)
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {current > 0 ? (
                    <Button type="button" variant="secondary" onClick={() => goTo(current - 1)}>
                      <ChevronLeft />
                      {t("Geri")}
                    </Button>
                  ) : (
                    <Button variant="ghost" asChild>
                      <Link to={listUrl}>{t("Vazgeç")}</Link>
                    </Button>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {/* First in the form is the Enter key's button, so the main one is drawn last but comes first. */}
                    <Button type="submit" disabled={busy} className="order-2">
                      {busy ? t("Kaydediliyor…") : last ? t("Personeli ekle") : t("Devam et")}
                      {!last && <ChevronRight />}
                    </Button>
                    {current >= 1 && current < groups.length - 1 && (
                      <Button type="submit" value="skip" variant="ghost" disabled={busy}>
                        {t("Kalanı sonra doldur")}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <Tabs
              value={tab}
              onValueChange={openTab}
              className="flat flex min-w-0 flex-col gap-6 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start [&_[role=tabpanel]]:mt-0"
            >
              <CardNav
                items={navItems}
                findable={findable}
                active={tab}
                onOpen={openTab}
                name={name}
                photo={data.avatarUrl}
                id={employee.id}
              />
              <div className="min-w-0">
                <TabsContent value={OVERVIEW_TAB}>
                  <EmployeeOverview
                    // Links lead from card to card: the last person's figures must not stay.
                    key={employee.id}
                    panel={panel}
                    ctx={{ form: saved, data, isNew }}
                    show={{
                      leave: showLeave,
                      assets: showAssets,
                      runs: showChecklists,
                      documents: showDocuments,
                    }}
                    canEdit={(k) => visible(k) && editable(k)}
                    onOpen={(id, k) => (k ? editField(id, k) : openTab(id))}
                    initial={data.overview}
                    access={access}
                    onContract={
                      visible("contract_end_date") &&
                      editable("contract_end_date") &&
                      !gone &&
                      !dirty
                        ? setContractEnds
                        : undefined
                    }
                    onOffboard={mayExit && !gone && !dirty ? () => setExitOpen(true) : undefined}
                    onAskMissing={
                      employee.user_id &&
                      chatUsers.includes(employee.user_id as string) &&
                      employee.user_id !== panel.userId
                        ? (labels) => void askMissing(employee.user_id as string, labels)
                        : undefined
                    }
                  />
                </TabsContent>
                {groups.map((g) => (
                  <TabsContent key={g.id} value={g.id}>
                    {g.id === "egitim" ? (
                      <div className="grid items-start gap-4 xl:grid-cols-2">
                        <div className="min-w-0 xl:col-span-2">{groupBody(g)}</div>
                        <SkillsSection
                          panel={panel}
                          employeeId={employee.id}
                          name={name}
                          initial={data.skills}
                          className="contents"
                        />
                      </div>
                    ) : (
                      groupBody(g)
                    )}
                    {g.id === "organizasyon" && (
                      <HistorySection
                        panel={panel}
                        employeeId={employee.id}
                        canEdit={can("employees.edit")}
                        milestones={milestones(saved)}
                      />
                    )}
                  </TabsContent>
                ))}
                {showPayroll && (
                  <TabsContent value={PAYROLL_TAB}>
                    <PayrollSection panel={panel} employeeId={employee.id} name={name} />
                  </TabsContent>
                )}
                {showSpecial && (
                  <TabsContent value={SPECIAL_TAB}>
                    <SpecialSection panel={panel} employeeId={employee.id} name={name} />
                  </TabsContent>
                )}
                {showDocuments && (
                  <TabsContent value={DOCUMENTS_TAB}>
                    <DocumentsSection
                      panel={panel}
                      employeeId={employee.id}
                      name={name}
                      fields={(data.org.fileFields ?? []).filter((x) => customShown(x, ctx))}
                    />
                  </TabsContent>
                )}
                {showAdvances && (
                  <TabsContent value={ADVANCE_TAB}>
                    <AdvanceCardSection employeeId={employee.id} />
                  </TabsContent>
                )}
                {showLeave && (
                  <TabsContent value={LEAVE_TAB} className="flex flex-col gap-4">
                    <LeaveSection panel={panel} employeeId={employee.id} />
                    <AbsenceSection employeeId={employee.id} />
                  </TabsContent>
                )}
                {showAssets && (
                  <TabsContent value={ASSETS_TAB}>
                    <AssetsSection employeeId={employee.id} />
                  </TabsContent>
                )}
                {showChecklists && (
                  <TabsContent value={CHECKLIST_TAB}>
                    <ChecklistSection
                      employeeId={employee.id}
                      name={name}
                      onOffboard={mayExit && !gone && !dirty ? () => setExitOpen(true) : undefined}
                    />
                  </TabsContent>
                )}
                {showRecords && (
                  <TabsContent value={RECORDS_TAB}>
                    <RecordsSection key={employee.id} panel={panel} employeeId={employee.id} />
                  </TabsContent>
                )}
                {showDiscipline && (
                  <TabsContent value={DISCIPLINE_TAB}>
                    <DisciplineSection
                      panel={panel}
                      employeeId={employee.id}
                      name={name}
                      initial={data.discipline}
                    />
                  </TabsContent>
                )}
              </div>
            </Tabs>
          )}

          {!isNew && canSave && (dirty || editing.size > 0) && (
            <div className="sticky bottom-[calc(1rem+var(--support-bar,0px))] z-10 flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-background/95 px-4 py-3 shadow-(--shadow-pop) backdrop-blur">
              <p className="text-sm text-foreground-muted" aria-live="polite">
                {dirty ? t("Kaydedilmemiş değişiklikler var") : t("Henüz değişiklik yapmadınız")}
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setForm(toForm(data));
                    setErrors({});
                    setAlert(null);
                    setEditing(new Set());
                  }}
                >
                  <X />
                  {t("Vazgeç")}
                </Button>
                <Button type="submit" disabled={busy || !dirty}>
                  <Check />
                  {busy ? t("Kaydediliyor…") : t("Kaydet")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </form>
      <ProbationDialog
        open={periodOpen}
        period={period}
        tenantId={panel.tenantId}
        onClose={() => setPeriodOpen(false)}
        onSaved={(next) => {
          // The date still follows the setting: it moves to the new one right away.
          setForm((f) => {
            const old = f && probationEnd(f.hire_date, period);
            return f && isNew && f.probation_end_date === old
              ? { ...f, probation_end_date: probationEnd(f.hire_date, next) }
              : f;
          });
          panel.refresh();
        }}
      />
      {employee?.user_id && data.roles && (
        <CardRolesDialog
          open={rolesOpen}
          onClose={() => setRolesOpen(false)}
          userId={employee.user_id as string}
          name={name}
          roles={data.roles}
        />
      )}
    </Page>
  );
}

/** What the card says about the sign-in account (doc §6), and whether a new code may be sent. */
function accountState(a: AccountInfo | undefined, left: boolean, canSend: boolean) {
  if (!a?.has_account)
    return {
      label: t("Yok"),
      note: t("Bu kartın giriş hesabı yok. Açınca kişiye geçici kod gider."),
      action: a && canSend && !left ? t("Hesap aç") : undefined,
      run: "open" as const,
    };
  if (a.delete_after)
    return {
      label: t("{date} tarihinde silinecek", { date: dateFmt.format(new Date(a.delete_after)) }),
      tone: "danger" as const,
      note: t("Kişi hesabını silmek istedi. O tarihe kadar uygulamadan vazgeçebilir."),
    };
  if (a.password_set)
    return a.login_phone_differs
      ? {
          label: t("Açık", undefined, "account"),
          tone: "warning" as const,
          note: t(
            "Giriş numarası karttaki cep telefonundan farklı. Kişi mobilde eski numarayla girer.",
          ),
          action: canSend && !left ? t("Giriş numarasını güncelle") : undefined,
          run: "phone" as const,
        }
      : {
          label: t("Açık", undefined, "account"),
          tone: "success" as const,
          note: t("Şifresini belirledi."),
        };
  const expired = !a.code_expires_at || new Date(a.code_expires_at) < new Date();
  const base =
    a.notify_error === "no_email"
      ? t("Bildirim gönderilemedi: e-posta yok.")
      : a.notify_error === "send_failed"
        ? t("Bildirim gönderilemedi.")
        : !a.notified_at || expired
          ? t("Geçerli bir geçici kodu yok.")
          : t("Geçici kod {date} tarihine kadar geçerli.", {
              date: dateFmt.format(new Date(a.code_expires_at!)),
            });
  const undelivered = a.sms_status === "undelivered";
  return {
    label: undelivered ? t("SMS ulaşmadı") : t("Şifre bekleniyor"),
    tone: undelivered ? ("danger" as const) : ("warning" as const),
    note: undelivered ? `${base} ${t("Cep telefonunu kontrol edip yeni kod gönderin.")}` : base,
    action: canSend && !left ? t("Yeni geçici kod gönder") : undefined,
  };
}

function renderControl(
  x: Spec,
  p: { id: string; "aria-invalid": boolean; "aria-describedby"?: string },
  c: Ctx,
  set: (k: Key, v: string) => void,
  disabled: boolean,
) {
  const value = c.form[x.key] ?? "";
  if (x.kind === "multi") {
    const chosen = value ? value.split(",") : [];
    const options = x.options?.(c) ?? [];
    return (
      <div
        role="group"
        id={p.id}
        aria-label={x.label}
        aria-describedby={p["aria-describedby"]}
        className="flex flex-wrap gap-1.5"
      >
        {options.map(([v, label]) => {
          const on = chosen.includes(v);
          return (
            <button
              key={v}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() =>
                set(
                  x.key,
                  options
                    .map(([o]) => o)
                    .filter((o) => (o === v ? !on : chosen.includes(o)))
                    .join(","),
                )
              }
              className={cn(
                "h-8 min-w-10 rounded-control border px-2.5 text-[0.8125rem] font-medium tabular-nums transition-colors duration-(--duration-micro)",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                on
                  ? "border-primary bg-accent-soft text-on-accent-soft"
                  : "border-border text-foreground-muted hover:bg-surface-muted hover:text-foreground",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    );
  }
  if (x.kind === "phone")
    return <PhoneInput {...p} disabled={disabled} value={value} onChange={(v) => set(x.key, v)} />;
  if (x.kind === "country")
    return (
      <CountrySelect
        {...p}
        value={value}
        onChange={(v) => set(x.key, v)}
        disabled={disabled}
        clearLabel={x.none?.(c)}
      />
    );
  const pad = FIELD_ICON[x.key] ? "pl-9" : undefined;
  if (x.kind === "select") {
    const options = x.options?.(c) ?? [];
    // A long list (positions, colleagues) is searched, a short one is read.
    if (options.length > 8)
      return withIcon(
        x.key,
        <SearchSelect
          {...p}
          className={pad}
          label={x.label}
          value={value}
          onChange={(v) => set(x.key, v)}
          disabled={disabled}
          searchPlaceholder={t("{label} ara", { label: x.label })}
          clearLabel={x.none?.(c)}
          options={options.map(([v, label]) => ({ value: v, label }))}
        />,
      );
    return withIcon(
      x.key,
      <Select
        value={value || NONE}
        onValueChange={(v) => set(x.key, v === NONE ? "" : v)}
        disabled={disabled}
      >
        <SelectTrigger {...p} className={pad}>
          <SelectValue placeholder={t("Seçin")} />
        </SelectTrigger>
        <SelectContent>
          {x.none ? (
            <SelectItem value={NONE}>{x.none(c)}</SelectItem>
          ) : (
            !value && (
              <SelectItem value={NONE} disabled>
                {t("Seçin")}
              </SelectItem>
            )
          )}
          {options.map(([v, label]) => (
            <SelectItem key={v} value={v}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>,
    );
  }
  return withIcon(
    x.key,
    <Input
      {...p}
      className={pad}
      disabled={disabled}
      type={x.kind === "date" ? "date" : x.kind === "email" ? "email" : "text"}
      inputMode={x.kind === "number" ? "numeric" : undefined}
      maxLength={x.max}
      value={value}
      onChange={(e) => {
        const v = e.target.value;
        set(x.key, x.kind === "number" ? v.replace(/\D/g, "") : v);
      }}
    />,
  );
}
