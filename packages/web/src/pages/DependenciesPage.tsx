import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { getPluginDependencyGraph, type PluginDependencyGraph } from "../api";
import { useGame } from "../context/GameContext";
import { usePageMeta } from "../hooks/usePageMeta";
import { pluginHref } from "../lib/links";

type GraphPlugin = PluginDependencyGraph["plugins"][number];

const NODE_WIDTH = 220;
const NODE_HEIGHT = 72;
const COLUMN_GAP = 120;
const ROW_GAP = 104;

interface PositionedPlugin extends GraphPlugin {
  rank: number;
  x: number;
  y: number;
  requirementCount: number;
}

interface CirclePlugin extends GraphPlugin {
  x: number;
  y: number;
  radius: number;
  requirementCount: number;
}

interface ActiveTooltip { node: GraphPlugin & { requirementCount: number }; left: number; top: number }

export function DependenciesPage() {
  const [graph, setGraph] = useState<PluginDependencyGraph | null>(null);
  const [error, setError] = useState(false);
  const [view, setView] = useState<"tree" | "circle">("tree");
  const [zoom, setZoom] = useState(1);
  const [tooltip, setTooltip] = useState<ActiveTooltip | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number } | null>(null);
  const { game } = useGame();
  const navigate = useNavigate();

  usePageMeta({
    title: "Plugin dependencies — RuneScape PluginPulse",
    description: "Explore the dependency graph connecting RuneScape plugins on mod.io.",
    canonicalPath: "/dependencies",
  });

  useEffect(() => {
    if (game !== "runescape") navigate("/", { replace: true });
  }, [game, navigate]);

  useEffect(() => {
    let cancelled = false;
    getPluginDependencyGraph()
      .then((result) => { if (!cancelled) setGraph(result); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, []);

  const layout = useMemo(() => graph ? buildLayout(graph) : null, [graph]);
  const circle = useMemo(() => layout ? buildCircleLayout(layout) : null, [layout]);
  const activeLayout = view === "tree" ? layout : circle;

  function resetView(nextView: "tree" | "circle" = view) {
    setZoom(nextView === "circle" ? 0.7 : 1);
    setTooltip(null);
    if (canvasRef.current) {
      canvasRef.current.scrollLeft = 0;
      canvasRef.current.scrollTop = 0;
    }
  }

  function showTooltip(node: GraphPlugin & { requirementCount: number }, target: Element, pointer?: { clientX: number; clientY: number }) {
    const rect = target.getBoundingClientRect();
    const anchorX = pointer?.clientX ?? rect.right;
    const anchorY = pointer?.clientY ?? rect.top;
    const width = 236;
    const height = 118;
    const left = anchorX + 14 + width <= window.innerWidth ? anchorX + 14 : Math.max(8, anchorX - width - 14);
    const top = Math.max(8, Math.min(window.innerHeight - height - 8, anchorY + 14));
    setTooltip({ node, left, top });
  }

  function startPan(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.target instanceof Element && event.target.closest("a")) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    dragStart.current = { x: event.clientX, y: event.clientY, scrollLeft: canvas.scrollLeft, scrollTop: canvas.scrollTop };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function movePan(event: ReactPointerEvent<SVGSVGElement>) {
    if (!dragStart.current) return;
    const dx = event.clientX - dragStart.current.x;
    const dy = event.clientY - dragStart.current.y;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.scrollLeft = dragStart.current.scrollLeft - dx;
    canvas.scrollTop = dragStart.current.scrollTop - dy;
  }

  function stopPan(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    dragStart.current = null;
  }

  return (
    <div className="page dep-page">
      <div className="board-head">
        <div>
          <h1>Plugin dependency graph</h1>
          <p className="subtitle subtitle-sm">Follow the arrows to see which plugins rely on other plugins.</p>
        </div>
      </div>
      {error ? <div className="card dep-empty">Couldn’t load the dependency graph. Please try again in a moment.</div> : !graph || !layout ? <div className="card dep-empty">Loading plugin dependencies…</div> : (
        <>
          <div className="dep-summary">
            <div className="card dep-stat"><strong>{layout.nodes.length.toLocaleString()}</strong><span>plugins in the graph</span></div>
            <div className="card dep-stat"><strong>{layout.edges.length.toLocaleString()}</strong><span>dependency links</span></div>
            <div className="card dep-stat"><strong>{layout.baseCount.toLocaleString()}</strong><span>plugins with no dependencies</span></div>
          </div>
          {layout.nodes.length === 0 ? <div className="card dep-empty">No dependency links have been recorded yet.</div> : (
            <section className="card dep-map">
              <div className="dep-map__toolbar">
                <div className="dep-view-toggle" role="group" aria-label="Graph layout">
                  <button className={view === "tree" ? "active" : ""} aria-pressed={view === "tree"} onClick={() => { setView("tree"); resetView("tree"); }}>Tree</button>
                  <button className={view === "circle" ? "active" : ""} aria-pressed={view === "circle"} onClick={() => { setView("circle"); resetView("circle"); }}>Circle</button>
                </div>
                <div className="dep-map__zoom" role="group" aria-label="Graph zoom controls">
                  <button aria-label="Zoom out" title="Zoom out" onClick={() => setZoom((value) => Math.max(0.55, Math.round((value - 0.15) * 100) / 100))}>−</button>
                  <span aria-live="polite">{Math.round(zoom * 100)}%</span>
                  <button aria-label="Zoom in" title="Zoom in" onClick={() => setZoom((value) => Math.min(2.5, Math.round((value + 0.15) * 100) / 100))}>+</button>
                  <button className="dep-map__fit" aria-label="Reset zoom and position" title="Fit graph" onClick={() => resetView()}>Fit</button>
                </div>
              </div>
              <div className="dep-map__legend"><span className="dep-map__legend-line" aria-hidden="true" /> Arrow points to a required plugin <span className="dep-map__legend-note">Drag to pan · Scroll to zoom · Select a node to open it</span></div>
              <div ref={canvasRef} className={`dep-map__canvas dep-map__canvas--${view}`} role="region" aria-label={`${view === "tree" ? "Tree" : "Circle"} plugin dependency graph`} tabIndex={0} onWheel={(event) => { event.preventDefault(); setZoom((value) => Math.max(0.55, Math.min(2.5, Math.round((value + (event.deltaY < 0 ? 0.1 : -0.1)) * 100) / 100))); }}>
                {activeLayout && <svg className="dep-map__svg" width={Math.ceil(activeLayout.width * zoom)} height={Math.ceil(activeLayout.height * zoom)} viewBox={`0 0 ${activeLayout.width} ${activeLayout.height}`} role="img" aria-label={`${layout.nodes.length} plugins connected by ${layout.edges.length} dependency links`} onPointerDown={startPan} onPointerMove={movePan} onPointerUp={stopPan} onPointerCancel={stopPan}>
                  <defs>
                    <marker id="dep-arrow" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto" markerUnits="strokeWidth">
                      <path d="M0,0 L8,4 L0,8 z" className="dep-edge__arrow" />
                    </marker>
                    {circle?.nodes.map((node) => <clipPath key={node.id} id={`dep-circle-clip-${node.id}`} clipPathUnits="userSpaceOnUse"><circle cx={node.x} cy={node.y} r={node.radius * 0.62} /></clipPath>)}
                  </defs>
                  <g>
                    {view === "tree" && layout.columns.map((column) => <g key={`column-${column.rank}`}>
                      <text className="dep-map__column-title" x={column.x + NODE_WIDTH / 2} y={30} textAnchor="middle">{column.title}</text>
                      <line className="dep-map__column-rule" x1={column.x - 16} y1={43} x2={column.x + NODE_WIDTH + 16} y2={43} />
                    </g>)}
                    <g aria-hidden="true">
                    {activeLayout.edges.map((edge) => {
                      const startX = edge.from.x;
                      const startY = edge.from.y;
                      const endX = edge.to.x + (view === "tree" ? NODE_WIDTH : 0);
                      const endY = edge.to.y;
                      if (view === "circle") {
                        const dx = endX - startX;
                        const dy = endY - startY;
                        const distance = Math.max(1, Math.hypot(dx, dy));
                        const fromRadius = "radius" in edge.from ? edge.from.radius : 0;
                        const toRadius = "radius" in edge.to ? edge.to.radius : 0;
                        const pathStartX = startX + dx / distance * fromRadius;
                        const pathStartY = startY + dy / distance * fromRadius;
                        const pathEndX = endX - dx / distance * (toRadius + 3);
                        const pathEndY = endY - dy / distance * (toRadius + 3);
                        return <path key={`${edge.from.id}-${edge.to.id}`} className="dep-edge dep-edge--circle" d={`M ${pathStartX} ${pathStartY} L ${pathEndX} ${pathEndY}`} markerEnd="url(#dep-arrow)" />;
                      }
                      const startTreeX = startX;
                      const startTreeY = startY + NODE_HEIGHT / 2;
                      const endTreeY = endY + NODE_HEIGHT / 2;
                      const bend = (startTreeX + endX) / 2;
                      return <path key={`${edge.from.id}-${edge.to.id}`} className="dep-edge" d={`M ${startTreeX} ${startTreeY} C ${bend} ${startTreeY}, ${bend} ${endTreeY}, ${endX} ${endTreeY}`} markerEnd="url(#dep-arrow)" />;
                    })}
                    </g>
                    {view === "tree" && layout.nodes.map((node) => (
                    <a key={node.id} href={pluginHref(node.nameId, "runescape")} className="dep-node" aria-label={`${node.name} by ${node.authorName}; ${node.requirementCount} dependencies`} onPointerEnter={(event) => showTooltip(node, event.currentTarget, event)} onPointerMove={(event) => showTooltip(node, event.currentTarget, event)} onPointerLeave={() => setTooltip(null)} onFocus={(event) => showTooltip(node, event.currentTarget)} onBlur={() => setTooltip(null)}>
                      <rect x={node.x} y={node.y} width={NODE_WIDTH} height={NODE_HEIGHT} rx={9} className="dep-node__box" />
                      <rect x={node.x} y={node.y} width={4} height={NODE_HEIGHT} rx={2} className="dep-node__accent" />
                      {node.logoUrl ? <image href={node.logoUrl} x={node.x + 13} y={node.y + 17} width={38} height={38} preserveAspectRatio="xMidYMid slice" className="dep-node__logo" /> : <g className="dep-node__placeholder"><rect x={node.x + 13} y={node.y + 17} width={38} height={38} rx={7} /><text x={node.x + 32} y={node.y + 42} textAnchor="middle">◇</text></g>}
                      <text className="dep-node__name" x={node.x + 61} y={node.y + 29}>{truncate(node.name, 22)}</text>
                      <text className="dep-node__author" x={node.x + 61} y={node.y + 48}>{truncate(node.authorName, 25)}</text>
                      <text className="dep-node__count" x={node.x + NODE_WIDTH - 14} y={node.y + 22} textAnchor="end">{node.requirementCount}</text>
                    </a>
                    ))}
                    {view === "circle" && circle?.nodes.map((node) => <a key={node.id} href={pluginHref(node.nameId, "runescape")} className="dep-circle-node" aria-label={`${node.name} by ${node.authorName}; ${node.requirementCount} dependencies`} onPointerEnter={(event) => showTooltip(node, event.currentTarget, event)} onPointerMove={(event) => showTooltip(node, event.currentTarget, event)} onPointerLeave={() => setTooltip(null)} onFocus={(event) => showTooltip(node, event.currentTarget)} onBlur={() => setTooltip(null)}>
                      <circle cx={node.x} cy={node.y} r={node.radius} className="dep-circle-node__circle" />
                      {node.logoUrl ? <image href={node.logoUrl} x={node.x - node.radius * 0.62} y={node.y - node.radius * 0.62} width={node.radius * 1.24} height={node.radius * 1.24} preserveAspectRatio="xMidYMid slice" clipPath={`url(#dep-circle-clip-${node.id})`} className="dep-circle-node__logo" /> : <text className="dep-circle-node__icon" x={node.x} y={node.y + 8} textAnchor="middle">{node.name.replace(/^DEMO · /, "").slice(0, 1).toUpperCase()}</text>}
                    </a>)}
                  </g>
                </svg>}
              </div>
              <p className="dep-map__footnote">Dependency declarations are from mod.io. They may not include optional or undocumented requirements.</p>
            </section>
          )}
        </>
      )}
      {tooltip && createPortal(<GraphTooltip tooltip={tooltip} />, document.body)}
    </div>
  );
}

function buildLayout(graph: PluginDependencyGraph) {
  const byId = new Map(graph.plugins.map((plugin) => [plugin.id, plugin]));
  const edges = graph.dependencies.filter((edge) => byId.has(edge.pluginId) && byId.has(edge.dependencyId));
  const connected = new Set(edges.flatMap((edge) => [edge.pluginId, edge.dependencyId]));
  const requirements = new Map<number, number[]>();
  for (const edge of edges) requirements.set(edge.pluginId, [...(requirements.get(edge.pluginId) ?? []), edge.dependencyId]);

  const ranks = new Map<number, number>();
  function getRank(id: number, path: Set<number>): number {
    const known = ranks.get(id);
    if (known !== undefined) return known;
    if (path.has(id)) return 0;
    const nextPath = new Set(path).add(id);
    const deps = requirements.get(id) ?? [];
    const rank = deps.length ? 1 + Math.max(...deps.map((depId) => getRank(depId, nextPath))) : 0;
    ranks.set(id, rank);
    return rank;
  }
  for (const id of connected) getRank(id, new Set());

  const groups = new Map<number, GraphPlugin[]>();
  for (const id of connected) {
    const plugin = byId.get(id)!;
    const rank = ranks.get(id) ?? 0;
    groups.set(rank, [...(groups.get(rank) ?? []), plugin]);
  }
  for (const group of groups.values()) group.sort((a, b) => a.name.localeCompare(b.name));
  const sortedRanks = [...groups.keys()].sort((a, b) => a - b);
  const columnX = new Map(sortedRanks.map((rank, index) => [rank, 34 + index * (NODE_WIDTH + COLUMN_GAP)]));
  const positioned = new Map<number, PositionedPlugin>();
  const nodes: PositionedPlugin[] = [];
  for (const rank of sortedRanks) {
    (groups.get(rank) ?? []).forEach((plugin, index) => {
      const node = { ...plugin, rank, x: columnX.get(rank)!, y: 62 + index * ROW_GAP, requirementCount: requirements.get(plugin.id)?.length ?? 0 };
      positioned.set(plugin.id, node);
      nodes.push(node);
    });
  }
  const positionedEdges = edges.flatMap((edge) => {
    const from = positioned.get(edge.pluginId);
    const to = positioned.get(edge.dependencyId);
    return from && to ? [{ from, to }] : [];
  });
  const maxRows = Math.max(1, ...[...groups.values()].map((group) => group.length));
  const width = Math.max(2 * 34 + NODE_WIDTH, 34 * 2 + sortedRanks.length * NODE_WIDTH + Math.max(0, sortedRanks.length - 1) * COLUMN_GAP);
  const height = 62 + maxRows * ROW_GAP + 28;
  return {
    nodes,
    edges: positionedEdges,
    width,
    height,
    baseCount: nodes.filter((node) => node.requirementCount === 0).length,
    columns: sortedRanks.map((rank, index) => ({ rank, x: columnX.get(rank)!, title: index === 0 ? "BASE PLUGINS" : `LEVEL ${index + 1}` })),
  };
}

function buildCircleLayout(layout: ReturnType<typeof buildLayout>) {
  const dependentCount = new Map<number, number>();
  for (const edge of layout.edges) dependentCount.set(edge.to.id, (dependentCount.get(edge.to.id) ?? 0) + 1);
  const center = [...layout.nodes].sort((a, b) =>
    (dependentCount.get(b.id) ?? 0) - (dependentCount.get(a.id) ?? 0) || a.name.localeCompare(b.name),
  )[0];
  if (!center) return { nodes: [] as CirclePlugin[], edges: [] as { from: CirclePlugin; to: CirclePlugin }[], width: 0, height: 0 };

  const outerRingCount = Math.max(0, layout.nodes.length - 1);
  const ringRadius = 190;
  const padding = 116;
  const radius = ringRadius + padding;
  const positioned = new Map<number, CirclePlugin>();
  const centerNode: CirclePlugin = {
    ...center,
    x: radius,
    y: radius,
    radius: 38 + Math.min(10, (dependentCount.get(center.id) ?? 0) * 3),
  };
  positioned.set(center.id, centerNode);

  const rest = layout.nodes.filter((node) => node.id !== center.id).sort((a, b) =>
    (dependentCount.get(b.id) ?? 0) - (dependentCount.get(a.id) ?? 0) || a.name.localeCompare(b.name),
  );
  const perRing = 12;
  rest.forEach((node, index) => {
    const ring = Math.floor(index / perRing) + 1;
    const countThisRing = Math.min(perRing, outerRingCount - (ring - 1) * perRing);
    const ringIndex = index % perRing;
    const angle = -Math.PI / 2 + (2 * Math.PI * ringIndex) / countThisRing;
    const distance = ringRadius * ring;
    positioned.set(node.id, {
      ...node,
      x: radius + Math.cos(angle) * distance,
      y: radius + Math.sin(angle) * distance,
      radius: 27 + Math.min(13, (dependentCount.get(node.id) ?? 0) * 4),
    });
  });

  const nodes = [...positioned.values()];
  const edges = layout.edges.flatMap((edge) => {
    const from = positioned.get(edge.from.id);
    const to = positioned.get(edge.to.id);
    return from && to ? [{ from, to }] : [];
  });
  const outermostRing = Math.max(1, Math.ceil(outerRingCount / perRing));
  const extent = ringRadius * outermostRing + padding;
  const size = extent * 2;
  return { nodes, edges, width: size, height: size };
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function GraphTooltip({ tooltip }: { tooltip: ActiveTooltip }) {
  const { node, left, top } = tooltip;
  return (
      <div className="ppc-tip dep-graph-tip" role="tooltip" style={{ left, top, width: 236 }}>
        <div className="ppc-tip-main">
          <div className="ppc-tip-date">PLUGIN</div>
          <div className="ppc-tip-title">{node.name}</div>
          <div className="ppc-tip-meta">by {node.authorName}</div>
          <div className="ppc-tip-link">{node.requirementCount === 0 ? "No listed dependencies" : `Requires ${node.requirementCount} ${node.requirementCount === 1 ? "plugin" : "plugins"}`}</div>
        </div>
      </div>
  );
}
