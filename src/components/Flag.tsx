'use client';

import * as Flags from 'country-flag-icons/react/3x2';

interface FlagProps {
  code: string;
  size?: number;
}

export default function Flag({ code, size = 20 }: FlagProps) {
  const FlagSvg = (Flags as Record<string, React.ComponentType<{ style?: React.CSSProperties }>>)[code];
  if (!FlagSvg) return <span style={{ fontSize: size * 0.8 }}>{code}</span>;
  return (
    <FlagSvg
      style={{
        width: size,
        height: size * 0.667,
        display: 'inline-block',
        borderRadius: 2,
        flexShrink: 0,
      }}
    />
  );
}
