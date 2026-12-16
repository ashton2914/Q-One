import type { SVGProps } from "react";

export type BrandVariant = "desktop" | "server" | "sfc";

const BRAND_PALETTE: Record<BrandVariant, { bg: string; border: string; label: string }> = {
  desktop: {
    bg: "#111111",
    border: "#2B2B2B",
    label: "Q-One Desktop Logo",
  },
  server: {
    bg: "#0C1E3C",
    border: "#1D3B6B",
    label: "Q-One Server Logo",
  },
  sfc: {
    bg: "#23103A",
    border: "#42216B",
    label: "Q-One SFC Logo",
  },
};

export function QOneMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M41.13 48.77 A20 20 0 1 1 51.13 22.05"
        stroke="currentColor"
        strokeWidth="8.5"
        strokeLinecap="butt"
      />
      <path
        d="M55 27.5H49.2L40.2 34.3V40.3L46.5 35.5V57H55V27.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

interface BrandIconProps extends SVGProps<SVGSVGElement> {
  variant: BrandVariant;
}

export function BrandIcon({ variant, ...props }: BrandIconProps) {
  const palette = BRAND_PALETTE[variant];

  return (
    <svg
      viewBox="0 0 1024 1024"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={palette.label}
      {...props}
    >
      <rect
        x="100"
        y="100"
        width="824"
        height="824"
        rx="185.4"
        fill={palette.bg}
        className="transition-[fill,stroke] duration-500 ease-out"
      />
      <rect
        x="106"
        y="106"
        width="812"
        height="812"
        rx="179.4"
        stroke={palette.border}
        strokeWidth="12"
        className="transition-[fill,stroke] duration-500 ease-out"
      />
      <g transform="translate(216 216) scale(9.25)">
        <path
          d="M41.13 48.77 A20 20 0 1 1 51.13 22.05"
          stroke="#F5F5F5"
          strokeWidth="8.5"
          strokeLinecap="butt"
        />
        <path
          d="M55 27.5H49.2L40.2 34.3V40.3L46.5 35.5V57H55V27.5Z"
          fill="#F5F5F5"
        />
      </g>
    </svg>
  );
}
