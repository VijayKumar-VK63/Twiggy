export type Hours = {
  open: string;
  close: string;
};

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function isOpen(now: Date, hours: Hours): boolean {
  const current = now.getHours() * 60 + now.getMinutes();
  const open = toMinutes(hours.open);
  const close = toMinutes(hours.close);

  if (close <= open) {
    return current >= open || current < close;
  }

  return current >= open && current < close;
}

export const TRAVEL_SPEED_KMH = 20;

export type Coordinates = {
  lat: number;
  lng: number;
};

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const deltaLat = toRadians(b.lat - a.lat);
  const deltaLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function estimateEtaMinutes(
  prepMinutes: number,
  distanceKm: number,
): number {
  return prepMinutes + Math.ceil((distanceKm / TRAVEL_SPEED_KMH) * 60);
}

export function localMinuteOfDay(now: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour12: false,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  });
  let hour = 0;
  let minute = 0;
  for (const part of formatter.formatToParts(now)) {
    if (part.type === "hour") hour = Number(part.value);
    if (part.type === "minute") minute = Number(part.value);
  }
  if (hour === 24) hour = 0;
  return hour * 60 + minute;
}

export function isWithinOpenHours(
  minuteOfDay: number,
  opensAt: string,
  closesAt: string,
): boolean {
  const open = toMinutes(opensAt);
  const close = toMinutes(closesAt);
  if (close === open) return false;
  if (close > open) {
    return minuteOfDay >= open && minuteOfDay < close;
  }
  return minuteOfDay >= open || minuteOfDay < close;
}
