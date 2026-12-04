"use client";

import { CatmullRomCurve3, Vector3, type PerspectiveCamera } from "three";
import { approachMode, stationPose, zoomPose, type Station, type V3 } from "@/lib/construct-layout";

// The Construct's camera grammar (matrix.md "Interaction grammar"): look and move, not orbit.
// Each place has a station: a rail the camera dollies along (scroll, pinch, a swipe on phones)
// while looking at the matching point, and a clamped cone the head turns in (drag, Shift+arrows).
// Flights between places (the director's timelines) ride a path and hand back to the station
// when they land.
//
// Matrix 1d: "closer" (scroll, pinch, + and −) is one gesture everywhere: where the rail runs
// toward what you're looking at it dollies along it, anywhere else the camera closes in along its
// line of sight (zoom, 0..1 of what lib/construct-layout.ts zoomPose allows).

export type Flight = { pos: CatmullRomCurve3; look: CatmullRomCurve3; t: number };

const tmp = new Vector3(), dir = new Vector3(), right = new Vector3();
const UP = new Vector3(0, 1, 0);

export class Rig {
  readonly pos = new Vector3(0, 3, 22);
  readonly look = new Vector3(0, 3, 0);
  station: Station | null = null;
  key = ""; // which place the station belongs to; a new one resets dolly and head
  dolly = 0;
  zoom = 0;
  yaw = 0;
  pitch = 0;
  flight: Flight | null = null;
  hold = false; // a cut is coming (reduced motion's fade): stay put until it does
  // The intro's pull-back: 1 is the station, 0 a close look at the monolith.
  pull = 1;

  // A flight ends when its timeline does (the director's timelines end theirs in onComplete /
  // onReverseComplete, which the engine leaves to the experience).
  fly(f: Flight | null) { this.flight = f; }
  setHold(on: boolean) { this.hold = on; }
  setPull(v: number) { this.pull = v; }

  setStation(key: string, s: Station) {
    if (key === this.key && this.station) { this.station = s; return; }
    this.key = key;
    this.station = s;
    this.dolly = s.dolly;
    this.yaw = this.pitch = this.zoom = 0;
  }

  // Move closer (+) or back (−) by `delta` of the way.
  approach(delta: number) {
    const s = this.station;
    if (s && approachMode(s) === "dolly") this.move(delta);
    else this.zoom = Math.min(1, Math.max(0, this.zoom + delta));
  }

  // Where the station puts the camera now (before the head turn).
  rest(out = { pos: new Vector3(), look: new Vector3() }) {
    const s = this.station;
    if (!s) return { pos: out.pos.copy(this.pos), look: out.look.copy(this.look) };
    const p = stationPose(s, this.dolly);
    out.pos.set(...(this.zoom > 0 ? zoomPose(p.pos, p.look, this.zoom) : p.pos));
    out.look.set(...p.look);
    return out;
  }

  turn(dyaw: number, dpitch: number) {
    const [cy, cp] = this.station?.cone ?? [0.4, 0.2];
    this.yaw = Math.min(cy, Math.max(-cy, this.yaw + dyaw));
    this.pitch = Math.min(cp, Math.max(-cp, this.pitch + dpitch));
  }

  move(delta: number) { this.dolly = Math.min(1, Math.max(0, this.dolly + delta)); }
  setDolly(v: number) { this.dolly = Math.min(1, Math.max(0, v)); }

  private readonly goal = { pos: new Vector3(), look: new Vector3() };

  // One frame: fly, or ease toward the station (at once under reduced motion).
  update(camera: PerspectiveCamera, dt: number, instant: boolean, close: { pos: Vector3; look: Vector3 } | null) {
    const f = this.flight;
    if (this.hold) { /* the fade covers the cut */ }
    else if (f) {
      f.pos.getPoint(Math.min(1, Math.max(0, f.t)), this.pos);
      f.look.getPoint(Math.min(1, Math.max(0, f.t)), this.look);
    } else {
      const g = this.rest(this.goal);
      if (close && this.pull < 1) { g.pos.lerpVectors(close.pos, g.pos, this.pull); g.look.lerpVectors(close.look, g.look, this.pull); }
      // The head turn: rotate the look point round the camera within the cone.
      if (this.yaw || this.pitch) {
        dir.subVectors(g.look, g.pos);
        const len = dir.length();
        dir.applyAxisAngle(UP, this.yaw);
        right.crossVectors(dir, UP).normalize();
        dir.applyAxisAngle(right, this.pitch);
        g.look.copy(g.pos).addScaledVector(dir.normalize(), len);
      }
      const k = instant ? 1 : 1 - Math.exp(-dt * 6);
      this.pos.lerp(g.pos, k);
      this.look.lerp(g.look, k);
    }
    camera.position.copy(this.pos);
    camera.lookAt(this.look);
  }

  // Jump to the station (cuts, reduced motion).
  snap() {
    const g = this.rest(this.goal);
    this.pos.copy(g.pos);
    this.look.copy(g.look);
  }
}

// A flight path from the camera's pose through some waypoints to a station's rest pose. Look
// targets run along with it: toward each waypoint ahead, then the destination's.
export function flightPath(fromPos: Vector3, fromLook: Vector3, via: V3[], to: { pos: V3; look: V3 }): Flight {
  const pts = [fromPos.clone(), ...via.map((p) => new Vector3(...p)), new Vector3(...to.pos)];
  const looks = [fromLook.clone()];
  for (let i = 1; i < pts.length - 1; i++) {
    // Ahead along the path, a little past the next point.
    tmp.subVectors(pts[i + 1], pts[i]).normalize().multiplyScalar(6).add(pts[i]);
    looks.push(tmp.clone());
  }
  looks.push(new Vector3(...to.look));
  return { pos: new CatmullRomCurve3(pts, false, "centripetal"), look: new CatmullRomCurve3(looks, false, "centripetal"), t: 0 };
}
