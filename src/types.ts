export type Lang = 'pl' | 'en';
/** Plain string, or one string per language. */
export type Text = string | { pl: string; en: string };
export type V2 = [number, number];
export type V3 = [number, number, number];

/** Room geometry exactly as `bundle_to_room.py` (scan-to-threejs skill) writes it. */
export interface ScanOpening { kind: 'door' | 'window' | 'opening'; u0: number; u1: number; v0: number; v1: number; isOpen?: boolean | null }
export interface ScanWall { index: number; height: number; origin: V3; u: V3; n: V3; length: number; openings: ScanOpening[] }
export interface ScanObject { category: string; center: V3; size: V3; rotY: number }
export interface ScanRoom { polygon: V2[] | null; walls: ScanWall[]; objects: ScanObject[] }

/** Things RoomPlan does not capture, added by hand in tour.json. Room-local metres. */
export interface Decor {
  type: 'rug' | 'plant' | 'picture' | 'mirror' | 'pendant' | 'curtains';
  x: number; z: number; rotY?: number; size?: V2; y?: number; color?: string;
}
export interface TourRoom {
  id: string;
  label: Text;
  /** path to the ScanRoom JSON, relative to tour.json */
  scan: string;
  /** room-local → tour space: rotation about +Y (radians), then translation (m) */
  placement: { x: number; y?: number; z: number; rotY: number };
  floor?: 'oak' | 'tile' | 'carpet';
  wall?: string;
  /** wall indexes painted with `accent` */
  accentWalls?: number[];
  accent?: string;
  /** ceramic tiles up to this height (m), e.g. bathrooms */
  tiledTo?: number;
  /** optional GLB in the same room-local coordinates; loaded after first paint */
  model?: string;
  /** what the GLB stands in for (default "furniture") */
  modelReplaces?: 'furniture' | 'room';
  /** where a visitor lands; computed from the plan when omitted. yaw in degrees, 0 = towards -z */
  view?: { x: number; z: number; yaw: number };
  decor?: Decor[];
}
/** Gaussian splat trained from real photos: what visitors see while walking. */
export interface Splat {
  /** .spz / .ply / .sog, relative to tour.json */
  file: string;
  /** only for splats made elsewhere (e.g. Scaniverse); scan_to_splat.py output is already in tour space */
  placement?: { x: number; y?: number; z: number; rotY: number; scale?: number };
}
export interface Hotspot { room: string; at: V3; title: Text; text: Text }
export interface Tour {
  format: 'apartment-tour/1';
  id: string;
  title: Text;
  subtitle?: Text;
  start?: string;
  rooms: TourRoom[];
  hotspots?: Hotspot[];
  splat?: Splat;
  /** false = the plan was not measured: hide areas and dimensions */
  measured?: boolean;
  /** attribution shown under the tour, e.g. for licensed photos */
  credit?: { text: string; url: string };
}
export type Mode = 'walk' | 'orbit' | 'top';
/** What the walk shows: photographs (splat) or the model built from measurements. */
export type Layer = 'photo' | 'model';
