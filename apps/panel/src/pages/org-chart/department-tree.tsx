import { AvatarStack, IconTile, cn, toast } from "@motivera/ui";
import { Layers } from "@motivera/ui/icons";
import { type Edge, Handle, type Node, type NodeProps, Position as Side } from "@xyflow/react";
import { Building2 } from "lucide-react";
import { useMemo } from "react";
import { useRemScale } from "../../lib/rem-scale";
import { supabase } from "../../lib/supabase";
import { writeError } from "../org-dialogs";
import { departmentsBelow } from "../org-health";
import type { OrgData } from "../organization";
import { ChartCanvas } from "./chart-canvas";
import { layoutDepartments } from "./layout";

type CardNode = Node<
  {
    name: string;
    line: string;
    count: string;
    company: boolean;
    noHead: boolean;
    edit: boolean;
    faces: { id: string; name: string }[];
  },
  "card"
>;

/** Which department is under which: drag from a card to another to move the second under the first. */
export function DepartmentTree({
  data,
  organizationId,
  canEdit,
  selected,
  onSelect,
  onSaved,
}: {
  data: OrgData;
  organizationId: string;
  canEdit: boolean;
  /** A department, or null for the company. */
  selected: string | null;
  onSelect: (departmentId: string | null) => void;
  onSaved: () => void;
}) {
  const rem = useRemScale();
  const { nodes, edges } = useMemo(() => {
    const laid = layoutDepartments(data, organizationId);
    const company = data.organizations.find((o) => o.id === organizationId);
    const card = (id: string): CardNode["data"] => {
      const d = data.departments.find((x) => x.id === id);
      const positions = data.positions.filter((p) => p.department_id === id);
      const people = positions.reduce((n, p) => n + (data.filled?.[p.id] ?? 0), 0);
      const head = data.people.find((p) => p.id === d?.manager_employee_id);
      if (!d)
        return {
          name: company?.name ?? "",
          line: "Şirket",
          count: `${laid.nodes.length - 1} departman`,
          company: true,
          noHead: false,
          edit: canEdit,
          faces: [],
        };
      return {
        name: d.name,
        line: head ? `Müdürü ${head.name}` : data.filled ? "Müdürü seçilmedi" : "",
        count: positions.length
          ? `${positions.length} pozisyon${data.filled ? `, ${people} kişi` : ""}`
          : "Henüz pozisyon yok",
        company: false,
        noHead: canEdit && data.people.length > 0 && !head,
        edit: canEdit,
        faces: data.people.filter((x) => positions.some((p) => p.id === x.position_id)),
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
          ariaLabel: info.company ? `${info.name} şirketi` : `${info.name} departmanı`,
        };
      }),
      edges: laid.edges.map((e): Edge => ({
        ...e,
        // Under the company is where a department is when it has no other place.
        deletable: canEdit && e.source !== organizationId,
        ariaLabel: `${data.departments.find((d) => d.id === e.target)?.name}, ${
          data.departments.find((d) => d.id === e.source)?.name ?? company?.name
        } altında`,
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
      toast.error("Departman taşınamadı", { description: writeError("department", error) });
      return;
    }
    const name = (x: string | null) =>
      data.departments.find((d) => d.id === x)?.name ??
      data.organizations.find((o) => o.id === organizationId)?.name;
    toast.success(`${name(id)} artık ${name(parentId)} altında`, {
      action:
        back === undefined ? undefined : { label: "Geri al", onClick: () => void move(id, back) },
    });
    onSaved();
  }
  const drop = (id: string, parentId: string | null) => {
    const before = data.departments.find((d) => d.id === id)?.parent_department_id ?? null;
    if (before !== parentId) void move(id, parentId, before);
  };

  return (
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
      start={{ x: 24, y: 24 }}
    />
  );
}

function Card({ data, selected }: NodeProps<CardNode>) {
  const handle = cn("org-handle", !data.edit && "!invisible");
  return (
    <div
      className={cn(
        "flex h-full cursor-pointer items-center gap-3 rounded-card border bg-surface px-3.5 shadow-(--shadow-control)",
        selected ? "border-ink ring-1 ring-ink" : "border-border hover:border-border-strong/60",
      )}
    >
      {!data.company && <Handle type="target" position={Side.Left} className={handle} />}
      <IconTile
        icon={data.company ? Building2 : Layers}
        tone={data.company ? "accent" : "neutral"}
      />
      <div className="flex min-w-0 flex-1 flex-col text-[0.8125rem] leading-5 text-foreground-muted">
        <span className="truncate text-sm font-medium text-foreground">{data.name}</span>
        {data.line && (
          <span className={cn("truncate", data.noHead && "text-warning")}>{data.line}</span>
        )}
        <span className="truncate tabular-nums">{data.count}</span>
      </div>
      <AvatarStack people={data.faces} max={2} size={24} />
      <Handle
        type="source"
        position={Side.Right}
        className={handle}
        title={data.edit ? "Sürükleyip altına alacağınız departmana bırakın" : undefined}
      />
    </div>
  );
}
const NODE_TYPES = { card: Card };
