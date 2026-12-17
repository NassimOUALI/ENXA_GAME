// Phone controls: the on-screen joystick and buttons write here, the player reads it every frame.

/** True on phones and tablets (or with ?touch in the URL, to try it on a computer). */
export const IS_TOUCH =
  new URLSearchParams(location.search).has('touch') || (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches)

export const touchInput = {
  /** Joystick, -1..1 each: x = right, y = forward */
  moveX: 0,
  moveY: 0,
  /** Finger drag on the right side since the last frame, in pixels; the player turns the camera and resets them */
  lookX: 0,
  lookY: 0,
  jump: false,
  /** Set by the punch button, cleared by the player once it starts the punch */
  punch: false,
  /** Set by the roll button, cleared by the player */
  roll: false,
}

/** Pushing the joystick past this (0..1) runs instead of walking */
export const TOUCH_RUN_AT = 0.9

if (import.meta.env.DEV) (window as unknown as { __touch: typeof touchInput }).__touch = touchInput
