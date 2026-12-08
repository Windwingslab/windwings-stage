import { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Plus,
  Power,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { GraphNode, NodeCategory, NodeType, StageGraph } from '../graph/types';
import { ADDABLE_NODE_TYPES, CATEGORY_META, NODE_REGISTRY } from '../graph/registry';

interface NodeGraphDrawerProps {
  graph: StageGraph;
  selectedNodeId: string;
  collapsed: boolean;
  height: number;
  onSelectNode: (id: string) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onToggleNodeEnabled: (id: string) => void;
  onAddNode: (type: NodeType) => void;
  onDeleteNode: (id: string) => void;
  onConnectNodes: (fromId: string, toId: string) => void;
  onToggleCollapsed: () => void;
  onResizeHeight: (height: number) => void;
  onClose?: () => void;
}

const NODE_WIDTH = 160;
const NODE_HEIGHT = 56;

/**
 * Ultra-Transparent, Freely Movable Architectural Node Patchbay.
 * Uses 1px precision lines, 2px left category accent bar, and rgba(11, 12, 14, 0.20) glass
 * so the 3D stage and performer blend seamlessly behind the node graph.
 */
export function NodeGraphDrawer(props: NodeGraphDrawerProps) {
  const [pan, setPan] = useState({ x: 14, y: 12 });
  const [zoom, setZoom] = useState(0.86);
  const [showAddMenu, setShowAddMenu] = useState(false);

  const [winRect, setWinRect] = useState(() => ({
    x: Math.max(12, Math.floor((window.innerWidth - 320 - 680) * 0.5)),
    y: Math.max(60, window.innerHeight - 252),
    w: Math.min(720, Math.max(380, window.innerWidth - 356)),
    h: 236,
  }));

  const dragRef = useRef<{
    type: 'node' | 'pan' | 'win-move' | 'win-resize' | 'wire';
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    originW?: number;
    originH?: number;
  } | null>(null);

  const [wirePreview, setWirePreview] = useState<{
    fromId: string;
    x: number;
    y: number;
  } | null>(null);

  const canvasRef = useRef<HTMLDivElement | null>(null);

  const nodeMap = useMemo(() => {
    const m = new Map<string, GraphNode>();
    for (const n of props.graph.nodes) m.set(n.id, n);
    return m;
  }, [props.graph.nodes]);

  const renderedEdges = useMemo(() => {
    const list: Array<{
      id: string;
      from: GraphNode;
      to: GraphNode;
      kind: 'render' | 'modulation';
    }> = [];
    const seen = new Set<string>();

    for (const e of props.graph.edges) {
      const from = nodeMap.get(e.fromNodeId);
      const to = nodeMap.get(e.toNodeId);
      if (from && to) {
        const key = `${from.id}->${to.id}:${e.kind}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push({ id: e.id, from, to, kind: e.kind });
        }
      }
    }

    const audioNode = props.graph.nodes.find((n) => n.type === 'audio-analyzer');
    const visionNode = props.graph.nodes.find((n) => n.type === 'vision-tracker');
    const lfoNode = props.graph.nodes.find((n) => n.type === 'lfo-clock');

    for (const node of props.graph.nodes) {
      for (const binding of Object.values(node.bindings)) {
        if (!binding) continue;
        let src: GraphNode | undefined;
        if (binding.source === 'lfo') src = lfoNode;
        else if (
          binding.source === 'pointerX' ||
          binding.source === 'pointerY' ||
          binding.source === 'pinch'
        ) {
          src = visionNode;
        } else {
          src = audioNode;
        }

        if (src && src.id !== node.id) {
          const key = `${src.id}->${node.id}:modulation`;
          if (!seen.has(key)) {
            seen.add(key);
            list.push({
              id: `bind-${src.id}-${node.id}`,
              from: src,
              to: node,
              kind: 'modulation',
            });
          }
        }
      }
    }

    return list;
  }, [props.graph.edges, props.graph.nodes, nodeMap]);

  const existingTypes = useMemo(
    () => new Set(props.graph.nodes.map((n) => n.type)),
    [props.graph.nodes]
  );

  const handleWindowMoveStart = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    dragRef.current = {
      type: 'win-move',
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: winRect.x,
      originY: winRect.y,
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const nx = Math.max(8, Math.min(window.innerWidth - 220, dragRef.current.originX + (ev.clientX - dragRef.current.startClientX)));
      const ny = Math.max(60, Math.min(window.innerHeight - 36, dragRef.current.originY + (ev.clientY - dragRef.current.startClientY)));
      setWinRect((prev) => ({ ...prev, x: nx, y: ny }));
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleWindowResizeStart = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = {
      type: 'win-resize',
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: winRect.x,
      originY: winRect.y,
      originW: winRect.w,
      originH: winRect.h,
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      const nw = Math.max(360, Math.min(window.innerWidth - 40, (dragRef.current.originW ?? 600) + (ev.clientX - dragRef.current.startClientX)));
      const nh = Math.max(140, Math.min(window.innerHeight - 100, (dragRef.current.originH ?? 212) + (ev.clientY - dragRef.current.startClientY)));
      setWinRect((prev) => ({ ...prev, w: nw, h: nh }));
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (e.target !== canvasRef.current) return;
    setShowAddMenu(false);
    dragRef.current = {
      type: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: pan.x,
      originY: pan.y,
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      setPan({
        x: dragRef.current.originX + (ev.clientX - dragRef.current.startClientX),
        y: dragRef.current.originY + (ev.clientY - dragRef.current.startClientY),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleNodePointerDown = (e: React.PointerEvent, node: GraphNode) => {
    e.stopPropagation();
    props.onSelectNode(node.id);

    dragRef.current = {
      type: 'node',
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: node.x,
      originY: node.y,
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current || !dragRef.current.nodeId) return;
      const dx = (ev.clientX - dragRef.current.startClientX) / zoom;
      const dy = (ev.clientY - dragRef.current.startClientY) / zoom;
      props.onMoveNode(
        dragRef.current.nodeId,
        Math.round(dragRef.current.originX + dx),
        Math.round(dragRef.current.originY + dy)
      );
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleStartWire = (e: React.PointerEvent, fromNode: GraphNode) => {
    e.stopPropagation();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    const toCanvasCoord = (clientX: number, clientY: number) => ({
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    });

    setWirePreview({
      fromId: fromNode.id,
      ...toCanvasCoord(e.clientX, e.clientY),
    });

    const onMove = (ev: PointerEvent) => {
      setWirePreview({
        fromId: fromNode.id,
        ...toCanvasCoord(ev.clientX, ev.clientY),
      });
    };
    const onUp = (ev: PointerEvent) => {
      const target = document.elementFromPoint(ev.clientX, ev.clientY);
      const nodeEl = target?.closest('[data-node-id]') as HTMLElement | null;
      const toId = nodeEl?.dataset.nodeId;
      if (toId && toId !== fromNode.id) {
        props.onConnectNodes(fromNode.id, toId);
      }
      setWirePreview(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const buildBezier = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = Math.max(40, Math.abs(x2 - x1) * 0.44);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  };

  const groupedAddable = useMemo(() => {
    const groups: Record<NodeCategory, NodeType[]> = {
      deformer: [],
      generator: [],
      postfx: [],
      input: [],
      output: [],
    };
    for (const t of ADDABLE_NODE_TYPES) {
      groups[NODE_REGISTRY[t].category].push(t);
    }
    return groups;
  }, []);

  return (
    <section
      style={{
        left: winRect.x,
        top: winRect.y,
        width: props.collapsed ? 248 : winRect.w,
        height: props.collapsed ? 30 : winRect.h,
        background: 'rgba(15, 16, 17, 0.72)',
      }}
      className="fixed z-20 flex flex-col rounded-[8px] border border-[#23252a] select-none"
    >
      {/* Technical Floating Window Header */}
      <div
        onPointerDown={handleWindowMoveStart}
        title="按住拖动可将节点图窗口移动到屏幕任意位置"
        className="h-[30px] px-2.5 flex items-center justify-between border-b border-[#23252a] shrink-0 cursor-move bg-[#0f1011]/92 rounded-t-[8px]"
      >
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="w-[2px] h-2.5 bg-[#FF5900]" />
            <span className="font-mono text-[10px] tracking-[0.1em] text-[#f7f8f8] uppercase">
              PATCHBAY
            </span>
            <span className="text-[10px] text-[#8a8f98]">// 节点图</span>
          </div>

          {!props.collapsed && (
            <div className="relative ml-1">
              <button
                onClick={() => setShowAddMenu((v) => !v)}
                className="h-[20px] flex items-center gap-1 px-2 rounded-[4px] bg-[#18191a] border border-[#FF5900]/55 hover:bg-[#FF5900] text-[10px] font-medium text-[#f7f8f8] hover:text-[#0f1011] transition cursor-pointer"
              >
                <Plus className="w-2.5 h-2.5" />
                <span>添加节点</span>
              </button>

              {showAddMenu && (
                <div className="absolute bottom-7 left-0 z-50 w-72 p-2 rounded-[8px] bg-[#0f1011] border border-[#23252a] space-y-2 max-h-72 overflow-y-auto vj-scroll">
                  {(['deformer', 'postfx', 'generator', 'input'] as NodeCategory[])
                    .filter((cat) => groupedAddable[cat].length > 0)
                    .map((cat) => (
                      <div key={cat} className="space-y-1">
                        <div
                          className="text-[9px] font-mono tracking-wider uppercase px-1 flex items-center justify-between"
                          style={{ color: CATEGORY_META[cat].color }}
                        >
                          <span>{CATEGORY_META[cat].label}</span>
                          {cat === 'deformer' && (
                            <span className="text-[8px] text-[#8a8f98]">NOTCH 0.9.23</span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {groupedAddable[cat].map((type) => {
                            const def = NODE_REGISTRY[type];
                            const already = !def.allowMultiple && existingTypes.has(type);
                            return (
                              <button
                                key={type}
                                disabled={already}
                                onClick={() => {
                                  props.onAddNode(type);
                                  setShowAddMenu(false);
                                }}
                                className="text-left px-2 py-1 rounded-[4px] bg-[#141516] hover:bg-[#18191a] disabled:opacity-30 disabled:cursor-not-allowed border border-[#23252a] hover:border-[#34343a] text-[10px] text-[#f7f8f8] transition cursor-pointer"
                              >
                                <div className="font-medium truncate">{def.name}</div>
                                <div className="text-[8px] font-mono text-[#8a8f98] truncate">
                                  {def.shortName}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          {!props.collapsed && (
            <>
              <button
                onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))}
                title="缩小视图"
                className="p-0.5 rounded-[4px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
              >
                <ZoomOut className="w-3 h-3" />
              </button>
              <span className="text-[9px] font-mono text-[#8a8f98] w-8 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                onClick={() => setZoom((z) => Math.min(1.3, +(z + 0.1).toFixed(2)))}
                title="放大视图"
                className="p-0.5 rounded-[4px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
              >
                <ZoomIn className="w-3 h-3" />
              </button>
              <button
                onClick={() => {
                  setPan({ x: 14, y: 12 });
                  setZoom(0.86);
                }}
                title="复位画布"
                className="p-0.5 rounded-[4px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
              >
                <Maximize2 className="w-2.5 h-2.5" />
              </button>
            </>
          )}
          <button
            onClick={props.onToggleCollapsed}
            title={props.collapsed ? '展开节点工作区' : '最小化为标题条'}
            className="p-0.5 rounded-[4px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
          >
            {props.collapsed ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
          </button>
          {props.onClose && (
            <button
              onClick={props.onClose}
              title="隐藏悬浮节点图"
              className="p-0.5 rounded-[4px] text-[#8a8f98] hover:text-[#f7f8f8] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Ultra-Translucent Patchbay Canvas */}
      {!props.collapsed && (
        <div
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          className="relative flex-1 overflow-hidden cursor-grab active:cursor-grabbing rounded-b-[8px]"
          style={{
            backgroundImage:
              'radial-gradient(rgba(247,248,248,0.07) 1px, transparent 1px)',
            backgroundSize: `${20 * zoom}px ${20 * zoom}px`,
            backgroundPosition: `${pan.x}px ${pan.y}px`,
          }}
        >
          <div
            className="absolute inset-0 origin-top-left pointer-events-none"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            <svg className="overflow-visible absolute inset-0 w-1 h-1 pointer-events-none">
              {renderedEdges.map((edge) => {
                const x1 = edge.from.x + NODE_WIDTH;
                const y1 = edge.from.y + NODE_HEIGHT / 2;
                const x2 = edge.to.x;
                const y2 = edge.to.y + NODE_HEIGHT / 2;
                const active = edge.from.enabled && edge.to.enabled;
                const isMod = edge.kind === 'modulation';
                const stroke = !active
                  ? 'rgba(138,140,142,0.24)'
                  : isMod
                    ? '#8FA7C7'
                    : '#FF5900';

                return (
                  <g key={edge.id}>
                    <path
                      d={buildBezier(x1, y1, x2, y2)}
                      fill="none"
                      stroke={stroke}
                      strokeOpacity={active ? (isMod ? 0.55 : 0.72) : 0.22}
                      strokeWidth={isMod ? 1.2 : 1.6}
                      strokeDasharray={isMod ? '4 4' : undefined}
                    />
                  </g>
                );
              })}

              {wirePreview &&
                (() => {
                  const from = nodeMap.get(wirePreview.fromId);
                  if (!from) return null;
                  return (
                    <path
                      d={buildBezier(
                        from.x + NODE_WIDTH,
                        from.y + NODE_HEIGHT / 2,
                        wirePreview.x,
                        wirePreview.y
                      )}
                      fill="none"
                      stroke="#FF5900"
                      strokeWidth={1.6}
                      strokeDasharray="4 3"
                    />
                  );
                })()}
            </svg>

            {/* Architectural Modular Patch Nodes */}
            {props.graph.nodes.map((node) => {
              const def = NODE_REGISTRY[node.type];
              const cat = CATEGORY_META[def.category];
              const selected = props.selectedNodeId === node.id;
              const bindingCount = Object.keys(node.bindings).length;

              return (
                <div
                  key={node.id}
                  data-node-id={node.id}
                  onPointerDown={(e) => handleNodePointerDown(e, node)}
                  style={{
                    left: node.x,
                    top: node.y,
                    width: NODE_WIDTH,
                    height: NODE_HEIGHT,
                    background: selected
                      ? 'rgba(24, 25, 26, 0.86)'
                      : 'rgba(15, 16, 17, 0.56)',
                    borderColor: selected ? '#FF5900' : '#23252a',
                  }}
                  className={`absolute pointer-events-auto rounded-[6px] border transition-opacity select-none cursor-pointer overflow-visible ${
                    node.enabled ? 'opacity-100' : 'opacity-38'
                  }`}
                >
                  {/* 2px Left Category Accent Bar */}
                  <div
                    className="absolute left-0 top-0 bottom-0 w-[2px] rounded-l-[5px]"
                    style={{ backgroundColor: cat.color }}
                  />

                  <div className="pl-2.5 pr-2 py-1.5 flex flex-col justify-between h-full">
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1 min-w-0">
                        {def.category === 'deformer' ? (
                          <span className="px-1 py-[1px] rounded-[2px] bg-[#FF5900]/18 text-[#FF5900] text-[7px] font-mono uppercase tracking-[0.08em] shrink-0">
                            DEFORMER
                          </span>
                        ) : null}
                        <span
                          className="text-[8px] font-mono uppercase tracking-[0.1em] truncate"
                          style={{ color: cat.color }}
                        >
                          {def.shortName}
                        </span>
                      </div>

                      <div className="flex items-center gap-0.5">
                        {bindingCount > 0 && (
                          <span
                            title={`${bindingCount} 个参数已绑定调制信号`}
                            className="px-1 rounded-[2px] bg-[#FF5900]/20 text-[#FF5900] text-[8px] font-mono"
                          >
                            M:{bindingCount}
                          </span>
                        )}
                        <button
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onToggleNodeEnabled(node.id);
                          }}
                          title={node.enabled ? '旁路 (Bypass)' : '启用'}
                          className={`p-0.5 rounded transition cursor-pointer ${
                            node.enabled
                              ? 'text-[#f7f8f8]/80 hover:text-[#FF5900]'
                              : 'text-[#8a8f98]/50 hover:text-[#f7f8f8]'
                          }`}
                        >
                          <Power className="w-2.5 h-2.5" />
                        </button>
                        {def.removable && (
                          <button
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              props.onDeleteNode(node.id);
                            }}
                            title="移除节点"
                            className="p-0.5 rounded text-[#8a8f98]/60 hover:text-[#FF5900] transition cursor-pointer"
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-[11px] font-medium text-[#f7f8f8] truncate leading-tight">
                      {node.label}
                    </div>
                  </div>

                  {/* Input & Output Precision Terminals */}
                  {def.category !== 'input' && (
                    <div
                      className="absolute -left-[4px] top-1/2 -translate-y-1/2 w-[7px] h-[7px] rounded-[2px] bg-[#0f1011] border"
                      style={{ borderColor: cat.color }}
                    />
                  )}

                  {def.category !== 'output' && (
                    <div
                      onPointerDown={(e) => handleStartWire(e, node)}
                      title="拖拽连线"
                      className="absolute -right-[4px] top-1/2 -translate-y-1/2 w-[7px] h-[7px] rounded-[2px] bg-[#0f1011] border hover:scale-125 transition cursor-crosshair"
                      style={{ borderColor: cat.color }}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Precision Corner Resize Grip */}
          <div
            onPointerDown={handleWindowResizeStart}
            title="拖拽调整节点窗口尺寸"
            className="absolute bottom-1 right-1 w-3.5 h-3.5 cursor-nwse-resize flex items-end justify-end p-0.5 opacity-50 hover:opacity-100"
          >
            <div className="w-2 h-2 border-r border-b border-[#A8BBD6]" />
          </div>
        </div>
      )}
    </section>
  );
}
