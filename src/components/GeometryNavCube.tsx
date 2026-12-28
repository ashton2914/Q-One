import { useEffect, useRef, useState } from "react";
import { RotateCcw, RotateCw } from "lucide-react";
import * as THREE from "three";
import type { StandardViewPreset } from "../lib/geometryState";
import { useI18n } from "../contexts/I18nContext";
import { Button, Input } from "./ui";

export interface GeometryNavCubeProps {
  subscribeOrientation: (
    listener: (quat: [number, number, number, number]) => void,
  ) => () => void;
  onSelectStandardView: (preset: StandardViewPreset) => void;
  onRollAngle: (angleDeg: number) => void;
  onRotateAxisAngle: (axis: "x" | "y" | "z", angleDeg: number) => void;
}

const CUBE_HALF = 26;

const CUBE_FACES: Array<{
  preset: Exclude<StandardViewPreset, "iso">;
  label: string;
  transform: string;
}> = [
  {
    preset: "front",
    label: "FRONT",
    transform: `translateZ(${CUBE_HALF}px)`,
  },
  {
    preset: "back",
    label: "BACK",
    transform: `rotateY(180deg) translateZ(${CUBE_HALF}px)`,
  },
  {
    preset: "right",
    label: "RIGHT",
    transform: `rotateY(90deg) translateZ(${CUBE_HALF}px)`,
  },
  {
    preset: "left",
    label: "LEFT",
    transform: `rotateY(-90deg) translateZ(${CUBE_HALF}px)`,
  },
  {
    preset: "top",
    label: "TOP",
    transform: `rotateX(90deg) translateZ(${CUBE_HALF}px)`,
  },
  {
    preset: "bottom",
    label: "BOT",
    transform: `rotateX(-90deg) translateZ(${CUBE_HALF}px)`,
  },
];

const AXIS_META: Record<
  "x" | "y" | "z",
  {
    label: string;
    color: string;
    vec: THREE.Vector3;
    u: THREE.Vector3;
    v: THREE.Vector3;
  }
> = {
  x: {
    label: "X",
    color: "#fb7185",
    vec: new THREE.Vector3(1, 0, 0),
    u: new THREE.Vector3(0, 1, 0),
    v: new THREE.Vector3(0, 0, 1),
  },
  y: {
    label: "Y",
    color: "#34d399",
    vec: new THREE.Vector3(0, 1, 0),
    u: new THREE.Vector3(1, 0, 0),
    v: new THREE.Vector3(0, 0, 1),
  },
  z: {
    label: "Z",
    color: "#60a5fa",
    vec: new THREE.Vector3(0, 0, 1),
    u: new THREE.Vector3(1, 0, 0),
    v: new THREE.Vector3(0, 1, 0),
  },
};

export function GeometryNavCube({
  subscribeOrientation,
  onSelectStandardView,
  onRollAngle,
  onRotateAxisAngle,
}: GeometryNavCubeProps) {
  const { t } = useI18n();
  const cubeRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Record<"x" | "y" | "z", SVGLineElement | null>>({
    x: null,
    y: null,
    z: null,
  });
  const textRefs = useRef<Record<"x" | "y" | "z", SVGTextElement | null>>({
    x: null,
    y: null,
    z: null,
  });
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const [editingAxis, setEditingAxis] = useState<"x" | "y" | "z" | null>(null);
  const [angleDraft, setAngleDraft] = useState("45");

  // 60 FPS direct DOM sync without React re-renders
  useEffect(() => {
    const camQuat = new THREE.Quaternion();
    const invQuat = new THREE.Quaternion();
    const mat = new THREE.Matrix4();
    const v = new THREE.Vector3();

    return subscribeOrientation(([qx, qy, qz, qw]) => {
      camQuat.set(qx, qy, qz, qw);
      invQuat.copy(camQuat).invert();

      // CSS 3D uses Y-down, Three.js uses Y-up -> flip Y in CSS matrix3d
      if (cubeRef.current) {
        mat.makeRotationFromQuaternion(invQuat);
        const e = mat.elements;
        const cssMat = [
          e[0], -e[1], e[2], 0,
          -e[4], e[5], -e[6], 0,
          e[8], -e[9], e[10], 0,
          0, 0, 0, 1,
        ];
        cubeRef.current.style.transform = `matrix3d(${cssMat.join(",")})`;
      }

      // Project world X/Y/Z axes onto 2D triad (center 34, 34; radius 21)
      const cx = 34;
      const cy = 34;
      const axisR = 21;

      (["x", "y", "z"] as const).forEach((axis) => {
        const meta = AXIS_META[axis];
        v.copy(meta.vec).applyQuaternion(invQuat);
        const ex = cx + v.x * axisR;
        const ey = cy - v.y * axisR;
        const lx = cx + v.x * (axisR + 7);
        const ly = cy - v.y * (axisR + 7);

        const lineEl = lineRefs.current[axis];
        if (lineEl) {
          lineEl.setAttribute("x2", ex.toFixed(1));
          lineEl.setAttribute("y2", ey.toFixed(1));
        }
        const textEl = textRefs.current[axis];
        if (textEl) {
          textEl.setAttribute("x", lx.toFixed(1));
          textEl.setAttribute("y", ly.toFixed(1));
        }
      });
    });
  }, [subscribeOrientation]);

  useEffect(() => {
    if (!editingAxis) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setEditingAxis(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") setEditingAxis(null);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [editingAxis]);

  const handleSubmitAngle = () => {
    if (!editingAxis) return;
    const parsed = Number(angleDraft.trim());
    if (Number.isFinite(parsed) && parsed !== 0) {
      onRotateAxisAngle(editingAxis, parsed);
    }
    setEditingAxis(null);
  };

  return (
    <div className="pointer-events-none absolute top-3 right-3 z-10 flex flex-col items-end gap-1.5 select-none">
      {/* FreeCAD-style NavCube + 3-Axis Rotation Rings */}
      <div className="pointer-events-auto flex flex-col items-center gap-1 rounded-lg border border-border-subtle/80 bg-surface-chrome/80 p-2 shadow-xl backdrop-blur-xs">
        <div className="flex w-full items-center justify-between gap-1">
          <button
            type="button"
            title="-90°"
            onClick={() => onRollAngle(-90)}
            className="flex h-5 w-5 items-center justify-center rounded text-ink-muted hover:bg-surface-raised hover:text-ink-primary"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
          <button
            type="button"
            title={t("geometry.view_iso")}
            onClick={() => onSelectStandardView("iso")}
            className="rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold text-ink-muted hover:bg-surface-raised hover:text-ink-primary"
          >
            ISO
          </button>
          <button
            type="button"
            title="+90°"
            onClick={() => onRollAngle(90)}
            className="flex h-5 w-5 items-center justify-center rounded text-ink-muted hover:bg-surface-raised hover:text-ink-primary"
          >
            <RotateCw className="h-3 w-3" />
          </button>
        </div>

        <div
          className="relative flex h-[68px] w-[68px] items-center justify-center"
          style={{ perspective: "260px" }}
        >
          <div
            ref={cubeRef}
            className="relative h-[52px] w-[52px]"
            style={{ transformStyle: "preserve-3d" }}
          >
            {CUBE_FACES.map((face) => (
              <button
                key={face.preset}
                type="button"
                title={t(`geometry.view_${face.preset}`)}
                onClick={() => onSelectStandardView(face.preset)}
                style={{
                  transform: face.transform,
                  backfaceVisibility: "hidden",
                }}
                className="absolute inset-0 flex items-center justify-center border border-border-control bg-surface-raised font-mono text-[9px] font-semibold tracking-tight text-ink-secondary transition-colors hover:border-blue-400/80 hover:bg-blue-500/25 hover:text-white"
              >
                {face.label}
              </button>
            ))}
          </div>
        </div>

        {/* Live 3D Rotation Rings + Axis Triad: double-click ring, axis, or ↻X/↻Y/↻Z */}
        <div
          title={t("geometry.navCubeAxisHint")}
          className="flex flex-col items-center gap-1 border-t border-border-subtle/70 pt-1"
        >
          <svg
            width={68}
            height={68}
            viewBox="0 0 68 68"
            className="overflow-visible"
          >
            <circle cx={34} cy={34} r={2.2} fill="#9ca3af" />
            {(["x", "y", "z"] as const).map((axis) => (
              <g
                key={axis}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setEditingAxis(axis);
                  setAngleDraft("45");
                }}
                className="cursor-pointer"
              >
                <line
                  ref={(el) => {
                    lineRefs.current[axis] = el;
                  }}
                  x1={34}
                  y1={34}
                  x2={34}
                  y2={34}
                  stroke={AXIS_META[axis].color}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
                <text
                  ref={(el) => {
                    textRefs.current[axis] = el;
                  }}
                  x={34}
                  y={34}
                  fill={AXIS_META[axis].color}
                  fontSize="10"
                  fontWeight="700"
                  fontFamily="ui-monospace, monospace"
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {AXIS_META[axis].label}
                </text>
              </g>
            ))}
          </svg>
          <div className="flex items-center gap-1">
            {(["x", "y", "z"] as const).map((axis) => (
              <button
                key={axis}
                type="button"
                title={t("geometry.navCubeAxisHint")}
                onDoubleClick={() => {
                  setEditingAxis(axis);
                  setAngleDraft("45");
                }}
                style={{ color: AXIS_META[axis].color }}
                className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold hover:bg-surface-raised"
              >
                {AXIS_META[axis].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Double-click Axis Angle Input Popover */}
      {editingAxis && (
        <div
          ref={popoverRef}
          className="pointer-events-auto w-48 rounded-lg border border-border-control bg-surface-chrome p-2.5 shadow-2xl"
        >
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="font-medium text-ink-primary">
              {t("geometry.rotateAxisTitle", {
                axis: AXIS_META[editingAxis].label,
              })}
            </span>
            <span
              className="font-mono text-[10px] font-bold"
              style={{ color: AXIS_META[editingAxis].color }}
            >
              {AXIS_META[editingAxis].label}°
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Input
              autoFocus
              type="number"
              step="any"
              value={angleDraft}
              placeholder={t("geometry.angleDegreesPlaceholder")}
              onChange={(e) => setAngleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSubmitAngle();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setEditingAxis(null);
                }
              }}
              className="h-7 flex-1 font-mono text-xs"
            />
            <Button size="sm" variant="primary" onClick={handleSubmitAngle}>
              {t("geometry.applyRotation")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
