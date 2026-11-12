import Decimal from 'decimal.js';

// Isolated constructor: changes to the global Decimal config can never alter financial math.
export const D = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });

export type { Decimal };
