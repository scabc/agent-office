import React from 'react';

export interface IconProps {
  size?: number | string;
  className?: string;
  active?: boolean;
  strokeWidth?: number;
  title?: string;
}

interface IconBaseProps extends IconProps {
  children: React.ReactNode;
}

/**
 * Shared 24x24 optical construction grid base for all Agent Office icons.
 * Stroke weight (1.75), rounded caps/joins, and optical inset geometry stay
 * uniform across every glyph; active states add subtle interior fill planes.
 */
export const IconBase: React.FC<IconBaseProps> = ({
  size = 16,
  className = '',
  strokeWidth = 1.75,
  title,
  children,
}) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden={title ? undefined : true}
    role={title ? 'img' : undefined}
    className={`shrink-0 ${className}`.trim()}
  >
    {title ? <title>{title}</title> : null}
    {children}
  </svg>
);
