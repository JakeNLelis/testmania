import {
  Background,
  Controls,
  type Edge,
  Handle,
  MarkerType,
  MiniMap,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
} from "@xyflow/react";
import { LayoutList, Network } from "lucide-react";
import { useMemo, useState } from "react";
import { type ObservedScreen, type ObservedTransition, artifactContentUrl } from "../lib/api.js";
import { Badge, Button, EmptyState, statusTone } from "./ui/primitives.js";

interface ScreenNodeData extends Record<string, unknown> {
  screen: ObservedScreen;
  selected: boolean;
  onSelect: (screenId: string) => void;
}

function ScreenFlowNode({ data }: NodeProps<Node<ScreenNodeData>>) {
  const { screen, selected, onSelect } = data;
  const pathname = (() => {
    try {
      const u = new URL(screen.url);
      return `${u.pathname}${u.search}`;
    } catch {
      return screen.screenKey;
    }
  })();

  return (
    <button
      type="button"
      onClick={() => onSelect(screen.id)}
      className={`text-left w-[250px] rounded-2xl overflow-hidden bg-white border-2 transition-colors cursor-pointer ${
        selected ? "border-[#0d1015] shadow-md" : "border-[#cdd9e6] hover:border-[#64748b]"
      }`}
    >
      <Handle type="target" position={Position.Left} className="!w-2.5 !h-2.5 !bg-[#0d1015]" />
      <div className="bg-[#f1f5f9] aspect-[16/10] w-full overflow-hidden border-b border-[#e2e8f0]">
        <img
          src={artifactContentUrl(screen.artifactId)}
          alt={`Captured screen: ${screen.label}`}
          className="w-full h-full object-cover object-top"
          loading="lazy"
        />
      </div>
      <div className="p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#526275]">
            Step {screen.stepIndex + 1}
          </span>
          <span className="text-[11px] font-mono text-[#64748b]">
            {screen.viewport.width}×{screen.viewport.height}
          </span>
        </div>
        <p className="text-sm font-semibold text-[#0c1118] truncate mt-0.5 mb-0">{screen.label}</p>
        <p className="text-xs font-mono text-[#526275] truncate mt-0.5 mb-0">{pathname}</p>
      </div>
      <Handle type="source" position={Position.Right} className="!w-2.5 !h-2.5 !bg-[#0d1015]" />
    </button>
  );
}

const nodeTypes = { screen: ScreenFlowNode };

/**
 * Hierarchical layered layout for observed screens so edges flow cleanly left-to-right
 * without overlapping cards.
 */
function buildLayout(
  screens: ObservedScreen[],
  transitions: ObservedTransition[],
  selectedScreenId: string | null,
  onSelect: (id: string) => void,
): { nodes: Node<ScreenNodeData>[]; edges: Edge[] } {
  const depthById = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  for (const t of transitions) {
    const list = adjacency.get(t.fromScreenId) ?? [];
    list.push(t.toScreenId);
    adjacency.set(t.fromScreenId, list);
  }

  if (screens[0]) {
    const queue: Array<{ id: string; depth: number }> = [{ id: screens[0].id, depth: 0 }];
    depthById.set(screens[0].id, 0);
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const target of adjacency.get(current.id) ?? []) {
        if (!depthById.has(target)) {
          depthById.set(target, current.depth + 1);
          queue.push({ id: target, depth: current.depth + 1 });
        }
      }
    }
  }

  const columns = new Map<number, ObservedScreen[]>();
  screens.forEach((screen, idx) => {
    const col = depthById.get(screen.id) ?? idx;
    const list = columns.get(col) ?? [];
    list.push(screen);
    columns.set(col, list);
  });

  const nodes: Node<ScreenNodeData>[] = [];
  for (const [colIndex, colScreens] of Array.from(columns.entries()).sort((a, b) => a[0] - b[0])) {
    colScreens.forEach((screen, rowIdx) => {
      nodes.push({
        id: screen.id,
        type: "screen",
        position: { x: colIndex * 400 + 24, y: rowIdx * 290 + 24 },
        data: {
          screen,
          selected: screen.id === selectedScreenId,
          onSelect,
        },
      });
    });
  }

  const edges: Edge[] = transitions.map((t) => ({
    id: t.id,
    source: t.fromScreenId,
    target: t.toScreenId,
    label: `${t.actionLabel.slice(0, 26)}${t.actionLabel.length > 26 ? "…" : ""} (${t.durationMs}ms)`,
    animated: t.status === "failed",
    style: {
      stroke: t.status === "failed" ? "#b42318" : "#0f7a4e",
      strokeWidth: 2,
    },
    labelStyle: { fontSize: 11, fill: "#0c1118", fontWeight: 600 },
    labelBgStyle: { fill: "#ffffff", fillOpacity: 0.94 },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: t.status === "failed" ? "#b42318" : "#0f7a4e",
    },
  }));

  return { nodes, edges };
}

export function ScreenFlowMap({
  screens,
  transitions,
  selectedScreenId,
  onSelectScreen,
}: {
  screens: ObservedScreen[];
  transitions: ObservedTransition[];
  selectedScreenId: string | null;
  onSelectScreen: (screenId: string) => void;
}) {
  const [viewMode, setViewMode] = useState<"graph" | "list">("graph");

  const { nodes, edges } = useMemo(
    () => buildLayout(screens, transitions, selectedScreenId, onSelectScreen),
    [screens, transitions, selectedScreenId, onSelectScreen],
  );

  if (screens.length === 0) {
    return (
      <EmptyState
        title="No observed screens yet"
        description="Screens appear here only after the worker actually visits them and captures screenshot evidence. Unvisited states are never fabricated."
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-[#526275]">
          <strong className="text-[#0c1118]">{screens.length}</strong> observed screen(s) ·{" "}
          <strong className="text-[#0c1118]">{transitions.length}</strong> observed transition(s)
        </div>
        <div className="inline-flex rounded-xl bg-[#e2eaf2] p-1" role="group" aria-label="Map presentation mode">
          <Button
            size="sm"
            variant={viewMode === "graph" ? "primary" : "ghost"}
            onClick={() => setViewMode("graph")}
            aria-pressed={viewMode === "graph"}
          >
            <Network className="w-3.5 h-3.5" aria-hidden="true" />
            Flow Map
          </Button>
          <Button
            size="sm"
            variant={viewMode === "list" ? "primary" : "ghost"}
            onClick={() => setViewMode("list")}
            aria-pressed={viewMode === "list"}
          >
            <LayoutList className="w-3.5 h-3.5" aria-hidden="true" />
            Accessible List
          </Button>
        </div>
      </div>

      {viewMode === "graph" ? (
        <div
          className="h-[480px] w-full rounded-2xl border border-[#d5e0eb] bg-[#f7fafd] overflow-hidden tm-pan-surface"
          role="region"
          aria-label="Observed screen flow map"
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.28 }}
            minZoom={0.25}
            maxZoom={1.6}
            nodesDraggable={false}
          >
            <Background color="#cbd5e1" gap={20} />
            <Controls showInteractive={false} />
            <MiniMap className="hidden sm:block" nodeStrokeWidth={2} zoomable pannable />
          </ReactFlow>
        </div>
      ) : (
        <div className="space-y-3">
          <ol className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 list-none p-0 m-0">
            {screens.map((screen) => (
              <li key={screen.id}>
                <button
                  type="button"
                  onClick={() => onSelectScreen(screen.id)}
                  className={`w-full text-left rounded-2xl border p-3 bg-white cursor-pointer transition-colors ${
                    selectedScreenId === screen.id
                      ? "border-[#0d1015] ring-2 ring-[#0d1015]/15"
                      : "border-[#d5e0eb] hover:border-[#64748b]"
                  }`}
                >
                  <img
                    src={artifactContentUrl(screen.artifactId)}
                    alt={`Captured screen: ${screen.label}`}
                    className="w-full aspect-[16/10] object-cover object-top rounded-xl border border-[#e2e8f0] mb-2.5"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#526275]">Step {screen.stepIndex + 1}</span>
                    <span className="text-xs font-mono text-[#64748b]">
                      {screen.viewport.width}×{screen.viewport.height}
                    </span>
                  </div>
                  <p className="font-semibold text-sm text-[#0c1118] mt-1 mb-0">{screen.label}</p>
                  <p className="text-xs font-mono text-[#526275] truncate mt-0.5 mb-0">{screen.url}</p>
                </button>
              </li>
            ))}
          </ol>
          {transitions.length > 0 && (
            <div className="overflow-x-auto rounded-2xl border border-[#d5e0eb] bg-white">
              <table className="w-full text-sm border-collapse">
                <caption className="sr-only">Observed screen transitions</caption>
                <thead>
                  <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-left text-xs text-[#526275]">
                    <th scope="col" className="p-3">Step</th>
                    <th scope="col" className="p-3">Observed Action</th>
                    <th scope="col" className="p-3">Status</th>
                    <th scope="col" className="p-3">Duration</th>
                    <th scope="col" className="p-3">API Calls</th>
                  </tr>
                </thead>
                <tbody>
                  {transitions.map((t) => (
                    <tr key={t.id} className="border-b border-[#eef2f6] last:border-0">
                      <td className="p-3 font-mono text-xs">#{t.stepIndex + 1}</td>
                      <td className="p-3 font-medium text-[#0c1118]">{t.actionLabel}</td>
                      <td className="p-3">
                        <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                      </td>
                      <td className="p-3 tabular-nums">{t.durationMs} ms</td>
                      <td className="p-3 tabular-nums">{t.networkCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
