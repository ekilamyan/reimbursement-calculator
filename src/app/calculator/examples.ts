import { CalculatorInput } from './reimbursement-engine';

/**
 * The worked examples from "Calculator Explanation/Examples", with the typos in the
 * screenshots corrected so the inputs match the hand-written math.
 * Shared by the unit tests (vitest) and the e2e tests (Playwright).
 */
export interface WorkedExample {
  name: string;
  input: CalculatorInput;
  /** Expected facility total. */
  expectedTotal: number;
  /** Expected per-day facility payments, from the hand-written math. */
  expectedDaily: number[];
}

const base = {
  deductibleMet: 0,
  maxOopMet: 0,
  oopUnlimited: false,
  deductibleIncludedInOop: false,
};

const dtx = (rate: number, days: number) => ({ name: 'DTX', rate, days });
const rtc = (rate: number, days: number) => ({ name: 'RTC', rate, days });

export const WORKED_EXAMPLES: WorkedExample[] = [
  {
    name: 'Example 1 – simplest case',
    input: {
      ...base,
      deductible: 1000,
      maxOop: 500,
      providerPct: 0,
      patientPct: 100,
      afterOopPct: 100,
      levelsOfCare: [dtx(300, 10)],
    },
    expectedTotal: 1500,
    expectedDaily: [0, 0, 0, 0, 0, 300, 300, 300, 300, 300],
  },
  {
    name: 'Example 2 – deductible included in OOP',
    input: {
      ...base,
      deductible: 500,
      maxOop: 1000,
      deductibleIncludedInOop: true,
      providerPct: 0,
      patientPct: 100,
      afterOopPct: 100,
      levelsOfCare: [dtx(300, 10)],
    },
    expectedTotal: 2000,
    expectedDaily: [0, 0, 0, 200, 300, 300, 300, 300, 300, 300],
  },
  {
    name: 'Example 3 – 60/40 co-insurance',
    input: {
      ...base,
      deductible: 500,
      maxOop: 500,
      providerPct: 60,
      patientPct: 40,
      afterOopPct: 100,
      levelsOfCare: [dtx(300, 10)],
    },
    expectedTotal: 2000,
    expectedDaily: [0, 60, 180, 180, 180, 200, 300, 300, 300, 300],
  },
  {
    name: 'Example 4 – 40% payment after OOP',
    input: {
      ...base,
      deductible: 500,
      maxOop: 1000,
      deductibleIncludedInOop: true,
      providerPct: 60,
      patientPct: 40,
      afterOopPct: 40,
      levelsOfCare: [dtx(300, 10)],
    },
    expectedTotal: 1268,
    expectedDaily: [0, 60, 180, 180, 180, 188, 120, 120, 120, 120],
  },
  {
    name: 'Example 5 – multiple levels of care',
    input: {
      ...base,
      deductible: 500,
      maxOop: 500,
      providerPct: 60,
      patientPct: 40,
      afterOopPct: 40,
      levelsOfCare: [dtx(300, 5), rtc(400, 6)],
    },
    expectedTotal: 1664,
    expectedDaily: [0, 60, 180, 180, 180, 264, 160, 160, 160, 160, 160],
  },
  {
    name: 'Example 6 – unlimited OOP',
    input: {
      ...base,
      deductible: 500,
      maxOop: 0,
      oopUnlimited: true,
      providerPct: 60,
      patientPct: 40,
      afterOopPct: 40,
      levelsOfCare: [dtx(300, 5), rtc(400, 6)],
    },
    expectedTotal: 2040,
    expectedDaily: [0, 60, 180, 180, 180, 240, 240, 240, 240, 240, 240],
  },
  {
    name: 'Example 7 – deductible included in OOP, 60% after OOP',
    input: {
      ...base,
      deductible: 500,
      maxOop: 1000,
      deductibleIncludedInOop: true,
      providerPct: 60,
      patientPct: 40,
      afterOopPct: 60,
      levelsOfCare: [dtx(300, 5), rtc(400, 6)],
    },
    expectedTotal: 2076,
    expectedDaily: [0, 60, 180, 180, 180, 276, 240, 240, 240, 240, 240],
  },
];
