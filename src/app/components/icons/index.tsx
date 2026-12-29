import { useId, type SVGProps } from "react";

const DOT_R = 3.25;

type DotIconProps = SVGProps<SVGSVGElement> & {
  hasDot?: boolean;
  dotColor?: string;
};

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

function DotIconBase({
  hasDot,
  dotColor = "currentColor",
  dotY,
  children,
  ...props
}: DotIconProps & { dotY: number }) {
  const id = useId();
  const dotX = 16.25 + DOT_R;

  return (
    <IconBase overflow="visible" {...props}>
      {hasDot && (
        <mask
          id={id}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="28"
          height="24"
        >
          <rect width="28" height="24" fill="white" stroke="none" />
          <circle
            cx={dotX}
            cy={dotY}
            r={DOT_R + 0.75}
            fill="black"
            stroke="none"
          />
        </mask>
      )}
      <g mask={hasDot ? `url(#${id})` : undefined}>{children}</g>
      {hasDot && (
        <circle cx={dotX} cy={dotY} r={DOT_R} fill={dotColor} stroke="none" />
      )}
    </IconBase>
  );
}

export function BagIcon(props: DotIconProps) {
  return (
    <DotIconBase dotY={8} {...props}>
      <path d="M5.5 8.5h13l1 11.75h-15l1-11.75Z" />
      <path d="M9 8.5V6.75a3 3 0 0 1 6 0V8.5" />
    </DotIconBase>
  );
}

export function MenuIcon(props: DotIconProps) {
  return (
    <DotIconBase dotY={7} {...props}>
      <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />
    </DotIconBase>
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
