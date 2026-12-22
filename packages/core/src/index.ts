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
