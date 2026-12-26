import { t } from "@motivera/ui/i18n";
import {
  Avatar,
  AvatarStack,
  IconTile,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  toast,
} from "@motivera/ui";
import { Layers, MapPin } from "@motivera/ui/icons";
import {
  type Edge,
  Handle,
  type Node,
  type NodeProps,
  Panel,
  Position as Side,
} from "@xyflow/react";
import { Building2 } from "lucide-react";
import { createContext, useContext, useMemo, useState } from "react";
import { useRemScale } from "../../lib/rem-scale";
import { supabase } from "../../lib/supabase";
import { writeError } from "../org-dialogs";
import { departmentsBelow } from "../org-health";
import type { OrgData } from "../organization";
import { ChartCanvas } from "./chart-canvas";
import {
  departmentRows,
  layoutDepartments,
  locationCode,
  MAX_ROWS,
  type RoleRow,
  staffing,
} from "./layout";

type CardNode = Node<
  {
    name: string;
    line: string;
    company: boolean;
    noHead: boolean;
    edit: boolean;
    roles: RoleRow[];
  },
  "card"
>;

const ALL = "all";
const Ctx = createContext<{
  data: OrgData;
  locationId: string | null;
  selectedPosition: string | null;
  onSelectPosition: (id: string) => void;
}>(null!);

/**
 * The one chart: departments under each other, each with its roles and the people in them. Drag from
 * a card to another to move the second under the first.
 */
export function DepartmentTree({
  data,
  organizationId,
  canEdit,
  selected,
  selectedPosition,
  onSelect,
  onSelectPosition,
  onSaved,
}: {
  data: OrgData;
  organizationId: string;
  canEdit: boolean;
  /** A department, or null for the company. */
  selected: string | null;
  onSelect: (departmentId: string | null) => void;
  selectedPosition: string | null;
  onSelectPosition: (id: string) => void;
  onSaved: () => void;
}) {
  const rem = useRemScale();
  const [locationId, setLocationId] = useState<string | null>(null);
  const locations = data.locations.filter((l) => l.organization_id === organizationId);
  const { nodes, edges } = useMemo(() => {
    const laid = layoutDepartments(data, organizationId);
    const company = data.organizations.find((o) => o.id === organizationId);
    const card = (id: string): CardNode["data"] => {
      const d = data.departments.find((x) => x.id === id);
      const head = data.people.find((p) => p.id === d?.manager_employee_id);
      if (!d)
        return {
          name: company?.name ?? "",
          line: t("Şirket, {count} departman", { count: laid.nodes.length - 1 }),
          company: true,
          noHead: false,
          edit: canEdit,
          roles: [],
        };
      return {
        name: d.name,
        line: head
          ? t("Müdürü {name}", { name: head.name })
          : data.filled
            ? t("Müdürü seçilmedi")
            : "",
        company: false,
        noHead: canEdit && data.people.length > 0 && !head,
        edit: canEdit,
        roles: departmentRows(data, id),
      };
    };
    return {
      nodes: laid.nodes.map((n): CardNode => {
        const info = card(n.id);
        return {
          id: n.id,
          type: "card",
          position: { x: n.x * rem, y: n.y * rem },
          width: n.width * rem,
          height: n.height * rem,
          data: info,
          selected: n.id === (selected ?? organizationId),
          ariaLabel: info.company
            ? t("{name} şirketi", { name: info.name })
            : t("{name} departmanı", { name: info.name }),
        };
      }),
      edges: laid.edges.map((e): Edge => ({
        ...e,
        // Under the company is where a department is when it has no other place.
        deletable: canEdit && e.source !== organizationId,
        ariaLabel: t("{x}, {x2} altında", {
          x: data.departments.find((d) => d.id === e.target)?.name ?? "",
          x2: data.departments.find((d) => d.id === e.source)?.name ?? company?.name ?? "",
        }),
      })),
    };
  }, [data, organizationId, canEdit, selected, rem]);

  /** `back` is where it was, offered as an undo. */
  async function move(id: string, parentId: string | null, back?: string | null) {
    const { error } = await supabase
      .from("departments")
      .update({ parent_department_id: parentId })
      .eq("id", id);
    if (error) {
      toast.error(t("Departman taşınamadı"), { description: writeError("department", error) });
      return;
    }
    const name = (x: string | null) =>
      data.departments.find((d) => d.id === x)?.name ??
      data.organizations.find((o) => o.id === organizationId)?.name;
    toast.success(t("{x} artık {x2} altında", { x: name(id) ?? "", x2: name(parentId) ?? "" }), {
      action:
        back === undefined
          ? undefined
          : { label: t("Geri al"), onClick: () => void move(id, back) },
    });
    onSaved();
  }
  const drop = (id: string, parentId: string | null) => {
    const before = data.departments.find((d) => d.id === id)?.parent_department_id ?? null;
    if (before !== parentId) void move(id, parentId, before);
  };

  return (
    <Ctx.Provider value={{ data, locationId, selectedPosition, onSelectPosition }}>
      <ChartCanvas
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        canEdit={canEdit}
        selected={selected}
        onSelect={(id) => onSelect(id === organizationId ? null : id)}
        onConnect={(source, target) => drop(target, source === organizationId ? null : source)}
        canConnect={(source, target) =>
          target !== organizationId &&
          source !== target &&
          !departmentsBelow(data.departments, target).has(source)
        }
        onUnlink={(id) => drop(id, null)}
        start={{ x: 24, y: locations.length ? 72 : 24 }}
      >
        {locations.length > 0 && (
          <Panel position="top-left" className="!m-3">
            <Select
              value={locationId ?? ALL}
              onValueChange={(v) => setLocationId(v === ALL ? null : v)}
            >
              <SelectTrigger
                aria-label={t("Lokasyona göre vurgula")}
                className="h-9 w-auto min-w-44 bg-background shadow-[var(--shadow-control)]"
              >
                <MapPin className="size-4 text-foreground-muted" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t("Tüm lokasyonlar")}</SelectItem>
                {locations.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Panel>
        )}
      </ChartCanvas>
    </Ctx.Provider>
  );
}

function Card({ data, selected }: NodeProps<CardNode>) {
  const handle = cn("org-handle", !data.edit && "!invisible");
  // The lines meet the heading, not the middle of a tall card.
  const level = data.company ? undefined : { top: "2.25rem" };
  const more = data.roles.length - MAX_ROWS;
  return (
    <div
      className={cn(
        "flex h-full cursor-pointer flex-col rounded-card border bg-surface shadow-(--shadow-control)",
        selected ? "border-ink ring-1 ring-ink" : "border-border hover:border-border-strong/60",
      )}
    >
      {!data.company && (
        <Handle type="target" position={Side.Left} className={handle} style={level} />
      )}
      <div
        className={cn(
          "flex h-[4.5rem] shrink-0 items-center gap-3 px-3.5",
          !data.company && "border-b border-border/70",
        )}
      >
        <IconTile
          icon={data.company ? Building2 : Layers}
          tone={data.company ? "accent" : "neutral"}
        />
        <div className="flex min-w-0 flex-1 flex-col leading-5">
          <span className="truncate text-sm font-medium">{data.name}</span>
          <span
            className={cn(
              "truncate text-[0.8125rem]",
              data.noHead ? "text-warning" : "text-foreground-muted",
            )}
          >
            {data.line}
          </span>
        </div>
      </div>
      {!data.company && (
        <ul>
          {data.roles.slice(0, MAX_ROWS).map((row) => (
            <Role key={row.position.id} {...row} />
          ))}
          {!data.roles.length && (
            <li className="flex h-11 items-center px-3.5 text-[0.8125rem] text-foreground-muted">
              {t("Henüz görev yok")}
            </li>
          )}
          {more > 0 && (
            <li className="flex h-8 items-center px-3.5 text-[0.8125rem] text-foreground-muted">
              {t("+{count} görev daha", { count: more })}
            </li>
          )}
        </ul>
      )}
      <Handle
        type="source"
        position={Side.Right}
        className={handle}
        style={level}
        title={data.edit ? t("Sürükleyip altına alacağınız departmana bırakın") : undefined}
      />
    </div>
  );
}

function Role({ position: p, depth, reportsTo, team }: RoleRow) {
  const { data: org, locationId, selectedPosition, onSelectPosition } = useContext(Ctx);
  const location = org.locations.find((l) => l.id === p.location_id);
  const people = org.people.filter((x) => x.position_id === p.id);
  const only = people.length === 1 ? people[0] : undefined;
  const staff = staffing(p.headcount, org.filled ? (org.filled[p.id] ?? 0) : null);
  const line = [
    team,
    only ? only.name : staff.text,
    reportsTo === null
      ? t("Kimseye bağlı değil")
      : reportsTo && t("{name} görevine bağlı", { name: reportsTo }),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="h-11">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSelectPosition(p.id);
        }}
        aria-pressed={p.id === selectedPosition}
        style={{ paddingLeft: `${0.875 + Math.min(depth, 3) * 0.875}rem` }}
        className={cn(
          "nodrag nopan flex size-full cursor-pointer items-center gap-2.5 pr-3 text-left transition-colors hover:bg-surface-muted",
          p.id === selectedPosition && "bg-surface-muted",
          locationId !== null && p.location_id !== locationId && "opacity-35",
        )}
      >
        {only ? (
          <Avatar name={only.name} id={only.id} size={26} />
        ) : people.length ? (
          <AvatarStack people={people} max={2} size={24} />
        ) : (
          // An empty seat keeps the names in one column.
          <span
            aria-hidden
            className="size-[1.625rem] shrink-0 rounded-full border border-dashed border-border-strong"
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.8125rem] leading-4 font-medium">{p.name}</span>
          {line && (
            <span
              title={line}
              className={cn(
                "block truncate text-xs leading-4 tabular-nums",
                staff.over ? "font-medium text-warning" : "text-foreground-muted",
              )}
            >
              {line}
              {staff.over && <span className="sr-only"> {t("(planlanandan fazla)")}</span>}
            </span>
          )}
        </span>
        {location && (
          <span
            title={location.name}
            className="shrink-0 rounded-full border border-border px-1.5 text-[0.6875rem] font-medium tracking-wide text-foreground-muted"
          >
            {locationCode(location.name)}
          </span>
        )}
      </button>
    </li>
  );
}

const NODE_TYPES = { card: Card };
