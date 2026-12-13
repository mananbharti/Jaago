import {
  Calculator, Keyboard, Grid3x3, Palette, QrCode, Camera, Vibrate, Footprints, PersonStanding, GraduationCap,
  type LucideIcon,
} from 'lucide-react';
import type { MissionType } from '@jaago/core';

export const MISSION_META: Record<MissionType, { icon: LucideIcon; name: string; verb: string; blurb: string; unit: string; needs?: 'camera' | 'motion' }> = {
  math: { icon: Calculator, name: 'Math', verb: 'Solve', blurb: 'Sums that need a working brain.', unit: 'problem' },
  typing: { icon: Keyboard, name: 'Typing', verb: 'Type', blurb: 'Copy a sentence exactly, typos count.', unit: 'sentence' },
  memory: { icon: Grid3x3, name: 'Memory', verb: 'Repeat', blurb: 'Watch tiles light up, then tap them back.', unit: 'round' },
  tiles: { icon: Palette, name: 'Odd tile', verb: 'Find', blurb: 'Spot the one tile with a different shade.', unit: 'round' },
  quiz: { icon: GraduationCap, name: 'My questions', verb: 'Answer', blurb: 'Answer questions you wrote, like exam formulas.', unit: 'question' },
  qr: { icon: QrCode, name: 'Scan a code', verb: 'Scan', blurb: 'Walk to a QR or barcode you put in another room.', unit: 'scan', needs: 'camera' },
  photo: { icon: Camera, name: 'Photo', verb: 'Snap', blurb: 'Photograph the spot you registered, like the sink.', unit: 'photo', needs: 'camera' },
  shake: { icon: Vibrate, name: 'Shake', verb: 'Shake', blurb: 'Shake the phone hard, many times.', unit: 'shake', needs: 'motion' },
  steps: { icon: Footprints, name: 'Walk', verb: 'Walk', blurb: 'Take real steps with the phone in hand.', unit: 'step', needs: 'motion' },
  squat: { icon: PersonStanding, name: 'Squats', verb: 'Do', blurb: 'Squats while holding the phone to your chest.', unit: 'squat', needs: 'motion' },
};

export const DIFFICULTY = ['Easy', 'Normal', 'Hard', 'Brutal'] as const;

/** Jaago mark: half a sun climbing over the horizon, with the bell-curve of a ring above it. */
export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#1C1F27" />
      <path d="M8.5 20.5a7.5 7.5 0 0 1 15 0" fill="#F2A65A" />
      <path d="M5 21h22" stroke="#E9E4DA" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M16 6.5v2.6M8.6 9.6l1.7 1.8M23.4 9.6l-1.7 1.8" stroke="#F2A65A" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M11 25h10" stroke="#77736B" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
