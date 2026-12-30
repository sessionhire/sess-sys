import { z } from 'zod'
import { arrayFaults, MOST_IN_AN_ARRAY, PA_BOX_KEYS, PA_SIDE_KEYS } from './pa-arrays.ts'
import { wrongType } from './plain.ts'

/**
 * A line array as it's sent and kept (ADR 0343), held to what its boxes can make. It's apart from the boxes themselves
 * (pa-arrays.ts) so that the sums that read them off the page (pa-sound.ts, ADR 0344) carry the boxes and nothing else.
 */

const TILT_SAID = 'How far it tilts is a number of degrees, from 45 down to 45 up.'
export const speakerArray = z
  .object({
    box: z.enum(PA_BOX_KEYS),
    boxes: z
      .array(z.string().max(20))
      .min(1, 'An array has at least one box.')
      .max(MOST_IN_AN_ARRAY, `An array can have up to ${MOST_IN_AN_ARRAY} boxes here.`),
    splays: z.array(z.number()).max(MOST_IN_AN_ARRAY - 1),
    tilt: z.number(wrongType(TILT_SAID)).min(-45, TILT_SAID).max(45, TILT_SAID),
    side: z.enum(PA_SIDE_KEYS, { message: 'Side to side, a box sets to 110°, 70°, or 90° wider to one side.' }).optional(),
  })
  .superRefine((a, ctx) => {
    for (const message of arrayFaults(a)) ctx.addIssue({ code: 'custom', message })
  })
