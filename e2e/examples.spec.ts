import { expect, test } from '@playwright/test';
import { WORKED_EXAMPLES } from '../src/app/calculator/examples';
import { CalculatorPage, usd } from './calculator.page';

test.describe('Worked examples from the Calculator Explanation', () => {
  for (const example of WORKED_EXAMPLES) {
    test(`${example.name} totals ${usd(example.expectedTotal)}`, async ({ page }) => {
      const calc = new CalculatorPage(page);
      await calc.goto();
      await calc.fill(example.input);
      await calc.calculate();

      await expect(calc.total()).toHaveText(usd(example.expectedTotal));

      const totalDays = example.input.levelsOfCare.reduce((n, l) => n + l.days, 0);
      await expect(calc.dayRows()).toHaveCount(totalDays);

      for (const [i, amount] of example.expectedDaily.entries()) {
        await expect(calc.dayPayment(i + 1)).toHaveText(usd(amount));
      }
    });
  }
});
