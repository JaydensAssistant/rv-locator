/** Show all: the closest view that still holds every pin, with a little room at each edge. */

/** Between the edge of the screen and the outermost pin, as drawn. */
export const FIT_EDGE_PX = 12;
/** A pin stands on its point: this much to each side of it and above it. */
export const FIT_PIN = { side: 21, up: 54 } as const;
/** One pin, or several at one door, would otherwise fill the screen with a doorstep. */
export const FIT_MAX_ZOOM = 16;
const FIT_MIN_ZOOM = 3;

export interface FitRoom {
	width: number;
	height: number;
	/** Covered at each edge: the clock, the navigation, a bar. */
	top: number;
	right: number;
	bottom: number;
	left: number;
	/** The map buttons, in the same pixels. Pins may pass beside them but not under them. */
	stack: { left: number; top: number; right: number; bottom: number } | null;
}

interface Fit {
	/** The map center, in the turned plane, and the pixels per unit of it. */
	x: number;
	y: number;
	zoom: number;
}

/**
 * `points` are pixels at zoom 0, already turned the way the map is. The whole width is used when no
 * pin lands under the buttons there. Otherwise the pins go beside the buttons, or below them,
 * whichever is closer in.
 */
export function fitPoints(points: ReadonlyArray<{ x: number; y: number }>, room: FitRoom): Fit | null {
	if (points.length === 0) return null;
	const open = fitInto(points, room, room);
	const stack = room.stack;
	if (!stack || !underStack(points, open, room, stack)) return open;
	const beside = fitInto(points, room, { ...room, right: Math.max(room.right, room.width - stack.left) });
	const below = fitInto(points, room, { ...room, top: Math.max(room.top, stack.bottom) });
	return below.zoom > beside.zoom ? below : beside;
}

/**
 * The same, for pins that share a stack when they are close. Only the top of a stack is drawn, so the
 * ones under it need no room, as long as the closer view does not bring one of them out past an edge.
 */
export function fitDrawn<T extends { x: number; y: number }>(points: readonly T[], room: FitRoom, drawnAt: (zoom: number) => readonly T[]): Fit | null {
	let fit = fitPoints(points, room);
	for (let pass = 0; fit && pass < 4; pass += 1) {
		const closer = fitPoints(drawnAt(fit.zoom), room);
		if (!closer || closer.zoom <= fit.zoom + 0.01) break;
		if (!holds(drawnAt(closer.zoom), closer, room)) break;
		fit = closer;
	}
	return fit;
}

function holds(points: ReadonlyArray<{ x: number; y: number }>, fit: Fit, room: FitRoom): boolean {
	const drawn = 2 ** fit.zoom;
	const slack = FIT_EDGE_PX / 2;
	return (!room.stack || !underStack(points, fit, room, room.stack)) && points.every((point) => {
		const x = (point.x - fit.x) * drawn + room.width / 2;
		const y = (point.y - fit.y) * drawn + room.height / 2;
		return x - FIT_PIN.side >= room.left + slack && x + FIT_PIN.side <= room.width - room.right - slack
			&& y - FIT_PIN.up >= room.top + slack && y <= room.height - room.bottom - slack;
	});
}

function fitInto(points: ReadonlyArray<{ x: number; y: number }>, room: { width: number; height: number }, keep: { top: number; right: number; bottom: number; left: number }): Fit {
	const xs = points.map((point) => point.x);
	const ys = points.map((point) => point.y);
	const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
	const left = keep.left + FIT_EDGE_PX + FIT_PIN.side;
	const right = room.width - keep.right - FIT_EDGE_PX - FIT_PIN.side;
	const top = keep.top + FIT_EDGE_PX + FIT_PIN.up;
	const bottom = room.height - keep.bottom - FIT_EDGE_PX;
	const scale = Math.min(
		maxX > minX ? Math.max(1, right - left) / (maxX - minX) : Infinity,
		maxY > minY ? Math.max(1, bottom - top) / (maxY - minY) : Infinity,
	);
	const zoom = Math.max(FIT_MIN_ZOOM, Math.min(FIT_MAX_ZOOM, Math.log2(scale)));
	const drawn = 2 ** zoom;
	return {
		x: (minX + maxX) / 2 - ((left + right) / 2 - room.width / 2) / drawn,
		y: (minY + maxY) / 2 - ((top + bottom) / 2 - room.height / 2) / drawn,
		zoom,
	};
}

function underStack(points: ReadonlyArray<{ x: number; y: number }>, fit: Fit, room: FitRoom, stack: NonNullable<FitRoom['stack']>): boolean {
	const drawn = 2 ** fit.zoom;
	return points.some((point) => {
		const x = (point.x - fit.x) * drawn + room.width / 2;
		const y = (point.y - fit.y) * drawn + room.height / 2;
		return x + FIT_PIN.side > stack.left && x - FIT_PIN.side < stack.right && y > stack.top && y - FIT_PIN.up < stack.bottom;
	});
}
