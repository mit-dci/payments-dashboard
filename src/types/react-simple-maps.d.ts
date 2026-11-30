declare module 'react-simple-maps' {
  import React from 'react';

  interface ProjectionConfig {
    scale?: number;
    center?: [number, number];
    rotate?: [number, number, number];
    parallels?: [number, number];
  }

  interface ComposableMapProps extends React.SVGProps<SVGSVGElement> {
    projection?: string;
    projectionConfig?: ProjectionConfig;
    width?: number;
    height?: number;
  }
  export const ComposableMap: React.FC<ComposableMapProps>;

  interface GeographiesProps {
    geography: string | object;
    children: (args: { geographies: Geography[] }) => React.ReactNode;
  }
  interface Geography {
    rsmKey: string;
    [key: string]: unknown;
  }
  export const Geographies: React.FC<GeographiesProps>;

  interface GeographyProps extends React.SVGProps<SVGPathElement> {
    geography: Geography;
    style?: { default?: React.CSSProperties; hover?: React.CSSProperties; pressed?: React.CSSProperties };
  }
  export const Geography: React.FC<GeographyProps>;

  interface MarkerProps extends React.SVGProps<SVGGElement> {
    coordinates: [number, number];
  }
  export const Marker: React.FC<MarkerProps>;

  interface ZoomableGroupProps extends React.SVGProps<SVGGElement> {
    center?: [number, number];
    zoom?: number;
    minZoom?: number;
    maxZoom?: number;
    translateExtent?: [[number, number], [number, number]];
    onMoveStart?: (position: unknown, evt: unknown) => void;
    onMove?: (position: unknown, evt: unknown) => void;
    onMoveEnd?: (position: unknown, evt: unknown) => void;
    filterZoomEvent?: (evt: unknown) => boolean;
  }
  export const ZoomableGroup: React.FC<ZoomableGroupProps>;

  interface LineProps extends React.SVGProps<SVGPathElement> {
    from: [number, number];
    to: [number, number];
    coordinates?: [number, number][];
    strokeLinecap?: string;
  }
  export const Line: React.FC<LineProps>;

  export const Sphere: React.FC<React.SVGProps<SVGPathElement>>;
  export const Graticule: React.FC<React.SVGProps<SVGPathElement>>;
}
