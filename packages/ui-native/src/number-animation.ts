type FrameScheduler = {
  request: (tick: (time: number) => void) => number;
  cancel: (frame: number) => void;
};

/** Interpolate visual text without letting cancellation or rounding alter the final value. */
export function animateNumber(
  from: number,
  to: number,
  duration: number,
  ease: (progress: number) => number,
  update: (value: number) => void,
  scheduler: FrameScheduler,
): () => void {
  let began: number | undefined;
  let frame = 0;
  let active = true;
  const tick = (time: number) => {
    if (!active) return;
    began ??= time;
    const progress = Math.min(1, Math.max(0, (time - began) / duration));
    const eased = Math.min(1, Math.max(0, ease(progress)));
    update(progress === 1 ? to : from * (1 - eased) + to * eased);
    if (progress < 1 && active) frame = scheduler.request(tick);
  };
  if (!Number.isFinite(from) || !Number.isFinite(to) || duration <= 0 || from === to) {
    update(to);
  } else {
    frame = scheduler.request(tick);
  }
  return () => {
    active = false;
    scheduler.cancel(frame);
  };
}
