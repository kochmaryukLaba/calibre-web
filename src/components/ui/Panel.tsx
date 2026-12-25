import type { HTMLAttributes } from 'react';

interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
}

export function Panel({
  elevated = false,
  className = '',
  ...props
}: PanelProps) {
  return (
    <div
      className={`rounded-[10px] border border-line ${
        elevated ? 'bg-raised' : 'bg-surface'
      } ${className}`}
      {...props}
    />
  );
}
