import type { SVGProps } from "react";

function IconBase({ strokeWidth = 1.25, children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="2 2 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

type DotIconProps = SVGProps<SVGSVGElement> & {
  hasDot?: boolean;
  dotColor?: string;
};

export function BagIcon({ hasDot, dotColor = "currentColor", ...props }: DotIconProps) {
  return (
    <IconBase {...props}>
      <path d={hasDot ? "M15 8.5H5.5l-1 11.75h15l-.72-8.5" : "M5.5 8.5h13l1 11.75h-15l1-11.75Z"} />
      <path d="M9 8.5V6.75a3 3 0 0 1 6 0V8.5" />
      {hasDot && <circle cx="18.75" cy="8" r="2.25" fill={dotColor} stroke="none" />}
    </IconBase>
  );
}

export function MenuIcon({ hasDot, dotColor = "currentColor", ...props }: DotIconProps) {
  return (
    <IconBase {...props}>
      <path d={hasDot ? "M4.5 7h10.5M4.5 12h15M4.5 17h15" : "M4.5 7h15M4.5 12h15M4.5 17h15"} />
      {hasDot && <circle cx="19" cy="7" r="2.25" fill={dotColor} stroke="none" />}
    </IconBase>
  );
}

export function SearchIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconBase {...props}>
      <circle cx="10.75" cy="10.75" r="6.25" />
      <path d="m15.25 15.25 4.5 4.5" />
    </IconBase>
  );
}

export function ShareIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconBase {...props}>
      <path d="M12 15V3.75M8 7.5l4-3.75 4 3.75" />
      <path d="M8.5 10.5H5.75v9.75h12.5V10.5H15.5" />
    </IconBase>
  );
}

export function XIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
    </svg>
  );
}
