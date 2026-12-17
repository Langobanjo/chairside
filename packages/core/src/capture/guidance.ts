/**
 * Per-angle capture specs and coaching copy. Prompts are phrased from the subject's
 * point of view ("turn to your right"), because the person being photographed often
 * can't see the screen during profile/back shots and hears these via speech synthesis.
 */
import type { Angle, Pose, QualitySeverity } from "../types";

export interface AngleSpec {
  angle: Angle;
  title: string;
  instruction: string;
  turnPrompt: string;
  /** Target yaw in degrees (positive = nose points image-right). */
  targetYaw: number;
  /** Silhouette overlay asset key used by the camera UI. */
  overlay: "front" | "profile_left" | "profile_right" | "back";
}

export const ANGLE_SPECS: Record<Angle, AngleSpec> = {
  front: {
    angle: "front",
    title: "Front",
    instruction: "Look straight into the lens. Neutral face, chin level.",
    turnPrompt: "Face the camera straight on",
    targetYaw: 0,
    overlay: "front",
  },
  left: {
    angle: "left",
    title: "Left profile",
    instruction: "Turn so your LEFT shoulder points at the camera. Look straight ahead at the wall.",
    turnPrompt: "Turn 90° to your right so your left side faces the camera",
    targetYaw: -90,
    overlay: "profile_left",
  },
  right: {
    angle: "right",
    title: "Right profile",
    instruction: "Turn so your RIGHT shoulder points at the camera. Look straight ahead at the wall.",
    turnPrompt: "Turn 90° to your left so your right side faces the camera",
    targetYaw: 90,
    overlay: "profile_right",
  },
  back: {
    angle: "back",
    title: "Back of head",
    instruction: "Turn your back to the camera. Head level, don't tilt forward.",
    turnPrompt: "Turn all the way around so the back of your head faces the camera",
    targetYaw: 180,
    overlay: "back",
  },
};

export const CAPTURE_CHECKLIST = [
  "Plain, uncluttered wall that contrasts with your hair",
  "Camera at head height, about 5 ft (1.5 m) away — prop it up or ask a friend",
  "Soft, even light from the front: face a window, no lamp behind you",
  "Neutral expression. No hat, no glasses",
  "Hair dry and in its natural state — no product",
];

const round5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);

export function poseCorrection(angle: Angle, pose: Pose): { severity: QualitySeverity; prompt: string } {
  const spec = ANGLE_SPECS[angle];
  if (angle === "front") {
    const ay = Math.abs(pose.yaw);
    if (ay > 6) {
      // Nose toward image-right ⇒ subject turned to their own left ⇒ ask them to turn right.
      const dir = pose.yaw > 0 ? "right" : "left";
      return { severity: ay > 12 ? "fail" : "warn", prompt: `Turn ${round5(ay)}° to your ${dir}` };
    }
    if (pose.pitch > 12) return { severity: "fail", prompt: "Lift your chin slightly" };
    if (pose.pitch < -12) return { severity: "fail", prompt: "Lower your chin slightly" };
    if (Math.abs(pose.roll) > 8)
      return { severity: "warn", prompt: `Level your head — tilt it ${pose.roll > 0 ? "right" : "left"} a little` };
    return { severity: "pass", prompt: "" };
  }
  if (angle === "back") return { severity: "pass", prompt: "" };
  const target = spec.targetYaw;
  if (Math.sign(pose.yaw) !== Math.sign(target) && Math.abs(pose.yaw) > 10)
    return { severity: "fail", prompt: `Wrong side — ${spec.turnPrompt.toLowerCase()}` };
  const remaining = Math.abs(target) - Math.abs(pose.yaw);
  if (remaining > 15) {
    const dir = angle === "left" ? "right" : "left";
    return { severity: "fail", prompt: `Keep turning — about ${round5(remaining)}° more to your ${dir}` };
  }
  return { severity: "pass", prompt: "" };
}
